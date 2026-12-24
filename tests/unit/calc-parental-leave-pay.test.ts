// 출산전후휴가·유산·사산휴가·배우자 출산휴가 급여(고용보험법 제75조·제76조, 시행령 제101조·제104조)와 육아휴직 급여(시행령 제95조·제95조의3·제98조).
// 기대값은 업무편람(2025)·일가정양립 매뉴얼(2026)의 예시를 그대로 옮기거나 그 식으로 손으로 셌다. 입력은 전부 합성 값.
import { describe, expect, it } from 'vitest';
import { calcParentalLeavePay, MATERNITY_CAP_RULES, SPOUSE_CAP_RULES } from '@/lib/calc/parental-leave-pay';
import type { Need } from '@/lib/calc/needs';
import { bannedHits } from '@/lib/tool-kit/banned';
import { registerCalc, calcTools, calcRemoteSafe, calcRemoteHeld } from '../../tools/k-labor/groups/calc.mjs';

type Handler = (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
const hs: Record<string, Handler> = {};
const cfgs: Record<string, { title?: string; description?: string; inputSchema?: Record<string, { description?: string }> }> = {};
registerCalc({ registerTool: (n: string, c: (typeof cfgs)[string], h: Handler) => { hs[n] = h; cfgs[n] = c; } });
const TOOL = 'calc_parental_leave_pay';
const mcp = async (a: Record<string, unknown>) => JSON.parse((await hs[TOOL](a)).content[0].text);
const won = /\d{1,3}(,\d{3})+원/;

const MAT = { kind: 'maternity' as const, birthType: 'single' as const, priorityFirm: true, monthlyOrdinaryWage: 3_000_000, startDate: '2026-04-22' };

describe('상한 표', () => {
  it('2026년 출산전후휴가 30일 상한 220만원, 배우자 20일 1,684,210원 — 2027년은 미확정(null)', () => {
    expect(MATERNITY_CAP_RULES.find((r) => r.from === '2026-01-01')!.cap).toBe(2_200_000);
    expect(MATERNITY_CAP_RULES.find((r) => r.from === '2027-01-01')!.cap).toBeNull();
    expect(SPOUSE_CAP_RULES.find((r) => r.from === '2026-01-01')!.cap).toBe(1_684_210);
    expect(SPOUSE_CAP_RULES.find((r) => r.from === '2025-02-23')!.cap).toBe(1_607_650);
  });
});

describe('출산전후휴가 급여 — 매뉴얼(2026) 40쪽 사례', () => {
  it('우선지원·통상임금 300만·2026. 4. 22. 시작 → 고용보험 30일마다 220만원, 회사 차액 732,258원·767,742원·0원', () => {
    const r = calcParentalLeavePay(MAT);
    expect(r.status).toBe('ok');
    expect(r.needs).toEqual([]);
    expect(r.period).toEqual({ from: '2026-04-22', to: '2026-07-20', days: 90 });
    expect(r.blocks.map((b) => [b.from, b.to, b.insurance, b.employerPay])).toEqual([
      ['2026-04-22', '2026-05-21', 2_200_000, 732_258],
      ['2026-05-22', '2026-06-20', 2_200_000, 767_742],
      ['2026-06-21', '2026-07-20', 2_200_000, 0],
    ]);
    expect(r.blocks.every((b) => b.capped)).toBe(true);
    expect(r.totals).toEqual({ insurance: 6_600_000, employerPay: 1_500_000, worker: 8_100_000 });
    expect(r.sources.join(' ')).toMatch(/제2025-124호/);
  });

  it('우선지원대상기업이 아니면 첫 60일은 회사가 통상임금 전액, 고용보험은 마지막 30일 220만원만', () => {
    const r = calcParentalLeavePay({ ...MAT, priorityFirm: false });
    expect(r.blocks.map((b) => [b.insurance, b.employerPay])).toEqual([[0, 2_932_258], [0, 2_967_742], [2_200_000, 0]]);
    expect(r.totals.insurance).toBe(2_200_000);
  });

  it('다태아(우선지원) 120일 — 회사 유급 75일이라 셋째 30일에도 15일분 차액 354,839원', () => {
    const r = calcParentalLeavePay({ ...MAT, birthType: 'multiple', startDate: '2026-03-01' });
    expect(r.period!.days).toBe(120);
    expect(r.blocks).toHaveLength(4);
    expect(r.blocks[2]).toMatchObject({ employerPaidDays: 15, insurance: 2_200_000, employerPay: 354_839 });
    expect(r.blocks[3].employerPay).toBe(0);
  });

  it('다태아(대규모) — 고용보험은 76일째부터 45일분 330만원', () => {
    const r = calcParentalLeavePay({ ...MAT, birthType: 'multiple', priorityFirm: false, startDate: '2026-03-01' });
    expect(r.totals.insurance).toBe(3_300_000);
  });

  it('미숙아 100일(대규모) — 고용보험 40일분', () => {
    const r = calcParentalLeavePay({ ...MAT, birthType: 'premature', priorityFirm: false, startDate: '2026-03-01' });
    expect(r.period!.days).toBe(100);
    expect(r.blocks.reduce((s, b) => s + b.insuredDays, 0)).toBe(40);
    expect(r.totals.insurance).toBe(2_933_330); // 220만 × 40/30 = 2,933,333.3 → 10원 미만 버림
  });

  it('하한: 통상임금 180만이면 시작일(2026) 최저임금 10,320원 × 209시간 = 2,156,880원으로 지급', () => {
    const r = calcParentalLeavePay({ ...MAT, monthlyOrdinaryWage: 1_800_000, startDate: '2026-03-01' });
    expect(r.base).toMatchObject({ floored: true, floorMonthly: 2_156_880, used: 2_156_880 });
    expect(r.blocks[0].insurance).toBe(2_156_880);
    expect(r.assumptions.map((a) => a.key)).toContain('monthlyPaidHours');
  });
});

describe('출산전후휴가가 해를 넘길 때', () => {
  it('최저임금 근로자 2026. 12. 1. 시작 — 2026년 보험액만 표시, 2027년 상한과 회사 차액은 미확정', () => {
    const r = calcParentalLeavePay({ ...MAT, monthlyOrdinaryWage: 2_156_880, startDate: '2026-12-01' });
    expect(r.blocks.map((b) => b.insurance)).toEqual([2_156_880, null, null]);
    expect(r.blocks.map((b) => b.employerPay)).toEqual([0, null, 0]);
    expect(r.assumptions.map((a) => a.key)).toContain('employerMinWage');
    expect(r.unconfirmed.join(' ')).toMatch(/2027/);
  });

  it('상한을 넘는 근로자가 2027년으로 넘어가면 그 30일의 고용보험 금액은 미확정(null)', () => {
    const r = calcParentalLeavePay({ ...MAT, startDate: '2026-12-01' });
    expect(r.blocks[0].insurance).toBe(2_200_000);
    expect(r.blocks[1].insurance).toBeNull();
    expect(r.blocks[1].employerPay).toBeNull();
    expect(r.totals).toEqual({ insurance: null, employerPay: null, worker: null });
    expect(r.unconfirmed.join(' ')).toMatch(/2027/);
  });

  it('2027 상한을 확인해 직접 넣으면(230만) 바뀌는 날 앞뒤로 일할 — 둘째 30일 2,296,660원, 회사 606,566원', () => {
    const r = calcParentalLeavePay({ ...MAT, startDate: '2026-12-01', capOverride: { from: '2027-01-01', cap: 2_300_000 } });
    expect(r.blocks[1]).toMatchObject({ insurance: 2_296_660, employerPay: 606_566, crossesCapChange: true });
    expect(r.assumptions.map((a) => a.key)).toContain('capChangeInsideBlock');
    expect(r.sources.join(' ')).toMatch(/직접 넣은 상한/);
  });

  it('휴가 중 통상임금 인상(wageChanges)은 회사 몫에만 들어간다', () => {
    const plain = calcParentalLeavePay(MAT);
    const raised = calcParentalLeavePay({ ...MAT, wageChanges: [{ from: '2026-05-01', monthly: 3_100_000 }] });
    expect(raised.totals.insurance).toBe(plain.totals.insurance);
    expect(raised.totals.employerPay!).toBeGreaterThan(plain.totals.employerPay!);
  });
});

describe('유산·사산휴가 급여', () => {
  it('임신 20주 → 30일. 우선지원·300만 → 고용보험 220만원, 회사 703,226원', () => {
    const r = calcParentalLeavePay({ kind: 'miscarriage', pregnancyWeeks: 20, priorityFirm: true, monthlyOrdinaryWage: 3_000_000, startDate: '2026-05-01' });
    expect(r.period!.days).toBe(30);
    expect(r.blocks[0]).toMatchObject({ insurance: 2_200_000, employerPay: 703_226 });
  });

  it('임신 10주 → 10일, 28주 → 90일. 대규모 30일 휴가는 고용보험 없음', () => {
    expect(calcParentalLeavePay({ kind: 'miscarriage', pregnancyWeeks: 10, priorityFirm: true, monthlyOrdinaryWage: 3_000_000, startDate: '2026-05-01' }).period!.days).toBe(10);
    expect(calcParentalLeavePay({ kind: 'miscarriage', pregnancyWeeks: 28, priorityFirm: true, monthlyOrdinaryWage: 3_000_000, startDate: '2026-05-01' }).period!.days).toBe(90);
    const big = calcParentalLeavePay({ kind: 'miscarriage', pregnancyWeeks: 20, priorityFirm: false, monthlyOrdinaryWage: 3_000_000, startDate: '2026-05-01' });
    expect(big.totals).toMatchObject({ insurance: 0, employerPay: 2_903_226 });
  });
});

describe('배우자 출산휴가 급여', () => {
  it('2026 · 우선지원 · 300만 · 15일 → 상한 15일분 1,263,150원, 회사 459,338원', () => {
    const r = calcParentalLeavePay({ kind: 'spouse', priorityFirm: true, monthlyOrdinaryWage: 3_000_000, startDate: '2026-03-02', leaveDays: 15 });
    expect(r.blocks[0]).toMatchObject({ insurance: 1_263_150, employerPay: 459_338, capped: true });
  });

  it('업무편람(2025) 84쪽 예시 — 250만이면 상한 1,607,650원, 180만이면 하한 1,604,800원', () => {
    const hi = calcParentalLeavePay({ kind: 'spouse', priorityFirm: true, monthlyOrdinaryWage: 2_500_000, startDate: '2025-06-02' });
    expect(hi.blocks[0]).toMatchObject({ insurance: 1_607_650, employerPay: 306_226 });
    expect(hi.assumptions.map((a) => a.key)).toEqual(expect.arrayContaining(['leaveDays', 'dailyHours']));
    const lo = calcParentalLeavePay({ kind: 'spouse', priorityFirm: true, monthlyOrdinaryWage: 1_800_000, startDate: '2025-06-02' });
    expect(lo.blocks[0].insurance).toBe(1_604_800);
  });

  it('대규모기업은 고용보험 없이 회사가 20일분 통상임금 전액', () => {
    const r = calcParentalLeavePay({ kind: 'spouse', priorityFirm: false, monthlyOrdinaryWage: 3_000_000, startDate: '2026-03-02' });
    expect(r.totals).toMatchObject({ insurance: 0, employerPay: 2_296_651 });
    expect(r.eligibility.find((c) => c.key === 'priorityFirm')!.status).toBe('unmet');
  });

  it('2025. 2. 23. 전 시작은 계산하지 않는다', () => {
    expect(() => calcParentalLeavePay({ kind: 'spouse', priorityFirm: true, monthlyOrdinaryWage: 3_000_000, startDate: '2025-02-01' })).toThrow(/2025\. 2\. 23\./);
  });
});

describe('육아휴직 급여', () => {
  const PAR = { kind: 'parental' as const, parentalMode: 'normal' as const, monthlyOrdinaryWage: 3_000_000, startDate: '2026-01-01' };

  it('일반 12개월 300만 → 250만×3 + 200만×3 + 160만×6 = 23,100,000원', () => {
    const r = calcParentalLeavePay({ ...PAR, endDate: '2026-12-31' });
    expect(r.blocks).toHaveLength(12);
    expect(r.blocks.map((b) => b.insurance)).toEqual([2_500_000, 2_500_000, 2_500_000, 2_000_000, 2_000_000, 2_000_000, ...Array(6).fill(1_600_000)]);
    expect(r.totals.insurance).toBe(23_100_000);
  });

  it('업무편람 230쪽 사례 — 통상임금 80만·7개월째부터 5. 1.~6. 15. → 70만 + 35만 = 1,050,000원', () => {
    const r = calcParentalLeavePay({ ...PAR, monthlyOrdinaryWage: 800_000, priorUsedMonths: 6, startDate: '2026-05-01', endDate: '2026-06-15' });
    expect(r.blocks.map((b) => b.insurance)).toEqual([700_000, 350_000]);
    expect(r.totals.insurance).toBe(1_050_000);
  });

  it('1개월이 안 되는 기간은 그 기간이 시작하는 달 일수로 일할 — 1. 15.~2. 10. = 250만 × 27/31 = 2,177,410원', () => {
    const r = calcParentalLeavePay({ ...PAR, startDate: '2026-01-15', endDate: '2026-02-10' });
    expect(r.blocks[0]).toMatchObject({ days: 27, insurance: 2_177_410 });
  });

  it('한부모 12개월 400만 → 300만×3 + 200만×3 + 160만×6 = 24,600,000원', () => {
    const r = calcParentalLeavePay({ ...PAR, parentalMode: 'single-parent', monthlyOrdinaryWage: 4_000_000, endDate: '2026-12-31' });
    expect(r.totals.insurance).toBe(24_600_000);
  });

  it('부모 함께 육아휴직 — 둘 다 6개월이면 최대 2,000만원, 상대가 3개월이면 1,400만원(업무편람 234쪽 표)', () => {
    const six = calcParentalLeavePay({ ...PAR, parentalMode: 'both-parents', otherParentMonths: 6, monthlyOrdinaryWage: 5_000_000, endDate: '2026-06-30' });
    expect(six.blocks.map((b) => b.insurance)).toEqual([2_500_000, 2_500_000, 3_000_000, 3_500_000, 4_000_000, 4_500_000]);
    expect(six.totals.insurance).toBe(20_000_000);
    const three = calcParentalLeavePay({ ...PAR, parentalMode: 'both-parents', otherParentMonths: 3, monthlyOrdinaryWage: 5_000_000, endDate: '2026-06-30' });
    expect(three.totals.insurance).toBe(14_000_000);
    expect(six.eligibility.find((c) => c.key === 'bothParents18m')!.status).toBe('check');
  });

  it('회사가 육아휴직을 이유로 100만원을 주면 250만 + 100만 − 300만 = 50만 감액 → 200만원', () => {
    const r = calcParentalLeavePay({ ...PAR, endDate: '2026-01-31', employerPaidMonthly: 1_000_000 });
    expect(r.blocks[0]).toMatchObject({ insurance: 2_000_000, deduction: 500_000 });
  });

  it('앞서 쓴 개월을 더해 1년 6개월을 넘으면 그 날까지만 센다', () => {
    const r = calcParentalLeavePay({ ...PAR, priorUsedMonths: 12, endDate: '2026-12-31' });
    expect(r.blocks).toHaveLength(6);
    expect(r.period!.to).toBe('2026-06-30');
    expect(r.assumptions.map((a) => a.key)).toContain('periodCapped');
  });

  it('2025. 1. 1. 전에 시작한 육아휴직은 계산하지 않는다', () => {
    expect(() => calcParentalLeavePay({ ...PAR, startDate: '2024-11-01', endDate: '2025-03-31' })).toThrow(/2025\. 1\. 1\./);
  });
});

describe('빠진 사실(needs)과 수급 요건', () => {
  it('종류·통상임금·시작일이 없으면 금액 없이 needs', () => {
    const r = calcParentalLeavePay({});
    expect(r.status).toBe('needs-input');
    expect(r.needs.map((n: Need) => n.key)).toEqual(['kind', 'monthlyOrdinaryWage', 'startDate']);
    expect(r.totals).toEqual({ insurance: null, employerPay: null, worker: null });
  });

  it('출산전후휴가는 단태아·미숙아·다태아와 우선지원대상기업 여부를 묻는다', () => {
    const r = calcParentalLeavePay({ kind: 'maternity', monthlyOrdinaryWage: 3_000_000, startDate: '2026-04-22' });
    expect(r.needs.map((n: Need) => n.key)).toEqual(['priorityFirm', 'birthType']);
    expect(r.blocks).toEqual([]);
  });

  it('육아휴직은 끝나는 날과 유형, 부모 함께면 상대 개월 수를 묻는다', () => {
    const r = calcParentalLeavePay({ kind: 'parental', monthlyOrdinaryWage: 3_000_000, startDate: '2026-01-01', parentalMode: 'both-parents' });
    expect(r.needs.map((n: Need) => n.key)).toEqual(['endDate', 'otherParentMonths']);
  });

  it('피보험 단위기간 180일 미만이면 고용보험 0원, 첫 60일은 회사가 통상임금 전액', () => {
    const r = calcParentalLeavePay({ ...MAT, insuredDays180: false });
    expect(r.totals.insurance).toBe(0);
    expect(r.blocks.map((b) => b.employerPay)).toEqual([2_932_258, 2_967_742, 0]);
    expect(r.eligibility.find((c) => c.key === 'insuredDays180')!.status).toBe('unmet');
  });

  it('180일 여부를 넣지 않으면 확인 필요로 둔다(충족으로 보지 않는다)', () => {
    expect(calcParentalLeavePay(MAT).eligibility.find((c) => c.key === 'insuredDays180')!.status).toBe('check');
  });
});

describe('MCP calc_parental_leave_pay', () => {
  it('calc 묶음에 있고, npm 게시 전까지 원격판에는 싣지 않는다', () => {
    expect(calcTools).toContain(TOOL);
    expect(calcRemoteHeld).toContain(TOOL);
    expect(calcRemoteSafe).not.toContain(TOOL);
  });

  it('매뉴얼 사례 — 헤드라인에 고용보험·회사 합계, needs·assumptions 최상위', async () => {
    const r = await mcp(MAT);
    expect(r.ok).toBe(true);
    expect(r.needs).toEqual([]);
    expect(r.result.totals.insurance).toBe(6_600_000);
    const h = r.headline.join(' ');
    expect(h).toContain('6,600,000원');
    expect(h).toContain('1,500,000원');
    expect(Array.isArray(r.assumptions)).toBe(true);
    expect(Array.isArray(r.basis)).toBe(true);
  });

  it('2027 상한 미확정이면 헤드라인에 미확정이라고 쓴다', async () => {
    const r = await mcp({ ...MAT, startDate: '2026-12-01' });
    expect(r.headline.join(' ')).toMatch(/미확정/);
  });

  it('빠진 사실이 있으면 금액 문장 없이 needs', async () => {
    const r = await mcp({ kind: 'parental' });
    expect(r.ok).toBe(true);
    expect(r.needs.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.headline)).not.toMatch(won);
  });

  it('입력 오류는 ok:false', async () => {
    const r = await mcp({ ...MAT, startDate: '2026-02-30' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/YYYY-MM-DD/);
  });

  it('설명·입력 설명·응답에 금지어가 없다', async () => {
    const c = cfgs[TOOL];
    const desc = [c.title, c.description, ...Object.values(c.inputSchema ?? {}).map((v) => v?.description ?? '')].join('\n');
    expect(bannedHits(desc)).toEqual([]);
    for (const a of [MAT, { ...MAT, startDate: '2026-12-01' }, { kind: 'spouse', priorityFirm: true, monthlyOrdinaryWage: 3_000_000, startDate: '2026-03-02' }, { kind: 'parental', parentalMode: 'both-parents', otherParentMonths: 6, monthlyOrdinaryWage: 5_000_000, startDate: '2026-01-01', endDate: '2026-12-31' }]) {
      expect(bannedHits(JSON.stringify(await mcp(a)))).toEqual([]);
    }
  });
});


it('배우자 출산휴가 2027년 상한 미확정이면 기존 상한 이하라도 보험액을 확정하지 않는다', () => {
  const input = { kind: 'spouse' as const, priorityFirm: true, monthlyOrdinaryWage: 2_200_000, leaveDays: 10, dailyHours: 6 };
  expect(calcParentalLeavePay({ ...input, startDate: '2026-12-01' }).totals.insurance).toBe(631_570);
  const unknown = calcParentalLeavePay({ ...input, startDate: '2027-01-01' });
  expect(unknown.totals).toEqual({ insurance: null, employerPay: null, worker: null });
  expect(unknown.unconfirmed.join(' ')).toMatch(/2027/);
});


describe('2027 상한 가정은 선택한 경우만 별도 참고 추정', () => {
  const low = { ...MAT, monthlyOrdinaryWage: 2_156_880, startDate: '2026-12-01', insuredDays180: true };
  it('선택 전후 확정 합계·기간은 동일, 추정은 별도', () => {
    const original = calcParentalLeavePay(low);
    const r = calcParentalLeavePay({ ...low, estimate2027: true });
    expect(original.scenario).toBeNull();
    expect(r.totals).toEqual(original.totals);
    expect(r.blocks).toEqual(original.blocks);
    expect(r.totals.insurance).toBeNull();
    expect(r.blocks[1].insurance).toBeNull();
    expect(r.blocks[1].employerPay).toBeNull();
    expect(r.scenario).toMatchObject({ status: 'estimate', assumedCap: { cap: 2_200_000 }, estimatedTotals: { insurance: 6_470_640 }, warning: expect.stringContaining('실제 지급액이 아닙니다') });
    const scenario = r.scenario;
    if (scenario?.status !== 'estimate') throw new Error('scenario expected');
    expect(scenario.estimatedBlocks[1].insurance).toBe(2_156_880);
    expect(scenario.estimatedBlocks[1].employerPay).not.toBeNull();
  });
  it('시작 최저임금 하한을 적용한 뒤 비교하고, 상한 초과 금액·미확인 자격·2028년 기간·직접 상한을 추정하지 않는다', () => {
    for (const input of [
      { ...low, monthlyOrdinaryWage: 3_000_000 },
      { ...low, monthlyOrdinaryWage: 1_000_000, startDate: '2027-01-01' },
      { ...low, insuredDays180: undefined },
      { ...low, startDate: '2027-12-01' },
      { ...low, capOverride: { from: '2027-01-01', cap: 2_250_000 } },
    ]) {
      expect(calcParentalLeavePay({ ...input, estimate2027: true }).scenario).toMatchObject({ status: 'unavailable', reason: expect.any(String) });
    }
  });
  it('30일 묶음 내부 연도 변경 일할·기존 보험 미수급·추가 입력 구분', () => {
    const mid = calcParentalLeavePay({ ...low, startDate: '2026-12-14', estimate2027: true });
    expect(mid.blocks[0].crossesCapChange).toBe(true);
    expect(mid.blocks[0].insurance).toBeNull();
    expect(mid.scenario).toMatchObject({ status: 'estimate', estimatedTotals: { insurance: 6_470_640 } });
    expect(calcParentalLeavePay({ ...low, estimate2027: false }).scenario).toBeNull();
    expect(calcParentalLeavePay({ ...low, insuredDays180: false, estimate2027: true }).scenario).toMatchObject({ status: 'unavailable' });
    expect(calcParentalLeavePay({ kind: 'maternity', estimate2027: true }).scenario).toMatchObject({ status: 'unavailable' });
    const override = calcParentalLeavePay({ ...low, estimate2027: true, capOverride: { from: '2027-01-01', cap: 2_250_000 } });
    expect(override.totals.insurance).toBe(6_470_640);
    expect(override.scenario).toMatchObject({ status: 'unavailable' });
  });
  it('배우자: 실제 10일액이 아니라 20일 환산 상한과 하한을 비교', () => {
    const input = { kind: 'spouse' as const, priorityFirm: true, monthlyOrdinaryWage: 2_200_000, startDate: '2027-01-01', leaveDays: 10, dailyHours: 6, insuredDays180: true, estimate2027: true };
    const r = calcParentalLeavePay(input);
    expect(r.totals).toEqual({ insurance: null, employerPay: null, worker: null });
    expect(r.scenario).toMatchObject({ status: 'estimate', estimatedTotals: { insurance: 642_000 } });
    expect(calcParentalLeavePay({ ...input, dailyHours: 8 }).scenario).toMatchObject({ status: 'unavailable' });
  });
  it('MCP: 별도 추정 선택 시만 경고와 금액이 한 문장에, 구조화 확정 필드는 null', async () => {
    const plain = await mcp(low);
    const r = await mcp({ ...low, estimate2027: true });
    expect(plain.result.scenario).toBeNull();
    expect(r.result.totals).toEqual(plain.result.totals);
    expect(r.result.blocks).toEqual(plain.result.blocks);
    expect(r.result.scenario.status).toBe('estimate');
    expect(r.headline[1]).toContain('미확정');
    expect(r.headline.some((line: string) => line.includes('실제 지급액이 아닙니다') && line.includes('6,470,640원'))).toBe(true);
    expect(bannedHits(JSON.stringify(r))).toEqual([]);
  });
});
