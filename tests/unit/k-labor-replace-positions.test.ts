import { readFileSync } from 'node:fs';
import { DEFAULT_LIMITS, makeDocxFromMarkdown, makeXlsxFromSpec } from '@/lib/office';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { docReplaceJob } from '../../tools/k-labor/lib/doc-jobs.mjs';
import { editZipDocument, readAsMarkdown } from '../../tools/k-labor/lib/doc-desk.mjs';
import { editHwpNative } from '../../tools/k-labor/lib/hwp-native.mjs';

async function archive(files: Record<string, string>) {
  const zip = new JSZip();
  // Supply the package metadata required by the actual doc_read engines.
  const section = 'Contents/section0.xml';
  if (files[section]) {
    files['Contents/header.xml'] = '<hh:head xmlns:hh="http://www.hancom.co.kr/hwpml/2011/head"/>';
    files[section] = '<hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">' + files[section] + '</hs:sec>';
  }
  const sheets = Object.keys(files).filter(n => n.startsWith('xl/worksheets/'));
  if (sheets.length) {
    files['xl/workbook.xml'] = '<workbook><sheets>' + sheets.map((_, i) =>
      `<sheet name="S${i + 1}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>';
    files['xl/_rels/workbook.xml.rels'] = '<Relationships>' + sheets.map((n, i) =>
      `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${n.slice(3)}"/>`).join('') + '</Relationships>';
  }
  for (const [name, xml] of Object.entries(files)) zip.file(name, xml);
  return zip.generateAsync({ type: 'uint8array' });
}

const formats = [
  { kind: 'docx', name: 'word/document.xml', ns: 'w', run: 'r', cell: 'w:tc' },
  { kind: 'pptx', name: 'ppt/slides/slide1.xml', ns: 'a', run: 'r', cell: 'p:sp' },
  { kind: 'hwpx', name: 'Contents/section0.xml', ns: 'hp', run: 'run', cell: 'hp:tc' },
];
const ab = { find: 'AB', replace: 'X', expectedCount: 1 };

describe.each(formats)('expectedCount $kind', ({ kind, name, ns, run, cell }) => {
  const paragraph = (...parts: string[]) => `<${ns}:p>${parts.map(t => `<${ns}:${run}><${ns}:t>${t}</${ns}:t></${ns}:${run}>`).join('')}</${ns}:p>`;
  const p = (...parts: string[]) => kind === 'pptx' ? `<p:sp><p:txBody>${paragraph(...parts)}</p:txBody></p:sp>` : paragraph(...parts);
  const bytes = (xml: string) => archive(kind === 'pptx'
    ? { [name]: '<p:sld>' + xml + '</p:sld>', 'ppt/presentation.xml': '<p:presentation/>' }
    : { [name]: xml });

  it('counts split matches even when replacement contains the search text', async () => {
    const r = await docReplaceJob(await bytes(p('SECRET AB ', 'A', 'B')), { replacements: [{ ...ab, replace: 'AB!' }], previewPdf: true });
    expect(r).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ find: 'AB', expected: 1, found: 2, replaced: 1, crossRun: 1 }] });
    expect(r).not.toHaveProperty('bytes');
    expect(r).not.toHaveProperty('preview');
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });

  it('respects paragraph and cell or shape boundaries', async () => {
    const cells = ['AB', 'A', 'B'].map((t, i) => {
      if (kind === 'pptx') return p(t);
      if (kind === 'hwpx') return `<hp:tc><hp:subList>${p(t)}</hp:subList><hp:cellAddr colAddr="${i}" rowAddr="0"/><hp:cellSpan colSpan="1" rowSpan="1"/></hp:tc>`;
      return `<${cell}>${p(t)}</${cell}>`;
    }).join('');
    const separate = kind === 'hwpx' ? `<hp:p><hp:run><hp:tbl rowCnt="1" colCnt="3"><hp:tr>${cells}</hp:tr></hp:tbl></hp:run></hp:p>`
      : kind === 'docx' ? `<w:tbl><w:tr>${cells}</w:tr></w:tbl>` : cells;
    const r = await editZipDocument(await bytes(separate + p('A') + p('B')), kind, { replacements: [ab] });
    expect(r.crossRun).toEqual([]);
    expect(r.counts).toEqual([{ find: 'AB', replaced: 1 }]);
  });
});

async function docx(...runs: string[]) {
  const d = await makeDocxFromMarkdown('PLACEHOLDER', { limits: { ...DEFAULT_LIMITS } });
  if (!d.ok) throw new Error(d.message);
  const zip = await JSZip.loadAsync(d.files![0].bytes);
  const part = 'word/document.xml';
  zip.file(part, (await zip.file(part)!.async('string')).replace('PLACEHOLDER', runs.join('</w:t></w:r><w:r><w:t>')));
  return zip.generateAsync({ type: 'uint8array' });
}

it('cannot hide a missed split match with a later item', async () => {
  const r = await docReplaceJob(await docx('AB ', 'A', 'B'), { replacements: [ab, { find: 'B', replace: 'Z', expectedCount: 1 }] });
  expect(r).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ find: 'AB', found: 2, crossRun: 1 }] });
  expect(r).not.toHaveProperty('bytes');
});

it('counts sequentially, including repeated search terms and newly created matches', async () => {
  const r = await docReplaceJob(await docx('AB'), { replacements: [{ ...ab, replace: 'ABAB' }, { ...ab, expectedCount: 2 }, { find: 'XX', replace: 'AB', expectedCount: 1 }] });
  expect(r).toMatchObject({ ok: true, counts: [{ find: 'AB', index: 0, replaced: 1 }, { find: 'AB', index: 1, replaced: 2 }, { replaced: 1 }] });
});

it.each([['abb', 'ab'], ['aaa', 'aa']])('counts non-overlapping positions before editing %s', async (source, find) => {
  const r = await docReplaceJob(await docx(source), { replacements: [{ find, replace: 'a', expectedCount: 1 }] });
  expect(r).toMatchObject({ ok: true, reopened: true, counts: [{ find, replaced: 1 }] });
  expect(r).not.toHaveProperty('crossRun');
});

it('native HWP does not count a newly formed match as a missed run', () => {
  const src = readFileSync('tests/fixtures/laws/sample-rules.hwp');
  const input = editHwpNative(src, { replacements: [{ find: '취업규칙', replace: 'abb' }] });
  const r = editHwpNative(input.bytes, { replacements: [{ find: 'ab', replace: 'a', expectedCount: 1 }] });
  expect(r.textAfter).toContain('ab');
  expect(r.crossRun).toEqual([]);
});

it.each(['s', 'inlineStr'])('counts XLSX cells instead of %s definitions', async type => {
  const cell = type === 's' ? '<v>0</v>' : '<is><t>ACME</t></is>';
  const input = await archive({
    'xl/sharedStrings.xml': '<sst><si><t>ACME</t></si><si><t>unused</t></si></sst>',
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${[2, 3].map(i => `<row r="${i}"><c r="A${i}" t="${type}">${cell}</c></row>`).join('')}</sheetData></worksheet>`,
  });
  const item = { find: 'ACME', replace: 'NEW', expectedCount: 1 };
  const no = await docReplaceJob(input, { replacements: [item] });
  expect(no).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ found: 2, replaced: 2 }] });
  expect(no).not.toHaveProperty('bytes');
  const ok = await editZipDocument(input, 'xlsx', { replacements: [{ ...item, expectedCount: 2 }, { find: 'unused', replace: '' }] });
  expect(ok.counts).toEqual([{ find: 'ACME', replaced: 2 }, { find: 'unused', replaced: 0 }]);
  expect(await (await JSZip.loadAsync(ok.bytes)).file('xl/sharedStrings.xml')!.async('string')).toContain('unused');
});

it('treats tabs as match boundaries but still edits the text after them in HWPX', async () => {
  const xml = '<hp:p><hp:run><hp:t>A<hp:tab/>B AB</hp:t></hp:run></hp:p>';
  const input = await archive({ 'Contents/section0.xml': xml });
  const r = await editZipDocument(input, 'hwpx', { replacements: [ab] });
  expect(r.textAfter).toBe('A\nB X');
});

it('counts every occurrence in a shared string on each worksheet', async () => {
  const sheet = "<worksheet><sheetData><row r='1'><c r='A1' t='s'><v>1</v></c></row></sheetData></worksheet>";
  const input = await archive({
    'xl/sharedStrings.xml': '<sst><si/><si><t>AB AB</t></si></sst>',
    'xl/worksheets/sheet1.xml': sheet,
    'xl/worksheets/sheet2.xml': sheet,
  });
  const r = await editZipDocument(input, 'xlsx', { replacements: [{ ...ab, expectedCount: 4 }] });
  expect(r.counts).toEqual([{ find: 'AB', replaced: 4 }]);
  expect(r.textAfter).toBe('X X');
});

it('rejects a split position even when a local hit overlaps it', async () => {
  const r = await docReplaceJob(await docx('a', 'aa'), { replacements: [{ find: 'aa', replace: 'x', expectedCount: 1 }] });
  expect(r).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ found: 1, replaced: 0, crossRun: 1 }] });
});

it('reopens the generated workbook and confirms both changed cells', async () => {
  const book = await makeXlsxFromSpec({
    sheets: [{ name: 'Sheet1', columns: [{ key: 'a', header: 'Company' }], rows: [{ a: 'ACME' }, { a: 'ACME' }] }],
  }, { limits: { ...DEFAULT_LIMITS } });
  if (!book.ok) throw new Error(book.message);
  const input = book.files![0].bytes;
  const r = await docReplaceJob(input, { replacements: [{ find: 'ACME', replace: 'NEW', expectedCount: 2 }] });
  expect(r).toMatchObject({ ok: true, reopened: true, counts: [{ find: 'ACME', replaced: 2 }] });
  if (!('bytes' in r)) throw new Error('Missing XLSX output');
  const { markdown } = await readAsMarkdown(r.bytes, 'xlsx');
  expect(markdown.match(/NEW/g)).toHaveLength(2);
  expect(markdown).not.toContain('ACME');
});
