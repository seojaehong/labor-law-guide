-- 행정해석 검색 타임아웃 — OR 한 덩어리를 UNION 으로 가른다 (2026-12-26)
--
-- 증상. 12/25 23:00 점검에서 `search_admin('해고')` 가 500 / 10,481ms. 재측정 500(10.4초) → 200(9.8초) → 200(0.85초).
--       `/api/cases` 는 이 오류를 빈 배열로 돌려주므로 **화면에는 행정해석 0건처럼 보인다**(코드 확인).
--
-- 원인. `admin_search_where` 가 만드는 WHERE 가
--         a.search_tsv @@ $1 OR a.search_tsv @@ $2 OR a.title ILIKE … OR a.keywords_matched @> …
--       한 덩어리라 '해고'에서 Seq Scan 을 탄다. 테이블 본체는 약 5,700블록인데 135,493블록을 읽는다 —
--       나머지는 전 행(17,683)의 search_tsv 를 TOAST 에서 꺼내는 비용으로 본다. 캐시가 식으면 10초 제한에 걸린다.
--       인덱스는 valid/ready 라 REINDEX 대상이 아니다. 종전 로그의 「흔한 낱말 랭킹 비용」 추정은 맞지 않는다(tsv 매칭 383건뿐).
--
-- 고치는 법. 갈래마다 따로 id 를 뽑아 UNION 한 뒤 `a.id IN (...)` 으로 받는다. 갈래별로 제 인덱스를 탄다.
--            **점수식·정렬·반환 열은 건드리지 않는다.** 바뀌는 것은 `admin_search_where` 하나뿐이고
--            `search_admin_core` 는 그대로다(이 함수를 format() 으로 불러 쓴다).
--
-- 실측 (2026-12-26, 운영 DB, 읽기 전용 EXPLAIN ANALYZE BUFFERS, 캐시 찬 상태)
--   질의            읽은 블록 종전 → 수정안      실행 종전 → 수정안
--   해고            135,493 → 15,526 (8.7배↓)   330.3ms → 171.3ms
--   임금            147,199 → 32,673 (4.5배↓)   387.9ms → 285.6ms
--   근기 68207-390      238 →    157            1.3ms →   1.0ms   ← 번호 갈래도 나빠지지 않는다
--
-- 결과가 같은지 — id 집합 양방향 차집합 **전부 0**
--   해고 955 · 징계 283 · 부당전보 1 · 근기 68207-390 3 · 육아휴직 복귀 46
--   네 갈래를 모두 덮었다: use_num=false/use_sub=false · use_sub=true · use_num=true+use_sub=true
--   (12/25 제안에서 「아직 확인 안 한 것」으로 남겼던 번호·부분일치 갈래를 이번에 함께 확인했다)
--
-- 되돌림: 이 파일 아래 「종전 정의」 주석의 본문으로 CREATE OR REPLACE 하면 된다.

CREATE OR REPLACE FUNCTION public.admin_search_where(use_num boolean, use_sub boolean)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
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

-- 종전 정의 (되돌릴 때 이 본문으로 CREATE OR REPLACE)
--   select 'a.duplicate_of IS NULL AND ('
--       || 'a.search_tsv @@ $1 OR a.search_tsv @@ $2'
--       || ' OR a.title ILIKE ''%'' || $3 || ''%'' OR a.title ILIKE ''%'' || $4 || ''%'''
--       || ' OR a.keywords_matched @> ARRAY[$3]'
--       || case when use_num then ' OR admin_interp_numkey(a.doc_number) LIKE ''%'' || $5 || ''%''' else '' end
--       || case when use_sub then ' OR (admin_interp_fulltext(a.title, a.summary, a.holding_points) ILIKE $6'
--                              || ' AND admin_interp_fulltext(a.title, a.summary, a.holding_points) ILIKE ALL ($7))' else '' end
--       || ')'

-- 🔴 search_cases 에는 같은 고침을 하지 않는다 (2026-12-26 실측)
--    같은 모양의 OR 덩어리가 `search_cases` 에도 있어 함께 고치려다 재 보니 **반대로 느려진다.**
--      해고        640 → 17,025 블록 · 16.8ms → 546.9ms
--      임금        425 → 17,459 블록 ·  5.8ms → 566.6ms
--      2013두7230  26,267 → 3,108 블록 · 441.0ms → 224.8ms   ← 번호 질의만 좋아진다
--      직장내 괴롭힘 26,258 → 3,109 블록 · 482.9ms → 417.1ms
--    `cases` 는 표가 작아 OR 한 번 훑는 쪽이 싸다. 갈래를 가르면 일곱 번 훑는다.
--    (id 집합은 네 질의 모두 양방향 차집합 0 — 결과는 같고 비용만 다르다)
--    12/25 제안에 적은 「search_cases('해고') 6.8초」는 캐시가 식은 때의 값으로 보인다.
--    지금 따뜻한 상태에서 16.8ms 이므로 이 OR 모양 탓이 아니다. 원인은 따로 봐야 한다.
