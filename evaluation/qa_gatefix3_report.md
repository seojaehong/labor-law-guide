# 묶음 A와 고정 행의 계약 충돌 28건 보정

`fuzz:amount:mixed:11`의 전체 72,166행에서 회귀·충돌이 모두 0건이다. 원래 묶음 A의 440행은 전부 최소 비용이 같은 두 이력을 유지했다. 고정 행 R2.21과 R1.17에 해당하는 28행은 식대를 유일하게 지목하며, 28행 각각에서 두 후보를 넣은 응답이 거부됐다. [전체 모드 실행 결과](evidence/full/report.json) · [원래 행 재검사](evidence/regression-audit.json)

## 원인과 수정

`식대 1,000원과 간식비 1000원 → 간식비 1000원`에서는 식대를 지우면 비용이 1이다. 반대로 간식비를 지우고 식대가 살아남았다고 설명하려면 삭제, 이름 변경, 금액 표기 변경이 각각 한 번씩 필요해 비용이 3이다. 접속어가 ‘및’인 R1.17에서도 같다. 정방향의 기대값은 첫째 식대 삭제(`−1`), 역방향은 첫째 식대 추가(`+1`)다.

생성 행에는 보정 전부터 이 유일한 최소 이력이 저장돼 있었다. 원자료 `fixtures/critA/amount_all.txt`의 66행과 231행은 각각 `−2⇒−1`을 명시한다. 고정 행의 수기 정답표가 기준값과 기대값에 모두 `−2`를 적은 것이 충돌의 원인이었다. 정답표의 두 항목을 복원하고, 재생성한 고정 계약 중 해당 정·역방향 4행만 기존 651행 인벤토리에 반영했다. [수기 정답표](tests/acceptance/toego-next/fixtures/oracle/fixed-ledger.json) · [고정 계약](tests/acceptance/toego-next/fixtures/oracle/fixed-cases.json)

게이트는 기존 규약에 따라 기준본과 바이트가 같은 응답도 허용한다. 이 28행에서 현재 제품이 내는 값은 둘째 금액인 `1000원`이다. 보정한 **기대값**과 기존 기준본의 실제 출력은 구분된다. 새 변조는 R2.21과 입력이 같은 생성 행 5596 정방향에서 첫째만 지목한 양성 대조군을 먼저 통과시킨 뒤, 기준 슬롯에 `ambiguous: true`와 두 출현 위치를 넣은 응답의 거부를 확인한다. [변조 구현](tests/acceptance/toego-next/gate/mutations.mjs) · [변조 결과](evidence/quick/report.json)

## 검증 결과

| 검사 | 확인한 범위 | 결과 |
| --- | ---: | --- |
| 금액 샤드 전체 모드 | 정방향 36,083행 + 역방향 36,083행 | 회귀 0, 충돌 0 |
| 같은 실행에서 고정·관련 확장 샤드 포함 | 4개 샤드, 74,353행 | 누락·초과·판독 실패 0, 변조 16/16 검출 |
| 과거 묶음 A의 저장된 입력과 B/C 재판정 | 정방향 220행 + 역방향 220행 | 440행 모두 양 갈래 동수, 저장된 후보 응답 통과 |
| 과거 충돌 재판정 | R2.21 정·역 각 8행, R1.17 정·역 각 6행 | 28행 모두 고정·생성 공개 계약 일치 |
| 다른 샤드와의 입력 중복 확인 | 전체 모드 생성 rewrite 1,975,474행 | 같은 방향·입력의 행은 위 28개뿐 |
| quick 재기록 및 별도 프로세스의 일반 quick | 각각 49개 샤드, 1,973행 | 두 실행 모두 회귀·충돌 0, 변조 16/16 검출, 행별 로그 해시 일치 |

전체 모드 실행은 고정 행을 먼저 등록한 뒤 금액 샤드 및 기존 변조에 필요한 확장 샤드 2개를 재생했다. fullgate3의 입력 해시와 기준본 응답 해시를 핀으로 검증했다. 중복 확인은 나머지 생성 rewrite 입력을 열거해 변경된 고정 계약과 같은 입력인지 검사했다. [전체 모드 로그](evidence/full.log) · [중복 확인](evidence/overlap.json) · [quick 재기록](evidence/record/report.json) · [quick 검증](evidence/quick/report.json)

## 재봉인과 전달 파일

작업 기준은 `git archive HEAD`로 푼 `d4733c6fd7380c4656ee1f904c831660e3b5f51b`이다. 기준본은 `1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e`이다. 공식 실행기의 Git 확인은 원래 후보 작업 트리에서 읽기 전용으로 수행했고 후보 MCP 프로세스의 작업 디렉터리는 아카이브의 `src`로 지정했다. 의존성은 원래 설치 디렉터리에서 로드했다. 각 프로세스의 실제 모듈 경로는 실행 결과의 `candidateProvenance`에 있다.

`fixed-freeze.mjs`로 재생성한 735행 중 이번 대상 4행만 원래 인벤토리에 병합했다. `sealContracts()` 실행 후 임시 사본에서 이전 quick 핀을 보관하고 manifest에서 그 핀 항목을 제거한 뒤 다음 두 명령을 순서대로 실행했다. [재기록 로그](evidence/record.log) · [일반 검증 로그](evidence/quick.log)

```powershell
# 현재 디렉터리는 이번 아카이브의 src
$env:TOEGO_READONLY_CANDIDATE = 'D:/Users/iceam/dev/_wt/toego-next'
$env:NODE_OPTIONS = '--require=C:/Users/iceam/AppData/Local/Temp/toego-A2-b3f019b0db/archive-child.cjs'
node tests/acceptance/toego-next/gate/run.mjs --quick --candidate $env:TOEGO_READONLY_CANDIDATE --record-shards --output ../out/evidence/record
node tests/acceptance/toego-next/gate/run.mjs --quick --candidate $env:TOEGO_READONLY_CANDIDATE --output ../out/evidence/quick
```

아카이브와 파일별로 대조한 변경 파일은 4개다. 재기록한 quick 핀까지 원래 상대 경로로 5개를 전달한다. quick 핀은 샤드 ID·입력·기준본 응답을 담고 있어 이번 기대값 수정 후에도 같은 바이트로 재생성됐다. 변경된 고정 기대값은 최종 manifest가 봉인한다. [전달 파일별 SHA-256](evidence/package.json)

- `fixtures/oracle/fixed-ledger.json` 221·257행 — 두 고정 입력의 기대 순번
- `fixtures/oracle/fixed-cases.json` 1890·6464행부터 — 정·역방향 네 공개 계약
- `gate/mutations.mjs` 93·142행 — 두 후보 오답 변조와 필수 검출 목록
- [fixtures/manifest.json](tests/acceptance/toego-next/fixtures/manifest.json) — SHA-256 `33ad26baf65ac2db2de5cab9605bafdc0542b8c7ae368a89e6149701dc3560a9`
- [fixtures/generated/shards-quick.json](tests/acceptance/toego-next/fixtures/generated/shards-quick.json) — SHA-256 `acb8843b1f58e478cebf01c1bba09febab4291847de5360d33f6b89696473ebf`

