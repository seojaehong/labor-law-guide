// 급여관리 묶음 — 매장 급여관리 기본틀(스펙 v2): 월 자료 이관(입력) → 새 달 준비 → 임금대장 점검·행 참조 고치기 → 퇴사자 정산.
//   transfer_payroll_xlsx · prepare_payroll_month_xlsx · check_payroll_ledger_xlsx · fix_payroll_formulas_xlsx (+ …_bytes)
//   make_insurance_report_xlsx (+ _bytes) — 4대보험 취득·상실신고서(전자신고용 엑셀) 작성. 상실신고는 월별 임금대장에서 보수총액을 더해 채운다. 제출은 하지 않는다.
//   calc_store_pay · settle_retirees · parse_payroll_remarks
// 엔진 = src/lib/payroll. 회사 정보(사업장 이름·경로·이름 매핑·신고 코드)는 도구에 넣지 않고 config 로만 받는다.
// ★ 고객 급여파일을 다루므로 원격(HTTP)판에는 아직 싣지 않는다(payrollRemoteHeld) — REMOTE_POLICY(원격 공개 도구는 고객 파일용이 아님).
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_LIMITS } from '@/lib/office/limits';
import { REMOTE_OFFICE_LIMITS } from '@/lib/mcp/request-boundary';
import { configErrors, DEFAULT_PAYROLL_CONFIG } from '@/lib/payroll/config';
import { decryptXlsx, isCompoundFile } from '@/lib/payroll/decrypt';
import { transferPayroll } from '@/lib/payroll/transfer';
import { checkLedger } from '@/lib/payroll/ledger';
import { applyFormulaFixes, prepareMonth } from '@/lib/payroll/fix';
import { calcStorePay, storeRulesFor, DEFAULT_WORK_TYPES } from '@/lib/payroll/store';
import { settleRetiree } from '@/lib/payroll/retiree';
import { parseRemarks } from '@/lib/payroll/remarks';
import { makeInsuranceReport } from '@/lib/payroll/insurance-report';
import { looksLikeRrn, text, writeNew } from '../lib/common.mjs';
import { decodeRemoteInput, encodeRemoteOutput } from './office.mjs';

export const payrollLocalOnly = ['transfer_payroll_xlsx', 'prepare_payroll_month_xlsx', 'check_payroll_ledger_xlsx', 'fix_payroll_formulas_xlsx', 'make_insurance_report_xlsx'];
export const payrollBytes = ['transfer_payroll_xlsx_bytes', 'prepare_payroll_month_xlsx_bytes', 'check_payroll_ledger_xlsx_bytes', 'fix_payroll_formulas_xlsx_bytes', 'make_insurance_report_xlsx_bytes'];
export const payrollJson = ['calc_store_pay', 'settle_retirees', 'parse_payroll_remarks'];
export const payrollTools = [...payrollLocalOnly, ...payrollBytes, ...payrollJson];
/** 원격판 보류 — 급여파일·임금·퇴사자 자료는 고객 정보라 공개 원격에 싣지 않는다(정책 결정 전까지) */
export const payrollRemoteHeld = [...payrollBytes, ...payrollJson];
export const payrollRemoteSafe = payrollTools.filter((n) => !payrollRemoteHeld.includes(n) && !payrollLocalOnly.includes(n));

const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const MAX_FILE = 20 * 1024 * 1024;
const fail = (error, extra = {}) => text({ ok: false, error, ...extra });
const PERIOD = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'YYYY-MM').describe('귀속 달 YYYY-MM');
const ADDR = z.string().regex(/^[A-Z]{1,3}[1-9]\d*$/, '칸 주소(예 O3)');
const COLS = z.string().regex(/^[A-Z]{1,3}$/, '열 문자');
const ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const won = z.number().int().nonnegative().max(1_000_000_000);

function readInput(file) {
  const p = String(file ?? '').trim();
  if (!p) return '파일 경로를 주세요.';
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return `파일이 없습니다: ${p}`;
  if (fs.statSync(p).size > MAX_FILE) return '20MB 를 넘는 파일은 받지 않습니다.';
  return { path: p, bytes: new Uint8Array(fs.readFileSync(p)) };
}
function checkOut(outFile, srcs) {
  const out = String(outFile ?? '').trim();
  if (!out.toLowerCase().endsWith('.xlsx')) return 'outFile 은 .xlsx 로 끝나야 합니다.';
  if (srcs.some((s) => s && path.resolve(out) === path.resolve(s))) return '원본 파일에는 쓰지 않습니다. outFile 을 바꿔 주세요.';
  if (fs.existsSync(out)) return '이미 있는 파일은 덮어쓰지 않습니다. outFile 을 바꿔 주세요.';
  return { out };
}
function save(out, bytes) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  return writeNew(out, bytes);
}

/** 암호 걸린 원본이면 풀고, 아니면 그대로. 암호는 결과·오류 어디에도 싣지 않는다 */
function openSource(bytes, password, limits) {
  if (!isCompoundFile(bytes)) return { ok: true, bytes, decrypted: false };
  if (!password) return { ok: false, code: 'PASSWORD_REQUIRED', error: '암호가 걸린 파일입니다. sourcePassword 를 주세요.' };
  const r = decryptXlsx(bytes, String(password), limits.maxInputBytes);
  if (!r.ok) return { ok: false, code: r.code, error: r.message };
  return { ok: true, bytes: r.bytes, decrypted: true, method: r.method };
}

const configSchema = z.record(z.string(), z.any()).optional().describe(
  '이관 설정(PayrollConfig) — 비우면 기본틀(정규직→직원, 아르바이트→파트타임신고, 일용직→일용직). ' +
    '갈래별 source{sheet,headerRow,fields:{칸:[머리 후보]},totalLabels} · target{sheet,startRow,columns:{칸:열},dayStart,clearToRow}. ' +
    'site{company,location,filePrefix,aliasMap,reports} 는 사업장 설정(원본 YAML 과 같은 자리). period(YYYY-MM)는 중도퇴사·일용직 마지막 근무일에 쓴다.',
);

async function runTransfer(src, target, a, limits) {
  const cfg = a.config ?? DEFAULT_PAYROLL_CONFIG;
  const errs = configErrors(cfg);
  if (errs.length) return { ok: false, code: 'INVALID_CONFIG', error: errs.join(' / ') };
  const opened = openSource(src, a.sourcePassword, limits);
  if (!opened.ok) return opened;
  const r = await transferPayroll(opened.bytes, target, cfg, { blockValue: looksLikeRrn }, limits);
  if (!r.ok) return { ok: false, code: r.code, error: r.message, warnings: r.warnings };
  return { ok: true, decrypted: opened.decrypted, summary: r.summary, marks: r.marks, warnings: r.warnings, bytes: r.bytes };
}

const ledgerShape = {
  sheet: z.string().max(100).describe('임금대장 시트 이름'),
  firstRow: z.number().int().min(1).max(100000).describe('첫 직원 행'),
  lastRow: z.number().int().min(1).max(100000).optional().describe('마지막 직원 행(비우면 합계 글자·빈 행 3개에서 멈춤)'),
  period: PERIOD,
  columns: z.record(z.string(), COLS).describe('칸 → 열 문자. 필수 name·monthlyWage. 선택 workType·remarks·absentDays·hireDate·leaveDate·family·children·insuredWage·npsNotice(국민연금 고지액 열, 비우면 nps 열을 고지액으로 읽고 대조하지 않음)·employmentExempt(고용보험 제외 표시 열 — 예·Y·제외·면제·○), 대조 칸 base·fixedOt·weekendOt·leave·extraAllowance·absence·payTotal·nps·health·ltc·employment·incomeTax·localTax·advanceDeduction·deductionTotal·netPay'),
  basisDaysCell: ADDR.optional().describe('기준일수 칸(예 O3)'),
  titleCell: ADDR.optional().describe('머리 칸(예 R1)'),
  titleTemplate: z.string().max(100).optional().describe('머리 틀, 기본 「{Y}년 {M}월 지급내역」'),
  defaultWorkType: z.enum(['six', 'five', 'fiveHalf']).optional(),
  rowRefColumns: z.array(COLS).max(200).optional().describe('자기 행만 가리켜야 하는 수식 열(예 H)'),
  leaveDateMeans: z.enum(['lastWorkDay', 'retirementDate']).optional(),
  expectedHeadcount: z.number().int().min(0).max(100000).optional(),
  contractWages: z.record(z.string().max(100), won).optional().describe('급여내역(계약) 이름 → 월급'),
  rules: z.object({ componentRounding: z.enum(['round', 'floor', 'none']).optional(), workTypes: z.record(z.string(), z.any()).optional() }).optional().describe('근무형태 시간·끝수 바꾸기(사업장마다 다르면)'),
};

const toLedgerCfg = (a) => ({ ...a, rules: undefined });
const rulesOf = (a) => storeRulesFor(a.period, a.rules ?? {});

function ledgerSummary(r) {
  if (!r.ok) return { ok: false, code: r.code, error: r.message };
  const d = r.data;
  return {
    ok: true, sheet: d.sheet, period: d.period, headcount: d.headcount, checks: d.checks,
    mismatches: d.rows.filter((x) => x.mismatches.length).map((x) => ({ row: x.row, name: x.name, cells: x.mismatches })),
    notes: d.rows.filter((x) => x.notes.length).map((x) => ({ row: x.row, name: x.name, notes: x.notes })),
    rowRefs: d.rowRefs, retirees: d.retirees, newHires: d.newHires,
    rows: d.rows.map((x) => ({ row: x.row, name: x.name, workType: x.workType, computed: x.computed })),
    warnings: r.warnings,
    principle: '엑셀이 권위다 — 다른 칸은 엔진 설정(근무형태 시간·끝수)·비고 해석부터 확인하고, 엑셀을 고치기 전에 원인을 적어 주세요.',
  };
}

const fixesSchema = z.array(z.object({ cell: ADDR, formula: z.string().min(1).max(8000) })).min(1).max(2000).describe('고칠 칸과 새 수식 — check_payroll_ledger_xlsx 의 rowRefs[].suggested 를 그대로 쓸 수 있다');

const peopleSchema = z.array(z.object({
  name: z.string().min(1).max(100),
  workType: z.enum(['six', 'five', 'fiveHalf']),
  monthlyWage: won,
  absentDays: z.number().min(0).max(31).optional(),
  extraAllowance: won.optional(),
  advanceDeduction: won.optional(),
  remarks: z.string().max(500).optional().describe('비고 — 추가수당·가불공제·근무형태 변경을 읽어 위 값보다 앞서 쓴다'),
  midJoin: z.boolean().optional(),
  family: z.number().int().min(1).max(30).optional(),
  children: z.number().int().min(0).max(20).optional(),
  npsExempt: z.boolean().optional(),
  employmentExempt: z.boolean().optional().describe('고용보험 제외(외국인 체류자격·65세 이후 새로 고용 등) — 비우면 임금총액으로 걷는다'),
  meal: won.optional(),
  npsNotice: won.optional().describe('국민연금 공단 고지액(근로자 몫). 넣으면 그대로 쓴다. 건강·장기요양·고용은 임금총액으로 계산'),
  insuredWage: won.optional().describe('신고 기준소득월액 — 고지액이 없을 때 국민연금만 이 금액으로 계산'),
})).min(1).max(1000);

const midyearSchema = z.object({
  year: z.number().int(), totalPay: won, nonTaxable: won, pension: won, health: won, longTermCare: won, employment: won,
  paidIncomeTax: won, lastMonthSimpleTax: won.optional(), paidLocalTax: won,
}).optional().describe('중도퇴사 연말정산 자료(그해 합계, 기납부는 퇴직월 전 달까지)');

const retireeSchema = z.array(z.object({
  name: z.string().min(1).max(100), hireDate: ISO, lastWorkDate: ISO.describe('마지막 근무일(퇴직일은 다음 날)'),
  wageTotal: won.optional().describe('퇴직 전 3개월 임금총액 — 없으면 퇴직금을 계산하지 않는다'),
  annualBonus: won.optional(), annualLeavePay: won.optional(), dailyOrdinaryWage: z.number().nonnegative().optional(),
  weeklyHours: z.number().min(0).max(80).optional(), interimSettlementDate: ISO.optional(), payout: z.enum(['cash', 'irp']).optional(),
  midyear: midyearSchema,
})).min(1).max(200);

export function registerPayroll(server) {
  // ── 이관(입력 단계)
  const transferDesc =
    '월 급여자료(원본 xlsx, 암호가 있으면 sourcePassword)를 대상 워크북의 직원·파트타임신고·일용직 시트로 옮긴다. 대상의 서식·수식은 그대로 두고 칸 값만 바꾼다. ' +
    '파트타임은 1인 2행(주말·평일)을 1행으로 합치고 소득세=ROUNDDOWN(지급액×partTime.incomeTaxRate,-1)(기본값 없음 — 사업소득 3%로 볼지 사업장마다 정해 설정에 적는다, 비면 INVALID_CONFIG)·지방세=ROUNDDOWN(소득세×10%,-1), 일용직은 날짜 열(1~31)에서 근무일수·마지막 근무일을 센다. ' +
    '지난달 남은 행은 비운다(수식 칸 제외). 원본 합계 행과 지급액 합을 대조해 summary 에 싣는다. 주민등록번호 모양 값은 쓰지 않는다(빈칸+경고). 빨간 글씨·중도퇴사 강조 칸은 marks 로 돌려준다(아직 칠하지 않음). 퇴사자 목록은 settle_retirees 로 이어 간다.';
  server.registerTool('transfer_payroll_xlsx', {
    title: '급여자료 이관(로컬 전용)',
    description: transferDesc,
    inputSchema: { sourceFile: z.string().max(1000), sourcePassword: z.string().max(200).optional().describe('원본 암호(결과에 싣지 않는다)'), targetFile: z.string().max(1000), outFile: z.string().max(1000), config: configSchema },
    annotations: WRITES,
  }, async (a) => {
    const src = readInput(a.sourceFile);
    if (typeof src === 'string') return fail(src);
    const tgt = readInput(a.targetFile);
    if (typeof tgt === 'string') return fail(tgt);
    const o = checkOut(a.outFile, [src.path, tgt.path]);
    if (typeof o === 'string') return fail(o);
    const r = await runTransfer(src.bytes, tgt.bytes, a, DEFAULT_LIMITS);
    if (!r.ok) return text(r);
    if (!save(o.out, r.bytes)) return fail('이미 있는 파일은 덮어쓰지 않습니다. outFile 을 바꿔 주세요.');
    const { bytes: _bytes, ...rest } = r; void _bytes;
    return text({ ...rest, outFile: o.out });
  });
  server.registerTool('transfer_payroll_xlsx_bytes', {
    title: '급여자료 이관(base64)',
    description: `${transferDesc} 입력·결과는 base64(서버에 파일을 남기지 않는다).`,
    inputSchema: { sourceBase64: z.string(), sourcePassword: z.string().max(200).optional(), targetBase64: z.string(), config: configSchema },
    annotations: WRITES,
  }, async (a) => {
    const s = decodeRemoteInput(a.sourceBase64);
    if (!s.ok) return text(s);
    const t = decodeRemoteInput(a.targetBase64);
    if (!t.ok) return text(t);
    const r = await runTransfer(s.bytes, t.bytes, a, REMOTE_OFFICE_LIMITS);
    if (!r.ok) return text(r);
    const out = encodeRemoteOutput(r.bytes);
    if (!out.ok) return text(out);
    const { bytes, ...rest } = r;
    return text({ ...rest, base64: out.base64, outputBytes: bytes.length });
  });

  // ── 새 달 준비(STEP3)
  const prepShape = { sheet: z.string().max(100), period: PERIOD, basisDaysCell: ADDR.optional().describe('기준일수 칸(그 달 날수를 쓴다)'), titleCell: ADDR.optional().describe('머리 칸(「YYYY년 M월 지급내역」)'), titleTemplate: z.string().max(100).optional() };
  const prepDesc = '임금대장 새 달 준비 — 기준일수 칸에 그 달 날수, 머리 칸에 「YYYY년 M월 지급내역」을 쓴다. 수식 칸이면 바꾸지 않고 skipped 로 알린다.';
  server.registerTool('prepare_payroll_month_xlsx', { title: '임금대장 새 달 준비(로컬 전용)', description: prepDesc, inputSchema: { file: z.string().max(1000), outFile: z.string().max(1000), ...prepShape }, annotations: WRITES }, async (a) => {
    const f = readInput(a.file);
    if (typeof f === 'string') return fail(f);
    const o = checkOut(a.outFile, [f.path]);
    if (typeof o === 'string') return fail(o);
    const r = await prepareMonth(f.bytes, a, DEFAULT_LIMITS);
    if (!r.ok) return text({ ok: false, code: r.code, error: r.message });
    if (!save(o.out, r.bytes)) return fail('이미 있는 파일은 덮어쓰지 않습니다.');
    return text({ ok: true, applied: r.applied, skipped: r.skipped, outFile: o.out });
  });
  server.registerTool('prepare_payroll_month_xlsx_bytes', { title: '임금대장 새 달 준비(base64)', description: prepDesc, inputSchema: { base64: z.string(), ...prepShape }, annotations: WRITES }, async (a) => {
    const f = decodeRemoteInput(a.base64);
    if (!f.ok) return text(f);
    const r = await prepareMonth(f.bytes, a, REMOTE_OFFICE_LIMITS);
    if (!r.ok) return text({ ok: false, code: r.code, error: r.message });
    const out = encodeRemoteOutput(r.bytes);
    if (!out.ok) return text(out);
    return text({ ok: true, applied: r.applied, skipped: r.skipped, base64: out.base64 });
  });

  // ── 임금대장 점검(STEP2·STEP7)
  const checkDesc =
    '임금대장 한 장을 행마다 엔진으로 다시 계산해 칸 값(수식 캐시값)과 대조하고, 다른 칸을 칸 주소로 돌려준다(파일은 고치지 않는다). ' +
    '근무형태별 산식(주6일 310.5·주5일 249.6·주4일 206.5 시간, 기본 209/174·고정연장 32.6/26.1·주말연장 60.9·연차 8/6.4)·결근공제 ROUNDDOWN(월급÷기준일수×공제일,-1)·비고(매월 N만원 추가수당·가불공제·근무형태 변경)·4대보험·간이세액표 소득세(사이트 계산기와 같은 엔진, 2026. 3. 1.~2027. 2. 28. 표)·중도입사자 국민·건강·장기요양 0. ' +
    '함께 보는 것: 기준일수·머리, 인원, 계약 월급, 행 참조(지정 열 수식이 자기 행을 가리키는지, 고칠 수식 제안), 퇴사자·입사자 목록. 엑셀이 권위다 — 다른 칸은 원인부터 확인한다.';
  server.registerTool('check_payroll_ledger_xlsx', { title: '임금대장 점검(로컬 전용)', description: checkDesc, inputSchema: { file: z.string().max(1000), ...ledgerShape }, annotations: READS }, async (a) => {
    const f = readInput(a.file);
    if (typeof f === 'string') return fail(f);
    return text(ledgerSummary(await checkLedger(f.bytes, toLedgerCfg(a), rulesOf(a), DEFAULT_LIMITS)));
  });
  server.registerTool('check_payroll_ledger_xlsx_bytes', { title: '임금대장 점검(base64)', description: checkDesc, inputSchema: { base64: z.string(), ...ledgerShape }, annotations: READS }, async (a) => {
    const f = decodeRemoteInput(a.base64);
    if (!f.ok) return text(f);
    return text(ledgerSummary(await checkLedger(f.bytes, toLedgerCfg(a), rulesOf(a), REMOTE_OFFICE_LIMITS)));
  });

  // ── 행 참조 고치기(STEP2)
  const fixDesc = '지정 칸의 수식을 바꿔 새 파일로 낸다(행 삭제·삽입 뒤 다른 행을 가리키는 수식 바로잡기). 바꾼 칸 캐시값은 지우고 엑셀이 열 때 다시 계산하게 한다. 공유·배열 수식 칸은 건너뛴다.';
  server.registerTool('fix_payroll_formulas_xlsx', { title: '임금대장 수식 고치기(로컬 전용)', description: fixDesc, inputSchema: { file: z.string().max(1000), outFile: z.string().max(1000), sheet: z.string().max(100), fixes: fixesSchema }, annotations: WRITES }, async (a) => {
    const f = readInput(a.file);
    if (typeof f === 'string') return fail(f);
    const o = checkOut(a.outFile, [f.path]);
    if (typeof o === 'string') return fail(o);
    const r = await applyFormulaFixes(f.bytes, a.sheet, a.fixes, DEFAULT_LIMITS);
    if (!r.ok) return text({ ok: false, code: r.code, error: r.message });
    if (!save(o.out, r.bytes)) return fail('이미 있는 파일은 덮어쓰지 않습니다.');
    return text({ ok: true, applied: r.applied, skipped: r.skipped, outFile: o.out });
  });
  server.registerTool('fix_payroll_formulas_xlsx_bytes', { title: '임금대장 수식 고치기(base64)', description: fixDesc, inputSchema: { base64: z.string(), sheet: z.string().max(100), fixes: fixesSchema }, annotations: WRITES }, async (a) => {
    const f = decodeRemoteInput(a.base64);
    if (!f.ok) return text(f);
    const r = await applyFormulaFixes(f.bytes, a.sheet, a.fixes, REMOTE_OFFICE_LIMITS);
    if (!r.ok) return text({ ok: false, code: r.code, error: r.message });
    const out = encodeRemoteOutput(r.bytes);
    if (!out.ok) return text(out);
    return text({ ok: true, applied: r.applied, skipped: r.skipped, base64: out.base64 });
  });

  // ── 4대보험 취득·상실신고서(전자신고용 엑셀) — 파일 작성까지, 제출 없음
  const reportShape = {
    kind: z.enum(['acquisition', 'loss']).describe('acquisition=그달 입사자 취득신고, loss=그달 퇴사자 상실신고'),
    period: PERIOD,
    roster: z.object({
      sheet: z.string().max(100), headerRow: z.number().int().min(1).max(1000),
      fields: z.record(z.string(), z.array(z.string().max(100)).max(20)).optional().describe('칸 → 머리 후보. name·rrn·hireDate·leaveDate·pay·insured·nationality·visa·englishName(비우면 기본 후보)'),
      leaveDateMeans: z.enum(['lastWorkDay', 'retirementDate']).optional(),
    }).describe('주민번호가 있는 인사 대장 시트 — 주민번호는 파일에서 신고서 파일로만 옮기고 결과에는 싣지 않는다'),
    names: z.array(z.string().min(1).max(100)).max(500).optional().describe('이 사람만(비우면 그달 입사자·퇴사자 모두)'),
    site: z.record(z.string(), z.any()).optional().describe('사업장 설정 — reports{jobCode,standardHours,contractType,defaultMonthlyPay,pensionAcqCode,healthAcqCode,pensionPayAcqMonth,healthDependent,pensionLossCode,healthLossCode,lossReasonCode,lossReasonText}. 엔진 기본값 없음'),
    totals: z.record(z.string().max(100), z.object({ thisYear: won.optional(), thisYearMonths: z.number().int().min(0).max(12).optional(), prevYear: won.optional(), prevYearMonths: z.number().int().min(0).max(12).optional(), healthThisYear: won.optional(), healthPrevYear: won.optional() })).optional().describe('상실신고 보수총액을 직접 줄 때 — 이름 → 해당연도·전년도 합계와 근무개월수(임금대장 합산보다 먼저 씀)'),
    ledger: z.object({
      sheet: z.string().max(100), headerRow: z.number().int().min(1).max(1000),
      fields: z.object({ name: z.array(z.string().max(100)).max(20).optional(), pay: z.array(z.string().max(100)).max(20).optional(), nonTaxable: z.array(z.string().max(100)).max(40).optional() }).optional().describe('name·pay(지급 합계 칸 후보)·nonTaxable(뺄 비과세 칸 — 맞는 칸 모두). 비우면 기본 후보'),
      totalLabels: z.array(z.string().max(50)).max(20).optional(),
      healthExcludeHireMonth: z.boolean().optional().describe('건강보험 보수총액에서 1일이 아닌 입사 달 보수를 뺄지(기본 false — 보수는 넣고 그달 보험료만 안 붙음)'),
    }).optional().describe('상실신고: 월별 임금대장 읽는 법 — 보수 = 지급 합계 − 비과세 칸'),
    sheet: z.string().max(100).optional().describe('양식 시트(기본 서식)'),
    startRow: z.number().int().min(1).max(100000).optional(),
  };
  const reportDesc =
    '4대보험 취득신고서(그달 입사자) 또는 상실신고서(그달 퇴사자)를 정보연계센터 전자신고용 엑셀 칸 순서로 작성한다. 양식 파일(templateFile)을 주면 그 양식에 채우고, 없으면 같은 칸의 새 파일을 만든다. ' +
    '주민번호는 인사 대장 파일에서 읽어 신고서 파일에만 쓴다. 만 60세 이상 입사자는 국민연금 칸을 비우고, 상실일은 마지막 근무일 다음 날이다. ' +
    '신고 코드·직종·주소정근로시간·기본 보수는 site.reports 에서만 받고(없으면 비우고 needs 로 알림). ' +
    '상실신고 보수총액은 월별 임금대장(귀속 달별)을 주면 퇴사자마다 해당·전년도 합계(지급 합계 − 비과세)와 건강보험 근무개월수를 더해 채우고 근거(payTotals.basis·달별 내역)를 돌려준다. totals 로 직접 줄 수도 있다. 인사 대장 동명이인, 다른 사람 이름과 충돌하는 별칭, 임금대장 중복 행 또는 지급 합계 누락은 신고서 생성을 보류한다. 공단 제출은 하지 않는다.';
  const reportOut = (r) => {
    if (!r.ok) return { ok: false, code: r.code, error: r.message, warnings: r.warnings };
    const { bytes: _b, ...rest } = r;
    void _b;
    return rest;
  };
  server.registerTool('make_insurance_report_xlsx', {
    title: '4대보험 취득·상실신고서 작성(로컬 전용)',
    description: reportDesc,
    inputSchema: {
      rosterFile: z.string().max(1000), rosterPassword: z.string().max(200).optional(), templateFile: z.string().max(1000).optional(), outFile: z.string().max(1000),
      ledgerFiles: z.array(z.object({ file: z.string().max(1000), period: PERIOD, sheet: z.string().max(100).optional(), password: z.string().max(200).optional() })).max(36).optional().describe('상실신고: 월별 임금대장 파일(귀속 달마다 하나)'),
      ...reportShape,
    },
    annotations: WRITES,
  }, async (a) => {
    const ro = readInput(a.rosterFile);
    if (typeof ro === 'string') return fail(ro);
    const ledgers = [];
    const ledgerPaths = [];
    for (const l of a.ledgerFiles ?? []) {
      const f = readInput(l.file);
      if (typeof f === 'string') return fail(f);
      ledgerPaths.push(f.path);
      const op = openSource(f.bytes, l.password, DEFAULT_LIMITS);
      if (!op.ok) return text({ ...op, file: l.period });
      ledgers.push({ period: l.period, bytes: op.bytes, sheet: l.sheet });
    }
    let tpl = null;
    if (a.templateFile) {
      const t = readInput(a.templateFile);
      if (typeof t === 'string') return fail(t);
      tpl = t;
    }
    const o = checkOut(a.outFile, [ro.path, tpl?.path, ...ledgerPaths]);
    if (typeof o === 'string') return fail(o);
    const opened = openSource(ro.bytes, a.rosterPassword, DEFAULT_LIMITS);
    if (!opened.ok) return text(opened);
    const r = await makeInsuranceReport(opened.bytes, tpl?.bytes ?? null, a.roster, { ...a, ledgers, ledgerConfig: a.ledger }, DEFAULT_LIMITS);
    if (!r.ok) return text(reportOut(r));
    if (!save(o.out, r.bytes)) return fail('이미 있는 파일은 덮어쓰지 않습니다. outFile 을 바꿔 주세요.');
    return text({ ...reportOut(r), outFile: o.out });
  });
  server.registerTool('make_insurance_report_xlsx_bytes', {
    title: '4대보험 취득·상실신고서 작성(base64)',
    description: `${reportDesc} 입력·결과는 base64(서버에 파일을 남기지 않는다).`,
    inputSchema: {
      rosterBase64: z.string(), rosterPassword: z.string().max(200).optional(), templateBase64: z.string().optional(),
      ledgers: z.array(z.object({ base64: z.string(), period: PERIOD, sheet: z.string().max(100).optional(), password: z.string().max(200).optional() })).max(24).optional().describe('상실신고: 월별 임금대장(귀속 달마다 하나, base64)'),
      ...reportShape,
    },
    annotations: WRITES,
  }, async (a) => {
    const ro = decodeRemoteInput(a.rosterBase64);
    if (!ro.ok) return text(ro);
    const ledgers = [];
    for (const l of a.ledgers ?? []) {
      const f = decodeRemoteInput(l.base64);
      if (!f.ok) return text({ ...f, ledger: l.period });
      const op = openSource(f.bytes, l.password, REMOTE_OFFICE_LIMITS);
      if (!op.ok) return text({ ...op, ledger: l.period });
      ledgers.push({ period: l.period, bytes: op.bytes, sheet: l.sheet });
    }
    let tpl = null;
    if (a.templateBase64) {
      const t = decodeRemoteInput(a.templateBase64);
      if (!t.ok) return text(t);
      tpl = t.bytes;
    }
    const opened = openSource(ro.bytes, a.rosterPassword, REMOTE_OFFICE_LIMITS);
    if (!opened.ok) return text(opened);
    const r = await makeInsuranceReport(opened.bytes, tpl, a.roster, { ...a, ledgers, ledgerConfig: a.ledger }, REMOTE_OFFICE_LIMITS);
    if (!r.ok) return text(reportOut(r));
    const out = encodeRemoteOutput(r.bytes);
    if (!out.ok) return text(out);
    return text({ ...reportOut(r), base64: out.base64, outputBytes: r.bytes.length });
  });

  // ── 계산(JSON)
  server.registerTool('calc_store_pay', {
    title: '매장 월급제 급여 계산',
    description: '근무형태별 산식으로 한 달 급여를 계산한다: 통상시급=월급÷분모, 기본·고정연장·주말연장·연차 칸, 추가수당, 결근공제, 4대보험 근로자 몫, 간이세액표 소득세·지방소득세, 가불공제, 실지급. 비고를 주면 추가수당·가불공제·근무형태 변경을 읽는다(읽지 못한 글은 notes). 근무형태 시간·끝수는 rules 로 바꾼다. 칸은 원 단위로 보여 주고 임금총액은 끝수를 버리지 않은 칸을 더해 한 번만 반올림한다(원본 엑셀과 같음) — 보이는 칸을 더하지 말 것. 국민연금은 npsNotice(고지액)를 넣지 않으면 임금총액으로 계산하고 npsBasis·warnings 로 알린다.',
    inputSchema: { period: PERIOD, people: peopleSchema, rules: ledgerShape.rules },
    annotations: READS,
  }, async (a) => {
    const rules = storeRulesFor(a.period, a.rules ?? {});
    const [y, m] = a.period.split('-').map(Number);
    const basisDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const rows = a.people.map((p) => {
      const rp = parseRemarks(p.remarks);
      try {
        const row = calcStorePay({ ...p, basisDays, workType: rp.workType ?? p.workType, extraAllowance: rp.extraAllowance ?? p.extraAllowance, advanceDeduction: rp.advanceDeduction ?? p.advanceDeduction }, rules);
        return { ok: true, ...row, notes: [...rp.questions, ...(rp.unknown.length ? [`비고에서 읽지 못한 글: ${rp.unknown.join(' / ')}`] : [])] };
      } catch (e) {
        return { ok: false, name: p.name, error: e.message };
      }
    });
    return text({ ok: true, period: a.period, basisDays, ratesFound: !!rules.rates, workTypes: rules.workTypes, rows, note: '근무형태 시간 값은 사무소 스펙(v2)에서 온 기본값입니다. 법정 값이 아닙니다.' });
  });

  server.registerTool('settle_retirees', {
    title: '퇴사자 정산(중도퇴사 연말정산·퇴직금·퇴직소득세)',
    description: '퇴사자마다 중도퇴사 연말정산(보험료 공제 A·표준세액공제 B 두 경로) → 퇴직금(평균임금, 1년·주15시간 판정) → 퇴직소득세·지방소득세(현금/IRP 원천징수)를 잇는다. 사이트 계산기와 같은 엔진. 퇴직 전 3개월 임금총액·그해 합계처럼 급여파일 한 달치로 알 수 없는 값은 짐작하지 않고 needs 로 돌려준다.',
    inputSchema: { retirees: retireeSchema },
    annotations: READS,
  }, async (a) => text({ ok: true, results: a.retirees.map((r) => settleRetiree(r)) }));

  server.registerTool('parse_payroll_remarks', {
    title: '임금대장 비고 해석',
    description: '비고 글에서 「매월 N만원 추가수당」·「가불공제 N」·근무형태(주6일·주5일·주4일) 변경을 읽는다. 단위가 없어 금액을 정할 수 없으면 넣지 않고 questions 로 묻는다.',
    inputSchema: { texts: z.array(z.string().max(500)).min(1).max(1000) },
    annotations: READS,
  }, async (a) => text({ ok: true, results: a.texts.map((t) => ({ text: t, ...parseRemarks(t) })), defaultWorkTypes: DEFAULT_WORK_TYPES }));
}
