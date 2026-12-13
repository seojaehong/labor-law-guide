# D-1 회의자료 엔진 검증

기준 커밋은 `ca1c0791`이다. 생성한 PPTX에서 슬라이드 XML 본문을 읽었다. 기본 디자인과 프리셋 7종을 모두 검사했다.

| 검증 대상 | 구현 전 | 구현 후 |
| --- | --- | --- |
| F2 실제 참석 인원 | 8건 실패 | 운전원 4명과 정비원 0명이 각각 같은 행에 표시됨 |
| F2 근로자대표 참여 | 32건 실패 | 명시한 참·거짓·null을 구분하며, 실제 참석 자료가 없으면 미확인 |
| B4 결정과 B3 조치 | 8건 실패 | 의견 없이도 결정·근거·대상이 나타나고 B3의 조치·담당·기한 유지 |
| P9 이번 회차 검토 | 8건 실패 | 변경 없는 위험도 포함. 미분류 대책·담당·기한을 한 행에 표시 |
| F1·B1 회의일 | 16건 실패 | 실제 회의일 11월 19일과 기준일 11월 20일을 구분. 실제일을 비우면 미기재 |
| 입력 검사 | 엔진 1건, MCP 1건 실패 | 음수·소수 인원 등을 거절. 로컬·바이트 도구 4종에서 계약 전달 |

구현 전에 고정한 기존 검토안·확정본·전파본의 장 순서와 모든 본문 텍스트를 24개 덱에서 다시 대조했다. 24개 모두 일치했다. 이 중 전파본 고정 입력은 저장 결정이 없는 경우다. 기본 프리셋을 포함한 전체 기존 입력의 텍스트가 동일하다는 뜻은 아니다. 명시적으로 고치는 동작은 예외다. 대표 참여 자료가 없던 F2, 회의일이 없던 F1·B1, 이미 의견에 연결된 결정을 포함해 저장 결정을 독립 표시하는 B4가 달라진다. 연결된 의견에는 결정 ID를 쓰고 문장과 근거는 결정 행에 한 번 싣는다. P9의 새 목록은 이번 회차에 새 대책·담당·기한 칸 중 하나라도 값이 있을 때 표시한다.

기존 고정 해시 중 정정 대상과 겹친 10개는 이전 커밋에서 원래 해시를 먼저 재현했다. 수정본의 모든 슬라이드·발표자 노트 XML을 비교한 결과 변경은 해당 견본의 F1·F2·B4로 한정됐다. 변경 목록과 전후 해시는 [engine-d1-xml.json](engine-d1-xml.json)에 있다.

## 게이트

| 범위 | 결과 |
| --- | --- |
| TypeScript strict | `tsc --noEmit --incremental false` 종료 코드 0 |
| D-1 집중 시험 | 75건 통과. 칸별 72건, 엔진 입력 검사 1건, MCP 스키마 1건, 24개 덱 하위 호환 1건 |
| PPTX 및 MCP 관련 시험 | 34개 파일, 1,162건 통과, 기존 조건부 시험 1건 건너뜀 |
| 전체 단위 시험 1회 | 424개 파일 중 415개 통과, 2개 실패, 7개 건너뜀. 시험 8,715건 통과, 7건 실패, 25건 건너뜀, 2건 TODO |
| 실패 파일만 재시험 | 로컬 퇴고 번들을 생성하고 Windows에서 실제 Python 3 실행 경로를 지정했다. 두 파일 19건 중 18건 통과. HWP 저장 버튼 탐색 시험 1건이 남았다. |
| 기준 커밋 재현 | `ca1c0791` 소스에서 동일 시험이 `client-usage-outcomes.test.ts:125`의 `Control missing from rendered component`로 실패했다. |

최초 설치에서 누락된 Windows용 시험 의존성은 기존 로컬 설치본에서 보완했다. 패키지 매니페스트와 잠금 파일 변경은 없다.

## 변경 파일

- `src/lib/office/pptx/meeting.ts` — 스냅숏, 입력 검사, F1·F2·P9 렌더링
- `src/lib/office/pptx/design/conclusion.ts` — F2 실제 참석 총인원
- `src/lib/office/pptx/broadcast.ts` — B1 실제 회의일, B4 회차·대상별 결정
- `tools/k-labor/groups/office.mjs` — 회의·전파 공용 MCP 스키마
- `tests/unit/office-pptx-meeting-facts.test.ts`, `tests/unit/k-labor-office.test.ts` — 요청 동작, 호환성과 MCP 입력 시험
- `tests/unit/office-pptx-decks-pin.test.ts`, `tests/unit/office-pptx-design-decks.test.ts`, `tests/unit/office-pptx-design-rest.test.ts`, `tests/unit/office-pptx-design.test.ts`, `tests/unit/office-pptx-display-id-r2.test.ts` — 의도한 출력 정정이 적용되는 기존 검증값
- `evaluation/engine-d1*` — 보고서, 비교표, 검증 로그와 전달용 번들

검증 로그는 [RED](engine-d1-red.log), [MCP RED](engine-d1-schema-red.log), [GREEN](engine-d1-green.log), [타입](engine-d1-types.log), [관련 시험](engine-d1-targeted.log), [전체 시험](engine-d1-full.log), [실패 파일 재시험](engine-d1-gate-retry.log), [기준 커밋 재현](engine-d1-baseline.log)에 있다.
