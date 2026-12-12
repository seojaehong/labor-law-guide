# 퇴고 QA · 결정 B와 quick 재봉인

콜론형과 번호형의 계약 충돌이 4건에서 0건으로 줄었다. 새 핀을 기록한 뒤 별도 프로세스의 일반 quick 검증에서 49개 샤드, 1,973행이 모두 통과했다.

## 판정 전후

| 입력 형식 | 이전 hidden-rename 판정 | 이번 정방향 정답 | 역방향 정답 |
| --- | --- | --- | --- |
| 콜론형 · `포장비: 1,000원, 야간 식대: 1,000원 → 야간 식대: 1,000원` | 기준본의 둘째 금액 발췌만 허용 | 같은 줄의 첫째 금액을 삭제한 발췌 | 첫째 금액 추가 |
| 번호형 · 1번 포장비와 2번 야간 식대 중 야간 식대만 1번으로 남김 | 기준본의 둘째 행 지목만 허용 | 1행 포장비 삭제 | 1행 포장비 추가 |

두 형식 모두 기준본과 바이트가 같은 응답을 인정하는 기존 규칙을 유지한다. 동일 입력을 만드는 2회차(hidden-rename)와 4회차(delete-uniform)가 이제 정·역방향 각각 같은 공개 정답을 허용한다. [이전 quick 충돌 기록](evidence/before-quick.json)

여섯 확장 형식의 전체 생성 행 4,608개를 앞 검증 사본과 대조했다. 콜론형과 번호형에서 각각 정방향 32행과 역방향 32행의 한계 표지만 해제됐다. 이 128행은 모두 동일 표기의 두 금액 중 이름만 다른 첫째 항목을 삭제하거나 추가하는 비용 1의 단일 이력을 가졌다. 나머지 4,480행의 입력과 이력은 일치했다. 행 ID에 포함된 생성기 소스 해시는 새 파일을 따라 갱신됐다. [형식별 대조 결과](evidence/scope.json)

## 변조 검증

| 추가 시험 | 정상 대조군 | 잘못된 출력 | 재기록·일반 검증 |
| --- | --- | --- | --- |
| `colon-uniform-third-target` | 첫째 금액의 발췌, 삭제 위치 1행 | 발췌를 유지하고 위치만 존재하지 않는 3행으로 바꿈 | 정상 허용, 변조 검출 |
| `numbered-uniform-third-target` | 1행 포장비 삭제 | 삭제 위치를 존재하지 않는 3행으로 바꿈 | 정상 허용, 변조 검출 |

각 정상 대조군은 기준본과 바이트가 다름을 먼저 확인했다. 기존 13건을 포함해 두 실행 모두 변조 15건을 검출했다. 행 ID, 거부 사유와 대체 응답은 [일반 검증 보고서](evidence/quick-verify/report.json)에 있다.

## quick 봉인

| 실행 | 행 | 충돌 | 회귀 | 누락·초과·판독 실패 | 결과 |
| --- | ---: | ---: | ---: | --- | --- |
| 앞 작업의 재기록 시도 | 1,973 | 4 | 4 | 모두 0 | 미통과 |
| 이번 재기록 | 1,973 | 0 | 0 | 모두 0 | 통과 |
| 새 핀으로 일반 검증 | 1,973 | 0 | 0 | 모두 0 | 통과 |

앞 검증 사본의 QA 트리를 새 임시 폴더에 복사하고, 앞 out의 보정 파일을 그 위에 적용했다. `sealContracts()`로 봉인한 뒤 사본의 이전 quick 핀을 보관하고 임시 manifest에서 해당 항목을 뺐다. `--quick --record-shards`가 새 핀과 최종 manifest를 기록했고, `--quick`이 이를 다시 읽어 검증했다. 제품 후보는 앞 작업의 검증 사본 `acf9b9820bd2b752da0f8b2bc7dc94c719e02f29`, 기준본은 `1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e`다. 이번 봉인 범위는 quick이다. [초기 봉인 로그](evidence/seal.log) · [재기록 로그](evidence/record.log) · [일반 검증 로그](evidence/verify.log)

| 검증 대상 | SHA-256 |
| --- | --- |
| 최종 [manifest.json](tests/acceptance/toego-next/fixtures/manifest.json) | `e9b873c905001fc280f7cdd2354067ca12ecb1ef595640c4ce57f638aa85c29d` |
| 새 [shards-quick.json](tests/acceptance/toego-next/fixtures/generated/shards-quick.json) | `acb8843b1f58e478cebf01c1bba09febab4291847de5360d33f6b89696473ebf` |
| 재기록·일반 검증의 동일한 행별 로그 | `d116193dbc88c91376e8b63929c8d361ee96d42275b7a081758aaa3f6aa8cfd1` |

## 전달 파일

원본 HEAD 아카이브와 최종 QA 트리를 파일별로 대조해 차이가 있는 12개를 원래 상대 경로로 담았다. 복사한 파일은 SHA-256으로 재대조했다. 아래 경로는 모두 [tests/acceptance/toego-next](tests/acceptance/toego-next/) 기준이다.

- 이번 후속에서 바뀐 5개 — `gate/generated.mjs`, `gate/mutations.mjs`, `fixtures/generators/index.json`, `fixtures/manifest.json`, `fixtures/generated/shards-quick.json`
- 앞 보정에서 이어받은 7개 — `gate/fixed-sources.mjs`, `gate/generated-judge.mjs`, `gate/generated-replay.mjs`, `gate/history.mjs`, `gate/run.mjs`, `fixtures/fixed/cases.json`, `fixtures/oracle/fixed-cases.json`
