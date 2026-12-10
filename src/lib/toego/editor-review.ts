import type { IndexedPara, ParaLoc } from '../hwp/para-index';
import { codePointOffsets, reviewLocations, type Mark } from './highlight';
import type { NumberChange, ToegoGenre, ToegoResult } from './engine.bundle.mjs';

export type ReviewTarget = { loc: ParaLoc; at: number; length: number; piece: string };
export type ReviewCard = Mark & { target: ReviewTarget | null; replacement?: string };
type Issued = { documentId: string; round: number };
export type IssuedLocation = Issued & { target: ReviewTarget | null; replacement?: string };
export type IssuedCard = ReviewCard & Issued;
type Comparison<T> = { skipped: true } | { skipped: false; total: number; changes: T[] };
type NumberCard = NumberChange & { target: ReviewTarget | null };
export type Review = ReturnType<typeof makeReview>;
export type IssuedReview = Omit<Review, 'cards' | 'comparison'> & { cards: IssuedCard[]; comparison?: Comparison<NumberCard & Issued> };
export type RevealReviewLine = (top: number, bottom: number) => void;
type Analyze = (text: string, privacyText: string, genre: ToegoGenre, signal: AbortSignal, original?: string) => Promise<ToegoResult | undefined>;
export const REVIEW_PROTOCOL_VERSION = 3;
export type ReviewBridge = {
  protocolVersion: number;
  version: string;
  bindDocument(readOnly: boolean, analyze: Analyze, compareOriginal?: boolean): void;
  invalidate(): void;
  canReplace(card: IssuedLocation): boolean;
  read(genre: ToegoGenre): Promise<IssuedReview | undefined>;
  subscribe(listener: () => void): () => void;
  select(card: IssuedLocation, reveal?: RevealReviewLine): boolean;
  replace(card: IssuedLocation): boolean;
};

export type LegacyReviewBridge = Omit<ReviewBridge, 'bindDocument' | 'read' | 'version' | 'protocolVersion'> & {
  bindDocument(readOnly: boolean, analyze: (rows: IndexedPara[], privacyText: string, genre: ToegoGenre, original?: string) => Review, compareOriginal?: boolean): void;
  read(genre: ToegoGenre): IssuedReview;
};

export const joinParagraphs = (rows: IndexedPara[]) => rows.map(r => r.text).join('\n');

function paragraphStarts(rows: IndexedPara[]) {
  let at = 0;
  return rows.map(row => {
    const start = at;
    at += row.text.length + 1;
    return start;
  });
}

export function reviewRange(rows: IndexedPara[], start: number, end: number, starts = paragraphStarts(rows), offsets = codePointOffsets(joinParagraphs(rows))): ReviewTarget | null {
  let lo = 0, hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= start) lo = mid + 1;
    else hi = mid;
  }
  const i = lo - 1;
  if (i < 0 || end <= start || end > starts[i] + rows[i].text.length) return null;
  const row = rows[i], offset = start - starts[i];
  const piece = row.text.slice(offset, end - starts[i]);
  const first = offsets.toPoint(start), last = offsets.toPoint(end);
  if (offsets.toUnit(first) !== start || offsets.toUnit(last) !== end) return null;
  return { loc: row.loc, at: first - offsets.toPoint(starts[i]), length: last - first, piece };
}

function numberRange(change: NumberChange, text: string, lines: number[]) {
  if (change.ambiguous || !change.line.after) return;
  const i = change.line.after - 1;
  const head = lines[i];
  if (head === undefined) return;
  const line = text.slice(head, lines[i + 1]).trimEnd();
  const excerpt = change.after?.replace(/^…|…$/g, '');
  const start = excerpt ? line.indexOf(excerpt) : -1;
  // Engine excerpts can normalize spaces or span lines. The reported line still identifies the passage.
  if (!excerpt || start < 0 || start !== line.lastIndexOf(excerpt)) return [head, head + line.length] as const;
  const value = change.value.after;
  const offset = value ? excerpt.indexOf(value) : -1;
  if (value && offset >= 0 && offset === excerpt.lastIndexOf(value)) {
    return [head + start + offset, head + start + offset + value.length] as const;
  }
  return [head + start, head + start + excerpt.length] as const;
}

function replacementFor(mark: Mark) {
  if (mark.check === 'punct' && mark.basis === '§1 띄어쓰기' && / +\./.test(mark.piece)) return mark.piece.replace(/ +\./, '.');
  if (mark.check === 'punct' && mark.basis === '§4 띄어쓰기' && /^ +,$/.test(mark.piece)) return ',';
}

export function makeReview(rows: IndexedPara[], result: ToegoResult, text = joinParagraphs(rows)) {
  const notes = result.ok ? result.prose?.notes ?? [] : [];
  const offsets = codePointOffsets(text);
  const { marks, advisories, counts, limited, displayedOnly } = reviewLocations(text, result, offsets);
  const starts = paragraphStarts(rows);
  const cards: ReviewCard[] = marks.map(mark => ({
    ...mark, target: reviewRange(rows, mark.start, mark.end, starts, offsets), replacement: replacementFor(mark),
  }));
  let comparison: Comparison<NumberCard> | undefined;
  if (result.comparison?.skipped) comparison = result.comparison;
  else if (result.comparison) {
    const lines = [0];
    for (const match of text.matchAll(/\r\n?|\n/g)) lines.push(match.index + match[0].length);
    const changes = result.comparison.changes.map(change => {
      const range = numberRange(change, text, lines);
      const target = range ? reviewRange(rows, ...range, starts, offsets) : null;
      return { ...change, target };
    });
    comparison = { ...result.comparison, changes };
  }
  return { cards, comparison, advisories, counts: { ...counts, note: notes.length }, notes, limited, displayedOnly,
    ok: result.ok, message: result.ok ? undefined : result.reason ?? result.error };
}

