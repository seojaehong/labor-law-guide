// 4대보험 취득·상실신고서(전자신고용 엑셀) 작성 — 합성 인사 대장만 쓴다(가상 주민번호, 실제 사람 없음).
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { ACQ_HEADERS, ageOn, birthOf, LOSS_HEADERS, makeInsuranceReport, normRrn } from '@/lib/payroll/insurance-report';
import { registerPayroll } from '../../tools/k-labor/groups/payroll.mjs';
import { toBytes } from './payroll-fixtures';

const REPORTS = {
  jobCode: '000', standardHours: '40', contractType: '2', defaultMonthlyPay: 2_000_000,
  pensionAcqCode: 'P1', healthAcqCode: 'H1', pensionPayAcqMonth: '2', healthDependent: 'N',
  pensionLossCode: 'PL', healthLossCode: 'HL', lossReasonCode: 'EL', lossReasonText: '합성 사유',
}; // 코드 값은 시험용 가짜 — 실제 코드는 사업장 설정에서 공단 코드표로 고른다

async function roster(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('직원현황');
  ws.addRow(['이름', '주민번호', '입사일', '퇴사일', '월급', '4대보험', '국적', '체류자격']);
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  ws.addRow(['신입1', '900315-1000001', d('2026-11-10'), null, 2_496_000, '유']);
  ws.addRow(['신입2', '650101-1000002', d('2026-11-01'), null, 2_100_000, '유']);
  ws.addRow(['신입3', '000707-3000003', d('2026-11-03'), null, 1_000_000, '무']);
  ws.addRow(['신입4', '950505-5000004', '2026.11.20', null, null, '', 'VNM', 'E9']);
  ws.addRow(['퇴사1', '880808-2000005', d('2025-03-02'), d('2026-11-15'), 2_600_000, '유']);
  ws.addRow(['퇴사2', '920202-2000006', d('2026-11-01'), d('2026-11-20'), 2_496_000, '유']);
  ws.addRow(['기존1', '850101-1000007', d('2024-01-02'), null, 3_000_000, '유']);
  return toBytes(wb);
}
const ROSTER = { sheet: '직원현황', headerRow: 1 };
async function read(bytes: Uint8Array, sheet = '서식') {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes) as unknown as ArrayBuffer);
  return wb.getWorksheet(sheet)!;
}

describe('주민번호 → 생년월일·나이', () => {
  it('세기·외국인을 가리고 만 나이를 센다', () => {
    expect(normRrn('900315-1000001')).toBe('9003151000001');
    expect(normRrn('12345')).toBeNull();
    expect(birthOf('0007073000003')).toEqual({ birth: '2000-07-07', foreign: false });
    expect(birthOf('9505055000004')).toEqual({ birth: '1995-05-05', foreign: true });
    expect(ageOn('1965-01-01', '2026-11-01')).toBe(61);
    expect(ageOn('1966-11-02', '2026-11-01')).toBe(59);
  });
});

describe('취득신고서', () => {
  it('그달 입사자만, 60세 이상은 연금 칸 비움, 미가입은 뺀다, 외국인은 국적·체류자격', async () => {
    const r = await makeInsuranceReport(await roster(), null, ROSTER, { kind: 'acquisition', period: '2026-11', site: { reports: REPORTS } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 퇴사2 는 같은 달 입사·퇴사 — 취득과 상실 둘 다 낸다
    expect(r.entries.map((e) => [e.name, e.row, e.pension])).toEqual([['신입1', 3, true], ['신입2', 4, false], ['신입4', 5, true], ['퇴사2', 6, true]]);
    expect(r.skipped).toEqual([{ name: '신입3', reason: expect.stringContaining('미가입') }]);
    expect(r.needs).toEqual([]);
    expect(r.warnings.some((w) => w.code === 'NOT_SUBMITTED')).toBe(true);
    const ws = await read(r.bytes);
    expect(ws.getCell('A2').value).toBe(ACQ_HEADERS[0]);
    expect(ws.getCell('A3').value).toBe('9003151000001'); // 글자로
    expect(ws.getCell('A3').numFmt).toBe('@');
    expect([ws.getCell('G3').value, ws.getCell('H3').value, ws.getCell('I3').value, ws.getCell('J3').value]).toEqual([2_496_000, '20261110', '2', 'P1']);
    expect([ws.getCell('O3').value, ws.getCell('Q3').value, ws.getCell('U3').value, ws.getCell('W3').value, ws.getCell('X3').value, ws.getCell('AA3').value]).toEqual([2_496_000, 'H1', 2_496_000, '000', '40', '2']);
    expect([ws.getCell('G4').value, ws.getCell('H4').value, ws.getCell('J4').value]).toEqual([null, null, null]);
    expect(ws.getCell('P4').value).toBe('20261101');
    expect([ws.getCell('E5').value, ws.getCell('F5').value, ws.getCell('O5').value]).toEqual(['VNM', 'E9', 2_000_000]);
    expect(r.entries[2].notes.join()).toMatch(/외국인/);
  });

  it('사업장 설정이 없으면 코드 칸을 비우고 무엇이 비었는지 알린다', async () => {
    const r = await makeInsuranceReport(await roster(), null, ROSTER, { kind: 'acquisition', period: '2026-11', names: ['신입1'] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.needs.join()).toMatch(/jobCode/);
    expect(r.needs.join()).toMatch(/healthAcqCode/);
    const ws = await read(r.bytes);
    expect(ws.getCell('W3').value).toBeNull();
  });

  it('양식 파일을 주면 그 양식에 채우고 다른 시트는 그대로', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('서식');
    ACQ_HEADERS.forEach((h, i) => (ws.getRow(2).getCell(i + 1).value = h));
    wb.addWorksheet('작성방법').getCell('A1').value = '<작성법> 합성';
    const r = await makeInsuranceReport(await roster(), await toBytes(wb), ROSTER, { kind: 'acquisition', period: '2026-11', site: { reports: REPORTS } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await read(r.bytes)).getCell('B3').value).toBe('신입1');
    expect((await read(r.bytes, '작성방법')).getCell('A1').value).toBe('<작성법> 합성');
  });
});

describe('상실신고서', () => {
  it('상실일 = 마지막 근무일 다음 날, 보수총액은 totals 에서, 없으면 묻는다', async () => {
    const r = await makeInsuranceReport(await roster(), null, ROSTER, {
      kind: 'loss', period: '2026-11', site: { reports: REPORTS },
      totals: { 퇴사1: { thisYear: 27_000_000, thisYearMonths: 11, prevYear: 20_000_000, prevYearMonths: 10 } },
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entries.map((e) => [e.name, e.date])).toEqual([['퇴사1', '2026-11-16'], ['퇴사2', '2026-11-21']]);
    expect(r.needs).toEqual([expect.stringContaining('퇴사2: 해당연도 보수총액')]);
    expect(r.entries[1].notes.join()).toMatch(/초일 취득/);
    const ws = await read(r.bytes);
    expect(ws.getCell('A1').value).toBe(LOSS_HEADERS[0]);
    expect([ws.getCell('A2').value, ws.getCell('B2').value, ws.getCell('C2').value]).toEqual(['퇴사1', '8808082000005', null]); // 전화는 옮기지 않는다
    expect([ws.getCell('F2').value, ws.getCell('G2').value, ws.getCell('I2').value, ws.getCell('J2').value]).toEqual(['20261116', 'PL', '20261116', 'HL']);
    expect([ws.getCell('K2').value, ws.getCell('L2').value, ws.getCell('M2').value, ws.getCell('N2').value]).toEqual([27_000_000, 11, 20_000_000, 10]);
    expect([ws.getCell('O2').value, ws.getCell('P2').value, ws.getCell('Q2').value, ws.getCell('R2').value, ws.getCell('T2').value]).toEqual(['20261116', 'EL', '합성 사유', 27_000_000, '20261116']);
  });

  it('퇴사일이 퇴직일을 뜻하면 그날이 상실일', async () => {
    const r = await makeInsuranceReport(await roster(), null, { ...ROSTER, leaveDateMeans: 'retirementDate' }, { kind: 'loss', period: '2026-11', names: ['퇴사1'], site: { reports: REPORTS } });
    expect(r.ok && r.entries[0].date).toBe('2026-11-15');
  });
});

describe('도구 — 주민번호를 결과에 싣지 않는다', () => {
  it('make_insurance_report_xlsx_bytes', async () => {
    const tools = new Map<string, (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>>();
    registerPayroll({ registerTool: (n: string, _c: unknown, h: never) => tools.set(n, h) });
    const out = (await tools.get('make_insurance_report_xlsx_bytes')!({ rosterBase64: Buffer.from(await roster()).toString('base64'), kind: 'acquisition', period: '2026-11', roster: ROSTER, site: { reports: REPORTS } })).content[0].text;
    expect(out).not.toMatch(/9003151000001|900315-1000001/);
    const j = JSON.parse(out);
    expect(j.ok).toBe(true);
    expect(j.entries).toHaveLength(4);
    expect(typeof j.base64).toBe('string');
  });
});
