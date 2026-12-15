# Supabase 서울 리전 이전 런북 (초안, 미실행)

작성 2026-12-12. 이 문서와 `scripts/supabase-seoul-migration/` 은 계획이다. 아무것도 실행하지 않았다.
새 프로젝트 생성, 덤프, 복원, 환경변수 변경, 배포는 각각 따로 승인받고 진행한다.

## 1. 현재 상태 (2026-12-12 읽기 전용 조사)

| 항목 | 값 |
|---|---|
| 프로젝트 | yellow-envelope-law (`mewqgevgdgghhatqtuos`), ap-southeast-1 싱가포르, Postgres 17.6, 조직 Pro 플랜 |
| DB 크기 | 약 8.06GB. public 7.97GB(테이블 135, 뷰 3), lm_legacy 66MB(16), nmg_eval 0.7MB(32) |
| 크기 구성 | 힙 약 0.8GB + TOAST(본문·벡터) 약 3.9GB + 인덱스 3.3GB |
| 큰 테이블 | nlrc_decisions 2.9GB, safety_reference_embeddings_ext 702MB, admin_interpretations 624MB, safety_reference_items 592MB, decision_source_documents 549MB, faq 527MB |
| 벡터 인덱스 | ivfflat 6개(nlrc 822MB 등), hnsw 4개(faq 202MB 등) |
| 확장 | vector, pg_trgm, postgres_fdw(서버 0개, 잔여물), uuid-ossp, pgcrypto, pg_stat_statements, vault(비밀 0개) |
| RLS·함수·트리거 | 앱 테이블 전부 RLS 켜짐, 정책 83개(storage.objects 1개 포함), 함수 82개, 트리거 39개, auth 트리거 0 |
| 마이그레이션 이력 | 128건(2026-03-21 ~ 2026-11-13) |
| Storage | 버킷 4개, 객체 11개, 약 7.8MB (blog-covers 공개, documents 공개, ra-files 비공개, safeclaw-improvement-photos 비공개·비어 있음) |
| Auth | 사용자 3명(이메일 3, 카카오 1, 구글 1 연동), 비밀번호 보유 1명, MFA 0, 최근 30일 로그인 1명 |
| Edge Functions / 브랜치 / 크론 / 웹훅 | 없음 (pg_cron·pg_net 확장 미설치, realtime 발행 테이블 0) |
| 사용자 정의 역할 | `cli_login_postgres` 하나(CLI 로그인용, 옮기지 않음) |

## 2. 이 DB를 쓰는 곳

같은 DB를 **labor-law-guide 와 safeguard-contest-mvp 가 함께 쓴다.** safeguard 의 safeclaw_*, safety_reference_*, kras_*, sif_*, ra_* 테이블이 이 DB에 있다.

| 쓰는 곳 | 근거 | 연결 방식 |
|---|---|---|
| labor-law-guide (Vercel) | 코드의 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY` | REST(PostgREST)·JS SDK |
| labor-law-guide GitHub Actions `daily-news.yml` | 시크릿 `SUPABASE_SERVICE_KEY`, URL은 코드 고정(이 PR에서 `SUPABASE_URL` 시크릿으로 바꿀 수 있게 함) | Python SDK |
| labor-law-guide `supabase/*.py` 배치 스크립트 | URL 코드 고정(deepdive, summaries, backfill 등) | 수동 실행 |
| safeguard-contest-mvp (Vercel, safeclaw.kr) | 위와 같은 이름 + `SUPABASE_DB_URL`, `DATABASE_URL`, 로그인(Auth) 사용, ra-files 버킷 | REST·SDK·Auth |
| safeguard `scripts/kras/*.py` | URL 코드 고정 | 수동 실행 |
| **레포 밖 쓰기 주체(확인 필요)** | 최근 쓰기가 있는데 두 레포에 코드가 없음: `mem_items`·`mem_revisions`·`mem_tags`(12/12), `traffic_daily`(매일 00:00), `hr_sources`·`ai_sources`(12/10~11), `sif_api_snapshots`(12/06) | PC 에이전트·다른 Vercel 프로젝트 추정 |
| 다른 Vercel 프로젝트(추정) | 스키마·테이블 이름으로 추정: nmg-eval(nmg_eval 스키마), nhrck-search(nhrck_decisions), labor-decisions-search(nlrc_decisions) | 환경변수 목록 조회 권한이 없어 미확인 |

Vercel 커넥터 토큰에 환경변수 목록 권한이 없어(403) 37개 프로젝트의 연결 여부를 직접 확인하지 못했다. 전환 전 대시보드에서 프로젝트마다 `SUPABASE`·`DATABASE` 이름의 변수를 확인해 목록을 채운다.

최근 쓰기(2026-12-12 기준): tool_usage_events(실시간), mem_*, traffic_daily, subscribers, blog_articles, hr_sources, news·news_briefings, ai_sources, safety_reference_items(12/09), lawgo_*(12/08), api_logs·chat_logs(12/02), ra_*·organizations·sites(12/01).

## 3. 방식

Supabase는 리전을 제자리에서 바꿀 수 없다. 대시보드의 "새 프로젝트로 복원"은 원본과 같은 리전에만 만들어지므로 쓸 수 없다.
그래서 **서울(ap-northeast-2)에 새 프로젝트를 만들고 논리 덤프로 옮긴다.**

- 앱 스키마(public, lm_legacy, nmg_eval): `pg_dump -Fc` → `pg_restore -j 4`. 데이터를 다 넣은 뒤 인덱스를 만들므로 ivfflat 품질 문제(빈 테이블에서 만든 ivfflat 은 검색이 망가짐)가 없다.
- Supabase 관리 스키마(auth, storage, supabase_migrations): `supabase db dump --data-only` 로 데이터만 옮긴다. auth.users 의 비밀번호 해시가 그대로 옮겨지므로 비밀번호는 유지된다.
- Storage 파일: 메타데이터는 DB와 함께 오고, 실제 파일 11개는 `03_storage_copy.mjs` 로 다시 올린다.

### 옮겨지지 않아 새 프로젝트에서 다시 설정할 것

- API 키(anon/service_role 또는 publishable/secret)와 JWT 비밀값이 바뀐다. **모든 서비스의 키 환경변수를 바꿔야 한다.** 기존 로그인 세션은 끊기고 다시 로그인해야 한다(사용자 3명).
- Auth 설정: 사이트 URL, 리디렉션 URL, 이메일 템플릿·SMTP, 카카오·구글 OAuth 클라이언트 ID/비밀값. 카카오·구글 개발자 콘솔의 리디렉션 URI를 `https://<새ref>.supabase.co/auth/v1/callback` 으로 추가해야 한다.
- Data API 설정(노출 스키마, 최대 행수), 네트워크 제한, SSL 강제, 풀러 설정.
- DB 비밀번호(새로 정함), 직결 문자열을 쓰는 곳(`SUPABASE_DB_URL`, `DATABASE_URL`).
- Edge Functions·크론·웹훅은 현재 없어서 할 일 없음.

## 4. 비용 (추정, 승인 전 대시보드에서 확인)

Supabase MCP 에 비용 조회가 없어 공개 요금 기준으로 적었다.

- 새 프로젝트 컴퓨트: 원본과 같은 크기로 시작하는 것이 안전하다. Micro 약 $10/월, Small 약 $15/월, Medium 약 $60/월(시간당 과금). Pro 플랜 컴퓨트 크레딧 $10은 조직당 한 번이라 두 프로젝트가 같이 돌면 그만큼 추가된다.
- 디스크: 프로젝트당 8GB 포함, 초과분 GB당 약 $0.125/월. 8GB DB라 원본·새 프로젝트 모두 초과분이 조금 생긴다.
- 겹치는 기간(리허설 ~ 옛 프로젝트 정리)만큼 두 프로젝트 요금이 나온다. 1~2주면 대략 $10~40 수준(컴퓨트 크기에 따라).
- 전송량: 덤프 수 GB 1회, 무시할 수준.

## 5. 중단 시간과 순서

두 단계로 나눠 쓰기 중단을 짧게 한다.

### 0단계 준비 (중단 없음)
1. Vercel 대시보드에서 위 2절 목록을 확정하고, 레포 밖 쓰기 주체(mem_*, traffic_daily 등)를 찾는다.
2. 사용자 승인 후 서울 새 프로젝트 생성(같은 조직, 원본과 같은 컴퓨트 크기).
3. Auth 설정·OAuth 리디렉션 URI 를 새 프로젝트에 맞춰 둔다.
4. 덤프 실행 위치: 서울 또는 싱가포르의 클라우드 VM 권장(pg_dump 17, Supabase CLI). 사용자 PC도 가능하지만 수 GB 업·다운로드가 생긴다.

### 1단계 리허설 (중단 없음)
1. `01_dump.sh` → `02_restore.sh` → `03_storage_copy.mjs` 를 새 프로젝트에 실행하고 걸린 시간을 잰다.
   예상: 덤프 10~20분, 복원·인덱스 생성 30~90분(벡터 인덱스 1.5GB가 가장 오래 걸림).
2. `05_verify.sql` 을 양쪽에서 돌려 비교하고, Vercel 프리뷰 배포에 새 프로젝트 키를 넣어 검색·로그인·safeclaw 화면을 점검한다.
3. 문제가 있으면 새 프로젝트를 지우고 다시 만든다(원본은 그대로).

### 2단계 전환 (쓰기 중단 약 30분~2시간, 리허설 측정값으로 확정)
1. 공지 후 한가한 시간(새벽)에 시작.
2. 쓰기 중단: GitHub Actions `daily-news` 일시 중지, 배치 스크립트·PC 에이전트 중지, safeguard 관리자 작업 중지. 사이트 읽기는 계속 싱가포르에서 된다. 이 시간에 들어오는 구독·문의·사용 로그는 새 DB에 없으므로, 필요하면 해당 API를 잠깐 점검 모드로 둔다.
3. 리허설 프로젝트를 비우고(또는 새로 만들고) `01_dump.sh` → `02_restore.sh` → `03_storage_copy.mjs` 를 다시 실행, `04_counts.sql` 행수 일치 확인.
4. 코드 허용 목록에 새 호스트 추가(`src/lib/supabase-project.ts` 한 줄) 배포 준비.
5. 환경변수 전환: Vercel labor-law-guide·safeguard-contest-mvp·2절에서 찾은 프로젝트의 URL·키·DB 문자열, GitHub 시크릿 `SUPABASE_URL`·`SUPABASE_SERVICE_KEY`, 레포 밖 주체 설정. 재배포.
6. 검증 체크리스트(7절) 통과 후 쓰기 재개. 옛 프로젝트는 **일시정지하지 말고 읽기 전용으로 1~2주 보관**한다.

## 6. 되돌리기

- 전환 후 문제가 생기면 환경변수를 싱가포르 값으로 되돌리고 재배포한다(옛 프로젝트는 그대로 살아 있음).
- 전환 뒤 새 DB에만 들어간 쓰기(구독·문의·로그 등)는 되돌릴 때 사라지므로, 되돌리기 전에 해당 테이블을 새 DB에서 내보내 옛 DB에 다시 넣는다. 전환 후 24시간 안에 결정하면 양이 적다.
- 옛 프로젝트 삭제는 최소 2주 뒤, 백업 다운로드를 받아 둔 다음 따로 승인받는다.

## 7. 검증 체크리스트

- [ ] `04_counts.sql` 결과가 양쪽 일치(모든 테이블 행수)
- [ ] `05_verify.sql`: 테이블 수, RLS 없는 테이블 0, 정책 83, 함수·트리거 수, 벡터 인덱스 10, 무효 인덱스 0, auth 사용자 3, storage 객체 11, 마이그레이션 128이 원본과 같음
- [ ] 검색 RPC(`search_similar_cases`, `search_faq_hybrid` 등) 결과가 양쪽 같음(같은 질의 5개로 상위 10건 비교)
- [ ] anon 키로 비공개 테이블이 읽히지 않음(RLS), 공개 버킷 blog-covers 이미지 열림, ra-files 는 로그인 없이 안 열림
- [ ] 이메일·카카오·구글 로그인 각각 성공(safeguard 관리자)
- [ ] labor-law-guide: 사례 검색, FAQ, 뉴스, 구독 신청, 관측 로그(api_logs) 적재
- [ ] safeguard: 위험성평가(ra_*) 저장·조회, safeclaw 지식 검색, 파일 업로드
- [ ] GitHub Actions daily-news 수동 실행 1회 성공
- [ ] Supabase 보안·성능 어드바이저 경고가 원본보다 늘지 않음
- [ ] Vercel 함수 리전(icn1)과 DB(서울) 사이 응답 시간 확인

## 8. 이 PR의 코드 변경

- `src/lib/supabase-project.ts`: 관측 로그 허용 호스트를 한 곳에 모음. 지금은 기존 호스트만 있어 동작은 같다. 전환 때 새 호스트를 한 줄 더한다. 이걸 빠뜨리면 전환 뒤 api_logs·work_rule_observations 기록이 조용히 멈춘다.
- `supabase/daily_news_update.py`, `.github/workflows/daily-news.yml`: URL을 `SUPABASE_URL` 시크릿으로 바꿀 수 있게 함. 시크릿이 없으면 기존 싱가포르 URL.
- 남은 코드 고정 URL(전환 때 함께 바꿀 것): labor-law-guide `supabase/generate_deepdive*.py`, `generate_summaries.py`, `backfill_keywords.py`, `enrich_news.py`, `upload_focused_data.py`, `scripts/build_r2_faq_eval.py`, `scripts/bc-self-scrape-dryrun.mjs`; safeguard `scripts/kras/*.py`, `scripts/final_release_scale_audit.mjs`.

## 9. 정할 것

1. 새 프로젝트 컴퓨트 크기(원본과 같게 권장. 원본 크기는 대시보드에서 확인).
2. 전환 시점과 쓰기 중단 허용 시간.
3. 레포 밖 쓰기 주체(mem_*, traffic_daily, hr_sources, ai_sources, sif_api_snapshots)가 무엇인지.
4. 덤프 실행 위치(클라우드 VM 또는 PC).
5. 옛 프로젝트 보관 기간.
