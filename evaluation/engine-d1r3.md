# 회의자료 엔진 PR 3차 검증

작업 시작점은 `feat/meeting-facts-contract`의 `70507305`이며 출력 비교 기준은 `ca1c0791`이다.

| 처리 | 항목 | 3차 출력 |
| --- | --- | --- |
| 기준 복원 | B4 근로자 의견 | 의견마다 연결된 결정 문장을 표시한다. 미연결 결정의 독립 행과 범위 표시는 다음 판으로 미뤘다. 빈 문장의 결정 ID 반환, 디자인별 표시·집계와 경고도 기준 동작으로 복원했다. |
| 기준 복원 | F3 확정 결정 | 빈 문장이 있는 행도 인쇄해 그 행의 ID와 사유를 보존한다. 결론 제목에서 결정 건수를 세는 방식은 기준과 같다. |
| 기준 복원 | P6 대책 | 기술·교육·관리 대책을 원래 문자열로 전달한다. 공백만 있는 관리 칸도 기존 디자인의 표기 규칙을 따른다. |
| 유지 및 소폭 수정 | F2 참석 | 참석 인원 합산과 회의 단위 근로자대표 참여(예·아니오·미확인)를 유지한다. 0명 행은 역할 기반 참여 추정에서 제외하고 실제 참석 전원이 0명인데 ‘예’이면 입력 오류를 반환한다. 이름이 입력 인원과 같은 ‘N명’으로 시작하면 인원을 덧붙이지 않는다. |
| 유지 | F1·B1 회의일 | 실제 회의일이 없으면 ‘미기재’로 표시하고 데이터 기준일은 보존한다. |
| 유지 | P9 검토안 | 별도 목록 ‘이번 회차 위험과 대책’에 미분류 대책·담당·기한을 표시한다. 공백만 있는 새 칸은 생략한 것으로 처리하며 질문의 결정 필요 건수는 그대로다. |
| 유지 | MCP·엔진 | 기존 null 허용 범위와 자료형 검사를 보존한다. |

## 하위 호환

기준 커밋에서 `src/lib/office`를 추출하고 테스트의 모듈 경로를 그 디렉터리로 지정해 기준 PPTX를 생성했다. 비교 단위는 덱 전체이며, 각 장의 코드와 장 XML의 모든 `a:t` 문자열을 순서대로 묶은 배열을 해시했다. 장 수와 대상 장의 개수도 따로 기록했다. 새 입력 칸은 생략했고, 확정·전파본에는 실제 회의일과 참석 기록이 있는 합성 입력을 사용했다. 회의일이나 참석 기록이 없는 경우에 의도한 문구 변경은 별도 시험으로 확인했다.

- 8개 디자인 × 재비평 입력 11종 = 88개 덱이 기준과 일치했다. 6개 의견에 연결된 결정과 다른 위험의 결정, 의견 없는 범위 결정, 빈 문장 결정과 다른 결정의 병존, 사유가 각각 있는 빈 문장 9건, P6 공백, 변경 없는 위험 9건을 포함한다.
- 기본 디자인에서 의견 6건과 다른 위험의 결정 1건은 전파본 8장 중 B4 1장이다. 빈 결정 문장 9건은 확정본 11장 중 F3 2장에 실렸다. P6 공백 입력은 검토안 16장 중 P6 2장이다.
- 같은 88개 덱 비교를 수정 전 `70507305`에 적용하면 8개 디자인 모두 차이를 검출했다. 종전의 검토안·확정본·전파본 24개 덱 비교도 통과했다.
- A4·가로 전파본의 빈 의견 시험은 기존 결정 레코드가 남아 있는 상태로 실행하며, 기준 커밋의 두 XML 해시에 일치한다.

[기준값 생성 로그](engine-d1r3-baseline.log) · [장 수와 기준 해시 88건](../tests/unit/__snapshots__/office-pptx-meeting-facts.test.ts.snap) · [회귀 시험](../tests/unit/office-pptx-meeting-facts.test.ts)

## 게이트

| 검사 | 결과 |
| --- | --- |
| 타입 | `tsc --noEmit --incremental false` 종료 코드 0. [타입 로그](engine-d1r3-types.log) |
| 관련 단위 시험 | `office-pptx` 및 `k-labor-office` 34개 파일, 1,183건 통과, 1건 건너뜀. [관련 시험 로그](engine-d1r3-targeted.log) |
| 전체 단위 시험 1회 | 424개 파일에서 8,745건 통과, 8건 실패, 25건 건너뜀, TODO 2건. 235.18초. [전체 로그](engine-d1r3-full.log) |

전체 실패 중 7건은 법령 대조 시험에서 Windows의 기본 `python3` 실행 별칭이 `EACCES`를 반환한 것이다. 설치된 Python 3.13.3을 해당 시험 프로세스에 연결하자 같은 파일의 9건이 모두 통과했다. 나머지 1건은 HWP 저장 시험에서 버튼 탐색이 실패한 것으로, 기준 커밋에서 같은 파일·행과 오류가 기록돼 있다. [Python 재검증](engine-d1r3-python.log) · [기준 커밋 HWP 재현 기록](engine-d1r2-baseline-full-failures.log)

## 변경 파일

- `src/lib/office/pptx/broadcast.ts`, `src/lib/office/pptx/meeting.ts`, `src/lib/office/pptx/design/conclusion.ts`
- `tests/unit/office-pptx-design.test.ts`, `tests/unit/office-pptx-design-conclusion.test.ts`, `tests/unit/office-pptx-design-rest.test.ts`
- `tests/unit/office-pptx-meeting-facts.test.ts`, `tests/unit/__snapshots__/office-pptx-meeting-facts.test.ts.snap`
- `evaluation/engine-d1r3.md`, `evaluation/engine-d1r3-{baseline,types,targeted,full,python}.log`

지정 브랜치의 인덱스는 읽기 전용이다. 부모 커밋 `70507305`가 있는 저장소에서 적용할 수 있는 증분 번들을 [engine-d1r3.bundle](engine-d1r3.bundle)에 제공한다.
