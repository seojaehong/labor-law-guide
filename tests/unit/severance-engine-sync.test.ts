import { extractSeveranceScript } from './support/severance-script';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { BLOCKS, buildBlock, buildEngineBlock, currentBlock, currentBlockOf, HTML } from '../../scripts/build-severance-engine.mjs';
import { calcSeverance } from '@/lib/calc/severance';
import { estimateSeverance } from '@/app/exit/exit-calc';

// 퇴직금은 한 엔진으로 센다 — /tools/severance.html 은 엔진을 생성 스크립트로 넣고, /exit·/api/tools/calc 는 import 한다.
// 금액은 고용노동부 퇴직금 계산기(moel.go.kr/retirementpayCal.do)에 같은 합성 입력을 넣어 받은 값이다(2026-10-28 확인).

const html = readFileSync(HTML, 'utf8');
const script = extractSeveranceScript(html);
const context = vm.createContext({ document: { addEventListener() {} } });
vm.runInContext(script, context);
const run = <T,>(expr: string): T => JSON.parse(vm.runInContext(`JSON.stringify(${expr})`, context));

// [입사일, 마지막 근무일, 3개월 임금총액, 상여, 연차수당, 1일 통상임금, 고용노동부 계산기 퇴직금]
const MOEL: [string, string, number, number, number, number, number][] = [
  ['2023-01-01', '2025-12-31', 9_000_000, 0, 0, 0, 8_812_389],
  ['2020-03-15', '2026-10-14', 10_500_000, 0, 0, 0, 22_560_305],
  ['2021-06-01', '2026-05-30', 8_700_000, 4_000_000, 0, 0, 15_989_012],
  ['2019-02-10', '2026-07-30', 12_345_678, 0, 1_500_000, 0, 31_002_391],
  ['2024-02-29', '2025-02-28', 7_800_000, 0, 0, 0, 2_607_123],
  ['2018-11-20', '2026-12-31', 9_300_000, 6_000_000, 900_000, 0, 29_194_253],
  ['2022-04-04', '2026-05-28', 6_600_000, 0, 0, 0, 9_240_204],
  ['2015-09-30', '2026-03-30', 15_000_000, 0, 0, 0, 52_534_248],
  ['2023-07-17', '2026-09-16', 6_000_000, 0, 0, 80_000, 7_614_247],
  ['2010-01-04', '2026-10-27', 21_000_000, 10_000_000, 0, 0, 128_928_086],
  ['2024-08-20', '2028-05-30', 9_900_000, 0, 0, 0, 12_339_606],
];

describe('퇴직금 엔진 — 한 벌', () => {
  it('severance.html 안 엔진 블록이 src/lib/calc/severance.ts 와 같다 (다르면 node scripts/build-severance-engine.mjs)', () => {
    expect(currentBlock(html)).toBe(buildEngineBlock());
  });

  // 퇴직소득세 엔진(src/lib/calc/retirement-tax.ts)도 같은 스크립트가 두 번째 블록으로 넣는다. import/export 가 남으면 html 스크립트 전체가 멈춘다
  it.each(BLOCKS.map((b) => b.id))('%s 블록이 엔진 파일과 같고 import·export 가 없다', (id) => {
    const cur = currentBlockOf(html, id);
    expect(cur).toBe(buildBlock(id));
    expect(cur).not.toMatch(/^\s*(import|export)\b/m);
  });

  it.each(MOEL)('고용노동부 계산기와 같다 — %s ~ %s', (hire, last, total, bonus, leave, ord, expected) => {
    expect(calcSeverance({ hireDate: hire, lastWorkDate: last, wageTotal: total, annualBonus: bonus, annualLeavePay: leave, dailyOrdinaryWage: ord, weeklyHours: 40 }).amount).toBe(expected);
    // html 도 마지막 근무일을 받는다(퇴직일은 화면이 하루 더해 셈). 임금은 달마다 나눠 받는다 — 합계만 같으면 된다
    const retire = calcSeverance({ hireDate: hire, lastWorkDate: last, wageTotal: 1 }).retirementDate;
    const r = run<{ severancePay: number; retireDate: string }>(
      `calculateSeverance({...createDefaultWorker(),weeklyHours:'40',startDate:'${hire}',endDate:'${last}',wage1:'${total}',bonusTotal:'${bonus}',annualLeave:'${leave}',dailyOrdinaryWage:'${ord || ''}'})`,
    );
    expect(r.severancePay).toBe(expected);
    expect(r.retireDate).toBe(retire);
  });

  it('/exit 추정도 같은 엔진이다', () => {
    expect(estimateSeverance('2023-01-01', '2025-12-31', 3_000_000, 40).amount).toBe(8_812_389);
  });

  // 261112 운영 실측 — 같은 사람을 /exit 는 1,341일 10,782,311원, 계산기는 10.31 을 산정사유발생일로 받아 1,340일 10,774,271원을 냈다
  it('입사 2023-03-01 · 마지막 근무일 2026-10-31 · 월 3,000,000원 — 계산기 = /exit (1,341일 · 10,782,311원)', () => {
    const exit = estimateSeverance('2023-03-01', '2026-10-31', 3_000_000, 40);
    const r = run<{ serviceDays: number; severancePay: number; retireDate: string; periods: { periodText: string }[] }>(
      `calculateSeverance({...createDefaultWorker(),weeklyHours:'40',startDate:'2023-03-01',endDate:'2026-10-31',wage1:'3000000',wage2:'3000000',wage3:'3000000'})`,
    );
    expect(exit.amount).toBe(10_782_311);
    expect([r.serviceDays, r.severancePay, r.retireDate]).toEqual([1_341, 10_782_311, '2026-11-01']);
    // 평균임금 기간 = 퇴직일(11.1) 3개월 전 같은 날부터 마지막 근무일까지 — /exit 와 같은 8.1~10.31
    expect(r.periods.map((p) => p.periodText)).toEqual(['8.1~8.31', '9.1~9.30', '10.1~10.31']);
    expect(exit.periodStart).toBe('2026-08-01');
  });
});
