# 한글 편집기 새 문서로 시작

`toego/next-gate`의 `/hwp-editor`에서 파일 없이 글을 붙여 넣어 퇴고할 수 있다. 빈 화면과 상단 도구줄에 ‘새 문서로 시작’을 추가했다. 저장하지 않은 수정이 있으면 문서를 바꾸기 전에 확인한다. 새 문서의 저장 이름은 `새 문서.hwpx`이며, 같은 이름의 파일을 사용자가 직접 열면 기존 파일의 ‘_수정’ 저장 규칙을 따른다.

## 변경 파일

| 경로 | 변경 내용 |
| --- | --- |
| `src/app/hwp-editor/HwpEditorClient.tsx` | 두 진입 버튼, 파일 열기와 공통인 교체 확인·편집기 로딩·검토 패널 연결·사용량 기록, 새 문서 HWPX 저장 |
| `src/app/hwp-editor/hwp-editor.css` | 빈 화면에서 버튼과 붙여넣기 안내를 가운데 배치 |
| `src/app/hwp-editor/ReviewPanel.tsx`, `src/app/tools/toego/copy.ts` | 빈 본문에 입력 안내를 표시하고 첫 실제 점검부터 사용량 기록 |
| `scripts/hwp-editor/blank-document.mjs`, `scripts/build-hwp-editor.mjs` | 고정 버전 rhwp의 내장 빈 문서를 HWPX로 내보낸다. 빌드와 캐시 복원 모두 `public/hwp-editor/blank.hwpx`를 생성한다. 오프라인 빌드에는 `HWP_EDITOR_SOURCE_DIR`로 고정 커밋의 기존 소스를 지정할 수 있다. |
| `tests/unit/hwp-editor-worker.test.ts` | 생성한 HWPX를 열어 빈 본문, 글 입력 후 마침표 교정, 저장 후 재열기 검증 |
| `.claude/skills/verify-llg/features/hwp-editor-toego.md`, `.claude/skills/verify-llg/scripts/hwp-editor-review.mts`, `.claude/skills/verify-llg/scripts/verify.mts` | 새 문서 붙여넣기·교체 취소·다운로드 여정 및 기존 사용량 키의 기대 횟수 갱신 |

## 검증 결과

| 확인 | 결과 | 근거 |
| --- | --- | --- |
| 편집기 빌드 | rhwp v0.8.7 고정 커밋의 로컬 소스로 강제 빌드 성공. 이어서 `node scripts/build-hwp-editor.mjs`의 캐시 경로도 성공 | [빌드·저장본 로그](newdoc_build.log) |
| 실제 빈 문서 자산 | 7,330바이트, 1쪽, 1문단, 글자 0개. 자산을 열어 ‘문장이다 .’를 입력하고 HWPX로 내보낸 뒤 다시 열어 같은 본문 확인 | [생성된 HWPX](../public/hwp-editor/blank.hwpx) |
| 관련 단위 시험 | 6개 파일, 63개 통과 | [시험 로그](newdoc_unit.log) |
| 편집기 ESLint | 종료 코드 0 | [ESLint 로그](newdoc_lint.log) |
| 변경 범위 TypeScript | 편집기, 문구, 추가 단위 시험 및 검증 스크립트 진입점 6개의 타입 오류 0건. Node가 직접 실행하는 스킬의 확장자 포함 import를 허용한 noEmit 검사 | [변경 범위 검사 로그](newdoc_tsc_scoped.log) |
| 프로젝트 TypeScript | 작업 범위 밖 오류 4건으로 종료 코드 2. `tests/acceptance/toego-next/public-mcp.ts` 44·45행의 전역 선언 충돌과 `tests/unit/prose-rewrite.test.ts` 651·717행의 타입 변환 오류 | [전체 검사 로그](newdoc_tsc.log) |

`createEmpty()`만으로 만든 파일은 열리지만 입력 후 다시 저장할 때 기본 글자 서식을 찾지 못했다. 스튜디오와 같은 `createBlankDocument()`로 서식을 갖춘 빈 문서를 생성한 뒤 저장·재열기 시험을 통과했다.

## Claude 로컬 화면 확인 순서

1. 로컬 dev 서버에서 `/hwp-editor`를 연다. 도구줄의 ‘파일 열기’ 옆과 빈 편집 영역에 각각 ‘새 문서로 시작’이 보이는지 확인한다.
2. 빈 영역의 버튼으로 시작한다. 파일 선택 창 없이 ‘새 문서.hwpx · 1쪽’이 열리고 오른쪽 퇴고 패널에 글을 쓰거나 붙여 넣으라는 안내가 표시되는지 본다.
3. 본문을 눌러 **문장이다 .** 를 붙여 넣는다. 마침표 앞 공백 교정 카드가 나타나는지 본다. 카드에서 ‘바꾸기’를 누르고 결과가 갱신되는지 확인한다.
4. 상단 ‘새 문서로 시작’을 누르고 교체를 취소한다. 본문이 남아 있어야 한다. 다시 눌러 교체를 확인하면 빈 1쪽이 열리고 이전 점검 결과가 사라져야 한다.
5. 새 글을 붙여 넣어 ‘hwpx 로 저장’을 누른다. 다운로드 이름이 `새 문서.hwpx`인지 확인한다. ‘다른 파일 열기’로 저장본을 다시 열어 본문을 비교한다. 그 상태에서 다시 저장하면 `새 문서_수정.hwpx`가 된다.

위 화면 절차와 전체 `verify-llg` PC·모바일 여정은 Claude의 로컬 확인 항목으로 남는다. 이번 실행에서 검증한 범위는 빌드 자산, WASM 편집·저장, 단위 시험과 정적 검사다.
