import { extractSeveranceScript } from './support/severance-script';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const file = resolve('public/tools/severance.html');
const script = extractSeveranceScript(readFileSync(file, 'utf8'));
// [입사일, 마지막 근무일] — 퇴직일(산정사유발생일)은 그 다음 날(2026-01-01, 2024-03-01, …)
const dates = [
  ['2023-01-01', '2025-12-31'],
  ['2020-02-29', '2024-02-29'],
  ['2023-03-12', '2024-03-11'],
  ['2023-11-05', '2024-11-04'],
  ['2024-01-31', '2025-05-30'],
];
function evaluate(tz: string, expression: string) {
  const program = `const vm = require('node:vm'); const context = vm.createContext({document:{addEventListener(){}}}); vm.runInContext(${JSON.stringify(script)}, context); console.log(JSON.stringify(vm.runInContext(${JSON.stringify(expression)}, context)));`;
  return JSON.parse(execFileSync(process.execPath, ['-'], { input: program, env: { ...process.env, TZ: tz }, encoding: 'utf8' }));
}
const expression = `${JSON.stringify(dates)}.map(([startDate,endDate])=>({retire:retirementDateOf(endDate),days:dateDiffDays(startDate,retirementDateOf(endDate)),years:calcServiceYears(startDate,endDate),periods:calc3MonthPeriod(endDate),result:calculateSeverance({...createDefaultWorker(),weeklyHours:'40',startDate,endDate,wage1:'3000000',wage2:'3000000',wage3:'3000000'})}))`;

describe('date-only retirement calendar', () => {
  const expected = evaluate('Asia/Seoul', expression);
  it.each(['UTC', 'America/Los_Angeles', 'America/New_York'])('preserves all calendar and calculation outputs in %s', tz => {
    expect(evaluate(tz, expression)).toEqual(expected);
  });
  it('retains the exact January first boundary', () => {
    expect(expected.map((e: { retire: string }) => e.retire)).toEqual(['2026-01-01', '2024-03-01', '2024-03-12', '2024-11-05', '2025-05-31']);
    expect(expected[0].days).toBe(1096);
    expect(expected[0].result.severancePay).toBe(8_812_389);
    expect(expected[0].periods.map((p: {periodText:string}) => p.periodText)).toEqual(['10.1~10.31', '11.1~11.30', '12.1~12.31']);
  });
  it('rejects impossible dates instead of silently rolling into next month', () => {
    expect(evaluate('America/Los_Angeles', `['2026-02-30','2025-02-29','2026-13-01','2026-1-01',''].map(value=>Number.isNaN(parseDateOnlyUTC(value).getTime()))`)).toEqual([true,true,true,true,true]);
    expect(evaluate('UTC', `calculateSeverance({...createDefaultWorker(),weeklyHours:'40',startDate:'2026-02-30',endDate:'2026-12-31'})`)).toBeNull();
    expect(evaluate('UTC', `calculateSeverance({...createDefaultWorker(),weeklyHours:'40',startDate:'2026-01-01',endDate:'2026-02-30'})`)).toBeNull();
  });
  it('formats report dates using the same UTC calendar', () => {
    expect(script).toContain('const startDate = parseDateOnlyUTC(w.startDate)');
    expect(script).toContain('d.getUTCFullYear()');
    expect(script).not.toMatch(/\.get(?:FullYear|Month|Date)\(/);
  });
});
