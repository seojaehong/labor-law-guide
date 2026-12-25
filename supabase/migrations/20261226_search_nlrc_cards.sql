-- 검색 S2 — 카드용 열까지 돌려주고, AND 가 0건이면 OR 로 한 번 더 보는 search_nlrc_cards (2026-12-26)
--
-- 왜 만드나. /api/search 의 판정례 경로(src/lib/search/search-modes.ts runBaselineSearch)가
-- RPC 를 안 쓰고 nlrc_decisions 테이블을 직접 쳤다. `.order('decision_date', desc).limit(80)` 이라
-- **날짜로 자른 80건 창** 안에서만 점수를 매겼다. 그래서 ts_rank 가 한 번도 안 돌았다.
-- 12-25 프로덕션 실측 — q=해고 는 노출 20건이 전부 2026-01~02, 같은 질의를 RPC 로 치면 1988~2025.
-- 고용승계·괴롭힘·수습 본채용 거부도 같았다(화면 2025~2026 / RPC 1999~2025).
--
-- 왜 기존 search_nlrc 를 안 고치나. 반환 타입을 바꾸려면 DROP 이 필요하고,
-- 그 함수는 /decisions runSearch 와 /api/cases 가 쓰고 있다. 더하기만 하는 쪽이 되돌리기 쉽다.
-- 통합(옛 함수 정리)은 화면이 새 함수로 넘어간 걸 확인한 뒤 따로 한다.
--
-- 본문은 20261119c_search_number_direct.sql 의 search_nlrc 와 같다. 바꾼 것은 둘뿐 —
--   ① 반환 열 7칸 추가: legal_focus · disposition_type · fact_markers · confidence_level ·
--      tier · tier_subcategory + issue_type_primary(지금은 표시행마다 따로 한 번 더 조회한다)
--   ② AND 후보가 0건이면 같은 어휘를 OR 로 묶어 한 번 더 본다
--      plainto_tsquery 는 공백을 AND 로 묶어 **질의가 길수록 0건**이 된다. 12-25 대조 실측 —
--        업무능력 부족 저성과 해고   AND 0건 → OR 40건   (지금 화면에서 0건)
--        혼잣말 욕설               AND 4건 → OR 40건
--      OR 는 AND 가 빈손일 때만 돈다. 결과가 하나라도 있으면 지금 거동 그대로다.
--
-- 🔴 성능. 이 함수 계열은 타임아웃 사고를 세 번 냈다(8/27 1.2초 → 9/4 3.8초 → 9/5 '해고' 9.1초).
-- 후보 LIMIT 200·unordered·enable_seqscan off·NOT EXISTS 는 그 사고들의 대책이다. 건드리지 않았다.
-- 적용 전 실측(21건 요청, 2026-12-26 07:0x KST) —
--   AND 경로: 해고 66ms · 직장내괴롭힘 2.1ms · 경영상 해고 긴박한 경영상 필요 73.2ms · 2023부해1104 3.1ms
--   OR  경로: 업무능력 부족 저성과 해고 1,723ms · 직장내 괴롭힘 (신고) 후 불이익 1,087ms · 수습 본채용 거부 529ms
--   OR 가 느린 것은 후보 200건에 similarity(trgm)를 더 돌기 때문이다. 5초 기준 아래지만 AND 보다 한 자릿수 느리다.
--   ⚠ 남은 병 — tsv_candidates 가 정렬 없이 200건을 자른다. 관련도 상위 200건이라는 보장이 없다.
--      관련도 기준으로 자르는 것은 EXPLAIN·실측을 보면서 따로 한다. 여기서 같이 바꾸지 않는다.
--
-- 되돌림: DROP FUNCTION public.search_nlrc_cards(text, integer, integer);
--         쓰는 코드가 배포되기 전까지는 만들어 두어도 아무 영향이 없다.

CREATE OR REPLACE FUNCTION public.search_nlrc_cards(query text, result_limit integer DEFAULT 20, page_offset integer DEFAULT 0)
 RETURNS TABLE(id text, case_number text, title text, department text, decision_date date, case_type text, decision_result text, reason_category text[], key_issue text, holding_summary text, holding_points text, summary_short text, url text, original_url text, relevance real, legal_focus text[], disposition_type text[], fact_markers text[], confidence_level text, tier text, tier_subcategory text, issue_type_primary text)
 LANGUAGE plpgsql
 STABLE
 SET enable_seqscan TO 'off'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  -- case_number 는 72%가 '2018부해OOO' 처럼 마스킹 — 정본은 case_number_real/_qualified(260902 복구).
  tsquery_val tsquery := plainto_tsquery('simple', query);
  qnums TEXT[] := case_numbers_in(query);
  hit_count INT;
BEGIN
  -- AND 로 한 건도 안 잡히면 같은 어휘를 OR 로 묶는다. tsvector 를 거쳐 만들기 때문에
  -- 괄호·따옴표 같은 구문 문자는 이미 떨어져 나간다(to_tsquery 에 날것을 넣지 않는다).
  SELECT count(*) INTO hit_count
  FROM (SELECT 1 FROM nlrc_decisions n WHERE n.search_tsv @@ tsquery_val LIMIT 1) t;
  IF hit_count = 0 AND cardinality(qnums) = 0 THEN
    tsquery_val := to_tsquery('simple', array_to_string(tsvector_to_array(to_tsvector('simple', query)), ' | '));
  END IF;

  RETURN QUERY
  WITH num_candidates AS (
    -- 「cardinality(qnums) > 0 AND」를 앞에 붙이면 범용 계획에서 색인을 못 타 9초대(261119 실측). 빈 배열이면 = ANY 가 0건이다.
    SELECT n.id AS cid FROM nlrc_decisions n
    WHERE n.case_number_real = ANY (qnums)
  ),
  tsv_candidates AS (
    SELECT n.id AS cid FROM nlrc_decisions n
    WHERE n.search_tsv @@ tsquery_val
    LIMIT 200
  ),
  exact_candidates AS (
    -- NOT EXISTS 를 빼면 계획이 전체 랭킹으로 뒤집힌다(261119 회귀). 지우지 말 것.
    SELECT n.id AS cid FROM nlrc_decisions n
    WHERE query ~ '[0-9]'
      AND length(query) >= 3
      AND coalesce(n.case_number_qualified, n.case_number_real, n.case_number) ILIKE '%' || query || '%'
      AND NOT EXISTS (SELECT 1 FROM tsv_candidates t WHERE t.cid = n.id)
    LIMIT 20
  ),
  all_candidates AS (
    SELECT DISTINCT cid FROM (
      SELECT cid FROM num_candidates UNION ALL SELECT cid FROM tsv_candidates UNION ALL SELECT cid FROM exact_candidates
    ) u
  )
  SELECT
    n.id,
    coalesce(n.case_number_qualified, n.case_number_real, n.case_number) AS case_number,
    n.title, n.department, n.decision_date,
    n.case_type, n.decision_result, n.reason_category,
    n.key_issue, n.holding_summary, n.holding_points, n.summary_short, n.url, n.original_url,
    (
      CASE WHEN n.case_number_real = ANY (qnums)
           THEN 10 + CASE WHEN n.department LIKE '%노동위원회'
                           AND (position(left(n.department, 2) in query) > 0
                                OR (n.department = '중앙노동위원회' AND query LIKE '%중노위%'))
                          THEN 1 ELSE 0 END
           ELSE 0 END
      + ts_rank(COALESCE(n.search_tsv, ''::tsvector), tsquery_val) * 0.7
      + GREATEST(similarity(n.title, query), similarity(COALESCE(n.holding_summary, ''), query)) * 0.3
    )::REAL AS relevance,
    n.legal_focus, n.disposition_type, n.fact_markers,
    n.confidence_level, n.tier, n.tier_subcategory, n.issue_type_primary
  FROM nlrc_decisions n
  INNER JOIN all_candidates c ON c.cid = n.id
  ORDER BY relevance DESC, n.decision_date DESC NULLS LAST, n.id
  LIMIT result_limit OFFSET page_offset;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.search_nlrc_cards(text, integer, integer) TO anon, authenticated, service_role;
