# k-labor 에이전트 앱 인앱 온보딩 조사 (초안)

작성: 2026-12-12 (뮤즈). 상태: 조사 진행 중 — 호스팅 에이전트 앱 5종 완료, 셀프호스팅(Hermes Agent·OpenClaw)과 브로커 층 조사 결과를 이 문서에 이어 붙인다.

## 목표와 타겟

- 타겟은 채팅 앱이나 IDE가 아니라 **개인 에이전트 앱 인앱**이다: Meta Muse, Claude Duet, OpenAI Dots, Grok Bot, Pickle, 그리고 Hermes·OpenClaw 같은 셀프호스팅 에이전트.
- 목표: 그 앱 안에서 **한글(HWP/HWPX) 편집 + 퇴고 엔진**이 돌고, 필요하면 **브로커**(인증·결제·라우팅을 맡는 중간 층)까지 붙인다.
- #405(에이전트용 문서 작업대, Draft)의 S3 문서 저장 층이 이 그림의 게이트웨이 문서 층에 해당한다.

## 핵심 결론

1. **브로커는 선택이 아니라 사실상 필수다.** Duet·Dots·Grok Bot은 인앱 디지털 과금이 막혀 있어, 호스팅 MCP 게이트웨이(인증·사용량 계량·자체 결제·문서 저장/미리보기)를 한 번 만들면 세 앱에 같은 엔드포인트로 들어간다.
2. **입구는 원격 MCP(HTTPS) + OAuth다.** 현재 로컬 stdio npm 패키지 그대로는 호스팅 에이전트 앱에 못 들어간다.
3. **편집 UI는 MCP Apps `ui://` 하나로 Duet·Dots·Grok을 커버**하는 설계가 맞다. Muse·Pickle은 파일+이미지+링크 폴백.
4. 업로드가 presigned 주소 직접 PUT 방식(#405)이라 **셸·코드 실행이 되는 에이전트**여야 한다. 안 되는 앱은 브로커가 업로드를 대신 받아야 한다.

## 앱별 조사 (2026-12-12 확인)

### Claude Duet — 우선순위 1
- 입구: Claude 커넥터 그대로. 커스텀 커넥터 URL 수동 추가 또는 디렉토리 제출·심사.
- 인앱 UI: MCP Apps 편집 UI 가능성이 높으나 Duet 앱 내 렌더링은 공식 미확인 — 실기기 검증 필요.
- 결제: 인앱 과금 없음. 밖에서 결제한 계정으로 로그인해 쓰는 모델만 가능.
- 제한: 한국 포함 153개국, Pro/Max/Ultra/Team, 무료 없음.

### OpenAI Dots — 우선순위 1
- 입구: ChatGPT 플러그인(MCP 서버+스킬). 커스텀 MCP 수동 추가 또는 심사 후 디렉토리 등재.
- 인앱 UI: MCP Apps `ui://` + 파일 뷰어 — 편집 UI 여건이 가장 좋음. Dots 화면 동일 렌더링은 미확인.
- 결제: 플러그인 내 디지털 콘텐츠·구독 판매와 결제 페이지 링크 금지. 자체 결제·계정(브로커) 필수.

### Grok Bot — 우선순위 2 (빠른 검증용)
- 입구: 커스텀 커넥터로 원격 URL 또는 stdio 명령 직접 추가. OAuth 2.1+PKCE, DCR 지원.
- 인앱 UI: MCP Apps 인라인 카드 지원이 공식 문서에 명시된 유일한 앱. 전체 화면 불가 — 편집 UI를 인라인 카드로 설계.
- 결제: 마켓 과금 없음. 자체 계정·외부 결제 필요.

### Meta Muse — 우선순위 2 (결제 실험용)
- 입구: 채팅에서 부탁하면 커스텀 커넥터 생성, 또는 Connector Platform 제출·심사 후 디렉토리 등재.
- 인앱 UI: 제3자 커넥터의 `ui://` 뷰어 지원 미확인. 파일 첨부+미리보기 이미지+링크 폴백이 안전선.
- 결제: 다섯 중 유일하게 Stripe Link 인앱 결제가 명시됨. 수수료·수익 배분 미공개.

### Pickle — 보류
- 개발자 입구(커넥터/MCP) 확인 안 됨. 사업 제휴만 가능.
- 이미 .hwp 생성+미리보기 PDF 내장 — 차별점은 퇴고 품질·노무 서식 정확도.

## 미리보기·편집 설계 (3단)

1. MCP Apps 되는 앱(Duet·Dots·Grok): 대화 안 `ui://` 뷰어/편집기. Grok은 인라인 전용이라 카드 안에 쪽 넘김 설계.
2. 안 되는 앱(Muse 등): 쪽 그림 + 편집기 링크(`yellowenvelope.kr/hwp-editor#open=…`, #405 구현) + 다운로드 링크.
3. 공통: 텍스트 요약 항상 반환. 노무 문서는 개인정보가 많아 presigned 만료를 짧게(현재 다운로드 10분, 편집기 15분) 유지.

## #405 S3·OIDC 값 초안 (미적용, 승인 후 적용)

- 폴더: `files/` 하나. 키 `files/<사용자 해시>/<uuid>.<형식>`.
- 신뢰 정책: `sub = owner:seojaehongs-projects:project:labor-law-guide:environment:production`, `aud = https://vercel.com/seojaehongs-projects`. 코드가 직접 OIDC 교환하므로 aud는 이 값으로 통일.
- 역할 권한: `files/*` Put/Get/Delete + 정리 크론용 `ListBucket`(`files/*` prefix 조건).
- CORS: 출처 `https://yellowenvelope.kr` 하나, GET·HEAD만, 노출 헤더 `Content-Length`. PUT은 에이전트 직접 호출이라 CORS 불필요. www 리다이렉트 실동작 확인 필요.
- 버킷 정책: 권한 부여용 불필요, TLS 아닌 접근 거부만.
- 주의: 실제 버킷 이름과 템플릿 제안 이름이 다름 — `DOC_FILES_BUCKET`에는 실제 이름 사용. AWS 변경은 사용자 확인 후에만.

## 남은 조사·검증

- [ ] Hermes Agent·OpenClaw 온보딩(MCP·스킬 배포, 메신저/웹 UI 미리보기)
- [ ] 브로커 층 실재 여부(MCP 게이트웨이·결제 브로커), 수수료·인증 구조, 한국 사업자 사용 가능 여부
- [ ] Duet·Dots 앱 내 플러그인 UI 렌더링 실기기 검증
- [ ] Muse 제3자 `ui://` 지원 여부
- [ ] 각 디렉토리 심사 기간·수수료
