// 기본 출력(프리셋 없음)의 표 장 나누기 — 행 높이를 재어 본문 높이로 나누고, 머리행은 장마다 다시 싣는다.
// 한 행만으로 본문 높이를 넘으면 글을 줄이지 않고 줄 경계에서 이어지는 행으로 나눈다(프리셋 목록 splitRowAtLines 와 같은 규칙).
// 폭은 인치, 칸 여백·글자 크기는 pt. fs·네트워크 없음.
import { capacityOf } from '../text-units';
import { LINE_H, wrapLines } from './b3-geometry';
import { DeckWorkloadError, MAX_SPLIT_ROWS, shortId, takeLines } from './lists';

/** 이어지는 행·카드·장 표시 */
export const CONTINUED = '(계속)';

export interface NativeSplit<T> {
  /** 이어지는 행에서 「원문 (계속)」을 다시 적는 칸 */
  carry?: number;
  /** 오류 글 머리(장 코드) */
  context?: string;
  /** 오류 글에 싣는 행 id */
  idOf?: (row: T) => string;
  /** 한 행을 parts 행으로 나눴다 */
  onSplit?: (row: T, parts: number) => void;
}

/** Native tables use inch widths and point margins. Reserve the header on every page. */
export function nativeTableLayout(
  header: { text: string }[], widths: number[], fontPt: number, roomIn: number,
  margin: number[], countRows: (code: string, rows: number) => void,
) {
  const [top, right, bottom, left] = margin;
  const per = widths.map(w => capacityOf(w - (left + right) / 72, fontPt, 1));
  const height = (cells: { text: string }[]) =>
    top + bottom + fontPt * LINE_H * Math.max(...cells.map((c, i) => wrapLines(c.text, per[i])));
  const room = roomIn * 72 - height(header);
  /** 새 장에 혼자 실어도 넘치는 행 — 칸마다 본문 높이에 드는 줄 수만큼씩. 이으면 원문(나눈 자리의 띄어쓰기·줄바꿈만 걷힌다) */
  function split<T extends { cells: { text: string }[] }>(row: T, o: NativeSplit<T>): (T & { part?: number })[] {
    if (height(row.cells) <= room) return [row];
    const maxLines = Math.max(1, Math.floor((room - top - bottom) / (fontPt * LINE_H)));
    const rest = row.cells.map(c => c.text);
    const parts: (T & { part?: number })[] = [];
    do {
      if (parts.length >= MAX_SPLIT_ROWS) {
        const id = o.idOf ? ` ${shortId(o.idOf(row))}` : '';
        throw new DeckWorkloadError(`${o.context ?? '표'}:${id} 한 행의 글이 ${MAX_SPLIT_ROWS}행으로 나눠도 다 들지 않는다 — 일부만 싣지 않고 멈췄다, 입력에서 줄여 주세요`);
      }
      const cells = row.cells.map((c, i) => {
        if (parts.length && !rest[i]) {
          if (i !== o.carry) return { ...c, text: '' };
          const label = `${c.text} ${CONTINUED}`;
          return { ...c, text: wrapLines(label, per[i]) <= maxLines ? label : CONTINUED };
        }
        const prefix = parts.length && i === o.carry ? CONTINUED + ' ' : '';
        const source = rest[i];
        const [text, remaining] = wrapLines(prefix + source, per[i]) <= maxLines
          ? [source, ''] : takeLines(source, per[i], maxLines, prefix);
        rest[i] = remaining;
        return { ...c, text: prefix + text };
      });
      parts.push({ ...row, cells, part: parts.length });
    } while (rest.some(Boolean));
    o.onSplit?.(row, parts.length);
    return parts;
  }
  return {
    fits: (column: number, text: string) => top + bottom + fontPt * LINE_H * wrapLines(text, per[column]) <= room,
    /** part = 나눈 행의 조각 번호(0부터). 나누지 않은 행에는 없다 */
    pages<T extends { cells: { text: string }[] }>(rows: T[], cap = Infinity, o: NativeSplit<T> = {}): (T & { part?: number })[][] {
      const pages: (T & { part?: number })[][] = [];
      let page: (T & { part?: number })[] = [];
      let used = 0;
      for (const row of rows.flatMap(r => {
        const parts = split(r, o);
        countRows(o.context ?? '표', parts.length);
        return parts;
      })) {
        const h = height(row.cells);
        if (page.length && (page.length >= cap || used + h > room)) {
          pages.push(page);
          page = [];
          used = 0;
        }
        page.push(row);
        used += h;
      }
      pages.push(page);
      return pages;
    },
  };
}
