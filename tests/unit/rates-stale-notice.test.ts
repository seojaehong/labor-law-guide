// 새해 요율을 아직 확인하지 못했을 때의 안내 — 계산은 멈추지 않고, 같은 장부를 읽는 결과마다 같은 한 줄이 붙는다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RATES, STALE_LABEL, rateOn, staleRateKeys, staleRateNotice, type RateKey } from '@/content/rates';
import { calcTakeHomePay, takeHomeRatesOn } from '@/lib/calc/take-home-pay';
import { compareTakeHome } from '@/lib/calc/contractor-check';
import { CONSEQUENCES } from '@/app/tools/take-home-pay/copy';
import { TAKE_HOME_RATE_KEYS, takeHomeView } from '@/app/tools/take-home-pay/result';
import { contractorMoneyView } from '@/app/tools/contractor-check/result';
import { INITIAL, toWriteForm } from '@/app/tools/contract-write/formState';
import { HOURLY_LEAVE_CAUTION, LEAVE_SPLIT_2027 } from '@/lib/leave/leave-usage';
import { registerCalc } from '../../tools/k-labor/groups/calc.mjs';
import { bannedHits } from '@/lib/tool-kit/banned';

const NOTICE = '2027년 장기요양보험료율과 고용보험료율은 시행령 공포를, 건강보험료 상한과 하한은 고시를 확인하는 중입니다. 지금 결과에서 이 항목은 2026년 값으로 계산했습니다.';
// 장부에 2027년 값을 넣으면(그 줄에 until 이 달리면) 이 시험의 기대도 함께 바꾼다 — 안내가 저절로 사라져야 맞다
const pending = RATES.ltcEmployeePerMillion.length === 1 && RATES.employmentEmployeePerMillion.length === 1 && RATES.healthPremiumCap.length === 1;

describe('staleRateNotice', () => {
  it('해마다 새로 정하는 값에만 확인한 끝날이 있다', () => {
    const marked = (Object.keys(RATES) as RateKey[]).filter(k => RATES[k].some(r => r.confirmedThrough));
    // 이름이 없으면 안내가 주어 없는 문장으로 나간다
    for (const k of marked) expect(STALE_LABEL[k], k).toBeDefined();
    for (const k of marked) for (const r of RATES[k]) if (r.confirmedThrough) expect(r.confirmedThrough >= r.from, k).toBe(true);
    // 끝나는 날(until)을 아는 줄은 그날 바뀌므로 따로 알릴 것이 없다
    for (const k of Object.keys(RATES) as RateKey[]) for (const r of RATES[k]) expect(!!(r.until && r.confirmedThrough), k).toBe(false);
  });
  it.runIf(pending)('올해 안에는 안내가 없고, 새해 첫날부터 붙는다', () => {
    expect(staleRateNotice(TAKE_HOME_RATE_KEYS, '2026-12-31')).toBeNull();
    expect(staleRateNotice(TAKE_HOME_RATE_KEYS, '2027-01-01')).toBe(NOTICE);
    expect(staleRateKeys(['minWageHourly', 'npsEmployeePerMillion', 'healthEmployeePerMillion'], '2027-01-01')).toEqual([]);
    expect(staleRateNotice(['employmentEmployeePerMillion'], '2027-01-01')).toBe('2027년 고용보험료율은 시행령 공포를 확인하는 중입니다. 지금 결과에서 이 항목은 2026년 값으로 계산했습니다.');
    expect(bannedHits(NOTICE)).toEqual([]);
  });
});

describe.runIf(pending)('같은 장부를 읽는 결과', () => {
  const money = (date: string) => takeHomeView({ r: calcTakeHomePay({ pay: 3_000_000, family: 1 }, takeHomeRatesOn(date)!), date });
  it('실수령액 계산기: 계산은 그대로 하고 맨 앞에 안내를 둔다', () => {
    expect(money('2026-12-31').warnings).toEqual(CONSEQUENCES);
    const next = money('2027-01-01');
    expect(next.warnings).toEqual([NOTICE, ...CONSEQUENCES]);
    expect(next.amounts[0].value).toBe('2,619,200원');
    expect(rateOn('npsEmployeePerMillion', '2027-01-01')?.value).toBe(50_000);
  });
  it('3.3% 계약 점검: 근로소득 쪽을 셈했을 때만 붙는다', () => {
    const view = (date: string, family = 1) => contractorMoneyView(compareTakeHome({ pay: 3_000_000, meal: 0, family }, date), date);
    expect(view('2026-12-31').warnings).toBeUndefined();
    expect(view('2027-01-01').warnings).toEqual([NOTICE]);
    expect(view('2027-01-01', 0).warnings).toBeUndefined();
    expect(view('2027-07-01').warnings).toBeUndefined();
  });
  it('근로계약서 작성: 실수령액 역산 설명에 계약 시작일 기준으로 붙는다', () => {
    const note = (startDate: string) => toWriteForm({ ...INITIAL, workplaceName: '가나상사', employeeName: '홍길동', location: '서울', duty: '사무',
      startDate, amountMode: 'net', netPay: '2500000', family: '1' }).netNote;
    expect(note('2026-12-31')).toBeTruthy();
    expect(note('2026-12-31')).not.toContain('확인하는 중');
    expect(note('2027-01-04')).toContain(NOTICE);
  });
  it('AI 연결 도구: 실수령액과 3.3% 점검이 같은 문장을 rateNotice 로 낸다', async () => {
    type Handler = (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
    const tools = new Map<string, Handler>();
    registerCalc({ registerTool: (name: string, _: unknown, handler: Handler) => { tools.set(name, handler); } } as never);
    const call = async (name: string, a: Record<string, unknown>) => JSON.parse((await tools.get(name)!(a)).content[0].text);
    for (const name of ['calc_take_home_pay', 'check_contractor']) {
      expect((await call(name, { pay: 3_000_000, date: '2027-01-04' })).rateNotice, name).toBe(NOTICE);
      expect(await call(name, { pay: 3_000_000, date: '2026-12-31' }), name).not.toHaveProperty('rateNotice');
    }
  });
});

it('연차 도구에 2027년 6월 10일 안내가 한 번만 나온다', () => {
  // 반차만 넣은 사람도 보도록 늘 보이는 「계산 범위」에 두고, 시간차 고지에는 되풀이하지 않는다
  expect(readFileSync('src/app/tools/leave/advanced/page.tsx', 'utf8').split('{LEAVE_SPLIT_2027}')).toHaveLength(2);
  expect(HOURLY_LEAVE_CAUTION).not.toContain(LEAVE_SPLIT_2027);
  expect(LEAVE_SPLIT_2027).toMatch(/^2027년 6월 10일부터는/);
});
