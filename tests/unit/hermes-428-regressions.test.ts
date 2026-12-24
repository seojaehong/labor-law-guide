// #428 에르메스 검수 결함 회귀 시험 — 고치기 전에는 모두 실패했다.
// 1·2 check_contract 미상·음수 · 3 list_employer_duties 0명 · 4 메모(주석) 있는 xlsx · 5 pptx 장 안 도형 번호 겹침
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { registerContract } from '../../tools/k-labor/groups/contract.mjs';
import { registerDuties } from '../../tools/k-labor/groups/duties.mjs';
import { docReadJob, docReplaceJob } from '../../tools/k-labor/lib/doc-jobs.mjs';
import { inspectXlsx } from '@/lib/office/xlsx/inspect';
import { extractXlsxRows } from '@/lib/office/xlsx/extract';
import { fillXlsxTemplate } from '@/lib/office/xlsx/fill';
import { resolveRelTarget } from '@/lib/office/xlsx/exceljs-compat';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { dedupeSlideShapeIds } from '../../src/lib/office/pptx/shape-ids';
import { education, meetingFinal, meetingPre, tbm } from './office-pptx-decks.fixture';
import { INITIAL, buildContract } from '@/app/tools/contract-check/formState';
import { keepFormOnlyFields } from '@/app/tools/contract-check/extractMap';
import { checkContract } from '@/lib/contract-check/engine';
import { normalize } from '@/lib/contract-check/normalize';

type Handler = (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
function handlers(register: (s: unknown) => void): Map<string, Handler> {
  const m = new Map<string, Handler>();
  register({ registerTool: (name: string, _cfg: unknown, h: Handler) => m.set(name, h) });
  return m;
}
const call = async (h: Handler, a: Record<string, unknown>) => JSON.parse((await h(a)).content[0].text);

describe('#428 1·2 check_contract — 미상을 「아님」으로 확정하지 않고, 범위 밖 숫자는 점검하지 않는다', () => {
  const check = handlers(registerContract).get('check_contract')!;
  const minor = async (employee: Record<string, unknown>, period?: Record<string, unknown>) => {
    const r = await call(check, { contract: { employee, ...(period ? { period } : {}) }, terms: 'legal' });
    expect(r.ok).toBe(true);
    return r.results[0].findings.find((f: { code: string }) => f.code === 'MINOR-WORKER');
  };

  it('is_minor:null → 자료 필요(연소자 아님이 아니다)', async () => {
    const f = await minor({ is_minor: null });
    expect(f.status).toBe('자료 필요');
    expect(JSON.stringify(f)).not.toContain('연소자 아님');
  });

  it('is_minor 를 아예 안 줘도 자료 필요', async () => {
    expect((await minor({ name: '갑' })).status).toBe('자료 필요');
  });

  it('is_minor:false 는 그대로 적정, true 는 위험', async () => {
    expect((await minor({ is_minor: false })).status).toBe('적정');
    expect((await minor({ is_minor: true })).status).not.toBe('적정');
  });

  it('is_minor 가 비어도 생년월일과 계약 시작일로 판정한다(만 나이)', async () => {
    const under = await minor({ birth_date: '2009-03-02' }, { start_date: '2027-03-01' }); // 하루 모자라 만 17세
    expect(under.status).not.toBe('적정');
    expect(JSON.stringify(under)).toContain('만 17세');
    const adult = await minor({ birth_date: '2009-03-01' }, { start_date: '2027-03-01' }); // 그날 만 18세
    expect(adult.status).toBe('적정');
  });

  it.each([
    ['work_time.days_per_week', { work_time: { days_per_week: -1 } }],
    ['work_time.days_per_week', { work_time: { days_per_week: 8 } }],
    ['work_time.days_per_week', { work_time: { days_per_week: 0 } }],
    ['wage.monthly_total', { wage: { monthly_total: -100 } }],
    ['wage.items[0].amount', { wage: { items: [{ code: 'BASE', amount: -1 }] } }],
    ['work_time.breaks[0].minutes', { work_time: { breaks: [{ minutes: -30 }] } }],
    ['period.probation.wage_rate_pct', { period: { probation: { applied: true, wage_rate_pct: 120 } } }],
  ])('%s 범위 밖 → ok:false, 그 칸을 짚는다', async (path, contract) => {
    const r = await call(check, { contract });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toContain(path);
  });

  it('범위 안 값(주 5.5일·0원 항목)은 그대로 점검한다', async () => {
    const r = await call(check, { contract: { work_time: { days_per_week: 5.5 }, wage: { monthly_total: 0 } } });
    expect(r.ok).toBe(true);
  });
});

describe('#428 1 근로계약서 점검 화면 — 만 18세 미만 칸', () => {
  const minorFinding = (minor: '' | 'yes' | 'no') => {
    const [c] = normalize([buildContract({ ...INITIAL, minor })]);
    return checkContract(c).find((f) => f.rule_code === 'MINOR-WORKER')!;
  };
  it('답에 따라 is_minor 를 싣고, 모르면 자료 필요', () => {
    expect(buildContract({ ...INITIAL, minor: 'yes' }).employee?.is_minor).toBe(true);
    expect(buildContract({ ...INITIAL, minor: 'no' }).employee?.is_minor).toBe(false);
    expect(buildContract(INITIAL).employee?.is_minor).toBeNull();
    expect(minorFinding('yes').status).toBe('risk');
    expect(minorFinding('no').status).toBe('ok');
    expect(minorFinding('').status).toBe('needs_data');
  });
  it('사진 자동 입력이 고른 답을 지우지 않는다', () => {
    expect(keepFormOnlyFields({ ...INITIAL, minor: 'no' }, { ...INITIAL }).minor).toBe('no');
  });
});

describe('#428 3 list_employer_duties — 0명은 1~4명 구간으로 보내지 않는다', () => {
  const duties = handlers(registerDuties).get('list_employer_duties')!;
  it('headcount 0 → tier 없음·의무 목록 없음, 다음 구간 1~4명', async () => {
    const r = await call(duties, { headcount: 0 });
    expect(r.ok).toBe(true);
    expect(r.tier).toBeNull();
    expect(r.duties).toEqual([]);
    expect(r.count).toBe(0);
    expect(r.next.tier.label).toBe('1~4명');
    expect(r.next.upcoming.length).toBeGreaterThan(0);
    expect(r.headline.join(' ')).toContain('0명');
  });
  it('1명은 그대로 1~4명', async () => {
    const r = await call(duties, { headcount: 1 });
    expect(r.tier.label).toBe('1~4명');
    expect(r.count).toBeGreaterThan(0);
  });
});

/** openpyxl 이 쓰는 꼴의 메모 xlsx — 메모를 xl/comments/comment1.xml, VML 을 xl/drawings/commentsDrawing1.vml 에 두고 절대 경로로 잇는다 */
async function openpyxlStyleCommentedXlsx(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('명부');
  ws.addRow(['이름', '금액']);
  ws.addRow(['가', 100]);
  ws.addRow(['나', 200]);
  ws.getCell('A1').note = '머리행 메모';
  ws.getCell('B2').note = '금액 메모';
  const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer());
  const move = async (from: string, to: string) => {
    zip.file(to, await zip.file(from)!.async('uint8array'));
    zip.remove(from);
  };
  await move('xl/comments1.xml', 'xl/comments/comment1.xml');
  await move('xl/drawings/vmlDrawing1.vml', 'xl/drawings/commentsDrawing1.vml');
  const relsPath = 'xl/worksheets/_rels/sheet1.xml.rels';
  const rels = (await zip.file(relsPath)!.async('string'))
    .replace('Target="../comments1.xml"', 'Target="/xl/comments/comment1.xml"')
    .replace('Target="../drawings/vmlDrawing1.vml"', 'Target="/xl/drawings/commentsDrawing1.vml"');
  zip.file(relsPath, rels);
  const ct = (await zip.file('[Content_Types].xml')!.async('string')).replace('/xl/comments1.xml', '/xl/comments/comment1.xml');
  zip.file('[Content_Types].xml', ct);
  return zip.generateAsync({ type: 'uint8array' });
}

describe('#428 4 메모(주석) 있는 xlsx — 메모를 지우지 않고 읽고·채우고·고친다', () => {
  it('합성 파일이 고치기 전 실패 모양(메모 부품이 ExcelJS 이름 밖)인지', async () => {
    const zip = await JSZip.loadAsync(await openpyxlStyleCommentedXlsx());
    expect(zip.file('xl/comments/comment1.xml')).toBeTruthy();
    expect(zip.file('xl/comments1.xml')).toBeNull();
  });

  it('inspect·extract 가 열린다', async () => {
    const bytes = await openpyxlStyleCommentedXlsx();
    const i = await inspectXlsx(bytes);
    expect(i.ok, i.reason).toBe(true);
    expect(i.sheets[0].name).toBe('명부');
    const e = await extractXlsxRows(bytes);
    expect(e.ok, e.reason).toBe(true);
    expect(e.rows.map((r) => r.cells['금액'].raw)).toEqual([100, 200]);
  });

  it('fill 결과에 메모가 원래 자리·내용 그대로 남는다', async () => {
    const bytes = await openpyxlStyleCommentedXlsx();
    const before = await JSZip.loadAsync(bytes);
    const r = await fillXlsxTemplate(bytes, { cells: [{ sheet: '명부', cell: 'B3', value: 300 }] });
    expect(r.ok, r.reason).toBe(true);
    const after = await JSZip.loadAsync(r.bytes!);
    for (const p of ['xl/comments/comment1.xml', 'xl/drawings/commentsDrawing1.vml', 'xl/worksheets/_rels/sheet1.xml.rels']) {
      expect(await after.file(p)!.async('string'), p).toBe(await before.file(p)!.async('string'));
    }
    expect(after.file('xl/comments1.xml')).toBeNull(); // ExcelJS 판독용 사본 이름이 출력에 새지 않는다
    const back = await extractXlsxRows(r.bytes!);
    expect(back.rows[1].cells['금액'].raw).toBe(300);
  });

  it('doc_read·doc_replace(WRITE_FAILED 였던 것)가 되고 메모가 남는다', async () => {
    const bytes = await openpyxlStyleCommentedXlsx();
    const read = (await docReadJob(bytes)) as { ok: boolean; error?: string };
    expect(read.ok, read.error).toBe(true);
    const r = (await docReplaceJob(bytes, { replacements: [{ find: '가', replace: '다' }] })) as {
      ok: boolean;
      code?: string;
      error?: string;
      bytes?: Uint8Array;
    };
    expect(r.ok, `${r.code} ${r.error}`).toBe(true);
    const after = await JSZip.loadAsync(r.bytes!);
    expect(await after.file('xl/comments/comment1.xml')!.async('string')).toContain('금액 메모');
  });

  it('관계 Target 풀이 — 상대·절대·외부', () => {
    expect(resolveRelTarget('xl/worksheets/_rels/sheet1.xml.rels', '../comments1.xml')).toBe('xl/comments1.xml');
    expect(resolveRelTarget('xl/worksheets/_rels/sheet1.xml.rels', '/xl/comments/comment1.xml')).toBe('xl/comments/comment1.xml');
    expect(resolveRelTarget('xl/worksheets/_rels/sheet1.xml.rels', 'https://example.com/a')).toBeNull();
  });
});

async function duplicateIds(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const out: string[] = [];
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const ids = [...(await zip.file(name)!.async('string')).matchAll(/<p:cNvPr\b[^>]*?\bid="(\d+)"/g)].map((m) => m[1]);
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    if (dup.length) out.push(`${name}: ${dup.join(',')}`);
  }
  return out;
}

describe('#428 5 pptx 덱 4종 — 장 안 도형 번호(cNvPr id)가 겹치지 않는다', () => {
  const decks: [string, (o?: Record<string, unknown>) => Promise<{ ok: boolean; bytes?: Uint8Array }>][] = [
    ['회의 pre', (o) => makeMeetingPptx(meetingPre(), { kind: 'pre', ...o } as never)],
    ['회의 final', (o) => makeMeetingPptx(meetingFinal(), { kind: 'final', ...o } as never)],
    ['TBM', (o) => makeTbmPptx(tbm(), o as never)],
    ['교안', (o) => makeEducationPptx(education(), o as never)],
    ['전파본', (o) => makeBroadcastPptx(meetingFinal(), o as never)],
  ];
  it.each(decks)('%s — 기본', async (_n, make) => {
    const r = await make();
    expect(r.ok).toBe(true);
    expect(await duplicateIds(r.bytes!)).toEqual([]);
  });
  it.each(decks)('%s — 디자인 프리셋(report)', async (_n, make) => {
    const r = await make({ design: 'report' });
    expect(r.ok).toBe(true);
    expect(await duplicateIds(r.bytes!)).toEqual([]);
  });

  it('겹친 번호 가운데 표(graphicFrame) 쪽만 새 번호로 — 도형 번호는 그대로', () => {
    const xml =
      '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/></p:nvGrpSpPr>' +
      '<p:sp><p:nvSpPr><p:cNvPr id="3" name="title"/></p:nvSpPr></p:sp>' +
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Table 0"/></p:nvGraphicFramePr></p:graphicFrame></p:spTree>';
    const r = dedupeSlideShapeIds(xml);
    expect(r.changed).toBe(1);
    expect(r.xml).toContain('<p:cNvPr id="3" name="title"/>');
    expect(r.xml).toContain('<p:cNvPr id="4" name="Table 0"/>');
    expect(dedupeSlideShapeIds(r.xml).changed).toBe(0);
  });
});
