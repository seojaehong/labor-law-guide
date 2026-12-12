-- 이전 전후 비교용: 테이블별 정확한 행수(읽기 전용). 8GB DB 기준 수 분 걸린다.
select n.nspname||'.'||c.relname || E'\t' ||
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r','p') and n.nspname in ('public','lm_legacy','nmg_eval','auth','storage','supabase_migrations')
order by 1;
