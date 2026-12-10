import type { HwpDocument } from '@rhwp/core';
import { indexParagraphs, paragraphEntries, type IndexedPara, type ParaLoc, type CellStep } from '../../src/lib/hwp/para-index';
import type { IssuedLocation, LegacyReviewBridge, Review, ReviewBridge, ReviewTarget, RevealReviewLine } from '../../src/lib/toego/editor-review';
import { legacyPrivacyText, readInSlices, reviewPrivacyText } from './review-text';
import { joinParagraphs, makeReview, REVIEW_PROTOCOL_VERSION } from '../../src/lib/toego/editor-review';

function* indexReview(doc: HwpDocument) {
  const rows: IndexedPara[] = [];
  const words: string[] = [];
  const controls = new Map<ParaLoc, number>();
  let nestedControls = false;
  for (const row of paragraphEntries(doc)) {
    if (row.loc.path.length && row.controls) nestedControls = true;
    rows.push(row);
    words.push(row.text);
    controls.set(row.loc, row.controls);
    yield;
  }
  return { rows, text: words.join('\n'), controls, nestedControls };
}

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
  frame: Window & { llgReview?: LegacyReviewBridge; llgReviewV2?: ReviewBridge },
  events: { on(event: string, handler: () => void): () => void },
  documentHandle: () => HwpDocument | null,
  canEdit: () => boolean,
  focusRange: (start: Position, end: Position, replacement?: string, caretOffset?: number, reveal?: RevealReviewLine) => boolean,
) {
  let host: { doc: HwpDocument; documentId: string; readOnly: boolean; original?: string } | undefined;
  let round = 0;
  let active: AbortController | undefined;
  let issued = new WeakMap<IssuedLocation, Entry>();
  const listeners = new Set<() => void>();
  function invalidate() {
    round++;
    active?.abort();
    active = undefined;
    issued = new WeakMap();
  }
  for (const event of ['document-mutated', 'document-changed', 'document-swapped']) {
    events.on(event, () => {
      if (event === 'document-swapped' && host) {
        const doc = documentHandle();
        // Studio can also open a file directly. Only the host knows its ViewText policy.
        host = doc ? { doc, documentId: crypto.randomUUID(), readOnly: true } : undefined;
      }
      invalidate();
      for (const notify of listeners) notify();
    });
  }
  function current(card: IssuedLocation) {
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
  function visit(card: IssuedLocation, replace: boolean, reveal?: RevealReviewLine) {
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
  function bind(readOnly: boolean, compareOriginal = false) {
    invalidate();
    const doc = documentHandle();
    host = doc ? { doc, readOnly, documentId: crypto.randomUUID(),
      original: compareOriginal ? Array.from(paragraphEntries(doc), row => row.text).join('\n') : undefined } : undefined;
  }
  function begin() {
    invalidate();
    if (!host || host.doc !== documentHandle()) throw new Error('Document is unavailable');
    return host;
  }
  function issue(review: Review, controls: Map<ParaLoc, number>, documentId: string) {
    function tokenFor<T extends { target: ReviewTarget | null; replacement?: string }>(card: T) {
      const token = { ...card, documentId, round };
      if (card.target) {
        const target = structuredClone(card.target);
        issued.set(token, { target, edit: spaceDeletion(target, card.replacement), controls: controls.get(card.target.loc) ?? -1 });
      }
      return token;
    }
    const comparison = review.comparison;
    return { ...review, cards: review.cards.map(tokenFor), comparison: comparison && !comparison.skipped
      ? { ...comparison, changes: comparison.changes.map(tokenFor) } : comparison };
  }
  const actions: Pick<ReviewBridge, 'invalidate' | 'canReplace' | 'subscribe' | 'select' | 'replace'> = {
    invalidate,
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
  let legacyAnalyze: Parameters<LegacyReviewBridge['bindDocument']>[1];
  frame.llgReview = {
    ...actions,
    bindDocument(readOnly, callback, compareOriginal) { bind(readOnly, compareOriginal); legacyAnalyze = callback; },
    read(genre) {
      const { doc, documentId, original } = begin();
      const rows = indexParagraphs(doc);
      const nestedControls = rows.some(row => row.loc.path.length > 0 && row.controls > 0);
      const privacy = legacyPrivacyText(doc, joinParagraphs(rows), nestedControls);
      const review = legacyAnalyze(rows, privacy, genre, original);
      return issue(review, new Map(rows.map(row => [row.loc, row.controls])), documentId);
    },
  };
  let analyze: Parameters<ReviewBridge['bindDocument']>[1];
  frame.llgReviewV2 = {
    ...actions,
    protocolVersion: REVIEW_PROTOCOL_VERSION,
    version: frame.document?.querySelector<HTMLMetaElement>('meta[name="llg-studio-version"]')?.content ?? '',
    bindDocument(readOnly, callback, compareOriginal) { bind(readOnly, compareOriginal); analyze = callback; },
    async read(genre) {
      const { doc, documentId, original } = begin();
      active = new AbortController();
      const { signal } = active;
      const isCurrent = () => !signal.aborted && documentHandle() === doc;
      const index = await readInSlices(indexReview(doc), isCurrent);
      if (!index || !isCurrent()) return;
      const privacy = await reviewPrivacyText(doc, isCurrent, index.text, index.nestedControls);
      if (privacy === undefined || !isCurrent()) return;
      const result = await analyze(index.text, privacy, genre, signal, original);
      if (result && isCurrent()) return issue(makeReview(index.rows, result, index.text), index.controls, documentId);
    },
  };
}

