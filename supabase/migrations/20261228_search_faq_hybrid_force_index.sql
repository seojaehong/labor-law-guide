-- FAQ 검색이 표를 통째로 훑던 것을 GIN 색인으로 돌린다 (2026-12-28)
--
-- 증상. /api/faq?q=연차 가 캐시가 식으면 14.2초였다(2·3회차 6.06초·4.89초, 데워지면 0.5~1.1초).
--       회차마다 빨라지는 곡선이라 함수 콜드 스타트가 아니다 — DB 가 디스크를 읽는 시간이었다.
--
-- 원인. and_cand 의 `WHERE f.search_vector @@ tsq_and` 를 플래너가 **Seq Scan** 으로 푼다.
--       `idx_faq_search`(GIN, 22MB)가 있는데도 쓰지 않는다. 추정 5,869행 / 실제 3,145행 이라
--       전체 25,881행의 23% 로 보여 순차 훑기가 싸 보이는 탓이다.
--       그런데 `search_vector` 는 TOAST 로 빠져 있어(표 45MB + TOAST 243MB), 순차 훑기는
--       **걸러내기 위해 25,881행 전부의 tsvector 를 꺼내 온다.** 플래너의 비용 모형은 이 복원 비용을 세지 않는다.
--
-- 실측 (같은 세션, 둘 다 데워진 뒤 · explain analyze buffers)
--   지금          807ms · 읽은 페이지 120,549 (약 940MB)
--   색인 경로      60ms · 읽은 페이지  17,089 (약 133MB)
--   → 13배 빠르고 페이지 7배 적다. 캐시가 식었을 때의 14초가 여기서 나온다.
--
-- 고침. 함수에 `SET enable_seqscan = off` 를 붙인다. 함수가 도는 동안만 적용되고 끝나면 되돌아간다
--       (본문에서 set_config(...,true) 를 부르면 같은 트랜잭션의 다른 질의에까지 남는다 — 그래서 함수 SET 절을 쓴다).
--       본문은 **한 글자도 바꾸지 않았다.** 함수 안의 다른 경로도 색인이 있다 —
--       trgm 은 `idx_faq_question_trgm`, 마지막 조인은 `faq_pkey`.
--
-- 결과 동일 확인. 7질의(연차·수습·퇴직금·야간·「연차수당 계산」·「부당해고 구제신청」·없는말)에서
--       돌아온 id 차례와 rank 합이 **전부 일치**했다.
--
-- 성질 보존. 원본은 provolatile=s · proparallel=u · prosecdef=false · proconfig=null 이다.
--       아래는 STABLE 만 적어 그대로 재현한다(#539 에서 PARALLEL SAFE 를 빠뜨려 조용히 바뀐 적이 있다).
--
-- 되돌리기. 이 파일에서 `SET enable_seqscan = off` 한 줄만 빼고 다시 올리면 종전과 같아진다.

CREATE OR REPLACE FUNCTION public.search_faq_hybrid(query_text text, max_results integer DEFAULT 5)
 RETURNS TABLE(id integer, question text, answer text, keywords text[], rank double precision)
 LANGUAGE plpgsql
 STABLE
 SET enable_seqscan = off
AS $function$
DECLARE
  tsq_and tsquery;
  tsq_or  tsquery;
  cleaned text;
BEGIN
  cleaned := trim(regexp_replace(COALESCE(query_text, ''), '[^\w가-힣]+', ' ', 'g'));
  IF cleaned IS NULL OR cleaned = '' THEN
    RETURN;
  END IF;

  -- 원본의 0.18 임계값 유지 (set_limit 은 실행 시점에 읽히므로 유효하다)
  PERFORM set_config('pg_trgm.similarity_threshold', '0.18', true);

  BEGIN
    tsq_and := to_tsquery('simple', regexp_replace(cleaned, '\s+', ':* & ', 'g') || ':*');
    tsq_or  := to_tsquery('simple', regexp_replace(cleaned, '\s+', ':* | ', 'g') || ':*');
  EXCEPTION WHEN OTHERS THEN
    tsq_and := plainto_tsquery('simple', cleaned);
    tsq_or  := tsq_and;
  END;

  RETURN QUERY
  WITH and_cand AS MATERIALIZED (
    SELECT f.id, ts_rank(f.search_vector, tsq_and)::real AS tsr
    FROM public.faq f
    WHERE f.search_vector @@ tsq_and
    ORDER BY ts_rank(f.search_vector, tsq_and) DESC
    LIMIT 150
  ),
  trgm_cand AS MATERIALIZED (
    SELECT f.id, 0::real AS tsr
    FROM public.faq f
    WHERE f.question % query_text
    LIMIT 50
  ),
  or_cand AS MATERIALIZED (
    SELECT f.id, 0::real AS tsr
    FROM public.faq f
    WHERE (SELECT count(*) FROM and_cand) + (SELECT count(*) FROM trgm_cand) < max_results * 3
      AND f.search_vector @@ tsq_or
    LIMIT 120
  ),
  cand AS (
    SELECT u.id, max(u.tsr) AS tsr
    FROM (
      SELECT * FROM and_cand
      UNION ALL SELECT * FROM trgm_cand
      UNION ALL SELECT * FROM or_cand
    ) u
    GROUP BY u.id
  )
  SELECT
    f.id,
    f.question::text,
    f.answer::text,
    f.keywords::text[],
    (
      c.tsr * 10
      + CASE WHEN f.question ILIKE '%' || query_text || '%' THEN 4 ELSE 0 END
      + COALESCE(similarity(f.question, query_text), 0) * 5
      + CASE WHEN f.keywords IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM unnest(f.keywords) k
               WHERE query_text ILIKE '%' || k || '%' OR k ILIKE '%' || query_text || '%'
             )
             THEN 2 ELSE 0 END
      + CASE WHEN f.answer ILIKE '%' || query_text || '%' THEN 0.3 ELSE 0 END
    )::double precision AS rank
  FROM cand c
  JOIN public.faq f ON f.id = c.id
  ORDER BY rank DESC NULLS LAST
  LIMIT max_results;
END;
$function$;
