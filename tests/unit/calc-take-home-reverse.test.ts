import { describe, expect, it } from 'vitest';
import { calcTakeHomePay, grossForTakeHome, takeHomeRatesOn, type TakeHomeInput } from '@/lib/calc/take-home-pay';
import { WITHHOLDING_ROWS } from '@/lib/calc/wage-withholding-2026-02-27';
import { reverseHeadline } from '@/app/tools/take-home-pay/copy';
import { takeHomeView } from '@/app/tools/take-home-pay/result';
import { bannedHits } from '@/lib/tool-kit/banned';

// 실수령액 → 월 급여(세전) 역산. 사례는 모두 합성 입력이다.
const R2027 = takeHomeRatesOn('2027-01-01')!;
const R2026 = takeHomeRatesOn('2026-11-01')!;

const take = (pay: number, opts: Omit<TakeHomeInput, 'pay'>, rates = R2027) => {
  const r = calcTakeHomePay({ ...opts, pay }, rates);
  return r.status === 'ok' ? r.takeHome : null;
};

describe('grossForTakeHome', () => {
  it('세후 380만원(2027-01-01, 본인 1명, 비과세 없음) → 세전 4,555,100원, 실수령액 정확히 3,800,000원', () => {
    const g = grossForTakeHome(3_800_000, { family: 1 }, R2027);
    expect(g.gross).toBe(4_555_100);
    expect(g.exact).toBe(true);
    expect(g.result.takeHome).toBe(3_800_000);
    // 2027 공포분(장기요양 0.4997% · 고용보험 1%)이 들어가 보험료가 453,330 → 459,810 으로 늘었다. 세금은 그대로다
    expect(g.result.insurance).toBe(459_810);
    expect(g.result.tax.incomeTax + g.result.tax.localTax).toBe(295_290);
    expect(take(4_555_099, { family: 1 })).toBe(3_799_999);
  });

  it('간이세액표 칸은 급여가 늘면 줄지 않는다(딱 떨어지는 근거)', () => {
    for (let i = 1; i < WITHHOLDING_ROWS.length; i += 1) {
      for (let c = 2; c < WITHHOLDING_ROWS[i].length; c += 1) {
        expect(WITHHOLDING_ROWS[i][c]).toBeGreaterThanOrEqual(WITHHOLDING_ROWS[i - 1][c]);
      }
    }
  });

  const OPTS: Omit<TakeHomeInput, 'pay'>[] = [
    { family: 1 },
    { family: 1, meal: 200_000 },
    { family: 4, children: 2, meal: 250_000, otherNonTax: 100_000 },
    { family: 2, ratio: 80 },
    { family: 3, ratio: 120, npsExempt: true },
    { family: 1, employmentExempt: true },
  ];

  it('여러 입력·목표에서 실수령액이 목표와 같고, 그보다 적은 급여는 목표에 못 미친다', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
    for (const opts of OPTS) {
      for (const rates of [R2026, R2027]) {
        for (let k = 0; k < 4; k += 1) {
          const target = 1_000_000 + Math.floor(rnd() * 6_000_000);
          const g = grossForTakeHome(target, opts, rates);
          expect(g.exact).toBe(true);
          expect(g.result.takeHome).toBe(target);
          expect(g.result.pay).toBe(g.gross);
          // 간이세액표 한 구간(최대 2만원)보다 넓게 아래를 훑어 더 작은 답이 없는지 본다
          for (let p = g.gross - 1; p >= g.gross - 25_000; p -= 1) {
            const t = take(p, opts, rates);
            if (t !== null) expect(t).toBeLessThan(target);
          }
        }
      }
    }
  }, 60_000);

  it('세전 → 세후 → 세전으로 돌리면 같은 실수령액이 나오는 가장 작은 급여가 된다', () => {
    for (const pay of [2_500_000, 3_333_333, 4_550_000, 7_000_000]) {
      const t = take(pay, { family: 1 })!;
      const g = grossForTakeHome(t, { family: 1 }, R2027);
      expect(g.gross).toBeLessThanOrEqual(pay);
      expect(g.result.takeHome).toBe(t);
    }
  });

  it('범위를 벗어나면 이유를 말하고 멈춘다', () => {
    expect(() => grossForTakeHome(0, { family: 1 }, R2027)).toThrow('원 단위');
    expect(() => grossForTakeHome(1_234.5, { family: 1 }, R2027)).toThrow('원 단위');
    expect(() => grossForTakeHome(9_000_000, { family: 1 }, R2027)).toThrow('너무 커서');
    expect(() => grossForTakeHome(1_000, { family: 1 }, R2027)).toThrow('너무 적어');
  });

  it('역산 문장에 금지어가 없다', () => {
    const g = grossForTakeHome(3_800_000, { family: 1 }, R2027);
    expect(bannedHits(reverseHeadline(g).join('\n'))).toEqual([]);
  });

  it('사이트 결과 블록: 첫 문장·첫 금액이 세전 월급이고 공제 내역 여섯 줄이 함께 나온다', () => {
    const g = grossForTakeHome(3_800_000, { family: 1 }, R2027);
    const v = takeHomeView({ r: g.result, date: '2027-01-01', reverse: g });
    expect(v.verdict[0]).toContain('4,555,100원');
    expect(v.amounts[0]).toMatchObject({ label: '필요한 월 급여(세전)', value: '4,555,100원' });
    expect(v.amounts[1]).toMatchObject({ value: '3,800,000원' });
    const notes = v.amounts[2].note ?? [];
    for (const k of ['국민연금', '건강보험', '장기요양보험', '고용보험', '소득세', '지방소득세']) expect(notes.some((l) => l.startsWith(k))).toBe(true);
  });
});
