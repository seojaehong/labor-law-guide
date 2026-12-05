import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { HwpDocument, initSync } from '@rhwp/core';
import { installReview } from '../../scripts/hwp-editor/studio-review';
import { makeReview, joinParagraphs, type ReviewBridge } from '../../src/lib/toego/editor-review';
import { runToegoBrowser } from '../../src/lib/toego/entry.mjs';
import type { IndexedPara } from '../../src/lib/hwp/para-index';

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
function analyze(rows: IndexedPara[]) {
  const text = joinParagraphs(rows);
  return makeReview(rows, runToegoBrowser({ text, genre: 'general' }), text);
}
function studio(first: HwpDocument) {
  let doc = first;
  const frame = {} as Window & { llgReview: ReviewBridge };
  const events = new Map<string, () => void>();
  const focus = vi.fn(() => true);
  installReview(frame, { on: (name, handler) => {
    events.set(name, handler);
    return () => events.delete(name);
  } }, () => doc, () => true, focus);
  const bridge = frame.llgReview;
  const bind = (readOnly = false) => bridge.bindDocument(readOnly, analyze);
  const cards = () => bridge.read('general').cards;
  bind();
  return { bridge, cards, bind, focus, swap(next: HwpDocument) {
    doc = next;
    events.get('document-swapped')!();
    bind();
  } };
}
it('document replacement and a new review revoke previously issued cards', () => {
  const s = studio(documentWith('할수 있다'));
  const old = s.cards()[0];
  s.swap(documentWith('할수박'));
  expect(s.cards()).toHaveLength(0);
  expect(s.bridge.select(old)).toBe(false);
  s.swap(documentWith('가다 . 뒤'));
  const [a] = s.cards();
  const [b] = s.cards();
  expect(b.documentId).toBeDefined();
  expect(b.round).not.toBe(a.round);
  expect(s.bridge.select(a)).toBe(false);
  expect(s.bridge.select({ ...b })).toBe(false);
  expect(s.bridge.canReplace({ ...b })).toBe(false);
  expect(s.bridge.select(b)).toBe(true);
  s.swap(documentWith('가다 . 뒤'));
  const [reopened] = s.cards();
  expect(reopened.documentId).not.toBe(b.documentId);
  expect(s.bridge.select(b)).toBe(false);
});
it('cell protection and host read-only policy disable the write action', () => {
  const doc = documentWith('본문');
  const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, 1, 1));
  doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, '가다 .');
  const s = studio(doc);
  const [card] = s.cards();
  expect(s.bridge.canReplace(card)).toBe(true);
  doc.setCellProperties(0, paraIdx, controlIdx, 0, '{"cellProtect":true}');
  expect(s.bridge.canReplace(card)).toBe(false);
  expect(s.bridge.replace(card)).toBe(false);
  doc.setCellProperties(0, paraIdx, controlIdx, 0, '{"cellProtect":false}');
  s.bind(true);
  const [readOnly] = s.cards();
  expect(s.bridge.canReplace(readOnly)).toBe(false);
  expect(s.bridge.replace(readOnly)).toBe(false);
  expect(s.focus).not.toHaveBeenCalled();
});
it('selects the full mark but writes only spaces and places the caret after the correction', () => {
  const s = studio(documentWith('가다 . 뒤'));
  const [card] = s.cards();
  expect(s.bridge.select(card)).toBe(true);
  expect(s.bridge.replace(card)).toBe(true);
  expect(s.focus.mock.calls.at(-1)).toEqual([
    expect.objectContaining({ charOffset: 2 }), expect.objectContaining({ charOffset: 3 }), '', 4,
  ]);
});

it('refuses an ambiguous deletion when a note is anchored between two spaces', () => {
  const doc = documentWith('가다  . 뒤');
  doc.insertFootnote(0, 0, 3);
  const s = studio(doc);
  const [card] = s.cards();
  expect(s.bridge.select(card)).toBe(true);
  expect(s.bridge.canReplace(card)).toBe(false);
  expect(s.bridge.replace(card)).toBe(false);
  expect(doc.getControlTextPositions(0, 0)).toBe('[3]');
  expect(doc.getTextRange(0, 0, 0, 7)).toBe('가다  . 뒤');
});
