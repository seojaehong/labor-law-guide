import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HwpDocument, initSync } from '@rhwp/core';
import ts from 'typescript';
import { applyPatch } from '../../scripts/hwp-editor/rhwp-patches.mjs';

type Position = {
  sectionIndex: number;
  paragraphIndex: number;
  charOffset: number;
  cellPath?: { controlIndex: number; cellIndex: number; cellParaIndex: number }[];
};
type Visit = (start: Position, end: Position, replacement?: string, caretOffset?: number) => boolean;
const pos = (offset: number): Position => ({ sectionIndex: 0, paragraphIndex: 0, charOffset: offset });
const require = createRequire(import.meta.url);

// Execute the same Vite patches as Studio. Keep the real WASM document underneath the
// adapter and inspect the position/null handed to rhwp's snapshot history.
type SnapshotAction = (wasm: ReturnType<typeof adapter>) => Position | null;
function adapter(doc: HwpDocument, reject: () => boolean) {
  return {
    replaceText: (...args: Parameters<HwpDocument['replaceText']>) =>
      reject() ? { ok: false } : JSON.parse(doc.replaceText(...args)),
    replaceTextInCellDeferredPagination: (...args: Parameters<HwpDocument['replaceTextInCellDeferredPagination']>) =>
      JSON.parse(doc.replaceTextInCellDeferredPagination(...args)),
    deleteText: (...args: Parameters<HwpDocument['deleteText']>) =>
      reject() ? '{"ok":false}' : doc.deleteText(...args),
    deleteTextInCellDeferredPagination: (...args: Parameters<HwpDocument['deleteTextInCellDeferredPagination']>) =>
      ({ ...JSON.parse(doc.deleteTextInCellDeferredPagination(...args)), paginationDeferred: true }),
    flushDeferredPagination: () => JSON.parse(doc.flushDeferredPagination()),
    saveSnapshot: () => doc.saveSnapshot(), restoreSnapshot: (id: number) => doc.restoreSnapshot(id),
    discardSnapshot: (id: number) => doc.discardSnapshot(id), snapshotCapacity: () => doc.snapshotCapacity(),
  };
}

function studio(doc: HwpDocument, reject = () => false,
  execute?: (operation: SnapshotAction, wasm: ReturnType<typeof adapter>) => Position | null,
) {
  const wasm = adapter(doc, reject);
  let anchor: Position | null = null;
  let position = pos(0);
  const focusTextarea = vi.fn();
  const cursor = {
    moveTo: (p: Position) => { position = p; },
    setAnchor: () => { anchor ??= position; },
    clearSelection: () => { anchor = null; },
    resetPreferredX: vi.fn(), getRect: () => ({}), isInHeaderFooter: () => false,
    isInPictureObjectSelection: () => false, isInTableObjectSelection: () => false,
    exitCellSelectionMode: vi.fn(), exitBlockSelectionMode: () => { anchor = null; },
  };
  const snapshots: Position[] = [];
  const marks = vi.fn(() => [{ getBoundingClientRect: () => ({ width: 12, height: 14 }) }]);
  const container = { querySelectorAll: marks, scrollTop: 71, scrollLeft: 29 };
  const parts = {
    cursor, focusTextarea, container,
    renderBodySelection: vi.fn(), updateSelection: vi.fn(),
    updateCaret: () => { container.scrollTop = position.charOffset * 10; },
    exitFootnoteModeForBodyNavigation: vi.fn(),
    executeOperation: (desc: { operation: SnapshotAction }) => {
      const result = execute ? execute(desc.operation, wasm) : desc.operation(wasm);
      if (result) {
        snapshots.push(result);
        cursor.moveTo(result);
      }
    },
  };
  const input = applyPatch('studio-review-selection',
    'class Input {\n  focusBodyParagraph(section: number, paragraph: number, length: number): boolean { return false; }\n}');
  const main = applyPatch('studio-review', 'function getContext(): EditorContext {}')
    .replace("import { installReview } from '@llg/studio-review';", '');
  const src = `${input}\nconst inputHandler = Object.assign(new Input(), parts);\n${main}`;
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let visit!: Visit;
  new Function('window', 'eventBus', 'editMode', 'wasm', 'parts', 'CursorState', 'installReview', js)(
    { matchMedia: () => ({ matches: false }) }, {}, 'normal', wasm, parts, class { moveTo() {} getRect() { return {}; } },
    (...args: unknown[]) => { visit = args.at(-1) as Visit; },
  );
  return { visit, wasm, focusTextarea, snapshots, marks, container, selected: () => anchor !== null,
    selection: () => anchor && [anchor.charOffset, position.charOffset], caret: () => position.charOffset };
}

describe('Studio review edits on pinned rhwp WASM', () => {
  let doc: HwpDocument;
  beforeAll(() => initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) }));
  beforeEach(() => { doc = HwpDocument.createEmpty(); });
  afterEach(() => doc.free());

  it('preserves a footnote after 다 and the character style of the period', () => {
    doc.free();
    doc = new HwpDocument(readFileSync(new URL('../fixtures/laws/table-rules.hwpx', import.meta.url)));
    const para = doc.getParagraphCount(0);
    doc.insertParagraph(0, para);
    doc.insertText(0, para, 0, '가다 . 뒤');
    const { controlIdx } = JSON.parse(doc.insertFootnote(0, para, 2));
    doc.insertTextInFootnote(0, para, controlIdx, 0, 0, '각주');
    doc.setCharShapeId(0, para, 0, 6, 0);
    doc.setCharShapeId(0, para, 3, 4, 2);
    const at = (offset: number) => ({ ...pos(offset), paragraphIndex: para });
    const runs = () => JSON.parse(doc.getCharShapeRuns(0, para, 0, doc.getParagraphLength(0, para)));
    expect(runs()).toContainEqual({ startOffset: 3, endOffset: 4, charShapeId: 2 });
    const editor = studio(doc);
    const wholeRange = editor.visit(at(1), at(5), '다. ', 4);
    expect.soft(wholeRange).toBe(false);
    expect.soft(doc.getControlTextPositions(0, para)).toBe('[2]');
    expect.soft(runs()).toContainEqual({ startOffset: 3, endOffset: 4, charShapeId: 2 });
    if (wholeRange) return;
    expect(editor.visit(at(2), at(3), '', 4)).toBe(true);
    expect(doc.getTextRange(0, para, 0, 5)).toBe('가다. 뒤');
    expect(doc.getControlTextPositions(0, para)).toBe('[2]');
    expect(JSON.parse(doc.getFootnoteInfo(0, para, controlIdx)).texts[0]).toContain('각주');
    expect(runs()).toContainEqual({ startOffset: 2, endOffset: 3, charShapeId: 2 });
  });

  it('keeps keyboard focus on the card while painting the selection', () => {
    const editor = studio(doc);
    expect(editor.visit(pos(1), pos(4))).toBe(true);
    expect(editor.selected()).toBe(true);
    expect(editor.focusTextarea).not.toHaveBeenCalled();
  });

  it('preserves the previous caret, directed selection and scroll when the new mark is empty', () => {
    const editor = studio(doc);
    editor.marks.mockReturnValueOnce([]);
    expect(editor.visit(pos(1), pos(4))).toBe(false);
    expect.soft([editor.caret(), editor.selection(), editor.container.scrollTop, editor.container.scrollLeft]).toEqual([0, null, 71, 29]);
    expect(editor.visit(pos(6), pos(5))).toBe(true);
    editor.container.scrollTop = 97;
    editor.marks.mockReturnValueOnce([{ getBoundingClientRect: () => ({ width: 12, height: 0 }) }]);
    expect(editor.visit(pos(1), pos(4))).toBe(false);
    expect([editor.caret(), editor.selection(), editor.container.scrollTop, editor.container.scrollLeft]).toEqual([5, [6, 5], 97, 29]);
  });

  it('collapses selection at the corrected end before the next keystroke', () => {
    doc.insertText(0, 0, 0, '가다 .');
    const editor = studio(doc);
    editor.visit(pos(1), pos(4));
    expect(editor.visit(pos(2), pos(3), '', 3)).toBe(true);
    expect.soft(editor.selected()).toBe(false);
    expect(editor.caret()).toBe(3);
    doc.insertText(0, 0, editor.caret(), '끝');
    expect(doc.getTextRange(0, 0, 0, 4)).toBe('가다.끝');
  });

  it('leaves no new position in the snapshot history on ok:false', () => {
    doc.insertText(0, 0, 0, '가다 .');
    const editor = studio(doc, () => true);
    expect(editor.visit(pos(2), pos(3), '', 3)).toBe(false);
    expect(editor.snapshots).toEqual([]);
    expect(doc.getTextRange(0, 0, 0, 4)).toBe('가다 .');
  });

  const engine = resolve('node_modules/.cache/rhwp-studio/v0.8.7/rhwp-studio/src/engine');
  it.skipIf(!existsSync(resolve(engine, 'history.ts')))('preserves real Studio undo and redo stacks on rejection', async () => {
    const [{ CommandHistory }, { SnapshotCommand }] = await Promise.all([
      import(/* @vite-ignore */ resolve(engine, 'history.ts')),
      import(/* @vite-ignore */ resolve(engine, 'command.ts')),
    ]);
    doc.insertText(0, 0, 0, '가다 .');
    const history = new CommandHistory();
    let reject = false;
    const editor = studio(doc, () => reject, (operation, wasm) =>
      history.execute(new SnapshotCommand('replaceText', pos(2), pos(3), operation), wasm));
    expect(editor.visit(pos(2), pos(3), '', 3)).toBe(true);
    history.undo(editor.wasm);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
    reject = true;
    editor.wasm.deleteText = (...args) => {
      doc.deleteText(...args);
      return '{"ok":false}';
    };
    expect(editor.visit(pos(2), pos(3), '', 3)).toBe(false);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
    expect(doc.getTextRange(0, 0, 0, 4)).toBe('가다 .');
    history.redo(editor.wasm);
    expect(doc.getTextRange(0, 0, 0, 3)).toBe('가다.');
  });

  it('finishes cell pagination before the caller sees geometry and SVG', () => {
    doc.insertText(0, 0, 0, '다음문단');
    const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, 1, 1));
    doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, '가'.repeat(44) + '다 .');
    const cell = { ...pos(45), paragraphIndex: paraIdx, cellPath: [{ controlIndex: controlIdx, cellIndex: 0, cellParaIndex: 0 }] };
    const baseline = JSON.parse(doc.getCursorRect(0, 1, 0)).y;
    expect(studio(doc).visit(cell, { ...cell, charOffset: 46 }, '', 46)).toBe(true);
    const after = JSON.parse(doc.getCursorRect(0, 1, 0)).y;
    const svg = doc.renderPageSvg(0);
    doc.flushDeferredPagination();
    expect.soft(after).toBeLessThan(baseline);
    expect(after).toBe(JSON.parse(doc.getCursorRect(0, 1, 0)).y);
    expect(svg).toBe(doc.renderPageSvg(0));
  });

  it('refuses the former 수 replacement across a table line-wrap boundary', () => {
    doc.insertText(0, 0, 0, '다음문단');
    const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, 1, 1));
    doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, '가'.repeat(41) + '할수 있다');
    const cell = { ...pos(41), paragraphIndex: paraIdx, cellPath: [{ controlIndex: controlIdx, cellIndex: 0, cellParaIndex: 0 }] };
    const applied = studio(doc).visit(cell, { ...cell, charOffset: 43 }, '할 수', 44);
    const after = JSON.parse(doc.getCursorRect(0, 1, 0)).y;
    doc.flushDeferredPagination();
    expect.soft(after).toBe(JSON.parse(doc.getCursorRect(0, 1, 0)).y);
    expect(applied).toBe(false);
  });
});
