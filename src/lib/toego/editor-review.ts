import type { IndexedPara, ParaLoc } from '../hwp/para-index';
import { codePointOffsets, reviewLocations, type Mark } from './highlight';
import type { ToegoGenre, ToegoResult } from './engine.bundle.mjs';

export type ReviewTarget = { loc: ParaLoc; at: number; length: number; piece: string };
export type ReviewCard = Mark & { target: ReviewTarget | null; replacement?: string };
export type IssuedCard = ReviewCard & { documentId: string; round: number };
export type Review = ReturnType<typeof makeReview>;
export type IssuedReview = Omit<Review, 'cards'> & { cards: IssuedCard[] };
export type RevealReviewLine = (top: number, bottom: number) => void;
type Analyze = (text: string, privacyText: string, genre: ToegoGenre, signal: AbortSignal, cellLines: number[]) => Promise<ToegoResult | undefined>;
export const REVIEW_PROTOCOL_VERSION = 2;
export type ReviewBridge = {
  protocolVersion: number;
  version: string;
  bindDocument(readOnly: boolean, analyze: Analyze): void;
  invalidate(): void;
  canReplace(card: IssuedCard): boolean;
  read(genre: ToegoGenre): Promise<IssuedReview | undefined>;
  subscribe(listener: () => void): () => void;
  select(card: IssuedCard, reveal?: RevealReviewLine): boolean;
  replace(card: IssuedCard): boolean;
};

export type LegacyReviewBridge = Omit<ReviewBridge, 'bindDocument' | 'read' | 'version' | 'protocolVersion'> & {
  bindDocument(readOnly: boolean, analyze: (rows: IndexedPara[], privacyText: string, genre: ToegoGenre) => Review): void;
  read(genre: ToegoGenre): IssuedReview;
};

export const joinParagraphs = (rows: IndexedPara[]) => rows.map(r => r.text).join('\n');

// Comma diagnostics use one-based CR/LF-normalized line numbers.
export function collectCellLines(row: IndexedPara, first: number, cellLines: number[]) {
  let next = first + 1;
  for (const _break of row.text.matchAll(/\r\n?|\n/g)) next++;
  if (row.loc.path.length) for (let line = first; line < next; line++) cellLines.push(line);
  return next;
}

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

function replacementFor(mark: Mark) {
  if (mark.check === 'punct' && mark.basis === '§1 띄어쓰기' && / +\./.test(mark.piece)) return mark.piece.replace(/ +\./, '.');
  if (mark.check === 'punct' && mark.basis === '§4 띄어쓰기' && /^ +,$/.test(mark.piece)) return ',';
}

export function makeReview(rows: IndexedPara[], result: ToegoResult, text?: string) {
  if (!result.ok) return { cards: [] as ReviewCard[], advisories: [], counts: { A: 0, B: 0, note: 0 },
    notes: [], limited: false, displayedOnly: false, ok: false, message: result.reason ?? result.error };
  text ??= joinParagraphs(rows);
  const notes = result.prose?.notes ?? [];
  const offsets = codePointOffsets(text);
  const { marks, advisories, counts, limited, displayedOnly } = reviewLocations(text, result, offsets);
  const starts = paragraphStarts(rows);
  const cards: ReviewCard[] = marks.map(mark => ({
    ...mark, target: reviewRange(rows, mark.start, mark.end, starts, offsets), replacement: replacementFor(mark),
  }));
  return { cards, advisories, counts: { ...counts, note: notes.length }, notes, limited, displayedOnly,
    ok: true, message: undefined };
}

