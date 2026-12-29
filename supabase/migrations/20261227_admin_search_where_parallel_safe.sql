-- #539 뒷정리 — admin_search_where 에 PARALLEL SAFE 를 되돌린다 (2026-12-27)
--
-- #539 에서 OR 를 UNION 으로 가르면서 함수를 CREATE OR REPLACE 했는데, 제가 쓴 파일에
-- **PARALLEL SAFE 가 빠져 있었습니다.** 그래서 적용 뒤 proparallel 이 's'(safe) → 'u'(unsafe) 로 바뀌었습니다.
-- 듀엣이 적용하면서 찾아 알려 주었습니다(12/27 23:34 적용, 머지 522e0d93).
--
-- 지금 당장 느려지지는 않습니다 — 이 함수는 `search_admin_core` 안에서 **SQL 문자열을 만들 때** 한 번
-- 불릴 뿐, 실제로 표를 훑는 SELECT 안에는 들어가지 않습니다. 그래서 #539 의 실측(해고 341ms → 215ms)도
-- 그대로 유효합니다. 다만 **내가 바꿀 뜻이 없던 성질이 조용히 바뀐 것**이라 되돌립니다.
-- 같은 묶음의 이웃 함수들(admin_interp_numkey·admin_interp_fulltext·admin_search_patterns)은 전부 's' 입니다.
--
-- 본문은 #539 가 넣은 것과 한 글자도 다르지 않습니다. 바뀌는 것은 PARALLEL SAFE 한 마디뿐입니다.

CREATE OR REPLACE FUNCTION public.admin_search_where(use_num boolean, use_sub boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  select 'a.duplicate_of IS NULL AND a.id IN ('
      || 'SELECT b.id FROM admin_interpretations b WHERE b.search_tsv @@ $1 OR b.search_tsv @@ $2'
      || ' UNION SELECT c.id FROM admin_interpretations c'
      || '  WHERE c.title ILIKE ''%'' || $3 || ''%'' OR c.title ILIKE ''%'' || $4 || ''%'''
      || '     OR c.keywords_matched @> ARRAY[$3]'
      || case when use_num then
           ' UNION SELECT d.id FROM admin_interpretations d'
        || '  WHERE admin_interp_numkey(d.doc_number) LIKE ''%'' || $5 || ''%'''
         else '' end
      || case when use_sub then
           ' UNION SELECT e.id FROM admin_interpretations e'
        || '  WHERE admin_interp_fulltext(e.title, e.summary, e.holding_points) ILIKE $6'
        || '    AND admin_interp_fulltext(e.title, e.summary, e.holding_points) ILIKE ALL ($7)'
         else '' end
      || ')'
$function$;
