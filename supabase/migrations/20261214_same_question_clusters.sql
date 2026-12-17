-- 「나랑 같은 질문을 한 사람들」 — /ai 질문을 비슷한 질문 묶음으로 세는 표 두 개와 기록 함수.
-- ★ PR 단계. 운영 DB 에는 아직 적용하지 않았다. 적용 전에 사용자 확인을 받는다.
--
-- 저장하는 것
--   question_clusters      묶음 대표 임베딩, 이름·연락처 등을 지운 질문 앞부분(≤120자), 질문 수
--   question_cluster_hits  같은 사람 두 번 세지 않기: (묶음, 방문자 키). 방문자 키는 IP 해시를 서버 비밀값과
--                          한 번 더 해시한 값이라 chat_logs.ip_hash 와 이어 붙일 수 없다.
-- 저장하지 않는 것: 질문 원문, 세션 ID, IP 해시 원값.
-- 보유기간(처리방침 2절, src/lib/privacy-retention.ts): 묶음은 마지막 질문 후 1년, 방문자 기록 90일.
-- 묶음 대표 문구는 화면에 내보내지 않는다. 화면에는 「나 말고 몇 명」 숫자만 간다.

create extension if not exists vector;

create table if not exists public.question_clusters (
  id bigint generated always as identity primary key,
  centroid vector(1536) not null,                          -- 묶음을 처음 만든 질문의 임베딩(움직이지 않는다)
  label text not null check (char_length(label) between 1 and 120),
  asked_count integer not null default 1 check (asked_count >= 1),
  first_asked_at timestamptz not null default now(),
  last_asked_at timestamptz not null default now()
);

-- 묶음 수가 적을 때부터 쓰기 좋은 hnsw. 행이 적으면 순차 스캔과 차이가 없다.
create index if not exists question_clusters_centroid_hnsw_idx
  on public.question_clusters using hnsw (centroid vector_cosine_ops);
create index if not exists question_clusters_last_asked_idx on public.question_clusters (last_asked_at);

create table if not exists public.question_cluster_hits (
  cluster_id bigint not null references public.question_clusters (id) on delete cascade,
  visitor_hash text not null check (char_length(visitor_hash) between 16 and 64),
  created_at timestamptz not null default now(),
  primary key (cluster_id, visitor_hash)
);
create index if not exists question_cluster_hits_created_idx on public.question_cluster_hits (created_at);

alter table public.question_clusters enable row level security;
alter table public.question_cluster_hits enable row level security;
drop policy if exists question_clusters_service_all on public.question_clusters;
create policy question_clusters_service_all on public.question_clusters
  for all to service_role using (true) with check (true);
drop policy if exists question_cluster_hits_service_all on public.question_cluster_hits;
create policy question_cluster_hits_service_all on public.question_cluster_hits
  for all to service_role using (true) with check (true);

-- 질문 하나를 기록하고 그 묶음의 질문 수를 돌려준다.
--   가장 가까운 묶음이 min_similarity 이상이면 거기에 더하고, 아니면 새 묶음을 만든다.
--   같은 방문자가 같은 묶음에 다시 물으면(90일 안) 숫자를 올리지 않는다.
-- 동시에 같은 새 질문이 두 번 들어오면 묶음이 둘 생길 수 있다. 숫자가 작게 보일 뿐이라 그대로 둔다.
create or replace function public.record_same_question(
  query_embedding vector(1536),
  question_label text,
  visitor text,
  min_similarity double precision default 0.86
)
returns table (cluster_id bigint, asked_count integer, is_new boolean)
language plpgsql
security invoker
set search_path = public, extensions
as $$
#variable_conflict use_column
declare
  v_id bigint;
  v_sim double precision;
  v_new boolean := false;
  v_count integer;
  v_inserted integer;
begin
  if question_label is null or char_length(trim(question_label)) = 0
     or visitor is null or char_length(visitor) < 16 then
    return;
  end if;

  select c.id, 1 - (c.centroid <=> query_embedding)
    into v_id, v_sim
    from public.question_clusters c
    order by c.centroid <=> query_embedding
    limit 1;

  if v_id is null or v_sim < min_similarity then
    insert into public.question_clusters (centroid, label)
      values (query_embedding, left(trim(question_label), 120))
      returning id into v_id;
    v_new := true;
  end if;

  insert into public.question_cluster_hits (cluster_id, visitor_hash)
    values (v_id, visitor)
    on conflict do nothing;
  get diagnostics v_inserted = row_count;

  if v_new then
    select c.asked_count into v_count from public.question_clusters c where c.id = v_id;
  elsif v_inserted > 0 then
    update public.question_clusters c
       set asked_count = c.asked_count + 1, last_asked_at = now()
     where c.id = v_id
     returning c.asked_count into v_count;
  else
    update public.question_clusters c
       set last_asked_at = now()
     where c.id = v_id
     returning c.asked_count into v_count;
  end if;

  return query select v_id, v_count, v_new;
end;
$$;

revoke all on function public.record_same_question(vector, text, text, double precision) from public, anon, authenticated;
grant execute on function public.record_same_question(vector, text, text, double precision) to service_role;

comment on table public.question_clusters is '「나랑 같은 질문을 한 사람들」 묶음. label 은 지운 앞부분이며 화면에 내보내지 않는다. 마지막 질문 후 1년 뒤 삭제.';
comment on table public.question_cluster_hits is '같은 방문자 중복 세기 방지. visitor_hash = sha256(salt:same-question:ip_hash). 90일 뒤 삭제.';
