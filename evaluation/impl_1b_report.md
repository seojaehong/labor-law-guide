# 퇴고 조각 1b 검증 보고

작업 트리 `toego/next-gate` · 시작 HEAD `14c233518e7ea087e4919db01b8cc43d94b1be5c` · 게이트 기준본 `1bcb6f0f`.

| 검증 | 결과 | 근거 |
|---|---|---|
| quick | `passed: true`. 1,971행 실행, 허용 개선 89행, 회귀 0행. 1a 개선 68행의 응답 해시 일치, 1b 신규 개선 21행 | [결과](impl_1b_gate/report.json) · [행별 해시](impl_1b_gate/rows.jsonl) · [로그](impl_1b_gate.log) |
| 수락 | 61건 중 48 → 55 통과. T1d·e, G3d·e·f·g·i만 RED → GREEN. 나머지 54건 상태 일치. 기존 R1·R2·R4 정·역방향 6건 RED로 명령 종료 코드 1 | [착수 시점](impl_1b_acceptance_before.json) · [구현 후](impl_1b_acceptance.json) · [로그](impl_1b_acceptance.log) |
| 반대·양성 시험 선실행 | 기존 엔진에서 보류 23건 통과, 양성 및 원문 쉼표 위치 19건 실패. 구현 후 규범 단위시험 334건 통과 | [RED 로그](impl_1b_red.log) · [GREEN 로그](impl_1b_norms.log) |
| 전체 단위 | 411개 파일 수집. 8,127건 통과, 실패 0건, 건너뜀 22건, TODO 2건. 139.84초 | [최종 결과](impl_1b_unit_retry.json) · [최종 로그](impl_1b_unit_retry.log) |

`npx.cmd vitest run tests/unit`의 첫 실행은 Windows의 `python3` 별칭에서 `spawnSync python3 EACCES` 7건을 냈다. 설치된 Python 3을 임시 실행 경로로 연결하고 같은 전체 시험을 다시 실행했다. 재실행에서 해당 파일의 9건이 모두 통과했다. 두 실행 모두 오프라인 네트워크 가드를 적용했다. [첫 실행 로그](impl_1b_unit.log)

## quick에서 바뀐 행 ID 전체

[기준 응답 행 해시](impl_1a_boundary/rows.jsonl), [1a 행 해시](fix1a_r3_gate/rows.jsonl), [1b 행 해시](impl_1b_gate/rows.jsonl)의 1,971개 ID와 순서가 같았다. 아래 두 열은 서로 중복되지 않는다.

| 출처 | 1a의 개선을 그대로 유지한 68행 | 1b에서 추가 개선한 21행 |
|---|---|---|
| N1 | N1.37, N1.46, N1.47, N1.65, N1.66, N1.68 | N1.19, N1.20 |
| N2 | N2.14, N2.15, N2.16, N2.18, N2.19, N2.20, N2.21, N2.22, N2.23, N2.24, N2.25, N2.26, N2.28, N2.29, N2.30, N2.32, N2.35, N2.36, N2.37, N2.38, N2.39, N2.40, N2.41, N2.42, N2.43, N2.44, N2.45, N2.46, N2.47, N2.49, N2.50 | N2.53 |
| N3 | N3.5, N3.7, N3.10, N3.11 | N3.8, N3.9 |
| O1 | O1.1, O1.2, O1.3, O1.5, O1.6, O1.7, O1.16, O1.31, O1.37, O1.41 | O1.10, O1.11, O1.12, O1.13, O1.24 |
| O2 | O2.9, O2.10, O2.23, O2.25 | O2.21, O2.26, O2.28 |
| OS | OS.3, OS.4, OS.5, OS.6 | OS.1 |
| QA | QA.G3a, QA.G3b, QA.G3c, QA.G3h, QA.T1c | QA.G3d, QA.G3e, QA.G3f, QA.G3g, QA.G3i, QA.T1d, QA.T1e |
| NEW | NEW.tail2, NEW.tail3, NEW.tail5, NEW.tail6 | — |

## 구현과 판정 근거

- [수량 문법](../tools/k-labor/lib/prose/table-boundaries.mjs)은 칸 전체의 대상·주기·단위와 정수 표기를 확인한다. `이상,`의 쉼표 위치를 원문에서 구하고 세 자리로 묶인 수의 쉼표는 수량 안에서 소비한다. 면적·나이 및 설계 §3.2의 인원·시간·백분율·통화 환산을 적용했다.
- 년·개월은 개월 수로, 주·일은 일수로 합산한다. 양끝에서 공통 개월을 상쇄한 뒤 한 달을 28~31일로 볼 때 가능한 최소 차이를 정수로 비교한다. `1개월 이상, 30일 미만`은 경고를 유지한다. `1년 6개월 이상, 3년 미만`은 범위 쉼표를 제외한다.
- [단위시험](../tests/unit/norms-check.test.ts)은 서로 다른 단위, 역전, 애매한 환산, 소수, 잘못 묶은 숫자와 칸 일부만 성립하는 입력을 포함한다. `1,000제곱미터 이상, 2,000제곱미터 미만`의 기준 경고는 `이상,` 한 건이며, 정상 표 칸에서 그 한 건이 제외된다. 1a에서 보류했던 `직원 10인 이상, 11명 이하`와 `직원 10인 이상, 1,000인 미만`도 두 양성 시험으로 검증했다.
- 소스 처음부터 `tableRows` 끝까지 줄바꿈을 정규화해 비교했다. `guardedRuns`와 `isolatedRows`를 포함한 이 구간의 HEAD·작업 트리 SHA-256은 모두 `e02a18924182be879c5da43a3b2809cd7fdf91eeb5a08ea58064f70d2aa348f2`다. 추적 중인 변경 파일은 수량 문법과 단위시험 2개다. 작업은 미커밋 상태로 마쳤다.
