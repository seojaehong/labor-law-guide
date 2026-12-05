import type { HwpDocument } from '@rhwp/core';
import { indexParagraphs, type CellStep } from '../../src/lib/hwp/para-index';
import type { ReviewBridge, ReviewTarget } from '../../src/lib/toego/editor-review';

interface Position {
  sectionIndex: number;
  paragraphIndex: number;
  charOffset: number;
  parentParaIndex?: number;
  cellPath?: CellStep[];
}

export function installReview(
  frame: Window & { llgReview?: ReviewBridge },
  events: { on(event: string, handler: () => void): () => void },
  documentHandle: () => HwpDocument | null,
  canReplace: () => boolean,
  focusRange: (start: Position, end: Position, replacement?: string) => boolean,
) {
  let current = false;
  const listeners = new Set<() => void>();
  for (const event of ['document-mutated', 'document-changed', 'document-swapped']) {
    events.on(event, () => {
      current = false;
      for (const notify of listeners) notify();
    });
  }
  function visit({ loc, at, length, piece }: ReviewTarget, replacement?: string) {
    const doc = documentHandle();
    if (!current || !doc) return false;
    const { section, para, path } = loc;
    const cell = path[0];
    const source = cell ? doc.getTextInCellByPath(section, para, JSON.stringify(path), at, length)
      : doc.getTextRange(section, para, at, length);
    if (source !== piece || !source) return false;
    const start: Position = { sectionIndex: section, paragraphIndex: para, charOffset: at,
      ...(cell && { parentParaIndex: para, ...cell, cellPath: path }) };
    return focusRange(start, { ...start, charOffset: at + length }, replacement);
  }
  frame.llgReview = {
    canReplace,
    read() {
      current = false;
      const doc = documentHandle();
      if (!doc) throw new Error('Document is unavailable');
      const rows = indexParagraphs(doc);
      current = true;
      return rows;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    select: target => visit(target),
    replace: (target, replacement) => visit(target, replacement),
  };
}

