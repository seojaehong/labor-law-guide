// 급여관리 기본틀 — 합성 자료로만 시험한다(실제 급여파일·개인정보 없음).
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { calcTakeHomePay, takeHomeRatesOn } from '@/lib/calc/take-home-pay';
import { decryptXlsx } from '@/lib/payroll/decrypt';
import { calcStorePay, denominatorOf, DEFAULT_WORK_TYPES, storeRulesFor } from '@/lib/payroll/store';
import { parseRemarks } from '@/lib/payroll/remarks';
import { settleRetiree, unpaidDays } from '@/lib/payroll/retiree';
import { auditRowRefs, checkLedger } from '@/lib/payroll/ledger';
import { applyFormulaFixes, prepareMonth } from '@/lib/payroll/fix';
import { transferPayroll } from '@/lib/payroll/transfer';
import { configErrors, DEFAULT_PAYROLL_CONFIG } from '@/lib/payroll/config';
import { extractXlsxRows } from '@/lib/office/xlsx/extract';
import { encryptAgile, encryptStandard, sourceWorkbook, targetWorkbook, toBytes } from './payroll-fixtures';

const RULES = storeRulesFor('2026-11');

describe('근무형태별 산식', () => {
  it('분모는 네 시간의 합이다(310.5 · 249.6 · 206.5)', () => {
    expect(denominatorOf(DEFAULT_WORK_TYPES.six)).toBe(310.5);
    expect(denominatorOf(DEFAULT_WORK_TYPES.five)).toBe(249.6);
    expect(denominatorOf(DEFAULT_WORK_TYPES.fiveHalf)).toBe(206.5);
  });

  it('주6일 월급 3,105,000 → 시급 10,000, 칸 합 = 월급, 공제는 사이트 계산기 엔진과 같다', () => {
    const r = calcStorePay({ name: '직원1', workType: 'six', monthlyWage: 3_105_000, basisDays: 30 }, RULES);
    expect(r.hourly).toBe(10_000);
    expect([r.base, r.fixedOt, r.weekendOt, r.leave]).toEqual([2_090_000, 326_000, 609_000, 80_000]);
    expect(r.roundingGap).toBe(0);
    expect(r.payTotal).toBe(3_105_000);
    const th = calcTakeHomePay({ pay: 3_105_000, family: 1 }, takeHomeRatesOn('2026-11-30')!);
    expect([r.nps, r.health, r.ltc, r.employment]).toEqual([th.nps, th.health, th.ltc, th.employment]);
    expect(th.status).toBe('ok');
    if (th.status === 'ok') expect(r.incomeTax).toBe(th.tax.incomeTax);
    expect(r.netPay).toBe(r.payTotal - r.deductionTotal!);
  });

  it('결근공제 = ROUNDDOWN(월급 ÷ 기준일수 × 공제일, -1), 추가수당·가불공제 반영', () => {
    const r = calcStorePay({ name: '직원2', workType: 'five', monthlyWage: 2_496_000, basisDays: 31, absentDays: 2, extraAllowance: 100_000, advanceDeduction: 50_000 }, RULES);
    expect(r.absence).toBe(161_030); // 2,496,000 ÷ 31 × 2 = 161,032.25…
    expect(r.payTotal).toBe(2_496_000 + 100_000 - 161_030);
    expect(r.weekendOt).toBe(0);
    expect(r.deductionTotal! - r.advanceDeduction).toBe(r.nps + r.health + r.ltc + r.employment + r.incomeTax! + r.localTax!);
  });

  it('중도입사자는 국민·건강·장기요양 0, 고용은 걷는다', () => {
    const r = calcStorePay({ name: '직원3', workType: 'fiveHalf', monthlyWage: 2_065_000, basisDays: 30, absentDays: 10, midJoin: true }, RULES);
    expect([r.nps, r.health, r.ltc]).toEqual([0, 0, 0]);
    expect(r.employment).toBeGreaterThan(0);
  });

  it('임금총액은 끝수를 버리지 않은 칸을 더해 한 번만 반올림한다(원본 엑셀과 같음)', () => {
    // 합성값: 3,300,000 ÷ 310.5 × (209·32.6·60.9·8) = 2,221,256.04 + 346,473.43 + 647,246.38 + 85,024.15
    const r = calcStorePay({ name: '직원9', workType: 'six', monthlyWage: 3_300_000, basisDays: 30, npsNotice: 85_500 }, RULES);
    expect([r.base, r.fixedOt, r.weekendOt, r.leave]).toEqual([2_221_256, 346_473, 647_246, 85_024]);
    expect(r.payTotal).toBe(3_300_000); // 칸마다 반올림해 더하면 3,299,999
    expect(r.roundingGap).toBe(-1);
    expect(r.warnings.join()).toMatch(/보이는 칸을 더하면 임금총액과 -1원/);
    const th = calcTakeHomePay({ pay: 3_300_000, family: 1 }, takeHomeRatesOn('2026-11-30')!);
    if (th.status === 'ok') expect(r.incomeTax).toBe(th.tax.incomeTax); // 3,300,000 구간
    expect([r.health, r.employment]).toEqual([th.health, th.employment]);
  });

  it('국민연금은 고지액을 그대로 쓰고, 건강·장기요양·고용은 임금총액으로 계산한다', () => {
    const th = calcTakeHomePay({ pay: 3_204_360, family: 1 }, takeHomeRatesOn('2026-11-30')!);
    const n = calcStorePay({ name: '직원10', workType: 'six', monthlyWage: 3_204_360, basisDays: 30, npsNotice: 85_500 }, RULES);
    expect([n.nps, n.npsBasis]).toEqual([85_500, 'notice']);
    expect([n.health, n.ltc, n.employment]).toEqual([th.health, th.ltc, th.employment]);
    expect(n.warnings.join()).not.toMatch(/고지액/);
    // 신고 기준소득월액은 국민연금에만 쓴다 — 건강보험은 여전히 임금총액
    const w = calcStorePay({ name: '직원10', workType: 'six', monthlyWage: 3_204_360, basisDays: 30, insuredWage: 1_800_000 }, RULES);
    expect([w.nps, w.npsBasis]).toEqual([85_500, 'insuredWage']);
    expect(w.health).toBe(th.health);
    // 둘 다 없으면 임금총액으로 계산하고 알린다
    const p = calcStorePay({ name: '직원10', workType: 'six', monthlyWage: 3_204_360, basisDays: 30 }, RULES);
    expect([p.nps, p.npsBasis]).toEqual([th.nps, 'payTotal']);
    expect(p.warnings.join()).toMatch(/국민연금 고지액\(npsNotice\)이 없어 임금총액으로 계산/);
    // 만 60세 이상·중도입사는 고지액이 있어도 0
    expect(calcStorePay({ name: '직원10', workType: 'six', monthlyWage: 3_204_360, basisDays: 30, npsNotice: 85_500, npsExempt: true }, RULES).npsBasis).toBe('exempt');
    const mj = calcStorePay({ name: '직원10', workType: 'six', monthlyWage: 3_204_360, basisDays: 30, npsNotice: 85_500, midJoin: true }, RULES);
    expect([mj.nps, mj.npsBasis]).toEqual([0, 'midJoin']);
  });

  it('고용보험 제외 칸 — 넣으면 고용보험 0, 비우면 임금총액으로 걷는다. 다른 보험은 그대로', () => {
    const base = { name: '직원11', workType: 'six' as const, monthlyWage: 3_204_360, basisDays: 30, npsNotice: 85_500 };
    const on = calcStorePay({ ...base, employmentExempt: true }, RULES);
    const off = calcStorePay(base, RULES);
    expect(on.employment).toBe(0);
    expect(off.employment).toBeGreaterThan(0);
    expect([on.nps, on.health, on.ltc, on.incomeTax]).toEqual([off.nps, off.health, off.ltc, off.incomeTax]);
    expect(on.deductionTotal).toBe(off.deductionTotal! - off.employment);
  });

  it('206.5 시간은 주4일이다', () => {
    expect(DEFAULT_WORK_TYPES.fiveHalf.label).toBe('주4일');
    expect(parseRemarks('주4일로 변경').workType).toBe('fiveHalf');
  });

  it('요율 표가 없는 달은 공제를 계산하지 않고 알린다', () => {
    const r = calcStorePay({ name: '직원4', workType: 'five', monthlyWage: 2_496_000, basisDays: 31 }, storeRulesFor('2025-01'));
    expect(r.incomeTax).toBeNull();
    expect(r.warnings.join()).toMatch(/요율/);
  });
});

describe('비고 해석', () => {
  it('추가수당·가불공제·근무형태 변경', () => {
    const r = parseRemarks('매월 10만원 추가수당, 가불공제 300,000원, 주5일→주6일 변경');
    expect(r.extraAllowance).toBe(100_000);
    expect(r.advanceDeduction).toBe(300_000);
    expect(r.workType).toBe('six');
    expect(r.unknown).toEqual([]);
  });
  it('단위 없는 작은 수는 넣지 않고 묻는다, 모르는 글은 남긴다', () => {
    const r = parseRemarks('가불공제 30 / 식대 별도');
    expect(r.advanceDeduction).toBeUndefined();
    expect(r.questions.length).toBe(1);
    expect(r.unknown).toContain('식대 별도');
  });
  it('주5일 하프', () => expect(parseRemarks('주5하프 근무').workType).toBe('fiveHalf'));
});

describe('퇴사자 정산', () => {
  it('공제일 — 마지막 근무일·입사일·퇴직일 1일', () => {
    expect(unpaidDays('2026-11', null, '2026-11-10')).toBe(20);
    expect(unpaidDays('2026-11', '2026-11-16', null)).toBe(15);
    expect(unpaidDays('2026-11', null, '2026-10-31')).toBe(30);
    expect(unpaidDays('2026-11', '2026-01-01', '2026-11-30')).toBe(0);
  });
  it('중도퇴사 정산 → 퇴직금 → 퇴직소득세가 이어진다', () => {
    const s = settleRetiree({
      name: '직원2', hireDate: '2024-05-01', lastWorkDate: '2026-11-15', wageTotal: 7_488_000, weeklyHours: 40, payout: 'cash',
      midyear: { year: 2026, totalPay: 26_000_000, nonTaxable: 0, pension: 1_150_000, health: 900_000, longTermCare: 118_000, employment: 230_000, paidIncomeTax: 400_000, paidLocalTax: 40_000 },
    });
    expect(s.retirementDate).toBe('2026-11-16');
    expect(s.severance?.eligible).toBe(true);
    expect(s.severance?.amount).toBeGreaterThan(0);
    expect(s.retirementTax?.incomeTax).toBeGreaterThanOrEqual(0);
    expect(s.withholding).not.toBeNull();
    expect(s.midyear?.kind).toBe('ok');
    expect(s.needs).toEqual([]);
  });
  it('3개월 임금총액이 없으면 퇴직금을 짐작하지 않는다', () => {
    const s = settleRetiree({ name: '직원5', hireDate: '2025-01-01', lastWorkDate: '2026-11-30' });
    expect(s.severance).toBeNull();
    expect(s.needs.join()).toMatch(/3개월 임금총액/);
  });
});

describe('행 참조 점검', () => {
  it('자기 행이 아닌 단일 칸 참조만 잡고 고칠 수식을 낸다', () => {
    expect(auditRowRefs('G5*$O$3', 6)).toEqual({ wrongRows: [5], suggested: 'G6*$O$3' });
    expect(auditRowRefs('SUM(H5:H20)+G7', 7).wrongRows).toEqual([]);
    expect(auditRowRefs("VLOOKUP(B7,'도우미'!A5:C99,2,0)", 7).wrongRows).toEqual([]);
    expect(auditRowRefs('IF(A7="B5",1,0)', 7).wrongRows).toEqual([]);
    expect(auditRowRefs('ROUNDDOWN(F8/$O$3*K8,-1)', 9)).toEqual({ wrongRows: [8], suggested: 'ROUNDDOWN(F9/$O$3*K9,-1)' });
  });
});

async function ledgerBook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('임금대장');
  ws.getCell('O3').value = 31; // 11월인데 31 — 잡혀야 한다
  ws.getCell('R1').value = '2026년 10월 지급내역';
  ws.getRow(5).values = ['번호', '이름', '근무형태', '월급', '비고', '공제일', '입사일', '기본', '고정연장', '주말연장', '연차', '결근공제', '지급합계', '소득세'];
  const people = [
    { name: '직원1', wt: '주6일', wage: 3_105_000, remark: '' },
    { name: '직원2', wt: '주5일', wage: 2_496_000, remark: '매월 5만원 추가수당' },
    { name: '직원3', wt: '주5일', wage: 2_496_000, remark: '' },
  ];
  people.forEach((p, i) => {
    const r = 6 + i;
    const row = calcStorePay({ name: p.name, workType: p.wt === '주6일' ? 'six' : 'five', monthlyWage: p.wage, basisDays: 30, extraAllowance: p.remark ? 50_000 : 0 }, RULES);
    ws.getCell(`A${r}`).value = i + 1;
    ws.getCell(`B${r}`).value = p.name;
    ws.getCell(`C${r}`).value = p.wt;
    ws.getCell(`D${r}`).value = p.wage;
    ws.getCell(`E${r}`).value = p.remark;
    ws.getCell(`F${r}`).value = 0;
    ws.getCell(`G${r}`).value = new Date(Date.UTC(2024, 0, 1));
    // H 열은 수식 — 셋째 행은 위 행을 가리키는 사고
    ws.getCell(`H${r}`).value = { formula: r === 8 ? 'ROUND(D7/310.5*209,0)' : `ROUND(D${r}/${p.wt === '주6일' ? 310.5 : 249.6}*209,0)`, result: row.base };
    ws.getCell(`I${r}`).value = row.fixedOt;
    ws.getCell(`J${r}`).value = row.weekendOt;
    ws.getCell(`K${r}`).value = row.leave;
    ws.getCell(`L${r}`).value = row.absence;
    ws.getCell(`M${r}`).value = r === 7 ? row.payTotal + 10 : row.payTotal; // 직원2 지급합계 10원 다름
    ws.getCell(`N${r}`).value = row.incomeTax;
  });
  ws.getCell('B9').value = '합계';
  return toBytes(wb);
}

describe('임금대장 점검·고치기', () => {
  it('기준일수·머리·재계산 대조·행 참조를 칸 주소로 돌려준다', async () => {
    const r = await checkLedger(await ledgerBook(), {
      sheet: '임금대장', firstRow: 6, period: '2026-11', basisDaysCell: 'O3', titleCell: 'R1', rowRefColumns: ['H'], expectedHeadcount: 3,
      columns: { name: 'B', workType: 'C', monthlyWage: 'D', remarks: 'E', absentDays: 'F', hireDate: 'G', base: 'H', fixedOt: 'I', weekendOt: 'J', leave: 'K', absence: 'L', payTotal: 'M', incomeTax: 'N' },
    }, RULES);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const byItem = Object.fromEntries(r.data.checks.map((c) => [c.item, c.ok]));
    expect(byItem).toMatchObject({ 기준일수: false, 머리: false, 인원: true, '행 참조': false, '엔진 재계산 대조': false });
    expect(r.data.headcount).toBe(3);
    const m = r.data.rows.flatMap((x) => x.mismatches);
    expect(m).toEqual([{ field: 'payTotal', cell: 'M7', sheetValue: expect.any(Number), expected: expect.any(Number) }]);
    expect(r.data.rowRefs).toEqual([{ cell: 'H8', formula: 'ROUND(D7/310.5*209,0)', wrongRows: [7], suggested: 'ROUND(D8/310.5*209,0)' }]);

    const fixed = await applyFormulaFixes(await ledgerBook(), '임금대장', [{ cell: 'H8', formula: r.data.rowRefs[0].suggested! }]);
    expect(fixed.ok).toBe(true);
    if (!fixed.ok) return;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(fixed.bytes) as unknown as ArrayBuffer);
    expect((wb.getWorksheet('임금대장')!.getCell('H8').value as { formula: string }).formula).toBe('ROUND(D8/310.5*209,0)');
  });

  it('고용보험 제외 열 — 표시된 사람은 고용보험 0 으로 대조하고, 끝수 남은 칸과 국민연금 손입력 칸은 다르다고 하지 않는다', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('임금대장');
    // 가상 3명: B 이름 · G 월급 · I 기본급(끝수 그대로) · T 임금총액 · AA 국민연금(손입력) · AD 고용 · AJ 고용 제외 표시
    const rows: [string, number, string][] = [['가상A', 3_300_000, ''], ['가상B', 3_204_360, '제외'], ['가상C', 3_204_360, 'Y']];
    rows.forEach(([n, g, ex], i) => {
      const r = 6 + i;
      ws.getCell(`B${r}`).value = n;
      ws.getCell(`G${r}`).value = g;
      ws.getCell(`I${r}`).value = { formula: `G${r}/310.5*209`, result: (g / 310.5) * 209 };
      ws.getCell(`T${r}`).value = { formula: `G${r}`, result: g };
      ws.getCell(`AA${r}`).value = 85_500;
      ws.getCell(`AD${r}`).value = ex ? 0 : Math.floor(Math.round(g * 0.009) / 10) * 10;
      ws.getCell(`AJ${r}`).value = ex || null;
    });
    const bytes = new Uint8Array(await wb.xlsx.writeBuffer());
    const r = await checkLedger(bytes, {
      sheet: '임금대장', firstRow: 6, period: '2026-11', defaultWorkType: 'six', derivedAbsentDays: false,
      columns: { name: 'B', monthlyWage: 'G', base: 'I', payTotal: 'T', nps: 'AA', employment: 'AD', employmentExempt: 'AJ' },
    }, RULES);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.rows.flatMap((x) => x.mismatches)).toEqual([]);
    expect(r.data.rows.map((x) => x.computed?.employment === 0)).toEqual([false, true, true]);
    expect(r.data.rows.map((x) => x.computed?.npsBasis)).toEqual(['notice', 'notice', 'notice']);
  });

  it('새 달 준비 — 기준일수·머리를 쓴다', async () => {
    const p = await prepareMonth(await ledgerBook(), { sheet: '임금대장', period: '2026-11', basisDaysCell: 'O3', titleCell: 'R1' });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const x = await extractXlsxRows(p.bytes, { sheet: '임금대장', headerRow: 1 });
    expect(x.ok).toBe(true);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(p.bytes) as unknown as ArrayBuffer);
    expect(wb.getWorksheet('임금대장')!.getCell('O3').value).toBe(30);
    expect(wb.getWorksheet('임금대장')!.getCell('R1').value).toBe('2026년 11월 지급내역');
  });
});

describe('이관(입력 단계)', () => {
  const cfg = { ...DEFAULT_PAYROLL_CONFIG, partTime: { ...DEFAULT_PAYROLL_CONFIG.partTime!, incomeTaxRate: 0.03 }, period: '2026-11' };
  it('직원·파트타임·일용직을 옮기고 지난달 행을 비우며 합계를 대조한다', async () => {
    const r = await transferPayroll(await sourceWorkbook(), await targetWorkbook(), cfg, { blockValue: (v) => /^\d{6}-\d{7}$/.test(v) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const by = Object.fromEntries(r.summary.map((s) => [s.section, s]));
    expect(by.employees.people).toBe(2);
    expect(by.employees.totalsMatch).toBe(true);
    expect(by.employees.retirees).toEqual([{ name: '직원2', hireDate: '2025-05-01', lastWorkDate: '2026-11-15' }]);
    expect(by.partTime.people).toBe(2);
    expect(by.partTime.totalsMatch).toBe(true);
    expect(by.daily.people).toBe(1);
    expect(r.warnings.some((w) => w.code === 'VALUE_BLOCKED')).toBe(true);
    expect(r.marks.find((m) => m.sheet === '직원')?.highlightRows).toEqual([3]);

    const pt = await extractXlsxRows(r.bytes, { sheet: '파트타임신고', headerRow: 1 });
    const first = pt.rows[0].cells;
    expect(first['이름'].raw).toBe('알바1');
    expect(first['총시간'].raw).toBe(70);
    expect(first['지급액'].raw).toBe(789_600);
    expect(first['소득세'].raw).toBe(23_680); // ROUNDDOWN(789,600 × 3%, -1)
    expect(first['지방세'].raw).toBe(2_360);
    expect(first['실지급'].raw).toBe(789_600 - 23_680 - 2_360);
    const emp = await extractXlsxRows(r.bytes, { sheet: '직원', headerRow: 1 });
    expect(emp.rows.map((x) => x.cells['이름'].raw)).toEqual(['직원1', '직원2']); // 지난달4·5 행은 비워짐
    const daily = await extractXlsxRows(r.bytes, { sheet: '일용직', headerRow: 1 });
    expect(daily.rows[0].cells['근무일수'].raw).toBe(3);
  });

  it('사업장 이름 매핑(aliasMap)을 쓴다', async () => {
    const r = await transferPayroll(await sourceWorkbook(), await targetWorkbook(), { ...cfg, site: { aliasMap: { 직원1: '직원1(A)' } } });
    expect(r.ok && r.summary[0].people).toBe(2);
    if (!r.ok) return;
    const emp = await extractXlsxRows(r.bytes, { sheet: '직원', headerRow: 1 });
    expect(emp.rows[0].cells['이름'].raw).toBe('직원1(A)');
  });
});

describe('암호 걸린 원본', () => {
  it('Agile·Standard 를 풀고, 틀린 암호는 WRONG_PASSWORD', async () => {
    const plain = await sourceWorkbook();
    for (const enc of [encryptAgile(plain, '합성암호1'), encryptStandard(plain, '합성암호1')]) {
      const ok = decryptXlsx(enc, '합성암호1', 20 * 1024 * 1024);
      expect(ok.ok).toBe(true);
      if (ok.ok) expect(Buffer.from(ok.bytes).equals(Buffer.from(plain))).toBe(true);
      const bad = decryptXlsx(enc, '틀림', 20 * 1024 * 1024);
      expect(bad.ok ? 'ok' : bad.code).toBe('WRONG_PASSWORD');
    }
  }, 30_000);
  it('암호 없는 파일은 NOT_ENCRYPTED', async () => {
    const r = decryptXlsx(await sourceWorkbook(), 'x', 1e7);
    expect(r.ok ? 'ok' : r.code).toBe('NOT_ENCRYPTED');
  });
});

describe('엑셀 읽기 보강(백로그 7·8)', () => {
  it('수식 머리칸은 캐시값, 캐시 없는 수식·날짜는 빈 값으로 읽고 던지지 않는다', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('표');
    ws.getCell('A1').value = '이름';
    ws.getCell('B1').value = { formula: '"월"&"급"', result: '월급' };
    ws.getCell('C1').value = '입사일';
    ws.getCell('A2').value = '직원1';
    ws.getCell('B2').value = { formula: 'D2*2' };
    ws.getCell('C2').value = new Date(Number.NaN);
    ws.getCell('C2').numFmt = 'yyyy-mm-dd';
    const r = await extractXlsxRows(await toBytes(wb), { sheet: '표', headerRow: 1 });
    expect(r.ok).toBe(true);
    expect(r.headers).toContain('월급');
    expect(r.headers.join()).not.toMatch(/object/);
    expect(r.rows[0].cells['월급'].raw).toBeNull();
    expect(r.rows[0].cells['입사일'].raw).toBeNull();
  });
});

describe('아르바이트 소득세율 — 기본값 없음', () => {
  it('세금 칸을 쓰는데 incomeTaxRate 가 비면 설정 오류로 멈춘다(조용히 3% 를 쓰지 않는다)', () => {
    const errs = configErrors(DEFAULT_PAYROLL_CONFIG);
    expect(errs.some((e) => e.includes('partTime.incomeTaxRate') && e.includes('incomeTax·localTax·net'))).toBe(true);
  });
  it('incomeTaxRate 를 적으면 통과하고, 지방소득세율은 적지 않아도 된다(법정 10%)', () => {
    const cfg = { ...DEFAULT_PAYROLL_CONFIG, partTime: { ...DEFAULT_PAYROLL_CONFIG.partTime!, incomeTaxRate: 0.03 } };
    expect(configErrors(cfg).filter((e) => e.includes('incomeTaxRate'))).toEqual([]);
  });
  it('세금 칸을 쓰지 않으면 비어 있어도 된다', () => {
    const t = DEFAULT_PAYROLL_CONFIG.partTime!.target;
    const columns = Object.fromEntries(Object.entries(t.columns).filter(([k]) => !['incomeTax', 'localTax', 'net'].includes(k)));
    const cfg = { ...DEFAULT_PAYROLL_CONFIG, partTime: { ...DEFAULT_PAYROLL_CONFIG.partTime!, target: { ...t, columns } } };
    expect(configErrors(cfg).filter((e) => e.includes('incomeTaxRate'))).toEqual([]);
  });
});
