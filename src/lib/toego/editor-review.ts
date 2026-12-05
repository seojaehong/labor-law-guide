import type { IndexedPara, ParaLoc } from '../hwp/para-index';
import { CHECKS, collectMarks, type Mark } from './highlight';
import type { ToegoResult } from './engine.bundle.mjs';

export type ReviewTarget = { loc: ParaLoc; at: number; length: number; piece: string };
export type ReviewCard = Mark & { target: ReviewTarget | null; replacement?: string };
export type ReviewBridge = {
  canReplace(): boolean;
  read(): IndexedPara[];
  subscribe(listener: () => void): () => void;
  select(target: ReviewTarget): boolean;
  replace(target: ReviewTarget, replacement: string): boolean;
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

export function reviewRange(rows: IndexedPara[], start: number, end: number, starts = paragraphStarts(rows)): ReviewTarget | null {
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
  return { loc: row.loc, at: Array.from(row.text.slice(0, offset)).length, length: Array.from(piece).length, piece };
}

function replacementFor(mark: Mark) {
  if (mark.check === 'punct' && mark.basis === '§1 띄어쓰기' && / +\./.test(mark.piece)) return mark.piece.replace(/ +\./, '.');
  if (mark.check === 'punct' && mark.basis === '§4 띄어쓰기' && /^ +,$/.test(mark.piece)) return ',';
  if (mark.check === 'spacing' && mark.basis === '제42항' && mark.reason.includes('「수」') && /^[가-힣]+수$/.test(mark.piece)) return mark.piece.slice(0, -1) + ' 수';
}

export function makeReview(rows: IndexedPara[], result: ToegoResult, text = joinParagraphs(rows)) {
  const notes = result.ok ? result.prose?.notes ?? [] : [];
  const counts = { A: 0, B: 0, note: notes.length };
  const parts = CHECKS.map(check => check === 'prose' ? result.prose : result.norms?.[check]);
  if (result.ok) {
    for (const part of parts) {
      counts.A += part?.counts.A ?? 0;
      counts.B += part?.counts.B ?? 0;
    }
  }
  const starts = paragraphStarts(rows);
  const cards: ReviewCard[] = result.ok ? collectMarks(text, result).map(mark => {
    const target = reviewRange(rows, mark.start, mark.end, starts);
    return { ...mark, target, replacement: replacementFor(mark) };
  }) : [];
  const limited = result.prose?.incomplete || parts.some(part => part?.truncated);
  return { cards, counts, notes, limited, ok: result.ok, message: result.ok ? undefined : result.reason ?? result.error };
}

