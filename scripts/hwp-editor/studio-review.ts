import type { HwpDocument } from '@rhwp/core';
import { indexParagraphs, type CellStep } from '../../src/lib/hwp/para-index';
import type { IssuedCard, ReviewBridge, ReviewTarget, RevealReviewLine } from '../../src/lib/toego/editor-review';
import { reviewPrivacyText } from './review-text';
import { joinParagraphs, makeReview } from '../../src/lib/toego/editor-review';

interface Position {
  sectionIndex: number;
  paragraphIndex: number;
  charOffset: number;
  parentParaIndex?: number;
  cellPath?: CellStep[];
}
type Edit = { start: number; end: number; caret: number };
type Entry = { target: ReviewTarget; edit?: Edit; controls: number };

function spaceDeletion(target: ReviewTarget, replacement?: string): Edit | undefined {
  if (replacement === undefined) return;
  const match = / +(?=[.,])/.exec(target.piece);
  if (!match || target.piece.slice(0, match.index) + target.piece.slice(match.index + match[0].length) !== replacement) return;
  const start = target.at + Array.from(target.piece.slice(0, match.index)).length;
  return { start, end: start + match[0].length, caret: target.at + target.length - match[0].length };
}

export function installReview(
  frame: Window & { llgReview?: ReviewBridge },
  events: { on(event: string, handler: () => void): () => void },
  documentHandle: () => HwpDocument | null,
  canEdit: () => boolean,
  focusRange: (start: Position, end: Position, replacement?: string, caretOffset?: number, reveal?: RevealReviewLine) => boolean,
) {
  let host: { doc: HwpDocument; documentId: string; readOnly: boolean; analyze: Parameters<ReviewBridge['bindDocument']>[1] } | undefined;
  let round = 0;
  let issued = new WeakMap<IssuedCard, Entry>();
  const listeners = new Set<() => void>();
  function invalidate() {
    round++;
    issued = new WeakMap();
  }
  for (const event of ['document-mutated', 'document-changed', 'document-swapped']) {
    events.on(event, () => {
      if (event === 'document-swapped' && host) {
        const doc = documentHandle();
        // Studio can also open a file directly. Only the host knows its ViewText policy.
        host = doc ? { ...host, doc, documentId: crypto.randomUUID(), readOnly: true } : undefined;
      }
      invalidate();
      for (const notify of listeners) notify();
    });
  }
  function current(card: IssuedCard) {
    if (!host || card.documentId !== host.documentId || card.round !== round || documentHandle() !== host.doc) return;
    return issued.get(card);
  }
  function writable(entry: Entry) {
    if (!entry.edit || !host || host.readOnly || !canEdit()) return false;
    const { section, para, path } = entry.target.loc;
    if (path.length > 1) return false;
    if (path.length) {
      const cell = path[0];
      return entry.controls === 0 && JSON.parse(host.doc.getCellProperties(section, para, cell.controlIndex, cell.cellIndex)).cellProtect === false;
    }
    const { start, end } = entry.edit;
    const offsets: number[] = JSON.parse(host.doc.getControlTextPositions(section, para));
    return offsets.every(offset => offset <= start || offset >= end);
  }
  function visit(card: IssuedCard, replace: boolean, reveal?: RevealReviewLine) {
    const entry = current(card);
    if (!entry || !host || (replace && !writable(entry))) return false;
    const { loc: { section, para, path }, at, length, piece } = entry.target;
    const cell = path[0];
    const source = cell ? host.doc.getTextInCellByPath(section, para, JSON.stringify(path), at, length)
      : host.doc.getTextRange(section, para, at, length);
    if (!source || source !== piece) return false;
    const edit = replace ? entry.edit : undefined;
    const start: Position = { sectionIndex: section, paragraphIndex: para, charOffset: edit?.start ?? at,
      ...(cell && { parentParaIndex: para, ...cell, cellPath: path }) };
    const end = { ...start, charOffset: edit?.end ?? at + length };
    const ok = edit ? focusRange(start, end, '', edit.caret) : focusRange(start, end, undefined, undefined, reveal);
    if (ok && replace) invalidate();
    return ok;
  }
  frame.llgReview = {
    bindDocument(readOnly, analyze) {
      invalidate();
      const doc = documentHandle();
      host = doc ? { doc, readOnly, analyze, documentId: crypto.randomUUID() } : undefined;
    },
    invalidate,
    async read(genre) {
      invalidate();
      if (!host || host.doc !== documentHandle()) throw new Error('Document is unavailable');
      const source = host;
      const version = round;
      const isCurrent = () => round === version && documentHandle() === source.doc;
      const rows = indexParagraphs(source.doc);
      const text = joinParagraphs(rows);
      const privacyText = await reviewPrivacyText(source.doc, isCurrent);
      if (privacyText === undefined || !isCurrent()) return;
      const result = await source.analyze(text, privacyText, genre);
      if (!result || !isCurrent()) return;
      const review = makeReview(rows, result, text);
      const controls = new Map(rows.map(row => [row.loc, row.controls]));
      const documentId = source.documentId;
      const cards = review.cards.map(card => {
        const token = { ...card, documentId, round };
        if (card.target) {
          const target = structuredClone(card.target);
          issued.set(token, { target, edit: spaceDeletion(target, card.replacement), controls: controls.get(card.target.loc) ?? -1 });
        }
        return token;
      });
      return { ...review, cards };
    },
    canReplace(card) {
      const entry = current(card);
      return !!entry && writable(entry);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    select: (card, reveal) => visit(card, false, reveal),
    replace: card => visit(card, true),
  };
}

