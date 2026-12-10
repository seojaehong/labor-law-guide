# 한글 편집기 원본 대비 금액 변경 카드

2026-12-10 · `toego/next-gate` · 로컬 `/hwp-editor`

파일을 연 직후에 본문과 표 셀의 글을 문서별 메모리에 보관한다. 패널을 접고 편집해도 같은 원본과 비교하며, 저장하거나 문서 종류를 바꿔도 기준은 유지된다. 다른 파일을 열면 기준을 교체한다. 새 문서와 변경 0건에서는 카드를 숨긴다.

기존 350ms 검사 주기에 원본과 현재 본문을 로컬 Worker에 전달한다. Worker를 쓸 수 없으면 같은 검사를 브라우저의 메인 스레드에서 수행한다. 양쪽 본문에 개인정보 멈춤을 적용하고, 어느 한쪽이라도 기존 40만 자 제한을 넘으면 ‘문서가 길어 비교를 건너뜀’을 표시한다. 비교를 위해 파일 본문을 브라우저 저장소에 쓰거나 서버로 전송하는 코드는 없다.

## 변경 파일

| 파일 | 변경 |
|---|---|
| `src/lib/toego/entry.mjs`, `src/lib/toego/engine.bundle.d.mts` | 기존 보존 대조 엔진에서 숫자 항목만 꺼낸다. 값·줄·발췌·후보와 전체 건수를 전달한다. |
| `scripts/build-toego-browser.mjs` | 보존 대조 모듈이 간접 참조하는 `node:os`를 기존 브라우저 스텁에 연결했다. |
| `src/lib/toego/editor-runner.ts` | 기존 검사 요청에 선택적 원본을 추가했다. `editor-worker.ts`가 이미 호출하던 공통 함수를 사용한다. |
| `src/app/hwp-editor/HwpEditorClient.tsx`, `scripts/hwp-editor/studio-review.ts` | 파일 열기에서 원본 캡처를 요청한다. 문서 교체 시 이전 원본과 선택 권한을 해제한다. |
| `src/lib/toego/editor-review.ts` | 브리지 버전을 3으로 올리고 현재 줄·발췌를 기존 본문 선택 범위에 대응시켰다. |
| `src/app/hwp-editor/ReviewPanel.tsx`, `src/app/hwp-editor/hwp-editor.css`, `src/app/tools/toego/AdvisoryCards.tsx`, `src/app/tools/toego/copy.ts` | 변경 카드와 한국어 문구를 추가했다. 현재 위치가 있는 항목은 버튼으로, 사라진 항목과 미확정 후보는 발췌로 표시한다. |
| `tests/unit/hwp-editor-worker.test.ts`, `tests/unit/hwp-review-bridge.test.ts` | 실제 번들 Worker·동기 실행 비교, 양방향 후보, 개인정보, 장문, 빈 본문, 첫 검사 전 편집과 선택 무효화를 검증한다. |
| `.claude/skills/verify-llg/features/hwp-editor-toego.md`, `.claude/skills/verify-llg/scripts/hwp-editor-review.mts` | 파일 열기 → 금액 수정 → 카드 선택 및 새 문서 숨김을 PC·모바일 여정에 추가했다. |

## 시험 결과

| 검사 | 결과 |
|---|---|
| 브라우저 엔진·Worker 빌드 | 성공. 브라우저 번들 297,489바이트, Worker 298,859바이트. [빌드 로그](t1card_browser.log) |
| 편집기 빌드 | 로컬에 있던 고정 버전 rhwp 소스로 성공. [편집기 빌드 로그](t1card_studio.log) |
| 단위 시험 | 요청한 `hwp-editor-worker`·`toego-long-siblings`를 포함한 6개 파일, 62개 시험 통과. [시험 로그](t1card_unit.log) |
| ESLint | 편집기·퇴고 라이브러리와 공유 카드·문구 검사 통과. [검사 로그](t1card_lint.log) |
| TypeScript | 변경 범위 11개 진입점과 그 의존성의 `tsc --noEmit` 통과. 전체 프로젝트 검사에서는 기존 오류 4건이 재현됐다. `tests/acceptance/toego-next/public-mcp.ts` 44·45행과 `tests/unit/prose-rewrite.test.ts` 651·717행이다. [범위 검사](t1card_tsc_scoped.log) · [전체 검사](t1card_tsc.log) · [작업 전 기록](newdoc_tsc.log) |
| PC·모바일 추가 확인 | 1280px·390px 모두 패널을 접은 상태에서 파일 열기와 첫 편집, 변경값 선택, 미확정 후보 둘, 새 문서 숨김 확인. [화면 확인 로그](t1card_screen.log) |
| verify-llg 전체 편집기 여정 | PC 45/45, 모바일 64/64 단계 통과. 두 화면 모두 콘솔 오류·금지어·가로 넘침이 없었고 원문·파일명 표지가 담긴 요청도 0건이었다. [실행 로그](t1card_journey.log) · [단계별 결과](t1card_journey/report.json) · [로컬 서버 로그](t1card_dev.log) |

## 화면 확인 순서

1. `/hwp-editor`에서 ‘교통비 500원’이 적힌 HWPX를 연다. 첫 검사에서는 변경 카드가 보이지 않는다.
2. ‘500원’을 ‘700원’으로 고친다. ‘원본 대비 금액 변경 1건’ 아래에 ‘바뀜 · 500원 → 700원’과 원본·현재 줄 발췌가 보인다. 항목을 누르면 편집기에서 ‘700원’이 선택된다. [PC 화면](t1card_journey/amount-change-1280.png) · [모바일 화면](t1card_journey/amount-change-390.png)
3. ‘식대 지급액 1,000원, 간식비 지급액 1000원’이 적힌 파일을 열고 ‘간식비 지급액 1,000원’만 남긴다. 사라짐 1건에 ‘어느 쪽인지 확정할 수 없습니다’와 원본 후보 둘이 표시된다. [후보 화면](t1card_candidates_390.png)
4. ‘새 문서로 시작’을 누르고 ‘문장이다 . 700원’을 입력한다. 마침표 검사가 끝난 뒤에도 금액 비교 카드는 보이지 않는다.

## 요청 예문에서 확인한 엔진 동작

‘식대 1,000원·교통비 500원’을 ‘교통비 700원’으로 고치면 엔진은 사라짐 1건·바뀜 1건을 반환한다. 이때 ‘1,000원 → 700원’과 ‘500원 사라짐’으로 짝지으며 `ambiguous` 표시를 주지 않는다. 카드는 이 짝을 그대로 표시한다. ‘교통비 500원’만 ‘교통비 700원’으로 고치면 ‘500원 → 700원’으로 표시된다. 엔진과 인수시험 파일은 수정하지 않았다.
