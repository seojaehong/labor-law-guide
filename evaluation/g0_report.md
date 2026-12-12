# 퇴고 조각 0 기준본·이력 게이트

## 검증 결과

빠른 모드에서 별도 기준 worktree와 작업 트리의 공개 MCP 응답을 대조했다. 고정 행 전체와 생성 샤드 표본을 실행했다. 두 경로의 HEAD는 `1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e`이다. 기준 소스 상태는 `detached-source-clean`이다. 설치 때 남은 미추적 루트 파일 `ci.err` 하나의 SHA-256도 실행 로그에 기록했다.

| 모드 | planned | executed | missing | extra | byteDifferences | 판독 실패 | 충돌 | 회귀 | 실행 시간 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 빠른 모드 최초 고정 | 1971 | 1971 | 0 | 0 | 0 | 0 | 0 | 0 | 15.139초 |
| 기준 대 기준 재검증 | 1971 | 1971 | 0 | 0 | 0 | 0 | 0 | 0 | 15.713초 |
| 기준 대 작업 트리 재검증 | 1971 | 1971 | 0 | 0 | 0 | 0 | 0 | 0 | 18.555초 |

고정 649행, 생성 1322행, 샤드 49개. 방향별 호출 {"forward":970,"reverse":526,"text":475}. 서로 다른 원문쌍 1206개, 미확정 156행, 한계 16행, 허용 개선 0행.

회차 ID를 예정 순서와 대조하고 샤드별 입력·기준 출력 해시를 재검증했다. 독립적으로 `rows.jsonl`의 행 수와 SHA-256을 확인했다. 세 실행의 행별 로그가 파일 바이트 단위로 일치했다. 결과 해시는 `fbda83df16dfd027d4ad7ff19eb5a6588de7e93e7a6a2047a17f54c52139cea8`이다.

빠른 모드는 과거 comma 시드 7·40·69를 각 96회 양방향으로 실행한다. 확장 6형식은 각 12회 양방향, rw_fuzz와 fz 계열은 각 12회, revA2 금액은 과거 명령 `fuzz.mjs rewrite 11`의 시드 11로 48회 추첨한 채택분 양방향, 쉼표는 `fz_n2.out`의 명령 `fuzz.mjs norms 23`에 맞춰 시드 23으로 96회를 실행한다.

전체 계획은 2,276,123행(346개 샤드)이다. 빠른 모드 샤드별 실측 초/행을 전체 행 수에 적용한 추정은 약 161분이다. 과거 comma는 세 시드의 합산 단가를 적용했다. 금액 전체 시드 11의 60,000회 추첨에서 보관 집계와 같은 72,166방향을 확인했다. 전체 MCP 실행 시간과 결과는 미측정이다.

## 후보 변조 및 회차 음성 대조

원 지시 7종을 먼저 기재했고 설계 3.1 추가 3종도 실행했다. 정상 대조를 통과한 뒤 후보 응답만 치환했다. 회차 생략은 같은 순서 검사기에 한 회차를 뺀 행 목록을 전달했다. 원래 응답·치환 응답 해시와 거부 사유는 실행 로그에 있다.

| 변조 | 실패한 행 ID | 결과 |
|---|---|---|
| R1.3 변경쌍 2:2 → 2:1 | `R1.3:forward` | 해당 행에서 거부 |
| N1.65 보호된 33열까지 삭제 | `N1.65` | 해당 행에서 거부 |
| G1f 수정문 2행 → 1행 | `QA.G1f:forward` | 해당 행에서 거부 |
| R4 모호 후보 하나 제거 | `QA.R4:forward` | 해당 행에서 거부 |
| R4 기존 발췌 늘림 | `QA.R4:forward` | 해당 행에서 거부 |
| 모호 이력을 단일 확정으로 바꿈 | `extension:comma:mixed:7:62990b199bb006d783b6547415b6437b34f51a23c53c1a105899da8832c3bb3b:0:forward` | 해당 행에서 거부 |
| 예정된 생성 회차 생략 | `extension:comma:mixed:7:62990b199bb006d783b6547415b6437b34f51a23c53c1a105899da8832c3bb3b:1:forward` | 해당 행에서 거부 |
| 동반 변경의 수정문 출현 교체 | `R2.4:forward` | 해당 행에서 거부 |
| 교차 가드의 단일 교정 | `NEW.cross1:forward` | 해당 행에서 거부 |
| 한계 행에 새 확정 추가 | `extension:lines:mixed:7:62990b199bb006d783b6547415b6437b34f51a23c53c1a105899da8832c3bb3b:2:forward` | 해당 행에서 거부 |

## 재현 명령

```powershell
$base = 'D:/Users/iceam/dev/_wt/toego-baseline-1bcb6f0f'
$candidate = 'D:/Users/iceam/dev/_wt/toego-next'
Set-Location $candidate
node tests/acceptance/toego-next/gate/run.mjs --quick --baseline $base --candidate $candidate
node tests/acceptance/toego-next/gate/run.mjs --quick --baseline $base --candidate $base --output evaluation/toego-t1-t2/gate-0
```

전체 실행은 아래 명령으로 재현할 수 있다. 출력 경로를 지정해 이번 기준 대 기준 로그를 보존한다. 최초 전체 실행은 기준 출력의 샤드 해시를 고정하고, 이후 실행에서 이를 대조한다.

```powershell
node tests/acceptance/toego-next/gate/run.mjs --baseline $base --candidate $candidate --output evaluation/toego-t1-t2/gate-0-full
```

기준 worktree 생성 기록용 명령. 이번 실행에서는 이미 준비된 worktree를 사용했다.

```powershell
git worktree add --detach $base 1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e
```

## 파일과 실행 증거

- `.gitattributes` — Windows 체크아웃 후에도 생성기·이력 파일과 행별 로그의 SHA-256을 재현하도록 해당 경로의 줄바꿈을 보존한다.
- `tests/acceptance/toego-next/gate/` — `evidence.mjs`, `fixed-freeze.mjs`, `fixed-sources.mjs`, `fixed.mjs`, `fixtures.mjs`, `generated-judge.mjs`, `generated-replay.mjs`, `generated.mjs`, `history.mjs`, `mutations.mjs`, `pin-baseline.ps1`, `run.mjs`, `runtime-child.mjs`, `runtime.mjs`.
- `tests/acceptance/toego-next/fixtures/` — 출처별 원본 사본, `manifest.json`, `.gitattributes`, `fixed/cases.json`, `oracle/fixed-cases.json`, `oracle/fixed-ledger.json`, `generators/index.json`, `generated/shards-quick.json`. 개별 파일 경로·해시·행 수는 [fixtures manifest](../tests/acceptance/toego-next/fixtures/manifest.json)에 있다.
- `tests/acceptance-support/toego-next/setup.ts` — 환경변수 생략 시 분리된 기준 worktree를 읽도록 기본 경로 한 줄을 수정했다. 기존 수락 시험의 단언 변경은 0건이다.
- [표본 최초 고정 로그](toego-t1-t2/gate-0-sample/report.json), [기준 대 기준 로그](toego-t1-t2/gate-0/report.json), [기준 대 기준 행별 로그](toego-t1-t2/gate-0/rows.jsonl).
- [기준 대 작업 트리 실행 로그](toego-t1-t2/gate-0-quick/report.json), [행별 로그](toego-t1-t2/gate-0-quick/rows.jsonl), [빠른 모드 샤드 해시](../tests/acceptance/toego-next/fixtures/generated/shards-quick.json).
- `evaluation/g0_report.md` — 이 보고서.

## 출처별 fixtures manifest

행 수는 원본 파일의 물리 줄 수 합이다. 출처 해시는 경로의 UTF-8 바이트 순으로 정렬한 뒤 길이 접두사가 있는 (상대 경로, 원본 SHA-256) 쌍을 이어 SHA-256으로 계산했다. 현재 출처 파일과 사본의 실제 바이트를 모두 대조하고, 원문 줄 수·해시를 manifest와 대조했다.

| 출처 | 파일 | 원문 줄 | 출처 SHA-256 |
|---|---:|---:|---|
| revA2 | 23 | 2190 | ca7f3d0b94f1f0faea9b256b6e08652f5b0785f2ef9b6dec45affbf05bdf969c |
| revB2 | 11 | 602 | fd17fa68e5afa9f2834bd053407aa10798f47f3ab2284223eb15396d18ed9382 |
| revB_toego | 14 | 379 | 143ff709ea0ec6aa4fc6611310a4acf277ac7dcbad397fe9e0563d6bb59b35a2 |
| critA | 20 | 2715 | 0d42aa0cdd36e97c0c856098f3fd2d94d71bc4c743dd4400544b59ac43e982c2 |
| critA2 | 11 | 771 | d630be1cbaad5f8c901d606a950532afc8c2a64880247f197b4260ea597d66e7 |
| critB2 | 5 | 950 | da92565d8c672557bde35255b11e6837f0cab7186e2376dc89cc0efd00cde8b3 |
| critB3 | 10 | 352 | 1a7e2c3855b807bb834166e095e3d5cc064011ddd71c48bcd00c13be44d8fafa |
| critA3 | 18 | 687 | 3c5f490b1218b6752f156c517af1b534374f937ace3e1820755089335261cca2 |
| rev_astra | 1 | 58 | 2451ea67442ad70b8033120ba1f0c50aa6c17f1d46d09d5c2e5b53ca40ad9c17 |
| rev2_astra | 1 | 32 | 08c80034dce2487ad95eac0ae18ccadf0eb3aac2c073c3f3ccd3301c6e869619 |

원문 파일 114개. manifest SHA-256은 `1c5395629139f46151e87d0f8ddf2f142e7c996741658f23eaa7b0777e2fd97b`이다.
