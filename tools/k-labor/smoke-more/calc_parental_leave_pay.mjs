// calc_parental_leave_pay 스모크 — 기대값은 tests/unit/calc-parental-leave-pay.test.ts 의 값을 그대로 옮겼다. 입력은 전부 합성 값.
export default async function (callNew, check) {
  const N = 'calc_parental_leave_pay';

  // 2026 일·가정 양립 매뉴얼 예시: 월 300만·2026-04-22 시작·우선지원 → 30일마다 220만, 회사 차액 732,258 · 767,742
  const m = await callNew(N, { kind: 'maternity', monthlyOrdinaryWage: 3_000_000, startDate: '2026-04-22', priorityFirm: true, birthType: 'single', insuredDays180: true });
  const t = m.result?.totals;
  check(`parental 출산전후 300만 = 고용보험 6,600,000 · 회사 1,500,000(${m.headline?.[1]})`,
    m.ok && t?.insurance === 6_600_000 && t.employerPay === 1_500_000 && m.result.blocks[0].employerPay === 732_258 && m.result.blocks[1].employerPay === 767_742);

  // 2027 상한 미확정: 상한보다 높은 통상임금은 금액 없이 미확정
  const u = await callNew(N, { kind: 'maternity', monthlyOrdinaryWage: 5_000_000, startDate: '2026-12-01', priorityFirm: true, birthType: 'single', insuredDays180: true });
  check(`parental 2027 상한 미확정(${u.headline?.[1]})`, u.ok && u.result?.totals?.insurance === null && u.result.unconfirmed.length > 0);

  const e = await callNew(N, { kind: 'maternity', monthlyOrdinaryWage: 2_156_880, startDate: '2026-12-01', priorityFirm: true, birthType: 'single', insuredDays180: true, estimate2027: true });
  check('parental 2027 참고 추정 분리', e.ok && e.result?.totals?.insurance === null && e.result?.scenario?.status === 'estimate'
    && e.result.scenario.estimatedTotals.insurance === 6_470_640 && e.headline?.some((line) => line.includes('실제 지급액이 아닙니다') && line.includes('6,470,640원')));

  // 배우자 출산휴가 2026: 월 300만·15일 → 1,263,150
  const s = await callNew(N, { kind: 'spouse', monthlyOrdinaryWage: 3_000_000, startDate: '2026-03-02', priorityFirm: true, leaveDays: 15, insuredDays180: true });
  check(`parental 배우자 15일 1,263,150(${s.headline?.[1]})`, s.ok && s.result?.totals?.insurance === 1_263_150);

  // 육아휴직 12개월: 월 300만 → 250·250·250·200·200·200 + 160×6 = 23,100,000
  const p = await callNew(N, { kind: 'parental', monthlyOrdinaryWage: 3_000_000, startDate: '2026-01-01', endDate: '2026-12-31', parentalMode: 'normal', insuredDays180: true });
  check(`parental 육아휴직 12개월 23,100,000(${p.headline?.[1]})`, p.ok && p.result?.totals?.insurance === 23_100_000);

  // 빠진 사실은 needs, 금액 없음
  const n = await callNew(N, {});
  check(`parental needs 3개(${n.needs?.map((x) => x.key).join(',')})`, n.ok && n.needs?.length === 3 && n.result?.totals?.insurance == null);

  // 날짜 형식이 틀리면 거절
  const bad = await callNew(N, { kind: 'maternity', monthlyOrdinaryWage: 3_000_000, startDate: '2026-4-22' });
  check(`parental 날짜 형식 거절(${bad.error})`, bad.ok === false && /YYYY-MM-DD/.test(bad.error ?? ''));
}
