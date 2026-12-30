// 상실신고 보수총액 합산 — 합성 월별 임금대장만 쓴다(가상 이름·주민번호, 실제 사람 없음).
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { healthMonthsInYear, monthsBetween, sumInsuredPay, type PayLedger } from '@/lib/payroll/insured-pay';
import { makeInsuranceReport } from '@/lib/payroll/insurance-report';
import { registerPayroll } from '../../tools/k-labor/groups/payroll.mjs';
import { toBytes } from './payroll-fixtures';

const REPORTS = { pensionLossCode: 'PL', healthLossCode: 'HL', lossReasonCode: 'EL', lossReasonText: '합성 사유' }; // 시험용 가짜 코드
const LEDGER = { sheet: '급여대장', headerRow: 1, fields: { nonTaxable: ['식대', '차량유지비'] } };

async function roster(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('직원현황');
  ws.addRow(['이름', '주민번호', '입사일', '퇴사일', '월급', '4대보험']);
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  ws.addRow(['퇴사1', '880808-2000005', d('2025-03-02'), d('2026-11-15'), 2_600_000, '유']);
  ws.addRow(['퇴사2', '920202-2000006', d('2026-11-01'), d('2026-11-20'), 1_800_000, '유']);
  return toBytes(wb);
}

/** 귀속 달마다 한 파일: 번호·이름·기본급·식대·차량유지비·지급합계 + 합계 줄 */
async function ledger(period: string): Promise<PayLedger> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('급여대장');
  ws.addRow(['번호', '이름', '기본급', '식대', '차량유지비', '지급합계']);
  const rows: [string, number, number, number][] = [];
  if (period === '2025-03') rows.push(['퇴사1', 2_000_000, 0, 0]); // 2일 입사 — 이달은 보험료만 붙지 않고 보수는 보수총액에 들어간다
  else if (period >= '2025-04' && period <= '2026-11') rows.push(['퇴사1', 2_500_000, 200_000, 100_000]);
  if (period === '2026-11') rows.push(['퇴사2(단시간)', 1_900_000, 100_000, 0]); // 별칭으로 적힌 줄
  rows.push(['기존1', 3_000_000, 200_000, 0]);
  rows.forEach(([n, base, meal, car], i) => ws.addRow([i + 1, n, base, meal, car, base + meal + car]));
  ws.addRow(['합계', null, 0, 0, 0, rows.reduce((a, [, b, m, c]) => a + b + m + c, 0)]);
  return { period, bytes: await toBytes(wb) };
}
async function ledgers(skip: string[] = []): Promise<PayLedger[]> {
  return Promise.all(monthsBetween('2025-03', '2026-11').filter((p) => !skip.includes(p)).map(ledger));
}
async function octoberLedger(explicitZero: boolean): Promise<PayLedger> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('급여대장');
  ws.addRow(['번호', '이름', '기본급', '식대', '차량유지비', '지급합계']);
  ws.addRow([1, '기존1', 3_000_000, 0, 0, 3_000_000]);
  if (explicitZero) ws.addRow([2, '퇴사1', 0, 0, 0, 0]);
  return { period: '2026-10', bytes: await toBytes(wb) };
}
const SITE = { reports: REPORTS, aliasMap: { '퇴사2(단시간)': '퇴사2' } };
async function sheet(bytes: Uint8Array) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  return wb.getWorksheet('서식')!;
}

describe('건강보험 근무(부과)개월수', () => {
  it('1일 취득은 그달부터, 아니면 다음 달부터, 상실일 전날이 속한 달까지', () => {
    expect(healthMonthsInYear('2025-03-02', '2026-11-16', 2026)).toBe(11);
    expect(healthMonthsInYear('2025-03-02', '2026-11-16', 2025)).toBe(9); // 4~12월
    expect(healthMonthsInYear('2025-03-01', '2026-11-16', 2025)).toBe(10); // 1일 취득은 3월부터
    expect(healthMonthsInYear('2026-11-01', '2026-11-21', 2026)).toBe(1);
    expect(healthMonthsInYear('2026-11-03', '2026-11-21', 2026)).toBe(0); // 같은 달 상실 — 부과 달 없음
    expect(healthMonthsInYear('2026-02-10', '2026-07-01', 2026)).toBe(4); // 3~6월(상실일 전날이 6월 30일)
  });
});

describe('보수총액 합산', () => {
  it('보수 = 지급합계 − 비과세 칸, 1일이 아닌 입사 달도 보수는 넣고 근무개월수에서만 뺀다', async () => {
    const s = await sumInsuredPay(await ledgers(), LEDGER, [{ name: '퇴사1', hireDate: '2025-03-02', lossDate: '2026-11-16' }]);
    const t = s.totals['퇴사1'];
    expect([t.thisYear, t.healthThisYear, t.thisYearMonths]).toEqual([11 * 2_500_000, 11 * 2_500_000, 11]);
    expect([t.prevYear, t.healthPrevYear, t.prevYearMonths]).toEqual([2_000_000 + 9 * 2_500_000, 2_000_000 + 9 * 2_500_000, 9]);
    expect(t.months[0]).toEqual({ period: '2025-03', pay: 2_000_000, nonTaxable: 0, insured: 2_000_000 });
    expect(t.months[1]).toEqual({ period: '2025-04', pay: 2_800_000, nonTaxable: 300_000, insured: 2_500_000 });
    expect(t.missingPeriods).toEqual([]);
    expect(s.basis).toMatch(/식대·차량유지비/);
    expect(s.basis).toMatch(/제69조/);
    expect(s.basis).toMatch(/보수는 넣고/);
  });

  it('설정으로만 건강보험 보수총액에서 입사 달을 뺄 수 있다', async () => {
    const s = await sumInsuredPay(await ledgers(), { ...LEDGER, healthExcludeHireMonth: true }, [{ name: '퇴사1', hireDate: '2025-03-02', lossDate: '2026-11-16' }]);
    expect([s.totals['퇴사1'].prevYear, s.totals['퇴사1'].healthPrevYear]).toEqual([2_000_000 + 9 * 2_500_000, 9 * 2_500_000]);
  });

  it('근무기간 중 대장이 빠진 달이 있으면 그해 합계를 비운다(다른 해는 그대로)', async () => {
    const s = await sumInsuredPay(await ledgers(['2026-05']), LEDGER, [{ name: '퇴사1', hireDate: '2025-03-02', lossDate: '2026-11-16' }]);
    const t = s.totals['퇴사1'];
    expect(t.thisYear).toBeUndefined();
    expect(t.prevYear).toBe(2_000_000 + 9 * 2_500_000);
    expect(t.missingPeriods).toEqual(['2026-05']);
    expect(s.warnings.map((w) => w.code)).toContain('LEDGER_MISSING_MONTHS');
  });

  it('머리를 못 찾으면 그 달을 읽지 못했다고 알린다', async () => {
    const s = await sumInsuredPay([await ledger('2026-11')], { sheet: '급여대장', headerRow: 1, fields: { pay: ['없는칸'] } }, [{ name: '퇴사2', hireDate: '2026-11-01', lossDate: '2026-11-21' }]);
    expect(s.warnings.map((w) => w.code)).toEqual(expect.arrayContaining(['LEDGER_FIELDS', 'LEDGER_MISSING_MONTHS']));
    expect(s.totals['퇴사2'].thisYear).toBeUndefined();
  });
});

describe('상실신고서에 이어 붙이기', () => {
  it('임금대장을 주면 퇴사자마다 보수총액·근무개월수를 채우고 근거를 돌려준다', async () => {
    const r = await makeInsuranceReport(await roster(), null, { sheet: '직원현황', headerRow: 1 }, {
      kind: 'loss', period: '2026-11', site: SITE, ledgers: await ledgers(), ledgerConfig: LEDGER,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.needs).toEqual([]);
    const ws = await sheet(r.bytes);
    // 퇴사1: K 건강 해당연도·L 개월·M 건강 전년도·N 개월 / R·S 고용 / U·V 산재
    expect([ws.getCell('K2').value, ws.getCell('L2').value, ws.getCell('M2').value, ws.getCell('N2').value]).toEqual([27_500_000, 11, 24_500_000, 9]);
    expect([ws.getCell('R2').value, ws.getCell('S2').value, ws.getCell('U2').value, ws.getCell('V2').value]).toEqual([27_500_000, 24_500_000, 27_500_000, 24_500_000]);
    // 퇴사2: 별칭 줄을 찾아 1,900,000(지급합계 2,000,000 − 식대 100,000), 1일 취득이라 건강 1개월
    expect([ws.getCell('A3').value, ws.getCell('K3').value, ws.getCell('L3').value, ws.getCell('R3').value, ws.getCell('M3').value]).toEqual(['퇴사2', 1_900_000, 1, 1_900_000, null]);
    expect(r.payTotals?.byName['퇴사1'].source).toBe('ledger');
    expect(r.payTotals?.basis).toMatch(/비과세/);
  });

  it('totals 로 준 값이 임금대장 합산보다 먼저다', async () => {
    const r = await makeInsuranceReport(await roster(), null, { sheet: '직원현황', headerRow: 1 }, {
      kind: 'loss', period: '2026-11', names: ['퇴사1'], site: SITE, ledgers: await ledgers(), ledgerConfig: LEDGER,
      totals: { 퇴사1: { thisYear: 1_000, thisYearMonths: 1, prevYear: 2_000, prevYearMonths: 2 } },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await sheet(r.bytes)).getCell('K2').value).toBe(1_000);
    expect(r.payTotals?.byName['퇴사1'].source).toBe('given');
  });

  it('대장이 빠진 달이 있으면 칸을 비우고 어느 달인지 묻는다', async () => {
    const r = await makeInsuranceReport(await roster(), null, { sheet: '직원현황', headerRow: 1 }, {
      kind: 'loss', period: '2026-11', names: ['퇴사1'], site: SITE, ledgers: await ledgers(['2026-05']), ledgerConfig: LEDGER,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.needs.join()).toMatch(/2026-05/);
    expect((await sheet(r.bytes)).getCell('K2').value).toBeNull();
  });

  it('재직 중 파일은 있지만 대상자 행만 누락되면 해당 연도 보수를 비우고 명시적인 0원 행은 허용한다', async () => {
    for (const explicitZero of [false, true]) {
      const r = await makeInsuranceReport(await roster(), null, { sheet: '직원현황', headerRow: 1 }, {
        kind: 'loss', period: '2026-11', names: ['퇴사1'], site: SITE,
        ledgers: [...await ledgers(['2026-10']), await octoberLedger(explicitZero)], ledgerConfig: LEDGER,
      });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const ws = await sheet(r.bytes);
      const total = r.payTotals?.byName['퇴사1'];
      expect(total?.missingPeriods).toEqual(explicitZero ? [] : ['2026-10']);
      expect(r.warnings.some((w) => w.code === 'LEDGER_PERSON_MISSING')).toBe(!explicitZero);
      expect(ws.getCell('K2').value).toBe(explicitZero ? 10 * 2_500_000 : null);
      expect(ws.getCell('R2').value).toBe(explicitZero ? 10 * 2_500_000 : null);
      expect(ws.getCell('U2').value).toBe(explicitZero ? 10 * 2_500_000 : null);
      expect(ws.getCell('M2').value).toBe(24_500_000);
      if (!explicitZero) expect(r.needs.join()).toContain('2026-10');
    }
  });

  it('ledgerConfig 없이 임금대장만 주면 거절한다', async () => {
    const r = await makeInsuranceReport(await roster(), null, { sheet: '직원현황', headerRow: 1 }, { kind: 'loss', period: '2026-11', ledgers: [await ledger('2026-11')] });
    expect(r.ok).toBe(false);
  });
});

describe('도구 — 임금대장 base64 를 받아 채운다', () => {
  it('make_insurance_report_xlsx_bytes', async () => {
    const tools = new Map<string, (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>>();
    registerPayroll({ registerTool: (n: string, _c: unknown, h: never) => tools.set(n, h) });
    const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
    const ls = (await ledgers()).filter((l) => l.period >= '2026-01').map((l) => ({ base64: b64(l.bytes), period: l.period }));
    const out = (await tools.get('make_insurance_report_xlsx_bytes')!({
      rosterBase64: b64(await roster()), kind: 'loss', period: '2026-11', roster: { sheet: '직원현황', headerRow: 1 }, site: SITE, ledger: LEDGER, ledgers: ls,
    })).content[0].text;
    expect(out).not.toMatch(/8808082000005|880808-2000005/);
    const j = JSON.parse(out);
    expect(j.ok).toBe(true);
    expect(j.payTotals.byName['퇴사1'].thisYear).toBe(27_500_000);
    // 2025년 대장을 안 줬으니 전년도는 비우고 묻는다
    expect(j.needs.join()).toMatch(/전년도/);
  });
});

// Synthetic duplicate-name roster and payroll: no real data.
async function duplicateRoster(secondLeave: string | null = '2026-11-20') {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('직원현황');
  ws.addRow(['이름', '주민번호', '입사일', '퇴사일', '월급', '4대보험']);
  ws.addRow(['가상동명', '0001013000001', '2026-10-01', '2026-11-15', 2_000_000, '유']);
  ws.addRow(['가상동명', '0001023000002', '2026-11-01', secondLeave, 3_000_000, '유']);
  return toBytes(wb);
}
async function collisionLedger(period: string, rows: [string, number | null][]): Promise<PayLedger> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('급여대장');
  ws.addRow(['이름', '지급합계', '식대', '차량유지비']);
  rows.forEach(([name, pay]) => ws.addRow([name, pay, 0, 0]));
  return { period, bytes: await toBytes(wb) };
}
describe('동명이인과 금액 누락 — 신고서 생성 경계', () => {
  it('동명이인 2명의 자동 합산·이름 선택·수동 합계 모두 신고서 생성을 보류한다', async () => {
    const ls = [await collisionLedger('2026-10', [['가상동명', 2_000_000]]), await collisionLedger('2026-11', [['가상동명', 3_000_000]])];
    for (const extra of [{}, { names: ['가상동명'] }, { totals: { 가상동명: { thisYear: 2_000_000 } } }]) {
      const r = await makeInsuranceReport(await duplicateRoster(), null, { sheet: '직원현황', headerRow: 1 }, {
        kind: 'loss', period: '2026-11', ledgers: ls, ledgerConfig: LEDGER, ...extra,
      });
      expect(r).toMatchObject({ ok: false, code: 'AMBIGUOUS_PERSON' });
      expect(r).not.toHaveProperty('bytes');
      expect(JSON.stringify(r)).not.toMatch(/0001013000001|0001023000002/);
    }
    const active = await makeInsuranceReport(await duplicateRoster(null), null, { sheet: '직원현황', headerRow: 1 }, { kind: 'loss', period: '2026-11' });
    expect(active).toMatchObject({ ok: false, code: 'AMBIGUOUS_PERSON' });
  });
  it('같은 달 이름 중복/별칭 충돌을 합치지 않고 해당연도 합계 보류', async () => {
    const people = [{ name: '가상동명', hireDate: '2026-11-01', lossDate: '2026-11-21' }];
    for (const [rows, aliasMap] of [
      [[['가상동명', 2_000_000], ['가상동명', 3_000_000]], {}],
      [[['가상동명', 2_000_000], ['가상별칭', 3_000_000]], { 가상별칭: '가상동명' }],
    ] as [[string, number][], Record<string, string>][]) {
      const s = await sumInsuredPay([await collisionLedger('2026-11', rows)], LEDGER, people, { aliasMap });
      expect(s.totals['가상동명'].thisYear).toBeUndefined();
      expect(s.warnings.map(w => w.code)).toContain('LEDGER_DUP_NAME');
    }
  });
  it('지급합계 빈칸과 0원을 구분한다', async () => {
    for (const pay of [null, 0]) {
      const s = await sumInsuredPay([await collisionLedger('2026-11', [['가상동명', pay]])], LEDGER, [{ name: '가상동명', hireDate: '2026-11-01', lossDate: '2026-11-21' }]);
      expect(s.totals['가상동명'].thisYear).toBe(pay === null ? undefined : 0);
    }
  });
  it('MCP 도구도 동명이인·충돌 대장에서 결과 파일을 내지 않는다', async () => {
    const tools = new Map<string, (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>>();
    registerPayroll({ registerTool: (n: string, _c: unknown, h: never) => tools.set(n, h) });
    const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
    const invoke = async (ro: Uint8Array, ls: PayLedger[]) => JSON.parse((await tools.get('make_insurance_report_xlsx_bytes')!({
      rosterBase64: b64(ro), kind: 'loss', period: '2026-11', roster: { sheet: '직원현황', headerRow: 1 },
      ledger: LEDGER, ledgers: ls.map(l => ({ period: l.period, base64: b64(l.bytes) })),
    })).content[0].text);
    const collision = await invoke(await duplicateRoster(), []);
    expect(collision).toMatchObject({ ok: false, code: 'AMBIGUOUS_PERSON' });
    expect(collision).not.toHaveProperty('base64');
    const duplicate = await invoke(await roster(), [await collisionLedger('2026-11', [['퇴사2', 2_000_000], ['퇴사2', 3_000_000]])]);
    expect(duplicate).toMatchObject({ ok: false, code: 'AMBIGUOUS_LEDGER' });
    expect(duplicate).not.toHaveProperty('base64');
  });

});
