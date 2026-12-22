// 전파 덱 나머지 장 — B2(새로 생기거나 바뀐 위험)·B4(의견 처리 결과)·B5(지난 대책 이행)·B6(미룬 것)과 B7(공유 확인 서명란)을
// 프리셋의 디자인 언어로 그린다. 프리셋 규격은 요약·대책 장 2장뿐이라 대책 장(B3) 문법을 따라 짠다.
//   hairline  가는선 표(quiet)         grid      격자 표 + 남색 머리 띠(report)
//   rowcard   검정 테두리 행 카드 + 노랑 범례 칩 · 위험 줄무늬(field)
//   chipcard  둥근 회색 카드 + 상태 알약(app)    storycard  흰 둥근 카드 + 라벨 위·값 아래(story)
//   editorial 면 없는 선 표 — 위 2px 먹선 · 강조색 굵은 칸 이름 · 가는선 행(editorial)
//   consult   남색 머리 행 + 흰 굵은 칸 이름 · 옅은 줄무늬 행 · 아래 남색 선(consulting)
// 정보 구조(칸·순서)는 기본 출력과 같다. 글은 원문 그대로, 말줄임 없음 — 칸은 글 줄 수만큼 늘리고 넘치면 다음 장으로.
// 높이 계산(listLayout)은 그리기·장 나누기·시험이 같이 쓴다. 좌표는 1920×1080 시안 px. fs·네트워크 없음.
import type { DeckPptx, DeckSlide } from './slide-types';
import type { DeckDesign, DesignColorKey, DesignScale } from './index';
import { color, type HeadBox } from './head';
import { fitTextHeight, LINE_H, linesOf, measureGroups, wrapLines } from './b3-geometry';
import { capacityOf, textUnits } from '../text-units';

export type ListFamily = 'hairline' | 'grid' | 'rowcard' | 'chipcard' | 'storycard' | 'editorial' | 'consult';

export function listFamily(d: DeckDesign): ListFamily {
  switch (d.slots.B3.part) {
    case 'hairline-table':
      return 'hairline';
    case 'report-grid':
      return 'grid';
    case 'row-cards':
      return 'rowcard';
    case 'checklist-cards':
      return 'chipcard';
    case 'ledger-table':
      return 'editorial';
    case 'action-table':
      return 'consult';
    case 'deadline-timeline':
      return 'storycard';
    default: {
      // 새 B3 부품을 더하면 여기서 타입이 막는다(조용히 storycard 로 떨어지지 않게)
      const never: never = d.slots.B3.part;
      throw new Error(`B3 부품 ${String(never)} 의 목록 계열이 없다`);
    }
  }
}

/** 표로 그리는 목록 계열(칸 = 표 칸) — 나머지는 카드 */
export function isTableFamily(fam: ListFamily): boolean {
  return fam === 'hairline' || fam === 'grid' || fam === 'editorial' || fam === 'consult';
}

export interface ListCol {
  /** 스냅숏 필드 이름 — 넘침 후보(overflowEstimates)의 field 로 쓴다(기본 출력과 같은 이름) */
  key: string;
  caption: string;
  ratio: number;
  /** 상태 칸(신규·변경, 완료·미완료 …) — 카드 부품은 알약·테두리 캡슐로 */
  status?: boolean;
  /** 위험 점(app) — 위험 칸 라벨 앞 */
  dot?: boolean;
  /**
   * 낱말 가운데서 끊지 않는 칸(날짜·상태·ID·구분·확인자) — 띄어쓰기로 나눈 가장 긴 낱말이 한 줄에 들도록
   * 이 칸을 넓히고 그만큼 다른 칸(글이 긴 칸)에서 덜어 온다(fitKeepCols). 글은 그대로다
   */
  keep?: boolean;
  /**
   * 한 행이 본문보다 길어 여러 행으로 나눌 때(splitTallRow) 이어지는 행에도 이 칸 글을 「(이어서)」와 함께 다시 싣는다 —
   * 그 칸 글이 앞 행에서 끝났고 나눈 줄 수 안에 들 때만, 아니면 「(이어서)」만. 없으면 이어지는 행의 이 칸은 비운다(종전)
   */
  carry?: boolean;
  /** Repeat the identifying value on each fragment of a hazard review row. */
  repeat?: boolean;
}
export interface ListCell {
  text: string;
  /** Override only when one intact cell needs a smaller font on a fresh page. */
  fontPx?: number;
  /** Source entries for a combined measures cell, before adding separators. */
  measures?: readonly string[];
  color?: DesignColorKey;
  bold?: boolean;
}
export interface ListRow {
  id: string;
  cells: ListCell[];
}
export interface ListSpec {
  code: string;
  cols: ListCol[];
  /** field 행 카드 왼쪽 위험 줄무늬(B2) */
  stripe?: boolean;
  /** 본문 일부 폭에만 그릴 때 왼쪽 x·폭(px). 없으면 제목 영역 좌우 끝 그대로 */
  area?: { x: number; w: number };
  /** 칸이 많은 회의 표(전회 이행 11칸 등) — 표 글자 크기(tokens.type.table)·좁은 여백. 칸·순서는 그대로 */
  dense?: boolean;
  /** field 범례 칩 글. 없으면 칸 이름을 「 · 」로 잇는다. 본문 폭에 한 줄로 들지 않으면 범례를 그리지 않는다 */
  legend?: string;
}

interface Ctx {
  pptx: DeckPptx;
  slide: DeckSlide;
  d: DeckDesign;
  s: DesignScale;
  fontFace: string;
}

const LEGEND_PX = 28;
/** field 범례 글 — 본문 폭에 한 줄로 들 때만(아니면 빈 문자열 = 범례 없음) */
function legendOf(spec: ListSpec, W: number): string {
  const text = spec.legend ?? spec.cols.map((col) => col.caption).join(' · ');
  return textUnits(text) * LEGEND_PX + 64 <= W ? text : '';
}

/** 부품별 치수(px) */
function metrics(d: DeckDesign, spec?: ListSpec) {
  const base = metricsBase(d, spec?.area?.w ?? d.head.right - d.head.left);
  if (base.fam === 'rowcard' && spec && !legendOf(spec, base.W)) base.legendH = 0;
  if (!spec?.dense) return base;
  // 칸이 많은 표 — 표 글자 크기·좁은 여백·작은 최소 행 높이(칸·순서는 그대로)
  const px = d.tokens.type.table;
  const capPx = Math.min(base.capPx, 22);
  const isTable = isTableFamily(base.fam);
  return {
    ...base,
    px,
    capPx: isTable ? Math.min(base.capPx, 24) : capPx,
    headH: isTable ? 52 : base.headH,
    minRow: isTable ? 56 : 84,
    padX: isTable ? 8 : 0,
    padT: isTable ? 0 : 12,
    padB: isTable ? 0 : 14,
    padL: isTable ? 0 : Math.min(base.padL, 24),
    padR: isTable ? 0 : Math.min(base.padR, 24),
    colGap: isTable ? 0 : 16,
    gap: isTable ? 0 : Math.min(base.gap, 14),
    capGap: isTable ? 0 : 4,
  };
}

function metricsBase(d: DeckDesign, W: number) {
  const fam = listFamily(d);
  const t = d.tokens.type;
  switch (fam) {
    case 'hairline':
      return { fam, W, px: t.body, capPx: t.meta, headH: 60, minRow: 96, padX: 12, padT: 0, padB: 0, padL: 0, padR: 0, colGap: 0, gap: 0, legendH: 0, capGap: 0 };
    case 'grid':
      return { fam, W, px: t.body, capPx: 26, headH: 76, minRow: 100, padX: 36, padT: 0, padB: 0, padL: 0, padR: 0, colGap: 0, gap: 0, legendH: 0, capGap: 0 };
    case 'rowcard':
      return { fam, W, px: t.body, capPx: 28, headH: 0, minRow: 132, padX: 0, padT: 18, padB: 22, padL: 28, padR: 28, colGap: 56, gap: d.slots.B3.gap ?? 24, legendH: 76, capGap: 6 };
    case 'chipcard':
      return { fam, W, px: t.body, capPx: 24, headH: 0, minRow: 120, padX: 0, padT: 22, padB: 22, padL: 40, padR: 40, colGap: 32, gap: d.slots.B3.gap ?? 24, legendH: 0, capGap: 6 };
    case 'editorial':
      return { fam, W, px: t.body, capPx: 24, headH: 60, minRow: 88, padX: 12, padT: 0, padB: 0, padL: 0, padR: 0, colGap: 0, gap: 0, legendH: 0, capGap: 0 };
    case 'consult':
      return { fam, W, px: t.body, capPx: 24, headH: 60, minRow: 88, padX: 20, padT: 0, padB: 0, padL: 0, padR: 0, colGap: 0, gap: 0, legendH: 0, capGap: 0 };
    default:
      return { fam, W, px: t.body, capPx: 22, headH: 0, minRow: 120, padX: 0, padT: 26, padB: 26, padL: 36, padR: 36, colGap: 40, gap: 20, legendH: 0, capGap: 8 };
  }
}

const STRIPE_W = 24;
/** 상태 알약·캡슐 안쪽 여백(px) */
const PILL_PAD_X = 20;
/** 알약 안 글이 옆 칸 값 글보다 이만큼 아래(px) — 거의 같은 줄 */
const PILL_TEXT_DROP = 4;
/**
 * 알약을 올리는 폭(px) — 칸 이름과 값 사이 틈(capGap)에서 3px 를 남긴다(story 테두리 굵기 절반 포함)(위쪽 테두리가 칸 이름에 닿지 않게).
 * 위아래 여백 = 올린 폭 + PILL_TEXT_DROP 이라 알약 안 글은 어느 부품에서나 값 글보다 4px 아래
 */
const pillLift = (m: { capGap: number }) => Math.max(0, Math.min(8, m.capGap - 3));
const pillPadY = (m: { capGap: number }) => pillLift(m) + PILL_TEXT_DROP;

export interface ListRowLayout {
  h: number;
  /** 칸마다 글 줄 수 */
  lines: number[];
}
export interface ListLayout {
  /** 칸 폭(px) — 표는 칸 전체, 카드는 글 칸 */
  colW: number[];
  /** 칸 왼쪽 x(px, 본문 왼쪽 기준) */
  colX: number[];
  /** 글 칸 폭(px) — 표는 좌우 여백을 뺀 값 */
  textW: number[];
  px: number;
  capPx: number;
  /** 표 머리 행 또는 범례 칩 높이(px) */
  headH: number;
  rows: ListRowLayout[];
  gap: number;
  /** 본문 시작에서 마지막 요소 끝까지(px) */
  total: number;
}

function rowTextRoom(m: ReturnType<typeof metrics>, s: DesignScale, roomPx: number, headH: number): number {
  const padding = isTableFamily(m.fam) ? 8 / (s.k * 72) : m.padT + m.capPx * LINE_H + m.capGap + m.padB;
  return roomPx - headH - padding;
}

/** 한 행만으로 본문 높이를 넘을 때 — 칸마다 본문 높이에 드는 줄 수로 잰 담을 수 있는 글자 수(넘침 후보 판정) */
export function listCapacity(d: DeckDesign, s: DesignScale, spec: ListSpec, row: ListRow, roomPx: number) {
  const m = metrics(d, spec);
  const L = listLayout(d, s, spec, [row]);
  const avail = rowTextRoom(m, s, roomPx, L.headH);
  return spec.cols.map((col, ci) => {
    const px = row.cells[ci].fontPx ?? m.px;
    const lines = Math.max(1, Math.floor(avail / (LINE_H * px)));
    return { key: col.key, text: row.cells[ci].text, over: L.rows[0].lines[ci] > lines, capacity: capacityOf(s.x(L.textW[ci]), s.pt(px), lines) };
  });
}

/** 한 장 분량의 칸 폭·행 높이 */
export function listLayout(d: DeckDesign, s: DesignScale, spec: ListSpec, rows: ListRow[]): ListLayout {
  const m = metrics(d, spec);
  const sum = spec.cols.reduce((a, c) => a + c.ratio, 0);
  const lead = m.fam === 'rowcard' && spec.stripe ? STRIPE_W : 0;
  const inner = m.W - m.padL - m.padR - lead - (spec.cols.length - 1) * m.colGap;
  const colW = spec.cols.map((c) => (c.ratio / sum) * inner);
  const colX: number[] = [];
  let x = m.padL + lead;
  for (const w of colW) {
    colX.push(x);
    x += w + m.colGap;
  }
  const isTable = isTableFamily(m.fam);
  const status = (i: number) => !!spec.cols[i].status && !isTable && m.fam !== 'rowcard';
  const textW = colW.map((w, i) => (isTable ? w - 2 * m.padX : status(i) ? w - 2 * PILL_PAD_X : w - (spec.cols[i].dot && m.fam === 'chipcard' ? 20 : 0)));
  const mv = 8 / (s.k * 72); // 표 칸 위아래 여백 4pt+4pt
  const lay = rows.map((r) => {
    const lines = r.cells.map((c, i) => linesOf(c.text, textW[i], c.fontPx ?? m.px, s));
    const textH = Math.max(...lines.map((n, i) => n * LINE_H * (r.cells[i].fontPx ?? m.px) + (status(i) ? 2 * pillPadY(m) : 0)));
    const need = isTable ? textH + mv : m.padT + m.capPx * LINE_H + m.capGap + textH + m.padB;
    return { h: Math.max(m.minRow, need), lines };
  });
  const headH = isTable ? m.headH : m.legendH;
  const total = headH + lay.reduce((t, r) => t + r.h, 0) + Math.max(0, lay.length - 1) * m.gap;
  return { colW, colX, textW, px: m.px, capPx: m.capPx, headH, rows: lay, gap: m.gap, total };
}

/** 칸 폭에서 글 칸 폭을 뺀 여백(px) — listLayout 의 textW 와 같은 식 */
function colOverhead(m: ReturnType<typeof metrics>, spec: ListSpec, i: number): number {
  const isTable = isTableFamily(m.fam);
  if (isTable) return 2 * m.padX;
  if (spec.cols[i].status && m.fam !== 'rowcard') return 2 * PILL_PAD_X;
  return spec.cols[i].dot && m.fam === 'chipcard' ? 20 : 0;
}

/** 낱말 하나(units)가 capacityOf 로 한 줄에 드는 가장 좁은 글 폭(px) — capacityOf 의 0.1in 여유 포함 */
function keepWidthPx(s: DesignScale, units: number, px: number): number {
  return ((Math.ceil(units - 1e-9) * s.pt(px)) / 72 + 0.1) / s.k + 1;
}

/**
 * 낱말 가운데서 끊지 않는 칸(keep) 폭 맞추기 — 목록 전체 행(장 나누기 전)으로 한 번 재서 모든 장이 같은 칸 폭을 쓴다.
 * 모자란 폭은 다른 칸에서 덜어 온다 — keep 이 아닌 칸은 원래 폭의 절반까지, keep 칸은 제 낱말 폭을 넘는 만큼만. 그래도 모자라면 short 로 알린다.
 * 돌려준 spec 의 ratio 는 px 폭 그대로다(listLayout 은 비율 합으로 나누므로 같은 폭이 나온다).
 */
export function fitKeepCols(d: DeckDesign, s: DesignScale, spec: ListSpec, rows: ListRow[]): { spec: ListSpec; short: { key: string; need: number; perLine: number }[] } {
  if (!spec.cols.some((c) => c.keep) || !rows.length) return { spec, short: [] };
  const m = metrics(d, spec);
  const L = listLayout(d, s, spec, rows.slice(0, 1));
  const w = [...L.colW];
  const longest = (t: string) => Math.max(0, ...t.split(/\s+/).filter(Boolean).map(textUnits));
  const need = spec.cols.map((col, i) => {
    if (!col.keep) return 0;
    const body = Math.max(...rows.map((r) => longest(r.cells[i]?.text ?? '')));
    const cap = longest(col.caption);
    return Math.max(keepWidthPx(s, body, m.px), cap ? keepWidthPx(s, cap, m.capPx) : 0) + colOverhead(m, spec, i);
  });
  const deficit = need.reduce((t, n, i) => t + Math.max(0, n - w[i]), 0);
  if (deficit <= 0) return { spec, short: [] };
  // 덜어 줄 폭 — keep 이 아닌 칸은 절반까지, keep 칸은 제 낱말 폭을 넘는 만큼만
  const give = spec.cols.map((col, i) => (col.keep ? Math.max(0, w[i] - need[i]) : w[i] / 2));
  const pool = give.reduce((a, b) => a + b, 0);
  const taken = Math.min(deficit, pool);
  const ratio = pool > 0 ? taken / pool : 0;
  const share = deficit > 0 ? taken / deficit : 0;
  const out = w.map((x, i) => x + Math.max(0, need[i] - x) * share - give[i] * ratio);
  const short: { key: string; need: number; perLine: number }[] = [];
  spec.cols.forEach((col, i) => {
    if (!col.keep || out[i] + 0.5 >= need[i]) return;
    const units = Math.max(...rows.map((r) => longest(r.cells[i]?.text ?? '')));
    short.push({ key: col.key, need: units, perLine: capacityOf(s.x(out[i] - colOverhead(m, spec, i)), s.pt(m.px), 1) });
  });
  return { spec: { ...spec, cols: spec.cols.map((col, i) => ({ ...col, ratio: out[i] })) }, short };
}

/** 글을 앞에서부터 perLine 글자 줄 maxLines 줄에 드는 만큼 — 띄어쓰기·줄바꿈 경계에서(낱말 하나가 한 줄보다 길면 글자 경계) */
export function takeLines(text: string, perLine: number, maxLines: number): [string, string] {
  const parts = text.split(/(\s+)/);
  let head = '';
  for (let i = 0; i < parts.length; i++) {
    const cand = head + parts[i];
    if (wrapLines(cand.trimEnd(), perLine) <= maxLines) {
      head = cand;
      continue;
    }
    if (!head.trim()) {
      // 낱말 하나가 칸보다 길다 — 글자 경계에서
      let cut = '';
      for (const ch of parts[i]) {
        if (wrapLines(cut + ch, perLine) > maxLines) break;
        cut += ch;
      }
      cut = cut || [...parts[i]][0];
      return [cut, parts[i].slice(cut.length) + parts.slice(i + 1).join('')];
    }
    return [head.trimEnd(), parts.slice(i).join('').trimStart()];
  }
  return [head.trimEnd(), ''];
}

/** 경고·오류 글에 싣는 행 id — 앞 20자까지(재해 유형처럼 입력 글이 id 인 목록에서 경고가 입력만큼 길어지지 않게) */
export function shortId(id: string): string {
  const cs = [...String(id)];
  return cs.length > 20 ? `${cs.slice(0, 20).join('')}…` : String(id);
}

/** 한 행을 나눠 싣는 최대 행 수 */
export const MAX_SPLIT_ROWS = 200;
/** 이어지는 행의 carry 칸 표시 */
const CARRY_MARK = '(이어서)';
/** 덱 작업량 상한에 닿음 — 일부만 싣지 않고 멈춘다. 라이브러리 입구(office/index.ts)가 WORKLOAD_TOO_LARGE 로 돌려준다 */
export class DeckWorkloadError extends Error {
  readonly code = 'WORKLOAD_TOO_LARGE' as const;
}

/** Split cells to a common line budget, preserving the row identity in both table renderers. */
export function splitRowAtLines(spec: ListSpec, row: ListRow, per: number[], maxLines: number, context = spec.code): ListRow[] {
  const out: ListRow[] = [];
  const rest = row.cells.map(c => c.text);
  do {
    if (out.length >= MAX_SPLIT_ROWS) throw new DeckWorkloadError(`${context}: ${shortId(row.id)} 한 행의 글이 ${MAX_SPLIT_ROWS}행으로 나눠도 다 들지 않는다 — 일부만 싣지 않고 멈췄다, 입력에서 줄여 주세요`);
    const cells = row.cells.map((c, i) => {
      if (out.length && !rest[i]) {
        if (spec.cols[i].repeat) return out[0].cells[i];
        if (spec.cols[i].carry) {
          const label = `${c.text} ${CARRY_MARK}`;
          return { ...c, text: takeLines(label, per[i], maxLines)[1] ? CARRY_MARK : label };
        }
      }
      const [text, remaining] = takeLines(rest[i], per[i], maxLines);
      rest[i] = remaining;
      return { ...c, text };
    });
    out.push({ id: row.id, cells });
  } while (rest.some(Boolean));
  return out;
}

/**
 * 한 행만으로 본문 높이(roomPx)를 넘는 행 — 칸마다 글을 본문 높이에 드는 줄 수만큼씩 잘라(낱말 경계) 여러 행으로 나눈다.
 * 나눈 행은 같은 id 이고(근거 anchor 그대로), 다 실은 칸은 빈 글이다. 이으면 원문 — 말줄임 없음. 나눌 수 없으면 [row] 그대로.
 * MAX_SPLIT_ROWS 행으로도 다 싣지 못하면 DeckWorkloadError 를 던진다(앞부분만 싣고 「나눠 실었다」고 하지 않는다).
 */
export function splitTallRow(d: DeckDesign, s: DesignScale, spec: ListSpec, row: ListRow, roomPx: number): ListRow[] {
  if (listLayout(d, s, spec, [row]).total <= roomPx) return [row];
  const column = row.cells.findIndex(cell => (cell.measures?.length ?? 0) > 1);
  if (column >= 0) {
    const cell = row.cells[column];
    const withText = (text: string): ListRow => ({
      ...row, cells: row.cells.map((c, i) => i === column ? { ...c, text, measures: [text] } : c),
    });
    const groups = measureGroups(cell.measures!, ' / ', text => listLayout(d, s, spec, [withText(text)]).total <= roomPx);
    const parts: ListRow[] = [];
    for (const text of groups) {
      parts.push(...splitTallRow(d, s, spec, withText(text), roomPx));
      if (parts.length > MAX_SPLIT_ROWS) throw new DeckWorkloadError(`${spec.code}(${d.id}): ${shortId(row.id)} 대책이 ${MAX_SPLIT_ROWS}행을 넘어 생성을 중단했습니다.`);
    }
    return parts;
  }
  const m = metrics(d, spec);
  const L = listLayout(d, s, spec, [row]);
  // A hard-wrapped measure or card title must not be reflowed as a list of words.
  const room = rowTextRoom(m, s, roomPx, L.headH);
  const cells = row.cells.map((cell, i) => {
    const key = spec.cols[i].key;
    const measure = cell.measures || (key === 'measure' && (spec.code === 'F4' || spec.code === 'F7'));
    const title = spec.code === 'P6' && key === 'situation';
    if ((!measure && !title) || !cell.text.includes('\n') || L.rows[0].lines[i] * LINE_H * m.px <= room) return cell;
    const fit = fitTextHeight(cell.text, s.x(L.textW[i]), s.pt(m.px), room * s.k * 72);
    return { ...cell, fontPx: fit.pt / (s.k * 72) };
  });
  if (cells.some((cell, i) => cell !== row.cells[i])) return [{ ...row, cells }];
  const per = spec.cols.map((_, i) => capacityOf(s.x(L.textW[i]), s.pt(m.px), 1));
  // 줄 수를 줄이면 행이 더 늘어난다 — 처음(가장 큰 줄 수)에 상한을 넘으면 어느 줄 수로도 다 싣지 못한다
  for (let maxLines = Math.max(1, Math.floor(roomPx / (LINE_H * m.px))); maxLines >= 1; maxLines--) {
    const out = splitRowAtLines(spec, row, per, maxLines, `${spec.code}(${d.id})`);
    if (out.every((r) => listLayout(d, s, spec, [r]).total <= roomPx)) return out;
  }
  return [row];
}

/**
 * 목록을 장으로 나눈다 — 한 장 cap 행 이하이면서 본문 높이(roomPx) 안. 말줄임 없음, 모든 행이 어느 장엔가 실린다.
 * 한 행만으로도 높이를 넘으면 그 행을 한 장에 싣고 overPage 로 알린다.
 */
export function planList(d: DeckDesign, s: DesignScale, spec: ListSpec, rows: ListRow[], roomPx: number, cap: number): { pages: ListRow[][]; overPage: string[] } {
  const pages: ListRow[][] = [];
  const overPage: string[] = [];
  let cur: ListRow[] = [];
  for (const r of rows) {
    const next = [...cur, r];
    if (cur.length && (next.length > cap || listLayout(d, s, spec, next).total > roomPx)) {
      pages.push(cur);
      cur = [r];
    } else cur = next;
    if (cur.length === 1 && listLayout(d, s, spec, cur).total > roomPx) overPage.push(r.id);
  }
  pages.push(cur);
  return { pages, overPage };
}

const noLine = (c: string) => ({ color: c, width: 0 });

/** 한 장 분량의 목록을 그린다 — 표(hairline·grid) 또는 카드(rowcard·chipcard·storycard) */
export function drawList(c: Ctx, box: HeadBox, spec: ListSpec, rows: ListRow[]): ListLayout {
  const { d, s, pptx, slide, fontFace } = c;
  const C = (k: DesignColorKey) => color(d, k);
  const m = metrics(d, spec);
  const L = listLayout(d, s, spec, rows);
  const X = spec.area?.x ?? d.head.left;
  const top = box.top / s.k;
  const hairW = Math.max(0.5, s.pt(d.tokens.lines.hair));

  if (m.fam === 'editorial' || m.fam === 'consult') {
    // editorial = 면 없는 선 표(위 2px 먹선 · 강조색 칸 이름) · consult = 남색 머리 행 + 옅은 줄무늬 행 · 아래 2px 남색 선
    const ed = m.fam === 'editorial';
    const NONE = { type: 'none' as const };
    const hair = { type: 'solid' as const, pt: Math.max(0.5, s.pt(1)), color: C('line') };
    const rule = { type: 'solid' as const, pt: s.pt(2), color: C('rule') };
    const thin = { type: 'solid' as const, pt: Math.max(0.5, s.pt(1)), color: C('rule') };
    const padX = s.pt(m.padX);
    const headCells = spec.cols.map((col) => ({
      text: col.caption,
      options: {
        fontSize: s.pt(m.capPx),
        bold: true,
        color: ed ? C('accentText') : C('onAccent'),
        align: col.status ? 'center' : 'left',
        ...(ed ? {} : { fill: { color: C('accent') } }),
        border: ed ? [rule, NONE, thin, NONE] : [NONE, NONE, NONE, NONE],
        margin: [4, padX, 4, padX],
      },
    }));
    const body = rows.map((r, ri) =>
      r.cells.map((cell, ci) => ({
        text: cell.text,
        options: {
          fontSize: s.pt(cell.fontPx ?? m.px),
          bold: !!cell.bold,
          color: C(cell.color ?? 'ink'),
          align: spec.cols[ci].status ? 'center' : 'left',
          ...(!ed && ri % 2 === 1 ? { fill: { color: C('surface') } } : {}),
          border: [hair, NONE, ri === rows.length - 1 ? rule : hair, NONE],
          margin: [4, padX, 4, padX],
        },
      })),
    );
    slide.addTable([headCells, ...body] as never, {
      objectName: `part:list-${m.fam}`,
      x: s.x(X),
      y: box.top,
      w: s.x(m.W),
      colW: L.colW.map((w) => s.x(w)),
      rowH: [s.y(L.headH), ...L.rows.map((r) => s.y(r.h))],
      fontFace,
      valign: 'middle',
    });
    return L;
  }

  if (isTableFamily(m.fam)) {
    const grid = m.fam === 'grid';
    const NONE = { type: 'none' as const };
    const hair = { type: 'solid' as const, pt: Math.max(0.5, s.pt(1)), color: C('line') };
    const rule = { type: 'solid' as const, pt: s.pt(2), color: C('rule') };
    const heavy = { type: 'solid' as const, pt: s.pt(grid ? 3 : 2), color: C('rule') };
    const padX = s.pt(m.padX);
    const n = spec.cols.length;
    const side = (ci: number) => (grid ? [ci === n - 1 ? NONE : hair, ci === 0 ? NONE : hair] : [NONE, NONE]);
    const headCells = spec.cols.map((col, ci) => ({
      text: col.caption,
      options: {
        fontSize: s.pt(m.capPx),
        bold: grid,
        color: grid ? C('accentText') : C('ink2'),
        align: col.status ? 'center' : 'left',
        ...(grid ? { fill: { color: C('band') } } : {}),
        border: [grid ? heavy : NONE, side(ci)[0], rule, side(ci)[1]],
        margin: [4, padX, 4, padX],
      },
    }));
    const body = rows.map((r, ri) =>
      r.cells.map((cell, ci) => ({
        text: cell.text,
        options: {
          fontSize: s.pt(cell.fontPx ?? m.px),
          bold: !!cell.bold,
          color: C(cell.color ?? 'ink'),
          align: spec.cols[ci].status ? 'center' : 'left',
          border: [hair, side(ci)[0], ri === rows.length - 1 ? heavy : hair, side(ci)[1]],
          margin: [4, padX, 4, padX],
        },
      })),
    );
    slide.addTable([headCells, ...body] as never, {
      objectName: `part:list-${m.fam}`,
      x: s.x(X),
      y: box.top,
      w: s.x(m.W),
      colW: L.colW.map((w) => s.x(w)),
      rowH: [s.y(L.headH), ...L.rows.map((r) => s.y(r.h))],
      fontFace,
      valign: 'middle',
    });
    return L;
  }

  let y = top;
  const legend = m.fam === 'rowcard' ? legendOf(spec, m.W) : '';
  if (legend) {
    // 범례 칩 — 이 장의 유일한 노랑 면(위험 줄무늬 제외)
    const lw = Math.min(m.W, legend.length * 30 + 64);
    slide.addShape(pptx.ShapeType.rect, { x: s.x(X), y: s.y(y), w: s.x(lw), h: s.y(58), fill: { color: C('accent') }, line: noLine(C('accent')) });
    slide.addText(legend, { x: s.x(X + 24), y: s.y(y), w: s.x(lw - 48), h: s.y(58), fontFace, fontSize: s.pt(LEGEND_PX), bold: true, color: C('onAccent'), valign: 'middle', margin: 0 });
    y += m.legendH;
  }
  rows.forEach((r, ri) => {
    const g = L.rows[ri];
    const cy = y;
    y += g.h + m.gap;
    if (m.fam === 'rowcard') {
      slide.addShape(pptx.ShapeType.rect, { objectName: 'part:list-rowcard', x: s.x(X), y: s.y(cy), w: s.x(m.W), h: s.y(g.h), fill: { color: C('bg') }, line: { color: C('ink'), width: s.pt(d.tokens.lines.rule) } });
      if (spec.stripe) {
        const bands = 6;
        for (let b = 0; b < bands; b++) {
          const fill = b % 2 ? C('ink') : C('accent');
          slide.addShape(pptx.ShapeType.rect, { x: s.x(X), y: s.y(cy + (b * g.h) / bands), w: s.x(STRIPE_W), h: s.y(g.h / bands), fill: { color: fill }, line: noLine(fill) });
        }
      }
      for (let ci = 1; ci < spec.cols.length; ci++) {
        const lx = X + L.colX[ci] - m.colGap / 2;
        slide.addShape(pptx.ShapeType.line, { x: s.x(lx), y: s.y(cy), w: 0, h: s.y(g.h), line: { color: C('ink'), width: s.pt(d.tokens.lines.hair) } });
      }
    } else if (m.fam === 'chipcard') {
      slide.addShape(pptx.ShapeType.roundRect, { objectName: 'part:list-chipcard', x: s.x(X), y: s.y(cy), w: s.x(m.W), h: s.y(g.h), rectRadius: s.y(Math.min(d.tokens.radius.card, g.h / 2)), fill: { color: C('surface') }, line: noLine(C('surface')) });
    } else {
      slide.addShape(pptx.ShapeType.roundRect, { objectName: 'part:list-storycard', x: s.x(X), y: s.y(cy), w: s.x(m.W), h: s.y(g.h), rectRadius: s.y(Math.min(d.tokens.radius.card, g.h / 2)), fill: { color: C('surface') }, line: { color: C('line'), width: hairW } });
    }
    const capY = cy + m.padT;
    const valY = capY + m.capPx * LINE_H + m.capGap;
    spec.cols.forEach((col, ci) => {
      const cell = r.cells[ci];
      const x0 = X + L.colX[ci];
      const cw = L.colW[ci];
      let cx = x0;
      if (col.dot && m.fam === 'chipcard') {
        slide.addShape(pptx.ShapeType.ellipse, { x: s.x(x0), y: s.y(capY + (m.capPx * LINE_H - 10) / 2), w: s.x(10), h: s.y(10), fill: { color: C('risk') }, line: noLine(C('risk')) });
        cx += 20;
      }
      slide.addText(col.caption, { x: s.x(cx), y: s.y(capY), w: s.x(cw - (cx - x0)), h: s.y(m.capPx * LINE_H), fontFace, fontSize: s.pt(m.capPx), bold: m.fam === 'storycard', color: C('ink2'), valign: 'top', margin: 0 });
      const lines = g.lines[ci];
      const th = lines * LINE_H * (cell.fontPx ?? m.px);
      const textColor = C(cell.color ?? 'ink');
      if (col.status && m.fam !== 'rowcard') {
        // 상태 — app 은 흰 알약, story 는 테두리 캡슐(글 폭만큼)
        // 한 줄이면 글 폭만큼(capacityOf 여유 0.1in 포함), 여러 줄이면 칸 폭 그대로
        const iw = lines > 1 ? L.textW[ci] : Math.min(L.textW[ci], (textUnits(cell.text) + 1) * m.px + 0.1 / s.k);
        const pw = iw + 2 * PILL_PAD_X;
        const ph = th + 2 * pillPadY(m);
        const pill = m.fam === 'chipcard' ? { fill: { color: C('bg') }, line: noLine(C('bg')) } : { fill: { color: C('surface') }, line: { color: C('ink2'), width: Math.max(0.75, s.pt(1.5)) } };
        slide.addShape(pptx.ShapeType.roundRect, { objectName: 'part:status', x: s.x(x0), y: s.y(valY - pillLift(m)), w: s.x(pw), h: s.y(ph), rectRadius: s.y(Math.min(ph / 2, 28)), ...pill });
        slide.addText(cell.text, { x: s.x(x0 + PILL_PAD_X), y: s.y(valY - pillLift(m) + pillPadY(m)), w: s.x(iw), h: s.y(th), fontFace, fontSize: s.pt(m.px), bold: true, color: textColor, valign: 'top', margin: 0 });
        return;
      }
      slide.addText(cell.text, { x: s.x(cx), y: s.y(valY), w: s.x(L.textW[ci]), h: s.y(th), fontFace, fontSize: s.pt(cell.fontPx ?? m.px), bold: m.fam === 'rowcard' || !!cell.bold, color: textColor, valign: 'top', margin: 0 });
    });
  });
  return L;
}

/** 목록이 비었을 때 한 줄 안내 — 프리셋 면 문법으로 */
export function drawListEmpty(c: Ctx, box: HeadBox, text: string, area?: { x: number; w: number }): void {
  const { d, s, pptx, slide, fontFace } = c;
  const C = (k: DesignColorKey) => color(d, k);
  const fam = listFamily(d);
  const X = area?.x ?? d.head.left;
  const W = area?.w ?? d.head.right - d.head.left;
  const h = 120;
  const y = box.top / s.k;
  const shape = { objectName: `part:empty-${fam}`, x: s.x(X), y: s.y(y), w: s.x(W), h: s.y(h) };
  if (fam === 'hairline') {
    for (const ly of [y, y + h]) slide.addShape(pptx.ShapeType.line, { x: s.x(X), y: s.y(ly), w: s.x(W), h: 0, line: { color: C('line'), width: Math.max(0.5, s.pt(1)) } });
    slide.addText(text, { ...shape, fontFace, fontSize: s.pt(d.tokens.type.body), color: C('ink2'), valign: 'middle', margin: 0 });
    return;
  }
  if (fam === 'editorial') {
    // 위 2px 먹선 · 아래 가는선 사이 한 줄
    slide.addShape(pptx.ShapeType.line, { x: s.x(X), y: s.y(y), w: s.x(W), h: 0, line: { color: C('rule'), width: s.pt(2) } });
    slide.addShape(pptx.ShapeType.line, { x: s.x(X), y: s.y(y + h), w: s.x(W), h: 0, line: { color: C('line'), width: Math.max(0.5, s.pt(1)) } });
    slide.addText(text, { ...shape, fontFace, fontSize: s.pt(d.tokens.type.body), color: C('ink2'), valign: 'middle', margin: 0 });
    return;
  }
  if (fam === 'consult') {
    // 옅은 면 + 왼쪽 남색 띠
    slide.addShape(pptx.ShapeType.rect, { ...shape, fill: { color: C('surface') }, line: noLine(C('surface')) });
    slide.addShape(pptx.ShapeType.rect, { x: s.x(X), y: s.y(y), w: s.x(10), h: s.y(h), fill: { color: C('accent') }, line: noLine(C('accent')) });
    slide.addText(text, { x: s.x(X + 40), y: s.y(y), w: s.x(W - 80), h: s.y(h), fontFace, fontSize: s.pt(d.tokens.type.body), color: C('ink2'), valign: 'middle', margin: 0 });
    return;
  }
  if (fam === 'grid') slide.addShape(pptx.ShapeType.rect, { ...shape, fill: { color: C('bg') }, line: { color: C('accent'), width: Math.max(0.5, s.pt(1)) } });
  else if (fam === 'rowcard') slide.addShape(pptx.ShapeType.rect, { ...shape, fill: { color: C('bg') }, line: { color: C('ink'), width: s.pt(d.tokens.lines.rule) } });
  else if (fam === 'chipcard') slide.addShape(pptx.ShapeType.roundRect, { ...shape, rectRadius: s.y(Math.min(d.tokens.radius.card, h / 2)), fill: { color: C('surface') }, line: noLine(C('surface')) });
  else slide.addShape(pptx.ShapeType.roundRect, { ...shape, rectRadius: s.y(d.tokens.radius.card), fill: { color: C('surface') }, line: { color: C('line'), width: Math.max(0.5, s.pt(1)) } });
  slide.addText(text, { x: s.x(X + 40), y: s.y(y), w: s.x(W - 80), h: s.y(h), fontFace, fontSize: s.pt(d.tokens.type.body), bold: fam === 'rowcard', color: C(fam === 'rowcard' ? 'ink' : 'ink2'), valign: 'middle', margin: 0 });
}

/**
 * B7 공유 확인 서명란(빈칸) — 두 표를 나란히. 표 문법은 프리셋별:
 * hairline 가는선 · grid 남색 머리 띠+굵은 바깥선 · rowcard 굵은 검정 격자+노랑 머리 · chipcard 회색 머리·가는 가로선 · storycard 흰 칸·가는 격자.
 * 행이 많으면 글자를 줄여 본문 높이에 맞춘다(하한 8pt) — 줄였으면 그 크기(pt)를 돌려준다. 8pt 로도 들지 않는 행은 rest 로 돌려준다.
 */
export interface SignOptions {
  /** 본문 일부 폭(px). 없으면 제목 영역 좌우 끝 */
  area?: { x: number; w: number };
  /** 칸 이름(첫 칸은 번호). 기본 번호·소속·역할·날짜·서명 */
  headers?: string[];
  /** 칸 폭 비율. 기본 0.9·2.0·1.5·1.1 */
  ratios?: number[];
  /** 표 개수 — 2 면 둘로 나눠 나란히(기본), 1 이면 한 표 */
  tables?: 1 | 2;
  /** 첫 행 번호(이어지는 장). 기본 1 */
  startNo?: number;
}

/** 8pt 글 한 줄 칸의 최소 높이(in) — PowerPoint 는 칸을 이보다 낮게 그리지 않는다(줄높이 1.2 + 위아래 여백 2pt+2pt) */
const SIGN_MIN_ROW_IN = (8 * LINE_H + 4) / 72;

/** 높이 roomIn(in)에 드는 서명 행 수(표 하나, 머리 행 제외) — 8pt 한 줄 칸 높이로. 머리 행과 한 행도 못 들면 0 */
export function signRowsFit(roomIn: number): number {
  return Math.max(0, Math.floor(roomIn / SIGN_MIN_ROW_IN) - 1);
}

/**
 * 서명란 — 본문 높이에 드는 행까지만 그리고, 남은 행 수(rest)를 돌려준다(부르는 쪽이 이어지는 장에 startNo 로 다시 부른다).
 * 다 들면 rest = 0 이고 그리는 모양은 전과 같다. 머리 행과 한 행도 못 들면 그리지 않고 drawn = 0·rest = wanted(음수·최소 미만 행 높이를 만들지 않는다).
 */
export function drawSign(c: Ctx, box: HeadBox, wanted: number, o: SignOptions = {}): { pt: number; shrunk: boolean; drawn: number; rest: number } {
  const { d, s, slide, fontFace } = c;
  const C = (k: DesignColorKey) => color(d, k);
  const fam = listFamily(d);
  const X = o.area?.x ?? d.head.left;
  const W = o.area?.w ?? d.head.right - d.head.left;
  const gapX = 56;
  const tables = o.tables ?? 2;
  const first = o.startNo ?? 1;
  const want = s.pt(d.tokens.type.table);
  const room = box.bottom - box.top; // in
  // 한 표에 드는 행 수(머리 행 제외) — 8pt 한 줄 칸 높이로
  const perTable = signRowsFit(room);
  if (perTable < 1) return { pt: want, shrunk: false, drawn: 0, rest: wanted };
  const signatureRows = Math.min(wanted, perTable * tables);
  const half = Math.ceil(signatureRows / tables);
  const headers = o.headers ?? ['번호', '소속·역할', '날짜', '서명'];
  const base = o.ratios ?? [0.9, 2.0, 1.5, 1.1]; // 번호 칸은 「번호」·두 자리 수가 한 줄에 들 만큼
  const sum = base.reduce((a, b) => a + b, 0);
  const tw = tables === 2 ? (W - gapX) / 2 : W;
  const colW = base.map((w) => s.x((w / sum) * tw));
  // half ≤ perTable 이라 room / (half + 1) ≥ 최소 높이 — 하한은 반올림 대비
  const rowH = Math.max(SIGN_MIN_ROW_IN, Math.min(s.y(96), room / (half + 1)));
  // 칸 위아래 여백 2pt+2pt · 줄높이 1.2
  const fitPt = Math.floor(((rowH * 72 - 4) / LINE_H) * 2) / 2;
  const pt = Math.max(8, Math.min(want, fitPt));
  const NONE = { type: 'none' as const };
  const ln = (k: DesignColorKey, px: number) => ({ type: 'solid' as const, pt: Math.max(0.5, s.pt(px)), color: C(k) });
  const style = {
    hairline: { headFill: null, headColor: 'ink2', headBold: false, top: ln('rule', 2), mid: ln('rule', 2), inner: ln('line', 1), bottom: ln('rule', 2), side: NONE, outer: NONE },
    grid: { headFill: 'band', headColor: 'accentText', headBold: true, top: ln('rule', 3), mid: ln('rule', 2), inner: ln('line', 1), bottom: ln('rule', 3), side: ln('line', 1), outer: ln('rule', 3) },
    rowcard: { headFill: 'accent', headColor: 'onAccent', headBold: true, top: ln('ink', d.tokens.lines.rule), mid: ln('ink', d.tokens.lines.rule), inner: ln('ink', d.tokens.lines.hair), bottom: ln('ink', d.tokens.lines.rule), side: ln('ink', d.tokens.lines.hair), outer: ln('ink', d.tokens.lines.rule) },
    chipcard: { headFill: 'surface', headColor: 'ink2', headBold: true, top: NONE, mid: NONE, inner: ln('line', 1), bottom: ln('line', 1), side: NONE, outer: NONE },
    storycard: { headFill: 'surface', headColor: 'ink2', headBold: true, top: ln('line', 1), mid: ln('ink', 2), inner: ln('line', 1), bottom: ln('line', 1), side: ln('line', 1), outer: ln('line', 1) },
    editorial: { headFill: null, headColor: 'accentText', headBold: true, top: ln('rule', 2), mid: ln('rule', 1), inner: ln('line', 1), bottom: ln('rule', 2), side: NONE, outer: NONE },
    consult: { headFill: 'accent', headColor: 'onAccent', headBold: true, top: ln('accent', 1), mid: ln('accent', 1), inner: ln('line', 1), bottom: ln('rule', 2), side: ln('line', 1), outer: ln('line', 1) },
  }[fam];
  for (let part = 0; part < tables; part++) {
    const start = part * half;
    const n = Math.min(half, signatureRows - start);
    if (n <= 0) break;
    const lastCol = headers.length - 1;
    const cellBorder = (ri: number, ci: number, rows: number) => [
      ri === 0 ? style.top : ri === 1 ? style.mid : style.inner,
      ci === lastCol ? style.outer : style.side,
      ri === 0 ? style.mid : ri === rows - 1 ? style.bottom : style.inner,
      ci === 0 ? style.outer : style.side,
    ];
    const total = n + 1;
    const head = headers.map((t, ci) => ({
      text: t,
      options: { bold: style.headBold, color: C(style.headColor as DesignColorKey), align: 'center', ...(style.headFill ? { fill: { color: C(style.headFill as DesignColorKey) } } : {}), border: cellBorder(0, ci, total), margin: [2, 5, 2, 5] },
    }));
    const body = Array.from({ length: n }, (_, i) =>
      [String(first + start + i), ...headers.slice(1).map(() => '')].map((t, ci) => ({
        text: t,
        options: { color: C('ink'), align: ci === 0 ? 'center' : 'left', ...(fam === 'storycard' ? { fill: { color: C('surface') } } : {}), border: cellBorder(i + 1, ci, total), margin: [2, 5, 2, 5] },
      })),
    );
    slide.addTable([head, ...body] as never, {
      objectName: `part:sign-${fam}`,
      x: s.x(X + part * (tw + gapX)),
      y: box.top,
      w: s.x(tw),
      colW,
      rowH,
      fontFace,
      fontSize: pt,
      valign: 'middle',
    });
  }
  return { pt, shrunk: signatureRows > 0 && pt < want, drawn: signatureRows, rest: wanted - signatureRows };
}
