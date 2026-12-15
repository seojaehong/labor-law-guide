// files 묶음(문서 작업대) — 가져오기·읽기·쪽 그림·찾아 바꾸기·글자색 바꾸기 왕복 시험.
// 원칙: 덜 됐는데 ok:true 는 없다. 견본은 합성(실명·주민번호 없음, 주민번호 모양은 가상값).
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mdToHwpx } from '@/lib/md-hwpx';
import { DEFAULT_LIMITS, makeDocxFromMarkdown, makeMeetingPptx, makeXlsxFromSpec } from '@/lib/office';
import { registerFiles } from '../../tools/k-labor/groups/files.mjs';
import * as H from '../../tools/k-labor/lib/hangul-kordoc.mjs';
import { diffHwpStreams, readCfb, writeCfb } from '../../tools/k-labor/lib/hwp-native.mjs';

// kordoc·@napi-rs/canvas 는 tools/k-labor 의존성이다. 없으면 이유를 남기고 건너뛴다 — `cd tools/k-labor && npm.cmd ci`
let HAS = true;
try {
  await H.loadKordoc();
} catch {
  HAS = false;
  console.warn('[k-labor-files] kordoc 이 설치돼 있지 않아 건너뜁니다 — tools/k-labor 에서 npm.cmd ci');
}
const req = createRequire(path.resolve('tools/k-labor/package.json'));
let CANVAS = true;
try { req('@napi-rs/canvas'); } catch { CANVAS = false; }
const JSZip = req('jszip');

type Reg = { name: string; cfg: { annotations?: object }; handler: (a: object) => Promise<{ content: { text: string }[] }> };
const tools: Reg[] = [];
registerFiles({ registerTool: (name: string, cfg: Reg['cfg'], handler: Reg['handler']) => tools.push({ name, cfg, handler }) });
const call = async (name: string, a: object) => {
  const raw = (await tools.find((t) => t.name === name)!.handler(a)).content[0].text;
  return { ...JSON.parse(raw), _raw: raw };
};
const L = { limits: { ...DEFAULT_LIMITS } };

const MD = ['# 합성 백서', '', '## Ⅰ. 배경', '', '본문 첫 문단입니다. 【센터】 표시는 지웁니다.', '', '| 항목 | 내용 |', '|---|---|', '| 담당 | 【센터】 운영팀 |', '', '둘째 문단 【센터】 끝.'].join('\n');

let dir = '';
const p = (n: string) => path.join(dir, n);
const files = { hwpx: '', hwp: '', docx: '', pptx: '', xlsx: '' };
const extra = { hwpColor: '', hwpSigned: '' };

/** zip 안 한 파일을 고쳐 새 파일로 */
async function patchZip(src: string, out: string, part: string, fn: (x: string) => string) {
  const z = await JSZip.loadAsync(fs.readFileSync(src));
  z.file(part, fn(await z.file(part).async('string')));
  fs.writeFileSync(out, await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
}

beforeAll(async () => {
  if (!HAS) return;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k-labor-files-'));
  process.env.K_LABOR_WORKDIR = p('work');
  const x = await mdToHwpx(MD);
  fs.writeFileSync(p('plain.hwpx'), x);
  // 글자 모양 절반은 빨강, 절반은 초록으로 — 일괄 검정 바꾸기 견본
  let i = 0;
  files.hwpx = p('색.hwpx');
  await patchZip(p('plain.hwpx'), files.hwpx, 'Contents/header.xml', (h) => h.replace(/textColor="#000000"/g, () => (i++ % 2 ? 'textColor="#FF0000"' : 'textColor="#00B050"')));
  const k = await H.loadKordoc();
  files.hwp = p('견본.hwp');
  fs.writeFileSync(files.hwp, await k.hwpxToHwp(x, { warnings: [] }));
  // 빨강·초록 글자 모양이 든 hwp, 그리고 바로 고치기를 거절하는 hwp(머리에 전자 서명 표시) — 대체 경로 시험용
  extra.hwpColor = p('색.hwp');
  fs.writeFileSync(extra.hwpColor, await k.hwpxToHwp(new Uint8Array(fs.readFileSync(files.hwpx)), { warnings: [] }));
  const signed = readCfb(new Uint8Array(fs.readFileSync(files.hwp)));
  const fh = signed.streams.get('FileHeader')!.slice();
  fh[36] |= 0x80;
  signed.streams.set('FileHeader', fh);
  extra.hwpSigned = p('서명표시.hwp');
  fs.writeFileSync(extra.hwpSigned, writeCfb(signed));

  const d = await makeDocxFromMarkdown(MD, L);
  if (!d.ok) throw new Error(d.message);
  fs.writeFileSync(p('plain.docx'), d.files![0].bytes);
  files.docx = p('색.docx');
  // 첫 글자 런에 빨강을 넣고, 「센터」를 런 둘로 갈라 경계 넘는 글자를 만든다
  await patchZip(p('plain.docx'), files.docx, 'word/document.xml', (s) =>
    s.replace('<w:r>', '<w:r><w:rPr><w:color w:val="FF0000"/></w:rPr>').replace('둘째 문단 【센터】 끝.', '둘째 문단 【센</w:t></w:r><w:r><w:t xml:space="preserve">터】 끝.'));

  const m = await makeMeetingPptx(
    {
      kind: 'pre', site: '가상 사업장', cycle: '가상 1회차', basisDate: '2026-11-20', status: { label: '초안' }, scaleId: 's1', scaleName: '가상 척도',
      prior: [{ id: 'R-01', hazard: '가상 위험요인', status: '완료', scaleId: 's1', anchors: ['A-1'] }],
      hazards: [{ id: 'R-01', situation: '상황', cause: '원인', consequence: '결과', anchors: ['A-1'] }],
      anchors: [{ id: 'A-1', source: '가상 평가표', location: '1행' }],
    } as never,
    L as never,
  );
  if (!m.ok) throw new Error(m.message);
  files.pptx = p('회의.pptx');
  fs.writeFileSync(files.pptx, m.files![0].bytes);

  const s = await makeXlsxFromSpec({ sheets: [{ name: '가상표', columns: [{ key: 'a', header: '항목' }, { key: 'b', header: '내용' }], rows: [{ a: '담당', b: '【센터】 운영팀' }, { a: '기한', b: '가상 기한' }] }] } as never, L as never);
  if (!s.ok) throw new Error(s.message);
  files.xlsx = p('표.xlsx');
  fs.writeFileSync(files.xlsx, s.files![0].bytes);
}, 120_000);
afterAll(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.K_LABOR_WORKDIR;
});

describe('files — 등록', () => {
  it('도구 5개, 모두 annotations 네 칸', () => {
    expect(tools.map((t) => t.name)).toEqual(['doc_import', 'doc_read', 'doc_preview', 'doc_pdf', 'doc_replace']);
    for (const t of tools) expect(Object.keys(t.cfg.annotations ?? {}).sort()).toEqual(['destructiveHint', 'idempotentHint', 'openWorldHint', 'readOnlyHint']);
  });
});

describe.skipIf(!HAS)('files — 가져오기', () => {
  it('경로 → 작업 폴더, 형식은 내용으로(확장자 무시), 같은 이름은 -2', async () => {
    fs.copyFileSync(files.hwpx, p('이름만.bin'));
    const a = await call('doc_import', { path: p('이름만.bin'), name: '백서' });
    expect(a.ok, a._raw).toBe(true);
    expect(a.kind).toBe('hwpx');
    expect(a.file).toBe(path.join(p('work'), '백서.hwpx'));
    const b = await call('doc_import', { path: p('이름만.bin'), name: '백서' });
    expect(b.file).toBe(path.join(p('work'), '백서-2.hwpx'));
    expect(b.sha256).toBe(a.sha256);
  });
  it('base64(data: 머리 포함) → docx', async () => {
    const r = await call('doc_import', { base64: `data:application/octet-stream;base64,${fs.readFileSync(files.docx).toString('base64')}`, name: '메일첨부.docx' });
    expect(r.ok, r._raw).toBe(true);
    expect(r.kind).toBe('docx');
    expect(path.basename(r.file)).toBe('메일첨부.docx');
  });
  it('둘을 주거나 http 주소·문서 아닌 내용은 거절', async () => {
    expect((await call('doc_import', { path: files.hwpx, base64: 'AAAA' })).ok).toBe(false);
    expect((await call('doc_import', { url: 'http://example.com/a.hwpx' })).error).toMatch(/https/);
    expect((await call('doc_import', { base64: Buffer.from('그냥 글').toString('base64') })).ok).toBe(false);
  });
});

describe.skipIf(!HAS)('files — 읽기', () => {
  it.each(['hwpx', 'hwp', 'docx', 'pptx', 'xlsx'] as const)('%s → 마크다운 파일, 본문은 응답에 없음', async (k) => {
    const r = await call('doc_read', { file: files[k], outFile: p(`read-${k}.md`) });
    expect(r.ok, r._raw).toBe(true);
    expect(r.kind).toBe(k);
    const md = fs.readFileSync(p(`read-${k}.md`), 'utf8');
    expect(md.length).toBeGreaterThan(10);
    if (k !== 'pptx') expect(md).toContain('센터');
    expect(r._raw).not.toContain('운영팀');
  });
  it('결과 파일이 있으면 덮어쓰지 않음', async () => {
    const r = await call('doc_read', { file: files.hwpx, outFile: p('read-hwpx.md') });
    expect(r.ok).toBe(false);
  });
});

describe.skipIf(!HAS)('files — 찾아 바꾸기·글자색', () => {
  it('hwpx: 표 안 포함 모든 자리 · 빨강·초록 → 검정 · 원본은 그대로', async () => {
    const before = fs.readFileSync(files.hwpx);
    const r = await call('doc_replace', { file: files.hwpx, replacements: [{ find: '【센터】', replace: '' }, { find: '없는글자', replace: 'x' }], recolor: { from: ['#FF0000', '00b050'] } });
    expect(r.ok, r._raw).toBe(true);
    expect(r.counts).toEqual([{ find: '【센터】', replaced: 3 }, { find: '없는글자', replaced: 0 }]);
    expect(r.notFound).toEqual(['없는글자']);
    expect(Object.keys(r.recolored).sort()).toEqual(['#00B050', '#FF0000']);
    expect(r.reopened).toBe(true);
    expect(fs.readFileSync(files.hwpx).equals(before)).toBe(true);
    const z = await JSZip.loadAsync(fs.readFileSync(r.outFile));
    const h = await z.file('Contents/header.xml').async('string');
    expect(h).not.toMatch(/textColor="#(FF0000|00B050)"/);
    // 한글이 여는 조건 — mimetype 이 첫 항목·무압축
    const raw = fs.readFileSync(r.outFile);
    expect(raw.subarray(30, 38).toString('latin1')).toBe('mimetype');
    expect(raw.readUInt16LE(8)).toBe(0);
    const again = await call('doc_read', { file: r.outFile, outFile: p('after.md') });
    expect(fs.readFileSync(p('after.md'), 'utf8')).not.toContain('센터');
    expect(again.ok).toBe(true);
  });
  it('hwp: 기본은 형식 변환 없이 바로 고침 — 본문 흐름만 바뀌고 쪽 수 그대로 · saveAs hwpx 는 옮겨 고침', async () => {
    const args = { replacements: [{ find: '【센터】', replace: '[센터]' }] };
    const a = await call('doc_replace', { file: files.hwp, ...args, outFile: p('바로.hwp') });
    expect(a.ok, a._raw).toBe(true);
    expect(a.outKind).toBe('hwp');
    expect(a.method).toBeTruthy();
    expect(a.converted).toBeUndefined();
    expect(a.pages.before).toBe(a.pages.after);
    const orig = new Uint8Array(fs.readFileSync(files.hwp));
    const out = new Uint8Array(fs.readFileSync(p('바로.hwp')));
    const d = diffHwpStreams(orig, out);
    expect(d.removed).toEqual([]);
    expect(d.added).toEqual([]);
    expect(d.changed.every((n) => /^BodyText\/Section\d+$|^PrvText$/.test(n)), d.changed.join()).toBe(true);
    // 바꾼 수는 hwpx 로 옮겨 고친 경로와 같다
    const b = await call('doc_replace', { file: files.hwp, ...args, saveAs: 'hwpx' });
    expect(b.ok, b._raw).toBe(true);
    expect(b.outKind).toBe('hwpx');
    expect(b.converted).toBeTruthy();
    expect(a.counts).toEqual(b.counts);
    const again = await call('doc_read', { file: p('바로.hwp'), outFile: p('바로.md') });
    expect(again.ok, again._raw).toBe(true);
    const md = fs.readFileSync(p('바로.md'), 'utf8');
    expect(md).not.toContain('【센터】');
    expect(md).toContain('[센터]');
    // 바꿀 글자가 없으면 원본 바이트 그대로
    const none = await call('doc_replace', { file: files.hwp, replacements: [{ find: '없는글자', replace: 'x' }], outFile: p('그대로.hwp') });
    expect(none.ok, none._raw).toBe(true);
    expect(fs.readFileSync(p('그대로.hwp')).equals(fs.readFileSync(files.hwp))).toBe(true);
  });
  it('hwp: 글자색은 글자 모양 색만 바꿈 — DocInfo 하나만 바뀌고 바꾼 수는 hwpx 경로와 같음', async () => {
    const a = await call('doc_replace', { file: extra.hwpColor, recolor: { allNonBlack: true }, outFile: p('검정.hwp') });
    expect(a.ok, a._raw).toBe(true);
    expect(a.outKind).toBe('hwp');
    const d = diffHwpStreams(new Uint8Array(fs.readFileSync(extra.hwpColor)), new Uint8Array(fs.readFileSync(p('검정.hwp'))));
    expect(d).toEqual({ changed: ['DocInfo'], removed: [], added: [] });
    const b = await call('doc_replace', { file: extra.hwpColor, recolor: { allNonBlack: true }, saveAs: 'hwpx' });
    expect(b.ok, b._raw).toBe(true);
    expect(Object.keys(a.recolored)).toEqual(expect.arrayContaining(['#00B050', '#FF0000']));
    expect(a.recolored).toEqual(b.recolored);
    // 한 번 더 돌리면 바꿀 색이 없다
    const c = await call('doc_replace', { file: p('검정.hwp'), recolor: { allNonBlack: true } });
    expect(c.ok, c._raw).toBe(true);
    expect(c.recolored).toEqual({});
  });
  it('hwp: 바로 고칠 수 없는 문서는 옮겨 고친 뒤 hwp 로 다시 쓰고 그 사실·쪽 수를 알림', async () => {
    const r = await call('doc_replace', { file: extra.hwpSigned, replacements: [{ find: '【센터】', replace: '[센터]' }], outFile: p('왕복.hwp') });
    expect(r.ok, r._raw).toBe(true);
    expect(r.outKind).toBe('hwp');
    expect(r.method).toBeUndefined();
    expect(r.converted).toMatch(/다시 썼습니다/);
    expect(r.warnings.some((w: string) => /바로 고치지 못해.*전자 서명/.test(w)), r._raw).toBe(true);
    expect(typeof r.pages?.before).toBe('number');
    expect(fs.readFileSync(p('왕복.hwp')).subarray(0, 4).toString('hex')).toBe('d0cf11e0');
    expect(Array.isArray(r.losses ?? [])).toBe(true);
  });
  it('docx: 런 경계에 걸친 글자는 crossRun 으로 알리고, 빨강 → 검정', async () => {
    const r = await call('doc_replace', { file: files.docx, replacements: [{ find: '【센터】', replace: '' }], recolor: { allNonBlack: true } });
    expect(r.ok, r._raw).toBe(true);
    expect(r.counts[0].replaced).toBe(2);
    expect(r.crossRun).toEqual([{ find: '【센터】', left: 1 }]);
    expect(r.recolored?.['#FF0000']).toBe(1);
  });
  it('expectedCount: 찾은 수가 맞으면 지금과 같은 결과, 다르면 아무 파일도 쓰지 않고 항목마다 예상·찾은 수', async () => {
    // hwpx — 【센터】 는 3곳(표 안 포함)
    const same = await call('doc_replace', { file: files.hwpx, replacements: [{ find: '【센터】', replace: '' }], outFile: p('예상-없음.hwpx') });
    const ok = await call('doc_replace', { file: files.hwpx, replacements: [{ find: '【센터】', replace: '', expectedCount: 3 }], outFile: p('예상-맞음.hwpx') });
    expect(ok.ok, ok._raw).toBe(true);
    expect(ok.counts).toEqual([{ find: '【센터】', replaced: 3 }]);
    expect(ok.sha256).toBe(same.sha256);
    const many = await call('doc_replace', { file: files.hwpx, replacements: [{ find: '【센터】', replace: '', expectedCount: 1 }, { find: '없는글자', replace: 'x' }], outFile: p('예상-hwpx.hwpx') });
    expect(many.ok, many._raw).toBe(false);
    expect(many.code).toBe('COUNT_MISMATCH');
    expect(many.mismatches).toEqual([{ find: '【센터】', expected: 1, found: 3, replaced: 3 }]);
    expect(many.error).toMatch(/예상 1곳 · 찾음 3곳/);
    expect(fs.existsSync(p('예상-hwpx.hwpx'))).toBe(false);
    // 하나만 어긋나도 다른 항목까지 모두 쓰지 않는다
    const mixed = await call('doc_replace', { file: files.hwpx, replacements: [{ find: '【센터】', replace: '', expectedCount: 3 }, { find: '없는글자', replace: 'x', expectedCount: 1 }], outFile: p('예상-섞임.hwpx') });
    expect(mixed.ok, mixed._raw).toBe(false);
    expect(mixed.mismatches).toEqual([{ find: '없는글자', expected: 1, found: 0, replaced: 0 }]);
    expect(fs.existsSync(p('예상-섞임.hwpx'))).toBe(false);
    // hwp — 바로 고치는 경로와 hwpx 로 옮겨 고치는 경로 모두
    for (const saveAs of [undefined, 'hwpx']) {
      const out = p(`예상-hwp-${saveAs ?? 'hwp'}.${saveAs ?? 'hwp'}`);
      const h = await call('doc_replace', { file: files.hwp, replacements: [{ find: '【센터】', replace: '[센터]', expectedCount: 2 }], ...(saveAs ? { saveAs } : {}), outFile: out });
      expect(h.ok, h._raw).toBe(false);
      expect(h.code).toBe('COUNT_MISMATCH');
      expect(h.mismatches).toEqual([{ find: '【센터】', expected: 2, found: 3, replaced: 3 }]);
      expect(fs.existsSync(out)).toBe(false);
      const h3 = await call('doc_replace', { file: files.hwp, replacements: [{ find: '【센터】', replace: '[센터]', expectedCount: 3 }], ...(saveAs ? { saveAs } : {}), outFile: out });
      expect(h3.ok, h3._raw).toBe(true);
    }
    // docx — 3곳 중 1곳이 런 경계에 걸쳐 있다: 3을 예상해도 2곳만 바뀌므로 거절, 2를 예상하면 찾은 수가 3이라 거절
    for (const expectedCount of [3, 2]) {
      const out = p(`예상-docx-${expectedCount}.docx`);
      const d = await call('doc_replace', { file: files.docx, replacements: [{ find: '【센터】', replace: '', expectedCount }], outFile: out });
      expect(d.ok, d._raw).toBe(false);
      expect(d.mismatches).toEqual([{ find: '【센터】', expected: expectedCount, found: 3, replaced: 2, crossRun: 1 }]);
      expect(d.error).toMatch(/글자 모양 경계에 걸쳐 바꾸지 못함/);
      expect(fs.existsSync(out)).toBe(false);
    }
    // xlsx·pptx — 맞으면 고침, 다르면 거절
    const x = await call('doc_replace', { file: files.xlsx, replacements: [{ find: '【센터】', replace: '센터', expectedCount: 1 }], outFile: p('예상.xlsx') });
    expect(x.ok, x._raw).toBe(true);
    const x2 = await call('doc_replace', { file: files.xlsx, replacements: [{ find: '【센터】', replace: '센터', expectedCount: 5 }], outFile: p('예상-틀림.xlsx') });
    expect(x2.mismatches).toEqual([{ find: '【센터】', expected: 5, found: 1, replaced: 1 }]);
    expect(fs.existsSync(p('예상-틀림.xlsx'))).toBe(false);
    const pp = await call('doc_replace', { file: files.pptx, replacements: [{ find: '가상 사업장', replace: '시험 사업장' }] });
    const pp2 = await call('doc_replace', { file: files.pptx, replacements: [{ find: '가상 사업장', replace: '시험 사업장', expectedCount: pp.counts[0].replaced + 1 }], outFile: p('예상-틀림.pptx') });
    expect(pp2.ok, pp2._raw).toBe(false);
    expect(pp2.mismatches[0]).toMatchObject({ expected: pp.counts[0].replaced + 1, found: pp.counts[0].replaced });
    expect(fs.existsSync(p('예상-틀림.pptx'))).toBe(false);
    // 1 이상의 정수가 아니면 거절
    const bad = await call('doc_replace', { file: files.hwpx, replacements: [{ find: '【센터】', replace: '', expectedCount: 0 }] });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/expectedCount/);
  }, 60_000);
  it('pptx·xlsx: 고치고 다시 열림', async () => {
    const x = await call('doc_replace', { file: files.xlsx, replacements: [{ find: '【센터】', replace: '센터' }] });
    expect(x.ok, x._raw).toBe(true);
    expect(x.counts[0].replaced).toBe(1);
    const pp = await call('doc_replace', { file: files.pptx, replacements: [{ find: '가상 사업장', replace: '시험 사업장' }] });
    expect(pp.ok, pp._raw).toBe(true);
    expect(pp.counts[0].replaced).toBeGreaterThan(0);
  });
  it('같은 입력이면 같은 바이트 — 실행 시각이 결과에 들어가지 않음(PC·원격 대조용)', async () => {
    for (const [k, f] of Object.entries(files)) {
      const args = { replacements: [{ find: '【센터】', replace: '[센터]' }], recolor: { allNonBlack: true } };
      const a = await call('doc_replace', { file: f, ...args, outFile: p(`같음1-${k}${path.extname(f)}`) });
      await new Promise((r) => setTimeout(r, 2100)); // zip 날짜는 2초 단위
      const b = await call('doc_replace', { file: f, ...args, outFile: p(`같음2-${k}${path.extname(f)}`) });
      expect(a.ok && b.ok, `${k}: ${a._raw} ${b._raw}`).toBe(true);
      expect(b.sha256, k).toBe(a.sha256);
    }
    // 원본에 없던 폴더 항목을 새로 만들지 않는다(항목 이름 목록이 원본과 같다)
    const names = async (f: string) => Object.keys((await JSZip.loadAsync(fs.readFileSync(f), { createFolders: false })).files).sort();
    expect(await names(p('같음1-hwpx.hwpx'))).toEqual(await names(files.hwpx));
  }, 60_000);
  it('주민번호 모양 입력·덮어쓰기·원본 이름·pdf 는 거절', async () => {
    expect((await call('doc_replace', { file: files.hwpx, replacements: [{ find: '센터', replace: '900101-1234567' }] })).error).toMatch(/주민등록번호/);
    expect((await call('doc_replace', { file: files.hwpx, replacements: [{ find: '센터', replace: 'x' }], outFile: files.hwpx })).ok).toBe(false);
    fs.writeFileSync(p('있음.hwpx'), 'x');
    expect((await call('doc_replace', { file: files.hwpx, replacements: [{ find: '센터', replace: 'x' }], outFile: p('있음.hwpx') })).ok).toBe(false);
    expect(fs.readFileSync(p('있음.hwpx'), 'utf8')).toBe('x');
    expect((await call('doc_replace', { file: files.hwpx })).ok).toBe(false);
  });
});

describe.skipIf(!HAS || !CANVAS)('files — 쪽 그림', () => {
  it('hwpx 쪽마다 PNG · 글꼴 안내', async () => {
    const r = await call('doc_preview', { file: files.hwpx, outDir: p('pages') });
    expect(r.ok, r._raw).toBe(true);
    expect(r.pageCount).toBeGreaterThan(0);
    expect(r.files.length).toBe(r.pageCount);
    for (const f of r.files) expect(fs.readFileSync(f).subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(r.note).toMatch(/나눔고딕/);
  });
  it('images 를 주면 앞쪽 그림이 결과에 실린다(기본은 파일만)', async () => {
    const t = tools.find((x) => x.name === 'doc_preview')! as unknown as { handler: (a: object) => Promise<{ content: { type: string; data?: string; text?: string }[] }> };
    const raw = await t.handler({ file: files.hwpx, outDir: p('pages-img'), images: 1 });
    const imgs = raw.content.filter((c) => c.type === 'image');
    expect(imgs).toHaveLength(1);
    expect(Buffer.from(imgs[0].data!, 'base64').subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(JSON.parse(raw.content[0].text!).shownPages).toEqual([1]);
    const none = await t.handler({ file: files.hwpx, outDir: p('pages-none') });
    expect(none.content.some((c) => c.type === 'image')).toBe(false);
  });
  it('없는 쪽은 거절, 같은 폴더에 다시 그리면 덮어쓰지 않음', async () => {
    expect((await call('doc_preview', { file: files.hwpx, pages: [99] })).error).toMatch(/없는 쪽/);
    expect((await call('doc_preview', { file: files.hwpx, outDir: p('pages') })).ok).toBe(false);
  });
  it('보기용 pdf — 쪽 수가 같고, 글꼴 안내가 문서 정보에 남고, 두 번 만들어도 같다', async () => {
    const a = await call('doc_pdf', { file: files.hwpx, outFile: p('view-a.pdf') });
    expect(a.ok, a._raw).toBe(true);
    const pdf = fs.readFileSync(a.outFile);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(a.pageCount);
    expect(doc.getSubject() ?? '').toMatch(/나눔/);
    const b = await call('doc_pdf', { file: files.hwpx, outFile: p('view-b.pdf') });
    expect(b.sha256).toBe(a.sha256);
    expect((await call('doc_pdf', { file: files.docx })).ok).toBe(false);
  });
  it('찾아 바꾸기는 보기용 pdf 를 기본으로 만들지 않고, previewPdf:true 일 때만 옆에 쓴다', async () => {
    const off = await call('doc_replace', { file: files.hwpx, replacements: [{ find: '【센터】', replace: '' }], outFile: p('nopdf.hwpx') });
    expect(off.ok, off._raw).toBe(true);
    expect(off.previewFile).toBeUndefined();
    const on = await call('doc_replace', { file: files.hwpx, replacements: [{ find: '【센터】', replace: '' }], outFile: p('withpdf.hwpx'), previewPdf: true });
    expect(on.ok, on._raw).toBe(true);
    expect(on.previewFile).toBe(p('withpdf.preview.pdf'));
    expect(on.previewPages).toBeGreaterThan(0);
  });
});
