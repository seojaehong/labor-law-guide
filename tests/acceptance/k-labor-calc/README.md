# 계산 도구 수락 시험 기대값

각 입력은 독립된 합성 사례다. 날짜가 없는 연차 발생 사례는 적용 사업장, 개근, 계속 재직을 전제로 한다. 지연이자 제외사유·일부 변제 등은 입력했을 때만 적용한다.

회사 약정·공개 도구의 분배식과 끝수 규칙은 각 사례에 별도로 적었다. 법이 하나의 급여 일할 방식을 정한다는 뜻으로 사용하지 않는다. 입력 오류 사례의 근거는 해당 도구의 tools.json 입력 스키마·설명이다.

## design_contract_wage

[근로기준법 제17조](https://www.law.go.kr/법령/근로기준법/제17조) · [근로기준법 제54조](https://www.law.go.kr/법령/근로기준법/제54조) · [2026년 적용 최저임금 고시, 고용노동부고시 제2025-47호](https://www.law.go.kr/flDownload.do?flSeq=155278071)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| D1 | `{"payType":"hourly","hourlyWage":14000,"workDays":["월"],"start":"09:00","end":"12:00","breakMinutes":0,"startDate":"2026-06-01","fivePlus":false}` | 42,000원 | 하루 지급액 = 3시간 × 14,000원. |
| D3 | `{"payType":"hourly","hourlyWage":14000,"workDays":["월"],"start":"09:00","end":"13:30","breakMinutes":30,"startDate":"2026-06-01","fivePlus":false}` | 63,000원 | 실근로 4시간, 체류 4.5시간. 공개된 파트 지급 약정은 휴게를 포함하므로 4.5 × 14,000. |
| D4 | `{"payType":"hourly","hourlyWage":14000,"workDays":["월"],"start":"09:00","end":"12:30","breakMinutes":0,"startDate":"2026-06-01","fivePlus":false}` | 49,000원 | 실근로 3.5시간, 휴게 0분. 3.5 × 14,000. 4시간 휴게 경계 아래. |
| D0 | `{"payType":"hourly","hourlyWage":14000,"workDays":null,"start":"09:00","end":"12:00","breakMinutes":0,"startDate":"2026-06-01","fivePlus":false}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | workDays=null. 공개 스키마의 허용 타입에 null이 없다. |

## check_ordinary_wage

[근로기준법 시행령 제6조](https://www.law.go.kr/법령/근로기준법시행령/제6조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| O1 | `{"date":"2026-06-01","unitHours":209,"items":[{"kind":"base","amount":2508000,"timesPerYear":12,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false}]}` | 12,000원 | 2,508,000 × 12 / 12 / 209 = 12,000. |
| O2 | `{"date":"2026-06-01","unitHours":209,"items":[{"kind":"base","amount":2508000,"timesPerYear":12,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false},{"kind":"bonus","amount":125400,"timesPerYear":2,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false}]}` | 12,100원 | (2,508,000 + 125,400 × 2 / 12) / 209 = 12,100. 상여금에도 별도 지급조건이 없다. |
| O3 | `{"date":"2026-06-01","unitHours":200,"items":[{"kind":"base","amount":2508000,"timesPerYear":12,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false}]}` | 12,540원 | 명시한 월 기준시간을 사용해 2,508,000 / 200. |
| O0 | `{"date":"2026-06-01","unitHours":209,"items":[]}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | items가 비어 있다. 공개 스키마 minItems=1. |

## calc_wage_delay_interest

[근로기준법 제37조](https://www.law.go.kr/법령/근로기준법/제37조) · [근로기준법 시행령 제17조](https://www.law.go.kr/법령/근로기준법시행령/제17조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| I1 | `{"employed":true,"items":[{"kind":"periodic","amount":365000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-10"}]}` | result.total = 0 | 정기지급일 지급. 지연일수 0. |
| I2 | `{"employed":true,"items":[{"kind":"periodic","amount":365000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-11"}]}` | result.total = 200 | 365,000 × 20/100 × 1/365. |
| I3 | `{"employed":true,"items":[{"kind":"periodic","amount":365000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-20"}]}` | result.total = 2000 | 365,000 × 20/100 × 10/365. |
| I4 | `{"employed":true,"items":[{"kind":"periodic","amount":3000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-11"},{"kind":"periodic","amount":3000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-11"}]}` | result.total = 2 | 각 항목 3,000 × 0.2 / 365 = 약 1.644원. 공개된 항목별 버림을 적용해 1 + 1 = 2원. |
| I0 | `{"employed":true,"items":[]}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | items가 비어 있다. 공개 스키마 minItems=1. |

## check_monthly_pay

[근로기준법 제17조](https://www.law.go.kr/법령/근로기준법/제17조) · [근로기준법 제43조](https://www.law.go.kr/법령/근로기준법/제43조) · [2026년 적용 최저임금 고시, 고용노동부고시 제2025-47호](https://www.law.go.kr/flDownload.do?flSeq=155278071)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| M1 | `{"scenario":"ABSENCE_DEDUCTION","policy":"ABSENCE_HOUR","basisDocumented":true,"hourly_rate":12000,"unpaid_absence_hours":2,"scheduled_workday_confirmed":true,"paid_leave_or_holiday":false,"pay_period_start":"2026-06-01","pay_period_end":"2026-06-30","payslip_absence_deduction":24000}` | status = MATCH | 확인한 회사 기준 12,000 × 2 = 24,000. 명세서와 일치. |
| M2 | `{"scenario":"ABSENCE_DEDUCTION","policy":"ABSENCE_HOUR","basisDocumented":true,"hourly_rate":12000,"unpaid_absence_hours":2,"scheduled_workday_confirmed":true,"paid_leave_or_holiday":false,"pay_period_start":"2026-06-01","pay_period_end":"2026-06-30","payslip_absence_deduction":24170}` | 170원 | 결근 공제 차이 = 명세서 24,170 − 계산 24,000 = +170. |
| M3 | `{"scenario":"ABSENCE_DEDUCTION","policy":"ABSENCE_HOUR","basisDocumented":true,"hourly_rate":12000,"unpaid_absence_hours":2,"scheduled_workday_confirmed":true,"paid_leave_or_holiday":false,"pay_period_start":"2026-06-01","pay_period_end":"2026-06-30","payslip_absence_deduction":23880}` | -120원 | 명세서 23,880 − 계산 24,000 = −120. 일반 지급항목과 차감 순서가 반대다. |
| M0 | `{"scenario":null,"policy":"ABSENCE_HOUR","basisDocumented":true,"hourly_rate":12000,"unpaid_absence_hours":2,"scheduled_workday_confirmed":true,"paid_leave_or_holiday":false,"pay_period_start":"2026-06-01","pay_period_end":"2026-06-30","payslip_absence_deduction":24000}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | scenario=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_childcare_reduction_pay

[고용보험법 제73조의2](https://www.law.go.kr/법령/고용보험법/제73조의2) · [고용보험법 시행령 제104조의2](https://www.law.go.kr/법령/고용보험법시행령/제104조의2)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| C1 | `{"monthlyOrdinaryWage":2000000,"weeklyHoursBefore":40,"weeklyHoursAfter":30,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0}` | 500,000원 | 10시간 단축. 2,000,000 × 10/40. |
| C2 | `{"monthlyOrdinaryWage":2000000,"weeklyHoursBefore":40,"weeklyHoursAfter":31,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0}` | 450,000원 | 9시간 단축. 2,000,000 × 9/40. |
| C3 | `{"monthlyOrdinaryWage":2000000,"weeklyHoursBefore":40,"weeklyHoursAfter":29,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0}` | 540,000원 | 11시간 단축. 500,000 + (2,000,000 × 0.8) × 1/40. |
| C4 | `{"monthlyOrdinaryWage":3000000,"weeklyHoursBefore":40,"weeklyHoursAfter":29,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0}` | 665,000원 | 각 구간 상한을 먼저 적용. 2,500,000 × 10/40 + 1,600,000 × 1/40. |
| C0 | `{"monthlyOrdinaryWage":2000000,"weeklyHoursBefore":null,"weeklyHoursAfter":30,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | weeklyHoursBefore=null. 공개 스키마의 허용 타입에 null이 없다. |

## check_min_wage

[최저임금법 제6조](https://www.law.go.kr/법령/최저임금법/제6조) · [2026년 적용 최저임금 고시, 고용노동부고시 제2025-47호](https://www.law.go.kr/flDownload.do?flSeq=155278071)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| V1 | `{"unit":"day","dailyHours":8,"year":2026,"amount":96000}` | 12,000원 | 96000 / 8 = 12000원. 2026년 10,320원 기준 충족. |
| V2 | `{"unit":"day","dailyHours":8,"year":2026,"amount":82552}` | 10,319원 | 82552 / 8 = 10319원. 2026년 10,320원 기준 미달. |
| V3 | `{"unit":"day","dailyHours":8,"year":2026,"amount":82560}` | 10,320원 | 82560 / 8 = 10320원. 2026년 10,320원 기준 충족. |
| V4 | `{"unit":"day","dailyHours":8,"year":2026,"amount":82568}` | 10,321원 | 82568 / 8 = 10321원. 2026년 10,320원 기준 충족. |
| V0 | `{"unit":"day","dailyHours":8,"year":2026,"amount":null}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | amount=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_weekly_holiday_pay

[근로기준법 제18조](https://www.law.go.kr/법령/근로기준법/제18조) · [근로기준법 제55조](https://www.law.go.kr/법령/근로기준법/제55조) · [근로기준법 시행령 제30조](https://www.law.go.kr/법령/근로기준법시행령/제30조) · [근로기준법 시행령 제9조제1항·별표 2 제2호나목](https://www.law.go.kr/법령/근로기준법시행령/제9조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| W1 | `{"hourlyWage":12000,"weeklyHours":40,"fullTimeDays":5,"fullAttendance":true,"joinedMidWeek":false,"endsBeforeWeekEnd":false}` | amount = 96000 | 40 / 5 × 12,000 = 96,000원. |
| W2 | `{"hourlyWage":12000,"weeklyHours":14,"fullTimeDays":5,"fullAttendance":true,"joinedMidWeek":false,"endsBeforeWeekEnd":false}` | amount = 0 | 4주 동안 매주 14시간. 평균 주 15시간 미만. |
| W3 | `{"hourlyWage":12000,"weeklyHours":15,"fullTimeDays":5,"fullAttendance":true,"joinedMidWeek":false,"endsBeforeWeekEnd":false}` | amount = 36000 | 4주 동안 매주 15시간. 15 / 5 × 12,000. |
| W4 | `{"hourlyWage":12000,"weeklyHours":40,"fullTimeDays":5,"fullAttendance":false,"joinedMidWeek":false,"endsBeforeWeekEnd":false}` | amount = 0 | 소정근로일 중 결근. 개근 요건 미충족. |
| W0 | `{"hourlyWage":12000,"weeklyHours":null,"fullTimeDays":5,"fullAttendance":true,"joinedMidWeek":false,"endsBeforeWeekEnd":false}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | weeklyHours=null. 공개 스키마의 허용 타입에 null이 없다. |

## count_regular_workers

[근로기준법 제11조](https://www.law.go.kr/법령/근로기준법/제11조) · [근로기준법 시행령 제7조의2](https://www.law.go.kr/법령/근로기준법시행령/제7조의2)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| N1 | `{"today":"2026-07-01","baseDate":"2026-07-01","openDays":[0,1,2,3,4,5,6],"crews":[{"count":5}]}` | annualLeaveMonths = #12 | 6월 매일 5명. 연인원 150 / 가동일 30 = 5명. 기준일로부터 연차 판단에 쓰는 월별 구간 12개를 검사. |
| N0 | `{"today":"2026-07-01","baseDate":"2026-07-01","openDays":[0,1,2,3,4,5,6],"crews":[{"count":0}]}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | crews[0].count=0. 스키마의 최솟값은 1. |

## calc_take_home_pay

[국민건강보험법 제76조](https://www.law.go.kr/법령/국민건강보험법/제76조) · [국민건강보험법 시행령 제44조](https://www.law.go.kr/법령/국민건강보험법시행령/제44조) · [노인장기요양보험법 제9조](https://www.law.go.kr/법령/노인장기요양보험법/제9조) · [노인장기요양보험법 시행령 제4조](https://www.law.go.kr/법령/노인장기요양보험법시행령/제4조) · [소득세법 시행령 제189조제1항·별표 2, 2026.2.27. 개정, 제6호 월급여액 표](https://law.go.kr/flDownload.do?bylClsCd=110201&flSeq=163623339&gubun=) · [지방세법 제103조의13](https://www.law.go.kr/법령/지방세법/제103조의13)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| T1 | `{"pay":5000000,"meal":0,"otherNonTax":0,"family":10,"children":0,"ratio":100,"npsExempt":true,"employmentExempt":true,"date":"2026-11-01"}` | 4,679,370원 | 연금·고용 면제. 건강 5,000,000 × 0.0719 / 2 = 179,750. 요양 179,750 × 0.009448 / 0.0719 = 23,620. 세표 가족 10명 106,600, 지방 10,660. 네 금액을 빼면 4,679,370. |
| T2 | `{"pay":4999999,"meal":0,"otherNonTax":0,"family":1,"children":0,"ratio":100,"npsExempt":true,"employmentExempt":true,"date":"2026-11-01"}` | 332,660원 | 세표 4,980천원 이상 5,000천원 미만, 가족 1명. 근로소득세 332,660원. |
| T3 | `{"pay":5000000,"meal":0,"otherNonTax":0,"family":1,"children":0,"ratio":100,"npsExempt":true,"employmentExempt":true,"date":"2026-11-01"}` | 335,470원 | 세표 5,000천원 이상 5,020천원 미만, 가족 1명. 근로소득세 335,470원. |
| T0 | `{"pay":null,"meal":0,"otherNonTax":0,"family":10,"children":0,"ratio":100,"npsExempt":true,"employmentExempt":true,"date":"2026-11-01"}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | pay=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_notice_pay

[근로기준법 제26조](https://www.law.go.kr/법령/근로기준법/제26조) · [근로기준법 시행령 제6조](https://www.law.go.kr/법령/근로기준법시행령/제6조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| P1 | `{"unit":"hour","amount":12000,"dailyHours":8,"hireDate":"2025-01-01","dismissalDate":"2026-07-01","noticed":false}` | 2,880,000원 | 예고 없음. 12,000 × 8 × 30 = 2,880,000. |
| P2 | `{"unit":"hour","amount":12000,"dailyHours":8,"hireDate":"2025-01-01","dismissalDate":"2026-07-01","noticed":true,"noticeDate":"2026-06-02"}` | 2,880,000원 | 29일 전 예고. 지급일수는 30일 전액. 96,000 × 30. |
| P3 | `{"unit":"hour","amount":12000,"dailyHours":8,"hireDate":"2025-01-01","dismissalDate":"2026-07-01","noticed":true,"noticeDate":"2026-06-01"}` | 0원 | 해고일 30일 전 예고. 지급할 예고수당 0원. |
| P0 | `{"unit":"hour","amount":12000,"dailyHours":8,"hireDate":"2025-01-01","dismissalDate":"2026-07-01","noticed":true,"noticeDate":""}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | noticed=true인데 noticeDate가 빈 문자열. 공개 설명이 오류로 지정. |

## calc_leave_pay

[근로기준법 제11조](https://www.law.go.kr/법령/근로기준법/제11조) · [근로기준법 제60조](https://www.law.go.kr/법령/근로기준법/제60조) · [근로기준법 시행령 제6조](https://www.law.go.kr/법령/근로기준법시행령/제6조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| L1 | `{"timing":"employed","fivePlus":true,"weeklyHours":40,"dailyHours":8,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":2},"promotion":"none","asOf":"2026-09-01"}` | 192,000원 | 미사용 2일 × 8 × 12,000. |
| L2 | `{"timing":"employed","fivePlus":true,"weeklyHours":40,"dailyHours":8,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":0.5},"promotion":"none","asOf":"2026-09-01"}` | 48,000원 | 0.5 × 8 × 12,000. |
| L3 | `{"timing":"employed","fivePlus":true,"weeklyHours":40,"dailyHours":8,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":1},"promotion":"none","asOf":"2026-09-01"}` | 96,000원 | 1 × 8 × 12,000. |
| L0 | `{"timing":"employed","fivePlus":true,"weeklyHours":40,"dailyHours":null,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":2},"promotion":"none","asOf":"2026-09-01"}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | dailyHours=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_severance

[근로자퇴직급여 보장법 제4조](https://www.law.go.kr/법령/근로자퇴직급여보장법/제4조) · [근로자퇴직급여 보장법 제8조](https://www.law.go.kr/법령/근로자퇴직급여보장법/제8조) · [근로기준법 제2조](https://www.law.go.kr/법령/근로기준법/제2조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| S1 | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","weeklyHours":15,"wageTotal":9100000}` | 3,000,000원 | 4~6월은 30+31+30=91일. 일평균 9,100,000 / 91 = 100,000. 재직 365일이므로 100,000 × 30. |
| S4 | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","weeklyHours":15,"wageTotal":9100000,"dailyOrdinaryWage":110000}` | 3,300,000원 | 일평균 100,000보다 일통상임금 110,000이 높음. 110,000 × 30. |
| S0 | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","weeklyHours":15,"wageTotal":null}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | wageTotal=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_holiday_pay

[근로기준법 제11조](https://www.law.go.kr/법령/근로기준법/제11조) · [근로기준법 제56조](https://www.law.go.kr/법령/근로기준법/제56조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| H1 | `{"workerType":"monthly","fivePlus":true,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":8,"nightHours":0}` | result.total = 144000 | 2,508,000 / 209 = 12,000. 8 × 12,000 × 1.5. |
| H2 | `{"workerType":"monthly","fivePlus":true,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":9,"nightHours":0}` | result.total = 168000 | 144,000 + 1 × 12,000 × 2. |
| H3 | `{"workerType":"monthly","fivePlus":true,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":9,"nightHours":2}` | result.total = 180000 | 168,000 + 2 × 12,000 × 0.5. 야간 두 시간은 총 근로시간에 포함. |
| H4 | `{"workerType":"monthly","fivePlus":false,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":8,"nightHours":0}` | result.total = 96000 | 4인 사업장. 노동절에 일한 대가 8 × 12,000. 월급에 포함된 유급휴일분과 별도. |
| H0 | `{"workerType":"monthly","fivePlus":true,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":-1,"nightHours":0}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | workedHours=-1. 스키마의 최솟값은 0. |

## calc_pay_proration

[근로기준법 제17조](https://www.law.go.kr/법령/근로기준법/제17조) · [근로기준법 제43조](https://www.law.go.kr/법령/근로기준법/제43조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| R1 | `{"mode":"prorate","month":"2026-07","monthlyPay":3100000,"fivePlus":true,"holidays":[],"method":"CALENDAR","start":"2026-07-16"}` | 1,600,000원 | 회사가 정한 달력일 기준. 입사일 포함 3,100,000 / 31 × 16. |
| R2 | `{"mode":"prorate","month":"2026-07","monthlyPay":3100000,"fivePlus":true,"holidays":[],"method":"CALENDAR","start":"2026-07-30"}` | 200,000원 | 회사가 정한 달력일 기준. 입사일 포함 3,100,000 / 31 × 2. |
| R3 | `{"mode":"prorate","month":"2026-07","monthlyPay":3100000,"fivePlus":true,"holidays":[],"method":"CALENDAR","start":"2026-07-31"}` | 100,000원 | 회사가 정한 달력일 기준. 입사일 포함 3,100,000 / 31 × 1. |
| R0 | `{"mode":"prorate","month":"2026-07","monthlyPay":null,"fivePlus":true,"holidays":[],"method":"CALENDAR","start":"2026-07-16"}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | monthlyPay=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_shutdown_allowance

[근로기준법 제46조](https://www.law.go.kr/법령/근로기준법/제46조) · [근로기준법 시행령 제26조](https://www.law.go.kr/법령/근로기준법시행령/제26조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| U1 | `{"fivePlus":true,"cause":"employer","average":{"source":"direct","daily":150000},"ordinary":{"unit":"day","amount":110000,"dailyHours":8},"days":2,"paidDuring":0}` | 210,000원 | 150,000 × 2 × 0.7. 일액 105,000이 통상임금 110,000 이하. |
| U2 | `{"fivePlus":true,"cause":"employer","average":{"source":"direct","daily":150000},"ordinary":{"unit":"day","amount":100000,"dailyHours":8},"days":2,"paidDuring":0}` | 210,000원, 200,000원 | 일액 105,000이 통상임금 100,000 초과. 두 기준의 이틀분은 각각 210,000원과 200,000원. |
| U3 | `{"fivePlus":true,"cause":"employer","average":{"source":"direct","daily":150000},"ordinary":{"unit":"day","amount":110000,"dailyHours":8},"days":2,"paidDuring":30000}` | 189,000원 | (150,000 × 2 − 30,000) × 0.7. |
| U0 | `{"fivePlus":true,"cause":"employer","average":{"source":"direct","daily":150000},"ordinary":{"unit":"day","amount":110000,"dailyHours":8},"days":null,"paidDuring":0}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | days=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_attendance_rate

[근로기준법 제60조](https://www.law.go.kr/법령/근로기준법/제60조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| A3 | `{"hireDate":"2025-06-01","accrualDate":"2026-06-01","scheduledDays":200}` | status = needs-input | 원인별 일수 미입력. 결근 0으로 간주할 수 없다. |
| A0 | `{"hireDate":"2025-06-01","accrualDate":"2026-06-01","scheduledDays":null,"days":{"absence":40}}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | scheduledDays=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_annual_leave

[근로기준법 제60조](https://www.law.go.kr/법령/근로기준법/제60조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| Y0 | `{"hireDate":null,"asOf":"2025-07-01"}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | hireDate=null. 공개 스키마의 허용 타입에 null이 없다. |

## settle_leave_on_exit

[근로기준법 제60조](https://www.law.go.kr/법령/근로기준법/제60조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| E0 | `{"hireDate":null,"fiscalGrantedTotal":10,"usedOrPaidTotal":3,"hasRecalcClause":false,"endDate":"2025-12-31"}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | hireDate=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_midyear_settlement

[소득세법 제47조](https://www.law.go.kr/법령/소득세법/제47조) · [소득세법 제50조](https://www.law.go.kr/법령/소득세법/제50조) · [소득세법 제55조](https://www.law.go.kr/법령/소득세법/제55조) · [소득세법 제59조](https://www.law.go.kr/법령/소득세법/제59조) · [소득세법 제59조의4](https://www.law.go.kr/법령/소득세법/제59조의4) · [소득세법 제137조](https://www.law.go.kr/법령/소득세법/제137조) · [지방세법 제103조의13](https://www.law.go.kr/법령/지방세법/제103조의13)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| J1 | `{"year":2026,"hasExcludedItem":false,"totalPay":20000000,"nonTaxable":0,"pension":0,"health":0,"longTermCare":0,"employment":0,"paidIncomeTax":0,"paidLocalTax":0}` | 276,750원, 146,750원, 27,670원, 14,670원 | 공제 750만+(2,000만−1,500만)×15%=825만. 과표 2,000만−825만−150만=1,025만. 산출 615,000, 근로소득세액공제 338,250. A 결정세액 276,750, B는 표준세액공제 후 146,750. 기납부 0. 지방 27,675·14,675의 10원 미만을 버린다. |
| J2 | `{"year":2026,"hasExcludedItem":false,"totalPay":20000000,"nonTaxable":0,"pension":0,"health":0,"longTermCare":0,"employment":0,"paidIncomeTax":200000,"paidLocalTax":20000}` | 76,750원, -53,250원, 7,670원, -5,320원 | 공제 750만+(2,000만−1,500만)×15%=825만. 과표 2,000만−825만−150만=1,025만. 산출 615,000, 근로소득세액공제 338,250. A 결정세액 276,750, B는 표준세액공제 후 146,750. A 소득세 +76,750, 지방 +7,675→+7,670. B 소득세 −53,250, 지방 −5,325→−5,320. |
| J3 | `{"year":2026,"hasExcludedItem":false,"totalPay":20000000,"nonTaxable":0,"pension":0,"health":0,"longTermCare":0,"employment":0,"paidIncomeTax":300000,"paidLocalTax":30000}` | -23,250원, -153,250원, -2,320원, -15,320원 | 공제 750만+(2,000만−1,500만)×15%=825만. 과표 2,000만−825만−150만=1,025만. 산출 615,000, 근로소득세액공제 338,250. A 결정세액 276,750, B는 표준세액공제 후 146,750. A 소득세 −23,250, 지방 −2,325→−2,320. B 소득세 −153,250, 지방 −15,325→−15,320. |
| J0 | `{"year":2026,"hasExcludedItem":false,"totalPay":null,"nonTaxable":0,"pension":0,"health":0,"longTermCare":0,"employment":0,"paidIncomeTax":0,"paidLocalTax":0}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | totalPay=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_daily_worker_tax

[소득세법 제47조](https://www.law.go.kr/법령/소득세법/제47조) · [소득세법 제59조](https://www.law.go.kr/법령/소득세법/제59조) · [소득세법 제86조](https://www.law.go.kr/법령/소득세법/제86조) · [소득세법 제129조](https://www.law.go.kr/법령/소득세법/제129조) · [지방세법 제103조의13](https://www.law.go.kr/법령/지방세법/제103조의13) · [국고금 관리법 제47조](https://www.law.go.kr/법령/국고금관리법/제47조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| X1 | `{"dailyWorker":true,"payments":[{"lines":[{"dailyWage":200000,"days":1}]}]}` | 1,350원, 130원 | (200,000−150,000) × 0.06 × 0.45 = 1,350. 지방 135→130. |
| X2 | `{"dailyWorker":true,"payments":[{"lines":[{"dailyWage":187037,"days":1}]}]}` | 0원 | 37,037 × 0.027 = 999.999. 한 번에 지급한 세액이 1,000원 미만이므로 양 세액 0. |
| X3 | `{"dailyWorker":true,"payments":[{"lines":[{"dailyWage":187038,"days":1}]}]}` | 1,000원, 100원 | 37,038 × 0.027 = 1,000.026. 소득세 1,000, 지방 100. |
| X4 | `{"dailyWorker":true,"payments":[{"lines":[{"dailyWage":180000,"days":2}]}]}` | 1,620원, 160원 | 하루 30,000 × 0.027 = 810. 이틀 한 번 지급, 810 × 2 = 1,620. 지방 162→160. |
| X5 | `{"dailyWorker":true,"payments":[{"lines":[{"dailyWage":180000,"days":1}]},{"lines":[{"dailyWage":180000,"days":1}]}]}` | 0원 | 각 지급 건의 세액 810원이 각각 1,000원 미만. 두 번 모두 원천징수 0. |
| X0 | `{"dailyWorker":true,"payments":null}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | payments=null. 공개 스키마의 허용 타입에 null이 없다. |

## calc_retirement_tax

[소득세법 제48조](https://www.law.go.kr/법령/소득세법/제48조) · [소득세법 제55조](https://www.law.go.kr/법령/소득세법/제55조) · [소득세법 제86조](https://www.law.go.kr/법령/소득세법/제86조) · [소득세법 제146조](https://www.law.go.kr/법령/소득세법/제146조) · [지방세법 제103조의13](https://www.law.go.kr/법령/지방세법/제103조의13) · [국고금 관리법 제47조](https://www.law.go.kr/법령/국고금관리법/제47조)

| ID | 전체 입력 | 기대값 | 손계산 또는 입력 검증 근거 |
|---|---|---|---|
| Q1 | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"cash","pay":3000000}` | 32,000원, 3,200원 | 근속 1년. 환산 (300만−100만)×12=2,400만. 공제 800만+1,600만×0.6=1,760만. 640만×0.06/12=32,000, 지방 3,200. |
| Q2 | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"cash","pay":1708000}` | 0원 | 환산 8,496,000. 과표 496,000×0.4=198,400. 198,400×0.06/12=992→990. 현금 원천징수 0. |
| Q3 | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"cash","pay":1708500}` | 1,000원, 100원 | 환산 8,502,000. 과표 502,000×0.4=200,800. 200,800×0.06/12=1,004→1,000. 현금 징수 1,000, 지방 100. |
| Q4 | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"irp","pay":3000000}` | 32,000원, 0원 | Q1과 같은 산출세액 32,000원. 퇴직급여 전액을 연금계좌로 이전하여 이번 원천징수 0원. |
| Q0 | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"cash","pay":null}` | 입력 오류. 오류 코드·문구는 고정하지 않음 | pay=null. 공개 스키마의 허용 타입에 null이 없다. |

## 보류

| ID | 도구 | 입력 | 보류 사유 및 손계산 |
|---|---|---|---|
| D2 | design_contract_wage | `{"payType":"hourly","hourlyWage":14000,"workDays":["월"],"start":"09:00","end":"12:59","breakMinutes":0,"startDate":"2026-06-01","fivePlus":false}` | 하루 지급총액에 끝수를 적용하는 순서 미공개. 239분 × 14,000 / 60 = 55,766과 2/3원. 구성 항목의 반올림 규칙만으로 총액을 확정하기 어렵다. |
| O4 | check_ordinary_wage | `{"date":"2024-12-18","unitHours":209,"items":[{"kind":"base","amount":2508000,"timesPerYear":12,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false},{"kind":"bonus","amount":125400,"timesPerYear":2,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":true,"proRataOnLeave":false}]}` | 재직조건에 대한 전원합의체 판결 전환 경계. 허용된 원문은 법령·고시. 기본급 시간급은 12,000원. 첫날과 다음 날의 조건부 상여금 산입 여부는 각각 보류. |
| O5 | check_ordinary_wage | `{"date":"2024-12-19","unitHours":209,"items":[{"kind":"base","amount":2508000,"timesPerYear":12,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false},{"kind":"bonus","amount":125400,"timesPerYear":2,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":true,"proRataOnLeave":false}]}` | 재직조건에 대한 전원합의체 판결 전환 경계. 허용된 원문은 법령·고시. 기본급 시간급은 12,000원. 첫날과 다음 날의 조건부 상여금 산입 여부는 각각 보류. |
| N2 | count_regular_workers | `{"today":"2026-07-01","baseDate":"2026-07-01","openDays":[0,1,2,3,4,5,6],"crews":[{"count":4},{"count":2,"from":"2026-06-16"}]}` | 5인 적용 판정 필드 미공개. 금액 없음. 4명 15일, 6명 15일. 평균 5명이나 기준 미달일 15/30이므로 5인 규정 미적용. |
| N3 | count_regular_workers | `{"today":"2026-07-01","baseDate":"2026-07-01","openDays":[0,1,2,3,4,5,6],"crews":[{"count":4},{"count":2,"from":"2026-06-15"}]}` | 5인 적용 판정 필드 미공개. 금액 없음. 4명 14일, 6명 16일. 평균 152/30명이고 미달일 14/30이므로 적용. |
| L4 | calc_leave_pay | `{"timing":"employed","fivePlus":false,"weeklyHours":40,"dailyHours":8,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":2},"promotion":"none","asOf":"2026-09-01"}` | 계산 제외 시 무금액 응답 형식 미공개. 상시 4인 사업장. 공개 설명상 법정 연차수당 계산 제외. |
| S2 | calc_severance | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-29","weeklyHours":15,"wageTotal":9100000}` | 지급대상 제외 시 0원과 무금액을 구분할 계약 미공개. 재직 364일. 계속근로 1년 미만. |
| S3 | calc_severance | `{"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","weeklyHours":14,"wageTotal":9100000}` | 주 15시간 미만의 지급대상 제외 응답 형식 미공개. 재직 365일이나 4주 평균 주 14시간. |
| A1 | calc_attendance_rate | `{"hireDate":"2025-06-01","accrualDate":"2026-06-01","scheduledDays":200,"days":{"absence":40}}` | 출근율·발생 일수 키 미공개. 금액 없음. 160/200 = 80%. 15일 발생. |
| A2 | calc_attendance_rate | `{"hireDate":"2025-06-01","accrualDate":"2026-06-01","scheduledDays":200,"days":{"absence":41},"month":{"scheduled":20,"excluded":0,"absent":0}}` | 출근율·월 개근 결과 키 미공개. 금액 없음. 159/200 = 79.5%. 입력한 개근 월은 1일. 나머지 달의 개근 여부는 계산할 수 없다. |
| Y1 | calc_annual_leave | `{"hireDate":"2025-06-01","asOf":"2025-07-01"}` | 누계 일수 필드 미공개. 금액 없음. 개근 1개월, 누계 1일. |
| Y2 | calc_annual_leave | `{"hireDate":"2025-06-01","asOf":"2026-05-31"}` | 누계 일수 필드 미공개. 금액 없음. 첫 1년 마지막 재직일, 월 개근분 누계 11일. |
| Y3 | calc_annual_leave | `{"hireDate":"2025-06-01","asOf":"2026-06-01"}` | 누계 일수 필드 미공개. 금액 없음. 입사 기념일에도 재직. 월 개근 11일 + 연 15일 = 누계 26일. |
| E1 | settle_leave_on_exit | `{"hireDate":"2025-01-01","fiscalGrantedTotal":10,"usedOrPaidTotal":3,"hasRecalcClause":false,"endDate":"2025-12-31"}` | 정산 일수 필드 미공개. 금액 없음. 공개 규칙 max(11,10) − 3 = 8일. |
| E2 | settle_leave_on_exit | `{"hireDate":"2025-01-01","fiscalGrantedTotal":10,"usedOrPaidTotal":3,"hasRecalcClause":false,"endDate":"2026-01-01"}` | 정산 일수 필드 미공개. 금액 없음. 하루 더 재직해 입사일 기준 26일. max(26,10) − 3 = 23일. |
| E3 | settle_leave_on_exit | `{"hireDate":"2025-01-01","fiscalGrantedTotal":28,"usedOrPaidTotal":3,"hasRecalcClause":false,"endDate":"2026-01-01"}` | 정산 일수 필드 미공개. 금액 없음. 재산정 조항 없음. max(26,28) − 3 = 25일. |
