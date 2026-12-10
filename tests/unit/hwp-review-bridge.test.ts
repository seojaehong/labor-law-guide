import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { HwpDocument, initSync } from '@rhwp/core';
import { installReview } from '../../scripts/hwp-editor/studio-review';
import { makeReview, joinParagraphs, type LegacyReviewBridge, type ReviewBridge } from '../../src/lib/toego/editor-review';
import * as engine from '../../src/lib/toego/entry.mjs';
import { checkText } from '../../src/lib/toego/editor-runner';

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
  return engine.runToegoBrowser({ text, genre: 'general' });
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
it('captures the file before the first review and selects only the current amount', async () => {
  const doc = documentWith('😀 교통비 500원');
  const { bridge, focus } = studio(doc);
  bridge.bindDocument(false, async (text, privacyText, genre, _signal, original) =>
    checkText(engine, { text, privacyText, genre, original }), true);
  doc.deleteText(0, 0, 6, 1);
  doc.insertText(0, 0, 6, '7');
  const result = await bridge.read('general');
  const comparison = result?.comparison;
  if (!comparison || comparison.skipped) throw new Error('Expected an amount comparison');
  const [change] = comparison.changes;
  expect(change).toMatchObject({ value: { before: '500원', after: '700원' }, target: { piece: '700원', at: 6 } });
  expect(bridge.select(change)).toBe(true);
  expect(bridge.canReplace(change)).toBe(false);
  expect(focus).toHaveBeenCalledOnce();
  bridge.invalidate();
  expect(bridge.select(change)).toBe(false);
});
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
  legacy.bindDocument(false, (rows, _privacy, genre) => makeReview(rows, engine.runToegoBrowser({ text: joinParagraphs(rows), genre })));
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
