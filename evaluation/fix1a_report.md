# 조각 1a 수정 결과

2026-12-08 23:43 KST · `toego/next-gate` · 수정 전후 HEAD `38d6980d` · 비교 기준본 `1bcb6f0f`

검수 반례 47개가 수정 전에는 모두 실패했고, 수정 후에는 모두 기준본과 동일한 공개 응답을 반환했다. Quick 게이트 1,971행 중 기준본과 달라진 행은 68개, 회귀는 0개다. 직전 1a에서 사라진 개선 행은 없다.

## 항목별 회귀 시험

공개 함수 `checkNorms`의 `comma` 검사를 사용했다. 아래 이름은 [단위 시험](../tests/unit/norms-check.test.ts)의 `fix1a baseline warnings` 묶음 안에 있다. 매개변수별 전체 이름과 결과는 [기준본](fix1a_baseline.json), [수정 전](fix1a_red.json), [수정 후 기준본과의 응답 대조](fix1a_green.json)에 기록했다.

| 항목 | 시험 이름 | 확인한 경계 | 수정 전 → 후 |
|---|---|---|---|
| 1 | `01 rejected table survives unfinished span`, `01 unfinished row cannot widen the table`, `01 uncertain pipe row protects its range and following row` | 외부 파이프 유무, 미종결 코드·인용, don't·O'Brien·it's. 해당 행과 후속 행, 표 너비 밖의 경고를 보존한다. | 11 실패 → 11 통과 |
| 2 | `02 omitted edges preserve width` | 머리·구분줄 중 한쪽 또는 양쪽의 바깥 파이프가 없어도 초과 칸과 밀착 행의 경고를 보존한다. | 3 실패 → 3 통과 |
| 3 | `03 multiline inline code`, `03 lazy paragraph`, `03 lazy quotation retains first capped warning` | 한 개·두 개 백틱으로 여러 줄을 감싼 코드, 인용·글머리·번호 목록의 이어짐, 출력 상한 1의 첫 경고와 전체 건수. | 6 실패 → 6 통과 |
| 4 | `04 invalid backtick info before real fence`, `04 fullwidth space cannot close a fence`, `04 tilde info with U+2028`, `04 list fence before a new top-level fence` | 정보 문자열 속 백틱, 전각 공백이 붙은 닫기 표지, 틸드 정보 문자열 속 U+2028, 목록 안과 밖의 울타리. | 7 실패 → 7 통과 |
| 5 | `05 escaped first backtick in a run` | 역슬래시 다음 연속 백틱의 첫 글자만 이스케이프하고, 나머지 백틱이 연 코드 속 파이프를 보호한다. | 2 실패 → 2 통과 |
| 6 | `06 heading with pipe ends table width` | 파이프가 있는 제목 뒤의 밀착 행에 직전 표 너비를 적용하지 않는다. | 1 실패 → 1 통과 |
| 7 | `07 empty cells before continuation`, `07 formal row with continuation` | 빈 칸·공백 칸을 건너뛰고 다음 절을 확인한다. 정식 표에서 이어지는 절이 너비 밖에 있어도 경고를 보존한다. | 5 실패 → 5 통과 |
| 8 | `08 HTML block` | HTML 주석과 pre 블록 안의 빈 줄·표 모양, 대문자 태그와 속성. | 3 실패 → 3 통과 |
| 9 | `09 continued clause` | 일 경우·인 때·일 경우에는·의 경우·에 해당하는 경우·이라면. | 6 실패 → 6 통과 |
| 10 | `10 reject non-hyphen separator` | 전각 하이픈·괘선·긴 줄표를 구분줄로 시도한 표의 머리와 뒤 행. | 3 실패 → 3 통과 |
| **합계** | | | **47 실패 → 47 통과** |

기준본에서 47개의 고정 기대값을 먼저 대조했다. 최종 대조 실행에서는 같은 입력과 옵션을 기준본과 수정본 양쪽에 전달하고 반환 객체 전체의 일치를 단언했다. 4번에는 U+2028과 `<pre>`가 한 틸드 정보 문자열에 함께 들어간 입력도 추가했다. 1차 수정에서 이 입력이 실패하는 것을 확인하고 울타리와 HTML의 판정 순서를 고쳤다. [기준본 실행 로그](fix1a_baseline.log) · [수정 전 로그](fix1a_red.log) · [추가 반례 실패 로그](fix1a_tilde_red.log) · [최종 대조 로그](fix1a_green.log)

## 게이트와 개선 행

요청한 quick 명령을 지정한 두 작업 트리에서 실행했다. `passed=true`, 예정·실행 각 1,971행, 변경 68행, 허용 개선 68행, 회귀 0행, 누락·추가 0행, 8.949초였다. [게이트 결과](fix1a_gate/report.json) · [실행 로그](fix1a_gate.log)

`impl_1a_boundary`·`impl_1a_range`·`fix1a_gate`의 행 ID와 순서가 1,971개 전부 일치했다. 수정본과 직전 1a는 모든 행의 응답 해시도 일치했다. **사라진 개선 행 목록은 빈 목록이며, 새로 생긴 개선 행도 없다.** [기준 행](impl_1a_boundary/rows.jsonl) · [직전 1a 행](impl_1a_range/rows.jsonl) · [수정본 행](fix1a_gate/rows.jsonl)

수정본은 기존 판독이 허용하던 칸 수와 새 경계 판정이 허용하는 칸 수 중 작은 값까지만 검사한다. 고정 시드로 경계가 섞인 합성 문서 30,000개를 생성해 직전 HEAD의 원문 쉼표 위치와도 대조했다. 수정본의 제외 위치 4,761개 중 직전 HEAD에서 제외하지 않던 위치는 0개였다. [추가 대조 로그](fix1a_monotonic.log)

## 수락·단위 시험

| 실행 | 결과 |
|---|---|
| `npx.cmd vitest run -c vitest.acceptance.config.ts` | 3개 파일, 61개 중 **48 GREEN / 13 RED**. T1c·G3a·G3b·G3c·G3h 모두 GREEN. 직전 1a와 시험별 상태 변화 0개. 기존 RED 13개로 명령 종료 코드는 1이다. |
| `tests/unit`의 k-labor 관련 시험 | **64개 파일, 1,760개 통과, 실패 0개, 건너뜀 0개.** 기존 1,713개와 새 47개를 모두 실행했다. |

단위 시험은 직전 보고서와 같은 파일 집합을 사용했다. `tools/k-labor` 또는 `k-labor-published`를 참조하는 시험 파일과 `k-labor-*.test.ts`의 합집합이다. 배치 CLI 시험에는 로컬 esbuild로 현재 소스를 묶었으며, 종료 후 기존 CLI의 SHA-256과 수정 시각을 복원했다. [수락 결과](fix1a_acceptance.json) · [수락 로그](fix1a_acceptance.log) · [단위 결과](fix1a_unit.json) · [실행·CLI 복원 로그](fix1a_unit.log)

구현 변경은 [table-boundaries.mjs](../tools/k-labor/lib/prose/table-boundaries.mjs), 시험 변경은 [norms-check.test.ts](../tests/unit/norms-check.test.ts)에 있다. 보호 경로 변경 0개이며 Git 쓰기 없이 작업 트리에 남겼다.
