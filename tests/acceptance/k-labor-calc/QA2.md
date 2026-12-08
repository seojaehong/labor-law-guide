```ts
import { describe, expect, it } from "vitest";
import { tools, type ToolResult } from "./public-call";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function publicValues(value: unknown, key: string): unknown[] {
  if (Array.isArray(value)) return value.flatMap(item => publicValues(item, key));
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([name, child]) =>
    name === key ? [child] : publicValues(child, key));
}

function assertField(r: ToolResult, name: string, expected: unknown) {
  if (name.includes(".")) {
    expect(r.data).toHaveProperty(name, expected);
    return;
  }
  expect(publicValues(r.data, name)).toContain(expected);
}

function assertMoney(text: string, won: number) {
  const normalized = text.normalize("NFKC").replace(/−/g, "-")
    .replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1");
  const literal = String(won);
  const signed = new RegExp("(?<![\\d.,+\\-])" + (won >= 0 ? "\\+?" : "") +
    literal + "(?:\\.0+)?(?![\\d.,](?=\\d)|\\d)");
  if (won < 0 && !signed.test(normalized)) {
    const magnitude = String(-won);
    const refund = new RegExp("(?:환급|돌려받)\\s*[:(]?\\s*" + magnitude +
      "\\s*원|" + "(?<![\\d.,-])" + magnitude + "\\s*원\\s*(?:환급|돌려받)");
    expect(normalized).toMatch(refund);
  } else if (won === 0) {
    expect(normalized).toMatch(/(?<![\d.,+-])0(?:\.0+)?\s*원|(?:세액|세금|소득세|수당|징수)[^:\n]{0,10}["']?\s*[:=]\s*0(?![\d.])/);
  } else {
    expect(normalized).toMatch(signed);
  }
}

async function assertInvalid(invoke: () => Promise<ToolResult>) {
  let r: ToolResult;
  try {
    r = await invoke();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = isRecord(error) ? error.code : undefined;
    if (code === -32602 || /invalid (?:arguments?|params|input)|validation error|입력.{0,8}오류/i.test(message)) return;
    throw error;
  }
  const diagnostic = /invalid (?:arguments?|params|input)|validation error|입력.{0,8}오류|형식.{0,8}(?:잘못|오류)/i;
  expect(r.isError || r.data.ok === false || diagnostic.test(r.text)).toBe(true);
}

describe("design_contract_wage", () => {
  it("D1", async () => {
    const r = await tools().call("design_contract_wage", {"payType":"hourly","hourlyWage":14000,"workDays":["월"],"start":"09:00","end":"12:00","breakMinutes":0,"startDate":"2026-06-01","fivePlus":false});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 42000);
  });
  it("D3", async () => {
    const r = await tools().call("design_contract_wage", {"payType":"hourly","hourlyWage":14000,"workDays":["월"],"start":"09:00","end":"13:30","breakMinutes":30,"startDate":"2026-06-01","fivePlus":false});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 63000);
  });
  it("D4", async () => {
    const r = await tools().call("design_contract_wage", {"payType":"hourly","hourlyWage":14000,"workDays":["월"],"start":"09:00","end":"12:30","breakMinutes":0,"startDate":"2026-06-01","fivePlus":false});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 49000);
  });
  it("D0", async () => {
    await assertInvalid(() => tools().call("design_contract_wage", {"payType":"hourly","hourlyWage":14000,"workDays":null,"start":"09:00","end":"12:00","breakMinutes":0,"startDate":"2026-06-01","fivePlus":false}));
  });
});

describe("check_ordinary_wage", () => {
  it("O1", async () => {
    const r = await tools().call("check_ordinary_wage", {"date":"2026-06-01","unitHours":209,"items":[{"kind":"base","amount":2508000,"timesPerYear":12,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 12000);
  });
  it("O2", async () => {
    const r = await tools().call("check_ordinary_wage", {"date":"2026-06-01","unitHours":209,"items":[{"kind":"base","amount":2508000,"timesPerYear":12,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false},{"kind":"bonus","amount":125400,"timesPerYear":2,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 12100);
  });
  it("O3", async () => {
    const r = await tools().call("check_ordinary_wage", {"date":"2026-06-01","unitHours":200,"items":[{"kind":"base","amount":2508000,"timesPerYear":12,"regular":"yes","uniform":"yes","forWork":"yes","employedOnPayday":false}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 12540);
  });
  it("O0", async () => {
    await assertInvalid(() => tools().call("check_ordinary_wage", {"date":"2026-06-01","unitHours":209,"items":[]}));
  });
});

describe("calc_wage_delay_interest", () => {
  it("I1", async () => {
    const r = await tools().call("calc_wage_delay_interest", {"employed":true,"items":[{"kind":"periodic","amount":365000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-10"}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.total", 0);
  });
  it("I2", async () => {
    const r = await tools().call("calc_wage_delay_interest", {"employed":true,"items":[{"kind":"periodic","amount":365000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-11"}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.total", 200);
  });
  it("I3", async () => {
    const r = await tools().call("calc_wage_delay_interest", {"employed":true,"items":[{"kind":"periodic","amount":365000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-20"}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.total", 2000);
  });
  it("I4", async () => {
    const r = await tools().call("calc_wage_delay_interest", {"employed":true,"items":[{"kind":"periodic","amount":3000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-11"},{"kind":"periodic","amount":3000,"periodicPayDate":"2026-06-10","paidDate":"2026-06-11"}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.total", 2);
  });
  it("I0", async () => {
    await assertInvalid(() => tools().call("calc_wage_delay_interest", {"employed":true,"items":[]}));
  });
});

describe("check_monthly_pay", () => {
  it("M1", async () => {
    const r = await tools().call("check_monthly_pay", {"scenario":"ABSENCE_DEDUCTION","policy":"ABSENCE_HOUR","basisDocumented":true,"hourly_rate":12000,"unpaid_absence_hours":2,"scheduled_workday_confirmed":true,"paid_leave_or_holiday":false,"pay_period_start":"2026-06-01","pay_period_end":"2026-06-30","payslip_absence_deduction":24000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "status", "MATCH");
    assertField(r, "confirmed", true);
  });
  it("M2", async () => {
    const r = await tools().call("check_monthly_pay", {"scenario":"ABSENCE_DEDUCTION","policy":"ABSENCE_HOUR","basisDocumented":true,"hourly_rate":12000,"unpaid_absence_hours":2,"scheduled_workday_confirmed":true,"paid_leave_or_holiday":false,"pay_period_start":"2026-06-01","pay_period_end":"2026-06-30","payslip_absence_deduction":24170});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 170);
  });
  it("M3", async () => {
    const r = await tools().call("check_monthly_pay", {"scenario":"ABSENCE_DEDUCTION","policy":"ABSENCE_HOUR","basisDocumented":true,"hourly_rate":12000,"unpaid_absence_hours":2,"scheduled_workday_confirmed":true,"paid_leave_or_holiday":false,"pay_period_start":"2026-06-01","pay_period_end":"2026-06-30","payslip_absence_deduction":23880});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, -120);
  });
  it("M0", async () => {
    await assertInvalid(() => tools().call("check_monthly_pay", {"scenario":null,"policy":"ABSENCE_HOUR","basisDocumented":true,"hourly_rate":12000,"unpaid_absence_hours":2,"scheduled_workday_confirmed":true,"paid_leave_or_holiday":false,"pay_period_start":"2026-06-01","pay_period_end":"2026-06-30","payslip_absence_deduction":24000}));
  });
});

describe("calc_childcare_reduction_pay", () => {
  it("C1", async () => {
    const r = await tools().call("calc_childcare_reduction_pay", {"monthlyOrdinaryWage":2000000,"weeklyHoursBefore":40,"weeklyHoursAfter":30,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 500000);
  });
  it("C2", async () => {
    const r = await tools().call("calc_childcare_reduction_pay", {"monthlyOrdinaryWage":2000000,"weeklyHoursBefore":40,"weeklyHoursAfter":31,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 450000);
  });
  it("C3", async () => {
    const r = await tools().call("calc_childcare_reduction_pay", {"monthlyOrdinaryWage":2000000,"weeklyHoursBefore":40,"weeklyHoursAfter":29,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 540000);
  });
  it("C4", async () => {
    const r = await tools().call("calc_childcare_reduction_pay", {"monthlyOrdinaryWage":3000000,"weeklyHoursBefore":40,"weeklyHoursAfter":29,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 665000);
  });
  it("C0", async () => {
    await assertInvalid(() => tools().call("calc_childcare_reduction_pay", {"monthlyOrdinaryWage":2000000,"weeklyHoursBefore":null,"weeklyHoursAfter":30,"startDate":"2026-06-01","endDate":"2026-06-30","currentlyInsured":true,"insuredDays180":true,"childEligible":true,"maternityOverlapDays":0,"priorUseDays":0}));
  });
});

describe("check_min_wage", () => {
  it("V1", async () => {
    const r = await tools().call("check_min_wage", {"unit":"day","dailyHours":8,"year":2026,"amount":96000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 12000);
  });
  it("V2", async () => {
    const r = await tools().call("check_min_wage", {"unit":"day","dailyHours":8,"year":2026,"amount":82552});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 10319);
  });
  it("V3", async () => {
    const r = await tools().call("check_min_wage", {"unit":"day","dailyHours":8,"year":2026,"amount":82560});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 10320);
  });
  it("V4", async () => {
    const r = await tools().call("check_min_wage", {"unit":"day","dailyHours":8,"year":2026,"amount":82568});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 10321);
  });
  it("V0", async () => {
    await assertInvalid(() => tools().call("check_min_wage", {"unit":"day","dailyHours":8,"year":2026,"amount":null}));
  });
});

describe("calc_weekly_holiday_pay", () => {
  it("W1", async () => {
    const r = await tools().call("calc_weekly_holiday_pay", {"hourlyWage":12000,"weeklyHours":40,"fullTimeDays":5,"fullAttendance":true,"joinedMidWeek":false,"endsBeforeWeekEnd":false});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "amount", 96000);
  });
  it("W2", async () => {
    const r = await tools().call("calc_weekly_holiday_pay", {"hourlyWage":12000,"weeklyHours":14,"fullTimeDays":5,"fullAttendance":true,"joinedMidWeek":false,"endsBeforeWeekEnd":false});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "amount", 0);
  });
  it("W3", async () => {
    const r = await tools().call("calc_weekly_holiday_pay", {"hourlyWage":12000,"weeklyHours":15,"fullTimeDays":5,"fullAttendance":true,"joinedMidWeek":false,"endsBeforeWeekEnd":false});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "amount", 36000);
  });
  it("W4", async () => {
    const r = await tools().call("calc_weekly_holiday_pay", {"hourlyWage":12000,"weeklyHours":40,"fullTimeDays":5,"fullAttendance":false,"joinedMidWeek":false,"endsBeforeWeekEnd":false});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "amount", 0);
  });
  it("W0", async () => {
    await assertInvalid(() => tools().call("calc_weekly_holiday_pay", {"hourlyWage":12000,"weeklyHours":null,"fullTimeDays":5,"fullAttendance":true,"joinedMidWeek":false,"endsBeforeWeekEnd":false}));
  });
});

describe("count_regular_workers", () => {
  it("N1", async () => {
    const r = await tools().call("count_regular_workers", {"today":"2026-07-01","baseDate":"2026-07-01","openDays":[0,1,2,3,4,5,6],"crews":[{"count":5}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);

    const annualLeaveMonths = r.data.annualLeaveMonths;
    if (!isRecord(annualLeaveMonths) || !Array.isArray(annualLeaveMonths.months)) {
      throw new Error("Expected annualLeaveMonths.months to be an array");
    }
    expect(annualLeaveMonths.months).toHaveLength(12);
    for (const month of annualLeaveMonths.months) {
      expect(month).toHaveProperty("covered", true);
    }
  });
  it("N2", async () => {
    const r = await tools().call("count_regular_workers", {"today":"2026-07-01","baseDate":"2026-07-01","openDays":[0,1,2,3,4,5,6],"crews":[{"count":4},{"count":2,"from":"2026-06-16"}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "baseDate.covered", false);
  });
  it("N3", async () => {
    const r = await tools().call("count_regular_workers", {"today":"2026-07-01","baseDate":"2026-07-01","openDays":[0,1,2,3,4,5,6],"crews":[{"count":4},{"count":2,"from":"2026-06-15"}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "baseDate.covered", true);
  });
  it("N0", async () => {
    await assertInvalid(() => tools().call("count_regular_workers", {"today":"2026-07-01","baseDate":"2026-07-01","openDays":[0,1,2,3,4,5,6],"crews":[{"count":0}]}));
  });
});

describe("calc_take_home_pay", () => {
  it("T1", async () => {
    const r = await tools().call("calc_take_home_pay", {"pay":5000000,"meal":0,"otherNonTax":0,"family":10,"children":0,"ratio":100,"npsExempt":true,"employmentExempt":true,"date":"2026-11-01"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.ltc", 23610);
    assertField(r, "result.takeHome", 4679380);
  });
  it("T2", async () => {
    const r = await tools().call("calc_take_home_pay", {"pay":4999999,"meal":0,"otherNonTax":0,"family":1,"children":0,"ratio":100,"npsExempt":true,"employmentExempt":true,"date":"2026-11-01"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 332660);
  });
  it("T3", async () => {
    const r = await tools().call("calc_take_home_pay", {"pay":5000000,"meal":0,"otherNonTax":0,"family":1,"children":0,"ratio":100,"npsExempt":true,"employmentExempt":true,"date":"2026-11-01"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 335470);
  });
  it("T0", async () => {
    await assertInvalid(() => tools().call("calc_take_home_pay", {"pay":null,"meal":0,"otherNonTax":0,"family":10,"children":0,"ratio":100,"npsExempt":true,"employmentExempt":true,"date":"2026-11-01"}));
  });
});

describe("calc_notice_pay", () => {
  const p3Input = {
    unit: "hour",
    amount: 12000,
    dailyHours: 8,
    hireDate: "2025-01-01",
    dismissalDate: "2026-07-01",
    noticed: true,
    noticeDate: "2026-06-01",
  } as const;

  it("P1", async () => {
    const r = await tools().call("calc_notice_pay", {"unit":"hour","amount":12000,"dailyHours":8,"hireDate":"2025-01-01","dismissalDate":"2026-07-01","noticed":false});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 2880000);
  });
  it("P2", async () => {
    const r = await tools().call("calc_notice_pay", {"unit":"hour","amount":12000,"dailyHours":8,"hireDate":"2025-01-01","dismissalDate":"2026-07-01","noticed":true,"noticeDate":"2026-06-02"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 2880000);
  });
  it("P3", async () => {
    const r = await tools().call("calc_notice_pay", p3Input);
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    expect(r.data).toHaveProperty("amount", 0);
  });
  it("P3-basis", async () => {
    const r = await tools().call("calc_notice_pay", p3Input);
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);

    const basis = r.data.basis;
    if (!Array.isArray(basis) || basis.length === 0) {
      throw new Error("Expected basis to contain the applicable legal grounds");
    }
    for (const entry of basis) {
      expect(typeof entry).toBe("string");
      expect(entry).not.toMatch(/제\s*26\s*조\s*단서\s*제\s*1\s*호/);
    }
  });
  it("P0", async () => {
    await assertInvalid(() => tools().call("calc_notice_pay", {"unit":"hour","amount":12000,"dailyHours":8,"hireDate":"2025-01-01","dismissalDate":"2026-07-01","noticed":true,"noticeDate":""}));
  });
});

describe("calc_leave_pay", () => {
  it("L1", async () => {
    const r = await tools().call("calc_leave_pay", {"timing":"employed","fivePlus":true,"weeklyHours":40,"dailyHours":8,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":2},"promotion":"none","asOf":"2026-09-01"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 192000);
  });
  it("L2", async () => {
    const r = await tools().call("calc_leave_pay", {"timing":"employed","fivePlus":true,"weeklyHours":40,"dailyHours":8,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":0.5},"promotion":"none","asOf":"2026-09-01"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 48000);
  });
  it("L3", async () => {
    const r = await tools().call("calc_leave_pay", {"timing":"employed","fivePlus":true,"weeklyHours":40,"dailyHours":8,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":1},"promotion":"none","asOf":"2026-09-01"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 96000);
  });
  it("L0", async () => {
    await assertInvalid(() => tools().call("calc_leave_pay", {"timing":"employed","fivePlus":true,"weeklyHours":40,"dailyHours":null,"rate":{"basis":"ordinary-wage","unit":"hour","amount":12000},"days":{"source":"unused","unusedDays":2},"promotion":"none","asOf":"2026-09-01"}));
  });
});

describe("calc_severance", () => {
  it("S1", async () => {
    const r = await tools().call("calc_severance", {"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","weeklyHours":15,"wageTotal":9100000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 3000000);
  });
  it("S4", async () => {
    const r = await tools().call("calc_severance", {"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","weeklyHours":15,"wageTotal":9100000,"dailyOrdinaryWage":110000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 3300000);
  });
  it("S0", async () => {
    await assertInvalid(() => tools().call("calc_severance", {"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","weeklyHours":15,"wageTotal":null}));
  });
});

describe("calc_holiday_pay", () => {
  it("H1", async () => {
    const r = await tools().call("calc_holiday_pay", {"workerType":"monthly","fivePlus":true,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":8,"nightHours":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.total", 144000);
  });
  it("H2", async () => {
    const r = await tools().call("calc_holiday_pay", {"workerType":"monthly","fivePlus":true,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":9,"nightHours":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.total", 168000);
  });
  it("H3", async () => {
    const r = await tools().call("calc_holiday_pay", {"workerType":"monthly","fivePlus":true,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":9,"nightHours":2});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.total", 180000);
  });
  it("H4", async () => {
    const r = await tools().call("calc_holiday_pay", {"workerType":"monthly","fivePlus":false,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":8,"nightHours":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.total", 96000);
  });
  it("H0", async () => {
    await assertInvalid(() => tools().call("calc_holiday_pay", {"workerType":"monthly","fivePlus":true,"holidayKind":"labor_day","monthlyPay":2508000,"monthlyHours":209,"workedHours":-1,"nightHours":0}));
  });
});

describe("calc_pay_proration", () => {
  it("R1", async () => {
    const r = await tools().call("calc_pay_proration", {"mode":"prorate","month":"2026-07","monthlyPay":3100000,"fivePlus":true,"holidays":[],"method":"CALENDAR","start":"2026-07-16"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 1600000);
  });
  it("R2", async () => {
    const r = await tools().call("calc_pay_proration", {"mode":"prorate","month":"2026-07","monthlyPay":3100000,"fivePlus":true,"holidays":[],"method":"CALENDAR","start":"2026-07-30"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 200000);
  });
  it("R3", async () => {
    const r = await tools().call("calc_pay_proration", {"mode":"prorate","month":"2026-07","monthlyPay":3100000,"fivePlus":true,"holidays":[],"method":"CALENDAR","start":"2026-07-31"});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 100000);
  });
  it("R0", async () => {
    await assertInvalid(() => tools().call("calc_pay_proration", {"mode":"prorate","month":"2026-07","monthlyPay":null,"fivePlus":true,"holidays":[],"method":"CALENDAR","start":"2026-07-16"}));
  });
});

describe("calc_shutdown_allowance", () => {
  it("U1", async () => {
    const r = await tools().call("calc_shutdown_allowance", {"fivePlus":true,"cause":"employer","average":{"source":"direct","daily":150000},"ordinary":{"unit":"day","amount":110000,"dailyHours":8},"days":2,"paidDuring":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 210000);
  });
  it("U2", async () => {
    const r = await tools().call("calc_shutdown_allowance", {"fivePlus":true,"cause":"employer","average":{"source":"direct","daily":150000},"ordinary":{"unit":"day","amount":100000,"dailyHours":8},"days":2,"paidDuring":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 210000);
    assertMoney(r.text, 200000);
  });
  it("U3", async () => {
    const r = await tools().call("calc_shutdown_allowance", {"fivePlus":true,"cause":"employer","average":{"source":"direct","daily":150000},"ordinary":{"unit":"day","amount":110000,"dailyHours":8},"days":2,"paidDuring":30000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 189000);
  });
  it("U0", async () => {
    await assertInvalid(() => tools().call("calc_shutdown_allowance", {"fivePlus":true,"cause":"employer","average":{"source":"direct","daily":150000},"ordinary":{"unit":"day","amount":110000,"dailyHours":8},"days":null,"paidDuring":0}));
  });
});

describe("calc_attendance_rate", () => {
  it("A3", async () => {
    const r = await tools().call("calc_attendance_rate", {"hireDate":"2025-06-01","accrualDate":"2026-06-01","scheduledDays":200});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "status", "needs-input");
  });
  it("A0", async () => {
    await assertInvalid(() => tools().call("calc_attendance_rate", {"hireDate":"2025-06-01","accrualDate":"2026-06-01","scheduledDays":null,"days":{"absence":40}}));
  });
});

describe("calc_annual_leave", () => {
  it("Y0", async () => {
    await assertInvalid(() => tools().call("calc_annual_leave", {"hireDate":null,"asOf":"2025-07-01"}));
  });
});

describe("settle_leave_on_exit", () => {
  it("E0", async () => {
    await assertInvalid(() => tools().call("settle_leave_on_exit", {"hireDate":null,"fiscalGrantedTotal":10,"usedOrPaidTotal":3,"hasRecalcClause":false,"endDate":"2025-12-31"}));
  });
});

describe("calc_midyear_settlement", () => {
  it("J1", async () => {
    const r = await tools().call("calc_midyear_settlement", {"year":2026,"hasExcludedItem":false,"totalPay":20000000,"nonTaxable":0,"pension":0,"health":0,"longTermCare":0,"employment":0,"paidIncomeTax":0,"paidLocalTax":0});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 276750);
    assertMoney(r.text, 146750);
    assertMoney(r.text, 27670);
    assertMoney(r.text, 14670);
  });
  it("J2", async () => {
    const r = await tools().call("calc_midyear_settlement", {"year":2026,"hasExcludedItem":false,"totalPay":20000000,"nonTaxable":0,"pension":0,"health":0,"longTermCare":0,"employment":0,"paidIncomeTax":200000,"paidLocalTax":20000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 76750);
    assertMoney(r.text, -53250);
    assertMoney(r.text, 7670);
    assertMoney(r.text, -5320);
  });
  it("J3", async () => {
    const r = await tools().call("calc_midyear_settlement", {"year":2026,"hasExcludedItem":false,"totalPay":20000000,"nonTaxable":0,"pension":0,"health":0,"longTermCare":0,"employment":0,"paidIncomeTax":300000,"paidLocalTax":30000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, -23250);
    assertMoney(r.text, -153250);
    assertMoney(r.text, -2320);
    assertMoney(r.text, -15320);
  });
  it("J0", async () => {
    await assertInvalid(() => tools().call("calc_midyear_settlement", {"year":2026,"hasExcludedItem":false,"totalPay":null,"nonTaxable":0,"pension":0,"health":0,"longTermCare":0,"employment":0,"paidIncomeTax":0,"paidLocalTax":0}));
  });
});

describe("calc_daily_worker_tax", () => {
  it("X1", async () => {
    const r = await tools().call("calc_daily_worker_tax", {"dailyWorker":true,"payments":[{"lines":[{"dailyWage":200000,"days":1}]}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 1350);
    assertMoney(r.text, 130);
  });
  it("X2", async () => {
    const r = await tools().call("calc_daily_worker_tax", {"dailyWorker":true,"payments":[{"lines":[{"dailyWage":187037,"days":1}]}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 0);
  });
  it("X3", async () => {
    const r = await tools().call("calc_daily_worker_tax", {"dailyWorker":true,"payments":[{"lines":[{"dailyWage":187038,"days":1}]}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 1000);
    assertMoney(r.text, 100);
  });
  it("X4", async () => {
    const r = await tools().call("calc_daily_worker_tax", {"dailyWorker":true,"payments":[{"lines":[{"dailyWage":180000,"days":2}]}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 1620);
    assertMoney(r.text, 160);
  });
  it("X5", async () => {
    const r = await tools().call("calc_daily_worker_tax", {"dailyWorker":true,"payments":[{"lines":[{"dailyWage":180000,"days":1}]},{"lines":[{"dailyWage":180000,"days":1}]}]});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 0);
  });
  it("X0", async () => {
    await assertInvalid(() => tools().call("calc_daily_worker_tax", {"dailyWorker":true,"payments":null}));
  });
});

describe("calc_retirement_tax", () => {
  it("Q1", async () => {
    const r = await tools().call("calc_retirement_tax", {"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"cash","pay":3000000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 32000);
    assertMoney(r.text, 3200);
  });
  it("Q2", async () => {
    const r = await tools().call("calc_retirement_tax", {"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"cash","pay":1708000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 0);
  });
  it("Q3", async () => {
    const r = await tools().call("calc_retirement_tax", {"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"cash","pay":1708500});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertMoney(r.text, 1000);
    assertMoney(r.text, 100);
  });
  it("Q4", async () => {
    const r = await tools().call("calc_retirement_tax", {"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"irp","pay":3000000});
    expect(r.isError).toBe(false);
    expect(r.data.ok).not.toBe(false);
    assertField(r, "result.incomeTax", 32000);
    assertField(r, "withholding.total", 0);
  });
  it("Q0", async () => {
    await assertInvalid(() => tools().call("calc_retirement_tax", {"hireDate":"2025-07-01","lastWorkDate":"2026-06-30","payout":"cash","pay":null}));
  });
});
```

| 사례 | 변경한 단언 | 기대값 근거와 관찰 결과 |
|---|---|---|
| P3 | 최상위 `amount`가 숫자 `0`인지 검사 | 해고일인 7월 1일보다 30일 앞선 6월 1일에 예고했다. 관찰 원문의 `amount`와 일치한다. |
| **P3-basis** | P3와 같은 입력으로 `basis`의 각 항목에서 `제26조 단서 제1호` 인용을 검사 | 18개월 근속자에게 3개월 미만 예외는 적용되지 않는다. **관찰 원문의 세 번째 항목에 해당 조항이 있어 이 시험은 실패한다.** P3의 금액 판정은 독립적으로 확인할 수 있다. |
| Q4 | `result.incomeTax === 32000`과 `withholding.total === 0`을 각각 검사 | Q1과 같은 조건으로 산출한 퇴직소득세는 32,000원이다. 퇴직급여 전액을 IRP로 이전하므로 지급 시 원천징수액(지급할 때 떼는 세금)은 0원이다. 두 필드 모두 관찰값과 일치한다. |
| T1 | `result.ltc === 23610`과 `result.takeHome === 4679380`을 각각 검사 | 179,750원 × 13.14% = 23,619.15원에서 10원 미만을 버리면 23,610원이다. 5,000,000 − 179,750 − 23,610 − 106,600 − 10,660 = **4,679,380원**이다. |
| N1 | `annualLeaveMonths.months`가 길이 12인 배열이고 각 월의 `covered`가 `true`인지 검사 | 계속 근무한 5명이 매일 일하므로 12개월 모두 적용된다. 관찰 원문은 배열 중간에서 끊겨 전체 12개 항목은 재실행 시 확인해야 한다. |
| N2 | 보류에서 자동 시험으로 전환. `baseDate.covered === false` | 4명인 날 15일, 6명인 날 15일이다. 평균은 5명이지만 5명 미만인 날이 가동일의 절반인 15/30이므로 미적용이다. |
| N3 | 보류에서 자동 시험으로 전환. `baseDate.covered === true` | 4명인 날 14일, 6명인 날 16일이다. 평균은 152/30명이고 5명 미만인 날은 14/30으로 절반 미만이므로 적용된다. |

총 **84개 시험**이다. 기존 81건 중 4건을 보정하고 결함 시험 1건과 보류 사례 2건을 추가해 보류는 14건 남았다. 읽기 전용 환경이어서 `result.md` 본문을 답변으로 제공하며, 84건의 Vitest 재실행 결과는 미확인이다.