// k-labor 급여관리 묶음 — 가짜 서버에 걸고 부른다. 값은 모두 합성.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { payrollRemoteSafe, payrollTools, registerPayroll } from '../../tools/k-labor/groups/payroll.mjs';
import { DEFAULT_PAYROLL_CONFIG } from '@/lib/payroll/config';
import { encryptAgile, sourceWorkbook, targetWorkbook } from './payroll-fixtures';

type Handler = (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
type Cfg = { title?: string; annotations?: Record<string, boolean> };
const tools = new Map<string, Handler>();
const cfgs = new Map<string, Cfg>();
registerPayroll({ registerTool(name: string, cfg: Cfg, h: Handler) { tools.set(name, h); cfgs.set(name, cfg); } });
const raw = async (n: string, a: Record<string, unknown>) => (await tools.get(n)!(a)).content[0].text;
const call = async (n: string, a: Record<string, unknown>) => JSON.parse(await raw(n, a));
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
const config = { ...DEFAULT_PAYROLL_CONFIG, partTime: { ...DEFAULT_PAYROLL_CONFIG.partTime!, incomeTaxRate: 0.03 }, period: '2026-11' };

describe('payroll 묶음 — 등록', () => {
  it('도구가 payrollTools 와 같고 title·annotations 를 단다', () => {
    expect([...tools.keys()].sort()).toEqual([...payrollTools].sort());
    for (const n of payrollTools) {
      expect(cfgs.get(n)!.title).toBeTruthy();
      expect(typeof cfgs.get(n)!.annotations?.readOnlyHint).toBe('boolean');
    }
    expect(cfgs.get('check_payroll_ledger_xlsx')!.annotations!.readOnlyHint).toBe(true);
  });
  it('고객 급여파일을 다루므로 공개 원격에는 하나도 싣지 않는다', () => expect(payrollRemoteSafe).toEqual([]));
});

describe('이관 — 암호 원본, 로컬과 base64 결과가 같다', () => {
  it('암호 없이 부르면 PASSWORD_REQUIRED, 암호는 결과에 싣지 않는다', async () => {
    const enc = encryptAgile(await sourceWorkbook(), '합성암호1');
    const target = await targetWorkbook();
    const no = await call('transfer_payroll_xlsx_bytes', { sourceBase64: b64(enc), targetBase64: b64(target), config });
    expect(no.code).toBe('PASSWORD_REQUIRED');
    const bad = await call('transfer_payroll_xlsx_bytes', { sourceBase64: b64(enc), sourcePassword: '틀림', targetBase64: b64(target), config });
    expect(bad.code).toBe('WRONG_PASSWORD');
    const text = await raw('transfer_payroll_xlsx_bytes', { sourceBase64: b64(enc), sourcePassword: '합성암호1', targetBase64: b64(target), config });
    expect(text).not.toContain('합성암호1');
    const ok = JSON.parse(text);
    expect(ok.ok).toBe(true);
    expect(ok.decrypted).toBe(true);
    expect(ok.summary.map((s: { people: number }) => s.people)).toEqual([2, 2, 1]);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k-labor-payroll-'));
    try {
      const sp = path.join(dir, 'src.xlsx');
      const tp = path.join(dir, 'tgt.xlsx');
      fs.writeFileSync(sp, enc);
      fs.writeFileSync(tp, target);
      const local = await call('transfer_payroll_xlsx', { sourceFile: sp, sourcePassword: '합성암호1', targetFile: tp, outFile: path.join(dir, 'out.xlsx'), config });
      expect(local.ok).toBe(true);
      expect(local.summary).toEqual(ok.summary);
      expect(fs.existsSync(path.join(dir, 'out.xlsx'))).toBe(true);
      const again = await call('transfer_payroll_xlsx', { sourceFile: sp, sourcePassword: '합성암호1', targetFile: tp, outFile: path.join(dir, 'out.xlsx'), config });
      expect(again.ok).toBe(false); // 덮어쓰지 않는다
      const same = await call('transfer_payroll_xlsx', { sourceFile: sp, sourcePassword: '합성암호1', targetFile: tp, outFile: tp, config });
      expect(same.ok).toBe(false); // 원본에 쓰지 않는다
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('JSON 도구', () => {
  it('calc_store_pay — 비고가 앞서고 결과 칸이 나온다', async () => {
    const r = await call('calc_store_pay', { period: '2026-11', people: [{ name: '직원1', workType: 'five', monthlyWage: 2_496_000, remarks: '주6일 변경, 매월 5만원 추가수당' }] });
    expect(r.ok).toBe(true);
    expect(r.rows[0].workType).toBe('six');
    expect(r.rows[0].extraAllowance).toBe(50_000);
    expect(r.rows[0].weekendOt).toBeGreaterThan(0);
  });
  it('settle_retirees — 임금총액 없으면 묻는다', async () => {
    const r = await call('settle_retirees', { retirees: [{ name: '직원2', hireDate: '2025-05-01', lastWorkDate: '2026-11-15' }] });
    expect(r.ok).toBe(true);
    expect(r.results[0].retirementDate).toBe('2026-11-16');
    expect(r.results[0].needs.length).toBeGreaterThan(0);
  });
  it('parse_payroll_remarks', async () => {
    const r = await call('parse_payroll_remarks', { texts: ['가불공제 20만원'] });
    expect(r.results[0].advanceDeduction).toBe(200_000);
  });
});
