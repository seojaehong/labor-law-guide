# 퇴고 다음 판 조각 1a 검증 보고

같은 단위 정수 범위를 인정한 뒤 수락 시험 T1c와 G3a·b·c·h가 모두 GREEN으로 바뀌었다. 나머지 56건은 이전과 같은 상태다. 최종 quick 게이트의 공개 응답 변화는 68행이고 회귀는 0행이다.

후보는 `toego/next-gate`의 `1db8fb29`에서 시작했다. 비교 기준은 분리된 worktree의 `1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e`다. 작업은 로컬 미커밋 변경으로 남겼다.

## 변경 파일과 함수

| 파일 | 구현 |
|---|---|
| [table-boundaries.mjs](../tools/k-labor/lib/prose/table-boundaries.mjs) | `readRow`는 원문에서 이스케이프 홀짝, 인라인 코드, 인용과 실제 파이프를 읽는다. `tableRows`는 다음 구분줄을 확인한 뒤 머리부터 거절하고, 코드 울타리와 연속 거절 구간을 추적한다. 독립 행은 양끝 파이프·공백·바로 뒤 칸을 검사한다. `integerRangeCommas`는 칸 전체의 대상·주기·정수·단위·상한을 확인해 원문 쉼표 오프셋을 돌려준다. |
| [norms.mjs](../tools/k-labor/lib/prose/norms.mjs) | `blankQuotes`는 가림으로 줄어든 UTF-16 길이를 기록한다. `comma`는 기존 진단과 원문 쉼표를 연결한 뒤 입증된 쉼표만 출력 상한 적용 전에 제외한다. |
| [norms-check.test.ts](../tests/unit/norms-check.test.ts) | 공개 `checkNorms`로 구분줄 너비와 문자, 거절 해제, 이스케이프·코드·인용·들여쓰기, 뒤 칸, 이모지 뒤 좌표, 엄격 상한과 큰 정수를 검증한다. |
| [vitest.acceptance-toego-next.config.ts](../vitest.acceptance-toego-next.config.ts) | 지정 설정이 없어 처음 실행은 시험 수집 전에 종료됐다. 기존 수락 시험 3개와 기존 공개 MCP 어댑터를 연결했다. |

## 두 단계의 게이트

| 단계 | 실행 / 예정 | passed | byteDifferences | 허용 개선 | 회귀 | 소요 |
|---|---:|---|---:|---:|---:|---:|
| 경계 판독기만 연결 | 1,971 / 1,971 | true | 0 | 0 | 0 | 17.949초 |
| 같은 단위 정수 범위 활성화 | 1,971 / 1,971 | true | 68 | 68 | 0 | 26.284초 |

지정한 quick 명령에 단계별 `--output`만 추가해 조각 0의 기존 증거와 이번 두 실행을 각각 보존했다. 첫 실행의 행별 해시 파일 SHA-256은 `fbda83df16dfd027d4ad7ff19eb5a6588de7e93e7a6a2047a17f54c52139cea8`다. [경계 단계 결과](impl_1a_boundary/report.json) · [최종 결과](impl_1a_range/report.json)

기존 고정 기대값의 `baselinePositions`와 `keptPositions`를 사용했다. 두 실행의 행 ID·순서가 같음을 확인하고 행별 해시를 대조했다. 달라진 모든 행은 고정 `check_norms` 행이며 기존 게이트가 허용 응답과 일치한다고 판정했다. 보호 경로 변경은 0개다. [경계 단계 행 해시](impl_1a_boundary/rows.jsonl) · [최종 행 해시](impl_1a_range/rows.jsonl)

| 출처 | 변경 수 | 바뀐 행 ID 전체 |
|---|---:|---|
| N1 | 6 | `N1.37`, `N1.46`, `N1.47`, `N1.65`, `N1.66`, `N1.68` |
| N2 | 31 | `N2.14`, `N2.15`, `N2.16`, `N2.18`, `N2.19`, `N2.20`, `N2.21`, `N2.22`, `N2.23`, `N2.24`, `N2.25`, `N2.26`, `N2.28`, `N2.29`, `N2.30`, `N2.32`, `N2.35`, `N2.36`, `N2.37`, `N2.38`, `N2.39`, `N2.40`, `N2.41`, `N2.42`, `N2.43`, `N2.44`, `N2.45`, `N2.46`, `N2.47`, `N2.49`, `N2.50` |
| N3 | 4 | `N3.5`, `N3.7`, `N3.10`, `N3.11` |
| O1 | 10 | `O1.1`, `O1.2`, `O1.3`, `O1.5`, `O1.6`, `O1.7`, `O1.16`, `O1.31`, `O1.37`, `O1.41` |
| O2 | 4 | `O2.9`, `O2.10`, `O2.23`, `O2.25` |
| OS | 4 | `OS.3`, `OS.4`, `OS.5`, `OS.6` |
| QA | 5 | `QA.G3a`, `QA.G3b`, `QA.G3c`, `QA.G3h`, `QA.T1c` |
| NEW | 4 | `NEW.tail2`, `NEW.tail3`, `NEW.tail5`, `NEW.tail6` |

N1.65의 두 경고 중 앞 범위의 1행 10열만 제외했고 뒤 조건절의 1행 33열은 남겼다. 뒤 칸 여섯 행 중 NEW.tail1·4는 1행 10열을 유지하고 NEW.tail2·3·5·6은 제외했다. 수락 G3d~g·i 및 T1d·e는 여전히 RED다.

## 수락 시험 전후

| 수락 행 | 건수 | 범위 활성화 전 | 최종 |
|---|---:|---|---|
| T1c | 1 | RED | GREEN |
| G3a·b·c·h | 4 | RED | GREEN |
| T1d·e, G3d·e·f·g·i | 7 | RED | RED |
| R1·R2·R4 정방향·역방향 | 6 | RED | RED |
| 그 외 기존 통과 행 | 43 | GREEN | GREEN |
| **합계** | **61** | **43 GREEN / 18 RED** | **48 GREEN / 13 RED** |

같은 설정으로 `npx.cmd vitest run -c vitest.acceptance-toego-next.config.ts`를 실행하고 JSON 리포터로 행별 이름과 상태를 비교했다. 전체 명령은 기존 RED 13건 때문에 종료 코드 1이다. [전 결과](impl_1a_acceptance_before.json) · [후 결과](impl_1a_acceptance_after.json)

## 단위 시험

지정 명령 `npx.cmd vitest run tools/k-labor`는 후보의 기본 Vitest 설정에서 파일명 필터로 해석된다. 실제 파일은 `tests/unit`에 있어 이 명령은 시험 0개, 종료 코드 1이었다. [지정 명령 로그](impl_1a_unit.log)

대신 `tests/unit`에서 `tools/k-labor` 또는 `k-labor-published`를 참조하는 시험과 `k-labor-*.test.ts`의 합집합을 중복 제거해 실행했다. **64개 파일, 1,713건 통과, 실패 0건, 건너뜀 0건**이다. 로컬 esbuild로 기존 빌드 설정의 CLI를 임시 생성해 배치 시험도 포함했고, 실행 후 원래 CLI의 SHA-256 복원을 확인했다. [전체 단위 시험 결과](impl_1a_unit_actual.json) · [실행 및 복원 로그](impl_1a_unit_actual.log)
