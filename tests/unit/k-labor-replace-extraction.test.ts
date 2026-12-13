import { readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import * as office from '@/lib/office';
import { DEFAULT_LIMITS, makeXlsxFromSpec } from '@/lib/office';
import { docReplaceJob } from '../../tools/k-labor/lib/doc-jobs.mjs';
import { readAsMarkdown } from '../../tools/k-labor/lib/doc-desk.mjs';
import { parseRecords, readCfb, serializeRecords, writeCfb } from '../../tools/k-labor/lib/hwp-native.mjs';
import { countMismatches } from '../../tools/k-labor/lib/replace-counts.mjs';
import { memoryStorage, userScope } from '../../tools/k-labor/lib/doc-links.mjs';
import { registerRemoteFiles, workerClient } from '../../tools/k-labor/lib/remote-files.mjs';

const ab = { find: 'AB', replace: 'X', expectedCount: 1 };
const acme = { ...ab, find: 'ACME', replace: 'NEW' };
const pack = (z: JSZip) => z.generateAsync({ type: 'uint8array' });
const para = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
function word(xml: string, header = '') {
  const z = new JSZip();
  z.file('word/document.xml', `<w:document><w:body>${xml}</w:body></w:document>`);
  if (header) z.file('word/tplheader1.xml', `<w:hdr>${para(header)}</w:hdr>`);
  return pack(z);
}
const shape = (t: string) => `<p:sp><p:txBody><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:txBody></p:sp>`;
function slides(xml: string) {
  const z = new JSZip();
  z.file('ppt/presentation.xml', '<p:presentation/>');
  z.file('ppt/slides/slide1.xml', `<p:sld><p:spTree>${xml}</p:spTree></p:sld>`);
  return pack(z);
}
async function hwpx(text: string) {
  const z = await JSZip.loadAsync(readFileSync('tests/fixtures/laws/sample-rules.hwpx'));
  const part = 'Contents/section0.xml';
  z.file(part, (await z.file(part)!.async('string')).replace('시험 취업규칙', text));
  return pack(z);
}
function hwp(code: number) {
  const cfb = readCfb(new Uint8Array(readFileSync('tests/fixtures/laws/sample-rules.hwp')));
  const key = 'BodyText/Section0';
  const recs = parseRecords(inflateRawSync(cfb.streams.get(key)!));
  const index = recs.findIndex(r => r.tag === 67 && Buffer.from(r.data).toString('utf16le').includes('시험 취업규칙'));
  const c = String.fromCharCode(code);
  const control = code < 24 ? c + '\0'.repeat(6) + c : c;
  const text = Buffer.from(recs[index].data).toString('utf16le').replace('시험 취업규칙', `AB A${control}B`);
  recs[index].data = Buffer.from(text, 'utf16le');
  const head = Buffer.from(recs[index - 1].data);
  head.writeUInt32LE(((head.readUInt32LE() & 0x80000000) | text.length) >>> 0);
  recs[index - 1].data = head;
  cfb.streams.set(key, deflateRawSync(serializeRecords(recs)));
  return writeCfb(cfb);
}
async function book(rows: string[][]) {
  const r = await makeXlsxFromSpec({ sheets: rows.map((values, i) => ({
    name: 'Sheet' + (i + 1), columns: [{ key: 'a', header: 'Company' }], rows: values.map(a => ({ a })),
  })) }, { limits: { ...DEFAULT_LIMITS } });
  if (!r.ok) throw new Error(r.message);
  return JSZip.loadAsync(r.files![0].bytes);
}
async function change(z: JSZip, name: string, edit: (xml: string) => string) {
  z.file(name, edit(await z.file(name)!.async('string')));
}
const sheet = 'xl/worksheets/sheet1.xml';
const strings = 'xl/sharedStrings.xml';
const prefix = (xml: string) => xml.replace(/<(\/?)([a-zA-Z])/g, '<$1x:$2').replace('xmlns=', 'xmlns:x=');

async function check(bytes: Uint8Array, kind: string, item = ab, saveAs?: string) {
  const read = async (b: Uint8Array, k: string) => (await readAsMarkdown(b, k)).markdown.split(item.find).length - 1;
  const found = await read(bytes, kind);
  expect(found).toBeGreaterThan(0);
  const result = await docReplaceJob(bytes, { replacements: [item], saveAs });
  if (found !== item.expectedCount) {
    expect(result).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ found }] });
    expect(result).not.toHaveProperty('bytes');
  } else {
    expect(result).toMatchObject({ ok: true, counts: [{ replaced: found }] });
    if (!('bytes' in result)) throw new Error('Missing output');
    expect(await read(result.bytes, saveAs ?? kind)).toBe(0);
  }
  return found;
}

describe('checked edits follow doc_read', () => {
  it.each([3, 15, 22, 24, 30, 31])('native and converted HWP control %i', async code => {
    const input = hwp(code);
    for (const saveAs of [undefined, 'hwpx']) {
      expect(await check(input, 'hwp', ab, saveAs)).toBe(code < 30 ? 2 : 1);
    }
  });
  it.each(['fwSpace', 'nbSpace', 'hyphen', 'hypen', 'pic', 'equation', 'autoNum'])('HWPX hp:%s', async tag => {
    await check(await hwpx(`AB A<hp:${tag}/>B`), 'hwpx');
  });
  it('HWPX nested header does not break the outer paragraph', async () => {
    const nested = '</hp:t><hp:ctrl><hp:header><hp:subList><hp:p><hp:run><hp:t>BOX</hp:t></hp:run></hp:p></hp:subList></hp:header></hp:ctrl><hp:t>';
    expect(await check(await hwpx('AB A' + nested + 'B'), 'hwpx')).toBe(2);
  });
  it('HWPX includes CDATA and rejects leftovers even with a matching input count', async () => {
    const input = await hwpx('<![CDATA[AB]]> AB');
    expect(await check(input, 'hwpx')).toBe(2);
    const result = await docReplaceJob(input, { replacements: [{ ...ab, expectedCount: 2 }] });
    expect(result).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ found: 2, crossRun: 1 }] });
    expect(result).not.toHaveProperty('bytes');
  });
  it.each(['<w:noBreakHyphen/>', '<w:ptab/>', '<w:sym/>', '<m:oMath/>', '<w:ruby/>', '<w:footnoteReference/>', '<w:pict/>'])('DOCX %s', async element => {
    await check(await word(para(`AB A</w:t>${element}<w:t>B`)), 'docx');
  });
  it.each(['', '<w:txbxContent>' + para('BOX') + '</w:txbxContent>'])('DOCX drawing and anchor %s', async box => {
    const input = await word(para('AB') + para(`A</w:t></w:r><w:r><w:drawing><wp:anchor>${box}</wp:anchor></w:drawing></w:r><w:r><w:t>B`));
    expect(await check(input, 'docx')).toBe(2);
    const result = await docReplaceJob(input, { replacements: [{ ...ab, expectedCount: 2 }, { find: 'B', replace: 'Y' }] });
    expect(result).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ found: 2, crossRun: 1 }] });
    expect(result).not.toHaveProperty('bytes');
  });
  it('DOCX template header is edited with the body', async () => {
    const bytes = await word(para('ACME'), 'ACME');
    const found = await check(bytes, 'docx', acme);
    const r = await docReplaceJob(bytes, { replacements: [{ ...acme, expectedCount: found }] });
    if (!('bytes' in r)) throw new Error('Missing output');
    expect(await (await JSZip.loadAsync(r.bytes)).file('word/tplheader1.xml')!.async('string')).toContain('NEW');
  });
  it.each(['docx', 'pptx'])('%s AlternateContent counts follow extracted shapes', async kind => {
    const part = kind === 'docx' ? para('ACME') : shape('ACME');
    const xml = `<mc:AlternateContent><mc:Choice>${part}</mc:Choice><mc:Fallback>${part}</mc:Fallback></mc:AlternateContent>`;
    const input = await (kind === 'docx' ? word : slides)(xml);
    for (const expectedCount of [1, 2]) await check(input, kind, { ...acme, expectedCount });
  });
  it.each(['docx', 'pptx', 'hwpx', 'xlsx'])('%s CDATA cannot swallow adjacent text', async kind => {
    const cells = ['<![CDATA[a><!--]]>', 'ACME', '<![CDATA[-->]]>', 'ACME'];
    const z = await book([['first', 'ACME', 'last', 'ACME Ltd']]);
    await change(z, strings, xml => xml.replace('first', cells[0]).replace('last', cells[2]));
    const input = await ({ docx: () => word(cells.map(para).join('')), pptx: () => slides(cells.map(shape).join('')),
      hwpx: () => hwpx(cells.join('</hp:t><hp:t>')), xlsx: () => pack(z) }[kind]!());
    expect(await check(input, kind, acme)).toBe(2);
  });
  it.each(['ACME', 'ACME Ltd'])('numeric XLSX reference with %s', async second => {
    const z = await book([['ACME', second]]);
    await change(z, sheet, xml => xml.replace('<v>1</v>', '<v>&#49;</v>'));
    expect(await check(await pack(z), 'xlsx', acme)).toBe(2);
  });
  it.each(['mixed', 'all', 'orphan', 'renamed'])('XLSX %s references', async mode => {
    const z = await book([['ACME'], ['ACME']]);
    if (mode === 'all' || mode === 'mixed') await change(z, sheet, prefix);
    if (mode === 'all') {
      await change(z, strings, prefix);
      await change(z, 'xl/worksheets/sheet2.xml', prefix);
    }
    if (mode === 'orphan') await change(z, 'xl/workbook.xml', xml => xml.replace(/<sheet [^>]*name="Sheet2"[^>]*\/>/, ''));
    if (mode === 'renamed') {
      const old = 'xl/worksheets/sheet2.xml';
      z.file('xl/worksheets/data.xml', await z.file(old)!.async('string')).remove(old);
      await change(z, 'xl/_rels/workbook.xml.rels', xml => xml.replace('sheet2.xml', 'data.xml'));
    }
    const input = await pack(z);
    const found = await check(input, 'xlsx', acme);
    if (mode !== 'renamed') expect(found).toBe(mode === 'orphan' ? 1 : 2);
    await check(input, 'xlsx', { ...acme, expectedCount: found });
  });
  it('does not skip an unchecked term on a prefixed sheet', async () => {
    const z = await book([['ACME'], ['BETA']]);
    await change(z, sheet, prefix);
    const r = await docReplaceJob(await pack(z), { replacements: [{ find: 'ACME', replace: 'NEW' }, { ...ab, find: 'BETA' }] });
    expect(r).toMatchObject({ ok: true, counts: [{ replaced: 1 }, { replaced: 1 }] });
  });
  it('uses literal, case- and normalization-sensitive sequential matches', async () => {
    const input = await word(para('é.* É.* e\u0301.*'));
    const r = await docReplaceJob(input, { replacements: [{ find: 'é.*', replace: 'AB' }, ab] });
    expect(r).toMatchObject({ ok: true, counts: [{ replaced: 1 }, { replaced: 1 }] });
  });
  it('rejects a split match even if the replacement regenerates the same count', async () => {
    const bytes = await word(para('AB A</w:t></w:r><w:r><w:t>B'));
    const r = await docReplaceJob(bytes, { replacements: [{ ...ab, replace: 'AB!', expectedCount: 2 }] });
    expect(r).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ found: 2, replaced: 1, crossRun: 1 }] });
    expect(r).not.toHaveProperty('bytes');
  });
  it('checks each converted step and keeps conversion metadata', async () => {
    const r = await docReplaceJob(hwp(30), { saveAs: 'hwpx', replacements: [ab, { ...ab, find: 'X', replace: 'Y' }] });
    expect(r).toMatchObject({ ok: true, outKind: 'hwpx', converted: expect.stringContaining('hwpx'), countBasis: 'doc_read-v1' });
    if (!('bytes' in r)) throw new Error('Missing output');
    expect((await readAsMarkdown(r.bytes, 'hwpx')).markdown).toContain('Y A');
  });
  it('extracts once per state and only reopens the result for unchecked edits', async () => {
    const input = await word(para('AB'));
    const read = vi.spyOn(office, 'extractDocx');
    try {
      const replacements = [ab, { ...ab, find: 'X', replace: 'Y' }, { ...ab, find: 'Y', replace: 'Z' }];
      expect(await docReplaceJob(input, { replacements })).toMatchObject({ ok: true });
      expect(read).toHaveBeenCalledTimes(4);
      read.mockClear();
      expect(await docReplaceJob(input, { replacements: replacements.map(({ find, replace }) => ({ find, replace })) })).toMatchObject({ ok: true });
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      read.mockRestore();
    }
  });
  it('rejects a non-string find before counting', async () => {
    const options = JSON.parse('{"replacements":[{"find":1,"replace":"x","expectedCount":1}]}');
    expect(await docReplaceJob(await word(para('AB')), options)).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
  });
  it('rejects an unclosed XML tail before editing', async () => {
    const z = new JSZip();
    z.file('word/document.xml', para('AB') + '<!--'.repeat(5000));
    expect(await docReplaceJob(await pack(z), { replacements: [ab] })).toMatchObject({ ok: false });
  });
});

describe('worker count contract', () => {
  it('sums duplicate leftovers and rejects unrelated results', () => {
    const counts = [{ find: 'AB', replaced: 1 }];
    expect(countMismatches([ab], counts, [0, 1, 2].map(left => ({ find: 'AB', left })))).toMatchObject([{ found: 4, crossRun: 3 }]);
    expect(countMismatches([ab], counts, [{ find: 'C', left: 0 }])).toHaveLength(1);
    expect(countMismatches([ab, { find: 'B', replace: 'Y' }], [...counts, { find: 'C', replaced: 1 }])).toHaveLength(1);
    const repeated = [{ ...counts[0], index: 0 }, { ...counts[0], index: 1 }];
    expect(countMismatches([ab, ab], repeated, [0, 2].map(left => ({ find: 'AB', index: 1, left })))).toMatchObject([{ crossRun: 2 }]);
  });
  type Handler = (args: object) => Promise<{ content: { text: string }[] }>;
  async function simulate(data: object, failedDelete = false) {
    const storage = memoryStorage();
    if (failedDelete) storage.deleteObject = async () => { throw new Error('503 PRIVATE'); };
    const tools = new Map<string, Handler>();
    const runJob = workerClient({ url: 'https://worker.test', token: 'fake', fetchImpl: async (_url, init) => {
      const { outputUrl } = JSON.parse(String(init?.body));
      await storage.put(new URL(outputUrl).pathname.slice(1), new Uint8Array(4));
      return Response.json({ ok: true, op: 'doc.replace', data, output: { bytes: 4 } });
    } });
    registerRemoteFiles({ registerTool(name: string, _cfg: object, handler: Handler) { tools.set(name, handler); } },
      { storage, sub: () => 'local', runJob });
    const call = async (name: string, args: object) => JSON.parse((await tools.get(name)!(args)).content[0].text);
    const { fileId } = await call('doc_upload_link', { name: 'a.docx', bytes: 4 });
    await storage.put(`files/${userScope('local')}/${fileId}`, new Uint8Array(4));
    const reply = await call('doc_replace', { fileId, replacements: [ab] });
    expect(reply).not.toHaveProperty('downloadUrl');
    return reply;
  }
  it('rejects an old worker that only counts physical runs', async () => {
    expect(await simulate({ outKind: 'docx', counts: [{ find: 'AB', replaced: 1 }] })).toMatchObject({ code: 'COUNT_MISMATCH' });
  });
  it('reports cleanup failure even when the output kind is also wrong', async () => {
    const r = await simulate({ outKind: 'hwpx', counts: [{ find: 'AB', replaced: 2 }] }, true);
    expect(r).toMatchObject({ code: 'COUNT_MISMATCH_CLEANUP_FAILED' });
    expect(JSON.stringify(r)).not.toMatch(/PRIVATE|남기지 않았습니다/);
  });
});
