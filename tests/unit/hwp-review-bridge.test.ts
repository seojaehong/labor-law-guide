import JSZip from 'jszip';
import { runToego } from '../../tools/k-labor/lib/prose/toego.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { HwpDocument, initSync } from '@rhwp/core';
import { installReview } from '../../scripts/hwp-editor/studio-review';
import { makeReview, joinParagraphs, type LegacyReviewBridge, type ReviewBridge } from '../../src/lib/toego/editor-review';
import { runToegoBrowser } from '../../src/lib/toego/entry.mjs';

const require = createRequire(import.meta.url);
beforeAll(() => initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) }));
const docs: HwpDocument[] = [];
afterEach(() => { for (const doc of docs.splice(0)) doc.free(); });

function documentWith(text: string) {
  const doc = HwpDocument.createEmpty();
  docs.push(doc);
  doc.insertText(0, 0, 0, text);
  return doc;
}
async function analyze(text: string) {
  return runToegoBrowser({ text, genre: 'general' });
}
function studio(first: HwpDocument) {
  let doc = first;
  const frame = {} as Window & { llgReview: LegacyReviewBridge; llgReviewV2: ReviewBridge };
  const events = new Map<string, () => void>();
  const focus = vi.fn(() => true);
  installReview(frame, { on: (name, handler) => {
    events.set(name, handler);
    return () => events.delete(name);
  } }, () => doc, () => true, focus);
  const bridge = frame.llgReviewV2;
  const bind = (readOnly = false) => bridge.bindDocument(readOnly, analyze);
  const cards = async () => (await bridge.read('general'))!.cards;
  bind();
  return { frame, bridge, cards, bind, focus, swap(next: HwpDocument) {
    doc = next;
    events.get('document-swapped')!();
    bind();
  } };
}
it('discards a delayed check after a newer round has issued its cards', async () => {
  const s = studio(documentWith('가다 . 뒤'));
  let release!: () => void;
  let started!: () => void;
  const analyzing = new Promise<void>(resolve => { started = resolve; });
  const delayed = new Promise<void>(resolve => { release = resolve; });
  s.bridge.bindDocument(false, async text => {
    started();
    await delayed;
    return analyze(text);
  });
  const old = s.bridge.read('general');
  await analyzing;
  s.bind();
  const latest = await s.bridge.read('general');
  release();
  await expect(old).resolves.toBeUndefined();
  expect(s.bridge.select(latest!.cards[0])).toBe(true);
});
it('document replacement and a new review revoke previously issued cards', async () => {
  const s = studio(documentWith('할수 있다'));
  const old = (await s.cards())[0];
  s.swap(documentWith('할수박'));
  expect(await s.cards()).toHaveLength(0);
  expect(s.bridge.select(old)).toBe(false);
  s.swap(documentWith('가다 . 뒤'));
  const [a] = await s.cards();
  const [b] = await s.cards();
  expect(b.documentId).toBeDefined();
  expect(b.round).not.toBe(a.round);
  expect(s.bridge.select(a)).toBe(false);
  expect(s.bridge.select({ ...b })).toBe(false);
  expect(s.bridge.canReplace({ ...b })).toBe(false);
  expect(s.bridge.select(b)).toBe(true);
  s.swap(documentWith('가다 . 뒤'));
  const [reopened] = await s.cards();
  expect(reopened.documentId).not.toBe(b.documentId);
  expect(s.bridge.select(b)).toBe(false);
});
it('keeps quantity lists and conditional clauses distinct in reopened HWPX cells', async () => {
  const condition = '잔여 인원이 0인 이상, 회의를 열 수 없다';
  const values = ['5인 이상, 10인 미만', '근로자 5인 이상, 10인 미만', '100제곱미터 이상, 200제곱미터 미만', '1년 6개월 이상, 2년 미만', condition];
  const zip = await JSZip.loadAsync(readFileSync('tests/fixtures/laws/table-rules.hwpx'));
  const section = 'Contents/section1.xml';
  const xml = await zip.file(section)!.async('string');
  const body = xml.replace(/<hp:tc\b[\s\S]*?<\/hp:tc>/, cell => {
    let i = 0;
    return cell.replace(/<hp:p\b[\s\S]*?<\/hp:p>/g, paragraph => {
      if (i >= values.length) return paragraph;
      let content = values[i++];
      return paragraph.replace(/<hp:t>[^<]*<\/hp:t>/g, () => {
        const run = `<hp:t>${content}</hp:t>`;
        content = '';
        return run;
      });
    });
  });
  zip.file(section, body);
  const reopened = new HwpDocument(await zip.generateAsync({ type: 'uint8array' }));
  docs.push(reopened);
  const { bridge } = studio(reopened);
  bridge.bindDocument(false, async (text, _privacy, genre, _signal, cellLines) => {
    expect(text).not.toContain('|');
    expect(text.split('\n')).toEqual(expect.arrayContaining(values));
    const result = runToegoBrowser({ text, genre, cellLines });
    expect(result.norms).toEqual(runToego({ text, genre, norms: cellLines ? { cellLines } : {} }, { publicOnly: true }).norms);
    return result;
  });
  const review = await bridge.read('general');
  const hits = review!.cards.filter(card => card.piece === '이상,');
  expect(hits.map(card => card.target?.loc.path.at(-1)?.cellIndex)).toEqual([0]);
  expect(hits[0].target?.at).toBe(condition.indexOf('이상,'));
});

it.each([
  ['1년 6개월 이상, 2년 6개월 미만', false],
  ['근로자 5인 이상, 기타', false],
  ['잔여 인원이 0인 이상, 3인 이상을 선발할 수 없다', true],
  ['잔여 인원이 0인 이상, 1인 이상을 추가로 배정한다', true],
  ['5인 이상, 10인 미만', false],
] as const)('B5 distinguishes a quantity list from a condition in an HWP cell for %s', async (cell, warn) => {
  const doc = documentWith('본문');
  const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, 1, 1));
  doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, cell);
  const { bridge } = studio(doc);
  bridge.bindDocument(false, async (text, _privacy, genre, _signal, cellLines) => {
    const line = text.replace(/\r\n?/g, '\n').split('\n').indexOf(cell) + 1;
    expect(line).toBeGreaterThan(0);
    const result = runToegoBrowser({ text, genre, cellLines });
    expect.soft(cellLines).toContain(line);
    expect(result.norms).toEqual(runToego({ text, genre, norms: { cellLines } }, { publicOnly: true }).norms);
    return result;
  });
  const cards = (await bridge.read('general'))!.cards.filter(card => card.piece === '이상,');
  expect(cards).toHaveLength(warn ? 1 : 0);
  if (warn) expect(cards[0].target?.loc.path.at(-1)?.cellIndex).toBe(0);
});

it.each([true, false])('B5 indexes a real table after a body paragraph ending in CR (same paragraph: %s)', async sameParagraph => {
  const doc = documentWith(sameParagraph ? '' : '본문\r');
  const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, sameParagraph ? 0 : 3, 1, 1));
  if (sameParagraph) doc.insertText(0, paraIdx, 0, '본문\r');
  const cell = '5인 이상, 10인 미만';
  doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, cell);
  const { bridge } = studio(doc);
  bridge.bindDocument(false, async (text, _privacy, genre, _signal, cellLines) => {
    expect(text).toContain('본문\r\n');
    const line = text.replace(/\r\n?/g, '\n').split('\n').indexOf(cell) + 1;
    expect(line).toBe(sameParagraph ? 2 : 3);
    expect.soft(cellLines).toEqual([line]);
    return runToegoBrowser({ text, genre, cellLines });
  });
  expect((await bridge.read('general'))!.cards.filter(card => card.piece === '이상,')).toHaveLength(0);
});

it('B6 distinguishes the four-argument V2 iframe from the cell-aware protocol', () => {
  expect(studio(documentWith('본문')).bridge.protocolVersion).toBeGreaterThan(2);
});

it('B6 binds an old V2 iframe through its legacy bridge and recomputes its cell lines', async () => {
  const doc = documentWith('본문');
  const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, 1, 1));
  doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, '근로자 5인 이상, 10인 미만');
  const { frame } = studio(doc);
  const bindOld = vi.fn(() => { throw new Error('four-argument callback'); });
  frame.llgReviewV2 = { ...frame.llgReviewV2, protocolVersion: 2, bindDocument: bindOld };
  const { bindEditorReview } = await import('../../src/lib/toego/editor-review');
  const checkSync = vi.fn(runToegoBrowser);
  const bridge = bindEditorReview(frame, false, () => ({ check: vi.fn(), checkSync }));
  expect(bridge).toBe(frame.llgReview);
  expect(bindOld).not.toHaveBeenCalled();
  expect((await bridge!.read('general'))!.cards.filter(card => card.piece === '이상,')).toEqual([]);
  expect(checkSync).toHaveBeenCalledWith(expect.objectContaining({ cellLines: [2] }));
});

it('cell protection and host read-only policy disable the write action', async () => {
  const doc = documentWith('본문');
  const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, 1, 1));
  doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, '가다 .');
  const s = studio(doc);
  const [card] = await s.cards();
  expect(s.bridge.canReplace(card)).toBe(true);
  doc.setCellProperties(0, paraIdx, controlIdx, 0, '{"cellProtect":true}');
  expect(s.bridge.canReplace(card)).toBe(false);
  expect(s.bridge.replace(card)).toBe(false);
  doc.setCellProperties(0, paraIdx, controlIdx, 0, '{"cellProtect":false}');
  s.bind(true);
  const [readOnly] = await s.cards();
  expect(s.bridge.canReplace(readOnly)).toBe(false);
  expect(s.bridge.replace(readOnly)).toBe(false);
  expect(s.focus).not.toHaveBeenCalled();
});
it('selects the full mark but writes only spaces and places the caret after the correction', async () => {
  const s = studio(documentWith('가다 . 뒤'));
  const [card] = await s.cards();
  expect(s.bridge.select(card)).toBe(true);
  expect(s.bridge.replace(card)).toBe(true);
  expect(s.focus.mock.calls.at(-1)).toEqual([
    expect.objectContaining({ charOffset: 2 }), expect.objectContaining({ charOffset: 3 }), '', 4,
  ]);
});

it('refuses an ambiguous deletion when a note is anchored between two spaces', async () => {
  const doc = documentWith('가다  . 뒤');
  doc.insertFootnote(0, 0, 3);
  const s = studio(doc);
  const [card] = await s.cards();
  expect(s.bridge.select(card)).toBe(true);
  expect(s.bridge.canReplace(card)).toBe(false);
  expect(s.bridge.replace(card)).toBe(false);
  expect(doc.getControlTextPositions(0, 0)).toBe('[3]');
  expect(doc.getTextRange(0, 0, 0, 7)).toBe('가다  . 뒤');
});

it('supports the fixed URL synchronous host callback and returns issued cards immediately', () => {
  const { frame } = studio(documentWith('가다 .'));
  const legacy = frame.llgReview;
  legacy.bindDocument(false, (rows, _privacy, genre) => makeReview(rows, runToegoBrowser({ text: joinParagraphs(rows), genre })));
  const result = legacy.read('general');
  expect(result.cards).toHaveLength(1);
  expect(legacy.select(result.cards[0])).toBe(true);
});

it('invalidating a panel aborts its submitted analysis', async () => {
  const { bridge } = studio(documentWith('가다 .'));
  let started!: (signal: AbortSignal) => void;
  const submitted = new Promise<AbortSignal>(resolve => { started = resolve; });
  bridge.bindDocument(false, async (_text, _privacy, _genre, signal) => {
    started(signal);
    return new Promise(resolve => signal?.addEventListener('abort', () => resolve(undefined)));
  });
  const reading = bridge.read('general');
  const signal = await submitted;
  bridge.invalidate();
  expect(signal?.aborted).toBe(true);
  await expect(reading).resolves.toBeUndefined();
});

it.each(['body', 'cell'])('interrupts indexing inside 50,000 %s paragraphs before privacy extraction', async area => {
  const doc = documentWith('abc');
  const table = area === 'cell';
  if (table) doc.createTable(0, 0, 0, 1, 1);
  vi.spyOn(doc, table ? 'getCellParagraphCountByPath' : 'getParagraphCount').mockReturnValue(50000);
  const length = vi.spyOn(doc, table ? 'getCellParagraphLengthByPath' : 'getParagraphLength').mockReturnValue(0);
  const privacy = vi.spyOn(doc, 'getScanItems');
  const { bridge } = studio(doc);
  setTimeout(() => bridge.invalidate(), 0);
  await expect(bridge.read('general')).resolves.toBeUndefined();
  expect(length.mock.calls.length).toBeGreaterThan(0);
  expect(length.mock.calls.length).toBeLessThan(50000);
  expect(privacy).not.toHaveBeenCalled();
});
