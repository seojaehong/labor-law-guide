# 일의 무늬 계산 도구 검증 지도

계산 도구의 사용자 동작을 검증하는 정본 목록이다. 돌리기 전에 이 색인을 읽고, 해당 기능 파일을 절차로 쓴다.

## 공통 전제

- 운영 `https://yellowenvelope.kr`(기본) 또는 로컬 `http://127.0.0.1:3107`.
- `verify.mts doctor` 가 OK 여야 한다(경로 200 + 병합 커밋 배포 success).
- 입력은 합성 값만 쓴다. 실명·주민번호·실제 급여 금지.
- 폭 두 개: PC 1280×900, 모바일 390×844.

## 운전 규칙

- 각 절차는 페이지를 새로 연 상태에서 시작한다.
- 답은 답 카드(`section[aria-live]`) 글자로 판정한다. 퇴직금 계산기는 `#resultArea`, /exit 는 `section[aria-label="확인용 추정"]`, 근로계약서 점검은 `#cc-print-area` 의 항목 `li`(규칙 이름으로 고른다).
- 접근 가능한 이름이 있는 컨트롤은 이름으로 누른다.
- 화면 공통 점검: 금지어 0(`src/lib/tool-kit/banned.ts`), `document.documentElement.scrollWidth > innerWidth` 거짓, 콘솔 오류 0. 제3자 프레임(`THIRD_PARTY_FRAMES` — 지금은 Cloudflare Turnstile iframe) 안의 콘솔 오류는 `report.json` 의 `thirdPartyConsole` 에 남기고 판정에서 뺀다. 출처를 알 수 없는 오류는 우리 것으로 센다.

## 증거·건너뜀 보고

- 단계마다 기대값과 실제 글자를 `report.json` 에 남기고 화면 전체 캡처를 남긴다.
- 들어가지 못한 경로는 시도한 명령과 못 맞춘 전제를 적는다. 다른 경로로 돌린 것을 그 경로의 증거로 쓰지 않는다.

## 기능 파일 계약

H1 제목, 사용자 입장 한 문단, 그다음 H2 넷을 이 순서로: `Sub-features` · `How to get to it (user POV)` · `Driving it with verify.mts` · `Gotchas`.

## 기능

- [사무대행 위임 서류 만들기](./mandate-forms.md) — `/tools/mandate-forms`
- [상시 근로자 수 계산기](./headcount.md) — `/tools/headcount`
- [주휴수당 계산기](./weekly-holiday-pay.md) — `/tools/weekly-holiday-pay`
- [최저임금 확인 계산기](./min-wage.md) — `/tools/min-wage`
- [해고예고수당 계산기](./notice-pay.md) — `/tools/notice-pay`
- [퇴직금 계산기 · 퇴사 정리 · 챗봇 계산 API](./severance.md) — `/tools/severance.html`, `/exit`, `/api/tools/calc`
- [실수령액 계산기](./take-home-pay.md) — `/tools/take-home-pay`
- [퇴직소득세 계산기](./retirement-tax.md) — `/tools/retirement-tax`
- [중도퇴사 연말정산 계산기](./midyear-settlement.md) — `/tools/midyear-settlement`
- [통상임금 점검](./ordinary-wage-check.md) — `/tools/ordinary-wage-check`
- [임금 지연이자 계산기](./wage-delay-interest.md) — `/tools/wage-delay-interest`
- [연차수당 계산기](./leave-pay.md) — `/tools/leave-pay`
- [일용근로소득 원천징수 계산기](./daily-worker-tax.md) — `/tools/daily-worker-tax`
- [휴업수당 계산기](./shutdown-allowance.md) — `/tools/shutdown-allowance`
- [육아기 근로시간 단축 급여·장려금 계산기](./childcare-reduction.md) — `/tools/childcare-reduction`
- [출근율 계산기](./attendance-rate.md) — `/tools/attendance-rate`
- [3.3% 계약 점검](./contractor-check.md) — `/tools/contractor-check`
- [근로계약서 점검](./contract-check.md) — `/tools/contract-check`
- [근로계약서 작성](./contract-write.md) — `/tools/contract-write`
- [급여 일할계산기](./pay-proration.md) — `/tools/pay-proration`
- [한글 편집기 퇴고 옆 칸](./hwp-editor-toego.md) — `/hwp-editor`
- [퇴고 — 업무 문서 문체·맞춤법 점검](./toego.md) — `/tools/toego`
- [새해 달라지는 노동관계법령](./laws-newyear.md) — `/laws/2027`
