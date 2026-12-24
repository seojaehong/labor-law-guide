// 회의일·의견, 기한별 열, 점 척도, 조치 계획 장 — 보이는 기본 프리셋(editorial·consulting)만 부른다. 숨김 5종·미지정은 부르지 않는다(출력 그대로).
//   큰 날짜·인용          (전파 맨 앞 B0)   회의일 크게 · 근로자 의견 원문 인용 · 다음 적용 기간 · 그 의견에 걸린 위험 하나의 대책
//   기한별 열             (전파 B3)        기한마다 세로 열 — 열마다 건수(열 전체)·대책·담당
//   점 척도·판정 알약 표 / 두 단 카드  (회의 전 P6 · 교안 E3) — 위험 4건 이하 표, 넘으면 카드
//   단계 화살표 · 위험요인별 조치 계획 표(전파 B3 뒤) — 표는 목록 부품(listPages)으로 그린다
// 글·수는 입력 그대로 — 날짜는 달력으로 읽히는 것만 「월.일」·요일로 다시 적고, 읽히지 않으면 글 그대로(요일을 지어내지 않음).
// 점은 1~5 정수일 때만(채운 점 수 = 값), 척도 상한은 입력에 없어 빈 칸 점을 그리지 않는다. 판정 알약 = 입력의 등급 글·허용 여부 그대로.
// 말줄임 없음 — 칸은 글 줄 수만큼 늘리고, 한 장에 들지 않으면 낱말 경계에서 나눠 다음 장에 잇는다. 좌표는 1920×1080 시안 px. fs·네트워크 없음.
import type { DeckSlide } from './slide-types';
import type { DeckDesign, DesignColorKey, DesignScale } from './index';
import type { Kit, Page } from './deck';
import { color, type HeadBox } from './head';
import { LINE_H, linesOf } from './b3-geometry';
import { DeckWorkloadError, MAX_SPLIT_ROWS, listFamily, shortId, takeLines, type ListRow, type ListSpec } from './lists';
import { capacityOf, textUnits } from '../text-units';
import { dueDay, residualOf, type ResidualInput } from './conclusion';

type Ctx = Kit & { slide: DeckSlide };
const th = (lines: number, px: number) => lines * LINE_H * px;

interface PutOpt {
  px: number;
  bold?: boolean;
  tone?: DesignColorKey;
  align?: 'left' | 'right' | 'center';
  valign?: 'top' | 'middle';
  name?: string;
}
function put(c: Ctx, text: string, x: number, y: number, w: number, h: number, o: PutOpt): void {
  const { s, d } = c;
  c.slide.addText(text, {
    ...(o.name ? { objectName: o.name } : {}),
    x: s.x(x),
    y: s.y(y),
    w: s.x(w),
    h: s.y(h),
    fontFace: c.fontFace,
    fontSize: s.pt(o.px),
    bold: !!o.bold,
    color: color(d, o.tone ?? 'ink'),
    align: o.align ?? 'left',
    valign: o.valign ?? 'top',
    margin: 0,
  });
}
function hLine(c: Ctx, x: number, y: number, w: number, tone: DesignColorKey, px: number): void {
  c.slide.addShape(c.pptx.ShapeType.line, { x: c.s.x(x), y: c.s.y(y), w: c.s.x(w), h: 0, line: { color: color(c.d, tone), width: Math.max(0.5, c.s.pt(px)) } });
}
function vLine(c: Ctx, x: number, y: number, h: number, tone: DesignColorKey, px: number): void {
  c.slide.addShape(c.pptx.ShapeType.line, { x: c.s.x(x), y: c.s.y(y), w: 0, h: c.s.y(h), line: { color: color(c.d, tone), width: Math.max(0.5, c.s.pt(px)) } });
}

/** 글을 앞에서부터 maxLines 줄씩 나눈 조각(이으면 원문 — 나눈 자리의 띄어쓰기만 걷힘). firstLines 는 첫 조각 줄 수 */
function splitText(s: DesignScale, text: string, wPx: number, px: number, maxLines: number, firstLines = maxLines, what = ''): string[] {
  const per = capacityOf(s.x(wPx), s.pt(px), 1);
  const out: string[] = [];
  let rest = text;
  while (rest) {
    if (out.length >= MAX_SPLIT_ROWS) throw new DeckWorkloadError(`${what} 글이 ${MAX_SPLIT_ROWS}조각으로 나눠도 다 들지 않는다 — 일부만 싣지 않고 멈췄다, 입력에서 줄여 주세요`);
    const [head, next] = takeLines(rest, per, Math.max(1, out.length ? maxLines : firstLines));
    out.push(head);
    rest = next;
  }
  return out.length ? out : [''];
}

// ─────────────────────────────── 기한별 열 ───────────────────────────────
export interface DeadlineItem {
  id: string;
  measure: string;
  owner: string;
  due: string;
}
type DueKind = 'date' | 'other' | 'none';
interface DueCol {
  kind: DueKind;
  /** 큰 글 — 날짜 열은 「월.일」, 날짜로 읽지 못한 기한은 「그 밖의 기한」, 빈 기한은 「기한 없음」 */
  big: string;
  /** 날짜 열만 「YYYY년 · X요일」 */
  sub: string;
  items: DeadlineItem[];
}

/**
 * 기한별 열 — 달력으로 읽히는 기한(YYYY-MM-DD·YYYY.MM.DD·YYYY/MM/DD, 요일 괄호는 맞을 때만)은 같은 날이면 형식이 달라도 한 열, 날짜 순.
 * 날짜로 읽지 못한 기한은 「그 밖의 기한」 한 열(날짜 열 뒤 — 대책마다 기한 글을 그대로 위에 적는다), 빈 기한은 「기한 없음」 열(맨 끝). 열 안은 입력 순서
 */
export function dueColumns(items: readonly DeadlineItem[]): DueCol[] {
  const dated = new Map<number, DueCol>();
  let other: DueCol | undefined;
  let none: DueCol | undefined;
  for (const it of items) {
    const t = String(it.due ?? '').trim();
    if (!t) {
      none ??= { kind: 'none', big: '기한 없음', sub: '', items: [] };
      none.items.push(it);
      continue;
    }
    const day = dueDay(t);
    if (!day) {
      other ??= { kind: 'other', big: '그 밖의 기한', sub: '', items: [] };
      other.items.push(it);
      continue;
    }
    let col = dated.get(day.v);
    if (!col) dated.set(day.v, (col = { kind: 'date', big: `${day.m}.${String(day.d).padStart(2, '0')}`, sub: `${day.y}년 · ${day.dow}요일`, items: [] }));
    col.items.push(it);
  }
  return [...[...dated.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]), ...(other ? [other] : []), ...(none ? [none] : [])];
}

/** 기한별 열 치수(px) */
const DL = { cols: 5, gut: 32, datePx: 60, wordPx: 28, subPx: 22, cntW: 96, padT: 12, padB: 14, segGap: 4, headGap: 16, noteH: 44 } as const;
const CONT = '(이어서)';

/** 대책 한 건의 글 조각 — 기한 글(그 밖의 기한 열만) · 대책 · 담당 */
type SegKind = 'due' | 'measure' | 'owner';
interface Seg {
  kind: SegKind;
  text: string;
  lines: number;
}
const SEG_NAME: Record<SegKind, string> = { due: 'part:deadline-due', measure: 'part:deadline-item', owner: 'part:deadline-owner' };
interface DlPiece {
  id: string;
  segs: Seg[];
  h: number;
  /** 이 대책의 끝 조각 */
  last: boolean;
}
export interface DeadlineColumn {
  kind: DueKind;
  big: string;
  sub: string;
  /** 열 전체 건수(이어지는 장에서도 같음) */
  total: number;
  /** 앞 장에서 이어지는 열 */
  cont: boolean;
  /** 가장 이른 기한 열(기한이 다 날짜로 읽힐 때만) — 강조색 */
  accent: boolean;
  pieces: DlPiece[];
}
export interface DeadlinePage {
  cols: DeadlineColumn[];
  /** 열 폭(px) */
  w: number;
  /** 열 머리 높이(px) — 큰 글·작은 줄 */
  headH: number;
  /** 이 장까지 다 싣지 못한 대책 수(「외 N건」) */
  remaining: number;
}
export interface DeadlinePlan {
  pages: DeadlinePage[];
  /** 열 수(날짜 열 + 「그 밖의 기한」·「기한 없음」 열) */
  dueCount: number;
  /** 날짜로 읽지 못한 기한 글(입력 순, 겹침 없음) */
  raw: string[];
  /** 한 열 높이를 넘어 나눠 실은 대책 — id 와 조각 수 */
  split: { id: string; parts: number }[];
  /** 대책 글이 잘리지 않게 열 수를 줄인 묶음 — 그 묶음의 열 수(줄이지 않았으면 빈 배열) */
  narrowed: number[];
}

const segStyle = (d: DeckDesign, k: SegKind) => (k === 'measure' ? { px: d.tokens.type.table, bold: true, tone: 'ink' as const } : k === 'due' ? { px: d.tokens.type.meta, bold: true, tone: 'accentText' as const } : { px: d.tokens.type.meta, bold: false, tone: 'ink2' as const });
const dlBigPx = (kind: DueKind) => (kind === 'date' ? DL.datePx : DL.wordPx);
function dlBigH(s: DesignScale, col: Pick<DueCol, 'kind' | 'big'>, w: number): number {
  return th(col.kind === 'date' ? 1 : linesOf(col.big, w, DL.wordPx, s), dlBigPx(col.kind));
}
function dlSub(col: Pick<DeadlineColumn, 'sub' | 'cont'>): string {
  return [col.sub, col.cont ? CONT : ''].filter(Boolean).join(' ');
}
function dlSubH(s: DesignScale, sub: string, w: number): number {
  return th(sub ? linesOf(sub, w - DL.cntW, DL.subPx, s) : 1, DL.subPx);
}
const segsH = (d: DeckDesign, segs: readonly Seg[]) => segs.reduce((t, g, i) => t + (i ? DL.segGap : 0) + th(g.lines, segStyle(d, g.kind).px), 0);

/** 싣는 대책 글 — 공백뿐이면 「-」, 아니면 앞 공백(전각 들여쓰기 등 보이는 것)·줄바꿈을 그대로 두고 끝 공백(보이지 않는 것)만 걷는다 */
const measureText = (v: unknown): string => String(v ?? '').trimEnd() || '-';

/** 대책 한 건을 열 높이(avail)에 드는 조각으로 — 낱말 경계에서 나누고, 이으면 원문(나눈 자리의 띄어쓰기만 걷힘) */
function dlPieces(d: DeckDesign, s: DesignScale, it: DeadlineItem, other: boolean, w: number, avail: number): Seg[][] {
  // 빈 값 판정은 앞뒤 공백을 걷고(공백뿐이면 「-」). 대책 글은 앞 공백(들여쓰기)을 그대로 두고 끝 공백만 걷는다
  const src: { kind: SegKind; text: string }[] = [
    ...(other ? [{ kind: 'due' as const, text: String(it.due).trim() }] : []),
    { kind: 'measure', text: measureText(it.measure) },
    { kind: 'owner', text: String(it.owner ?? '').trim() || '-' },
  ];
  const out: Seg[][] = [[]];
  const used = () => DL.padT + DL.padB + segsH(d, out[out.length - 1]);
  for (const g of src) {
    const { px } = segStyle(d, g.kind);
    let rest = g.text;
    while (rest) {
      if (out.length > MAX_SPLIT_ROWS) throw new DeckWorkloadError(`B3(${d.id}) ${shortId(it.id)}: 대책 글이 ${MAX_SPLIT_ROWS}조각으로 나눠도 다 들지 않는다 — 일부만 싣지 않고 멈췄다, 입력에서 줄여 주세요`);
      const cur = out[out.length - 1];
      const room = avail - used() - (cur.length ? DL.segGap : 0);
      const lines = linesOf(rest, w, px, s);
      if (th(lines, px) <= room) {
        cur.push({ kind: g.kind, text: rest, lines });
        break;
      }
      const fit = Math.floor(room / (LINE_H * px));
      if (fit < 1 && cur.length) {
        out.push([]);
        continue;
      }
      const [head, next] = takeLines(rest, capacityOf(s.x(w), s.pt(px), 1), Math.max(1, fit));
      cur.push({ kind: g.kind, text: head, lines: linesOf(head, w, px, s) });
      rest = next;
      if (rest) out.push([]);
    }
  }
  return out.filter((p) => p.length);
}

/**
 * 기한별 열 장 나누기 — 5열씩 묶고, 열마다 본문 높이에 드는 만큼 싣고 남은 것은 다음 장(그 장에는 이어지는 열만).
 * 좁은 열에서 대책 한 건이 열 높이를 넘으면 그 묶음의 열 수를 줄여(기한별로 장을 나눠) 문장을 한 덩이로 싣는다 —
 * 한 열 전체 폭으로도 안 드는 글은 열을 줄여도 얻는 것이 없으니 세지 않는다(그 글만 있으면 다섯 열 그대로).
 * 한 건의 글이 열 높이를 넘으면 낱말 경계에서 나눠 이어 싣는다. 모든 대책은 어느 장엔가 정확히 한 번(조각을 이으면 원문)
 */
export function planDeadlines(d: DeckDesign, s: DesignScale, items: readonly DeadlineItem[], roomPx: number): DeadlinePlan {
  const cols = dueColumns(items);
  const W = d.head.right - d.head.left;
  const allDated = cols.every((c) => c.kind !== 'other');
  const pages: DeadlinePage[] = [];
  const split: { id: string; parts: number }[] = [];
  const narrowed: number[] = [];
  /** 이 묶음의 열 폭에서 열 높이를 넘어 잘리는 대책 수 */
  const cuts = (block: typeof cols): number => {
    const w = (W - (block.length - 1) * DL.gut) / block.length;
    const headH = Math.max(...block.map((c) => dlBigH(s, c, w) + 6 + dlSubH(s, dlSub({ sub: c.sub, cont: true }), w)));
    const avail = roomPx - headH - DL.headGap - DL.noteH;
    return block.reduce((n, c) => n + c.items.filter((it) => dlPieces(d, s, it, c.kind === 'other', w, avail).length > 1).length, 0);
  };
  /** 한 열 전체 폭으로도 잘리는 대책 수 — 열을 줄여도 남는 것 */
  const stuck = (block: typeof cols): number => block.reduce((n, c) => n + cuts([c]), 0);
  for (let b = 0, size = 0; b < cols.length; b += size) {
    size = Math.min(DL.cols, cols.length - b);
    // 다섯 열에 다 들면 예전 그대로. 열을 줄이면 온전해지는 대책이 있을 때만 하나씩 덜어 본다 — 한 열로도 안 드는 글은 줄 경계에서 나눈다
    const full = size;
    while (size > 1 && cuts(cols.slice(b, b + size)) > stuck(cols.slice(b, b + size))) size--;
    if (size < full) narrowed.push(size);
    const block = cols.slice(b, b + size);
    const w = (W - (block.length - 1) * DL.gut) / block.length;
    // 머리 높이 — 「(이어서)」가 붙어도 들게, 같은 묶음은 같은 높이
    const headH = Math.max(...block.map((c) => dlBigH(s, c, w) + 6 + dlSubH(s, dlSub({ sub: c.sub, cont: true }), w)));
    const avail = roomPx - headH - DL.headGap - DL.noteH;
    const flows = block.map((c) => {
      const out: DlPiece[][] = [[]];
      let used = 0;
      for (const it of c.items) {
        const parts = dlPieces(d, s, it, c.kind === 'other', w, avail);
        if (parts.length > 1) split.push({ id: it.id, parts: parts.length });
        parts.forEach((segs, pi) => {
          const pc: DlPiece = { id: it.id, segs, h: DL.padT + segsH(d, segs) + DL.padB, last: pi === parts.length - 1 };
          if (out[out.length - 1].length && used + pc.h > avail) {
            out.push([]);
            used = 0;
          }
          out[out.length - 1].push(pc);
          used += pc.h;
        });
      }
      return out;
    });
    const n = Math.max(...flows.map((f) => f.length));
    for (let k = 0; k < n; k++) {
      const pageCols: DeadlineColumn[] = [];
      block.forEach((c, i) => {
        const pcs = flows[i][k];
        if (pcs?.length) pageCols.push({ kind: c.kind, big: c.big, sub: c.sub, total: c.items.length, cont: k > 0, accent: allDated && b === 0 && i === 0 && c.kind === 'date', pieces: pcs });
      });
      pages.push({ cols: pageCols, w, headH, remaining: 0 });
    }
  }
  // 「외 N건」 — 이 장까지 끝 조각이 실리지 않은 대책 수
  let done = 0;
  for (const p of pages) {
    done += p.cols.reduce((t, c) => t + c.pieces.filter((pc) => pc.last).length, 0);
    p.remaining = items.length - done;
  }
  const raw = [...new Set(items.map((it) => String(it.due ?? '').trim()).filter((t) => t && !dueDay(t)))];
  return { pages, dueCount: cols.length, raw, split, narrowed };
}

/** 기한별 열 한 장 — 열 머리(큰 날짜·작은 줄·건수) · 대책(굵게)·담당 · 다음 장이 있으면 「외 N건」 */
export function drawDeadlinePage(c: Ctx, box: HeadBox, page: DeadlinePage, roomPx: number): void {
  const { d, s } = c;
  const fam = listFamily(d);
  const X = d.head.left;
  const W = d.head.right - d.head.left;
  const top = box.top / s.k;
  page.cols.forEach((col, i) => {
    const x = X + i * (page.w + DL.gut);
    const w = page.w;
    const bigH = dlBigH(s, col, w);
    put(c, col.big, x, top, w, bigH, { px: dlBigPx(col.kind), bold: true, tone: col.kind === 'none' ? 'ink2' : col.accent ? 'accentText' : 'ink', name: `part:deadline-${fam}` });
    const sub = dlSub(col);
    const subY = top + bigH + 6;
    if (sub) put(c, sub, x, subY, w - DL.cntW, dlSubH(s, sub, w), { px: DL.subPx, tone: 'ink2' });
    put(c, `${col.total}건`, x + w - DL.cntW, subY, DL.cntW, th(1, DL.subPx), { px: DL.subPx, bold: true, align: 'right', name: 'part:deadline-count' });
    hLine(c, x, top + page.headH + 6, w, 'rule', 2);
    let y = top + page.headH + DL.headGap;
    for (const pc of col.pieces) {
      let sy = y + DL.padT;
      pc.segs.forEach((g, gi) => {
        const st = segStyle(d, g.kind);
        if (gi) sy += DL.segGap;
        put(c, g.text, x, sy, w, th(g.lines, st.px), { px: st.px, bold: st.bold, tone: st.tone, name: SEG_NAME[g.kind] });
        sy += th(g.lines, st.px);
      });
      y += pc.h;
      hLine(c, x, y, w, 'line', 1);
    }
  });
  if (page.remaining > 0) put(c, `외 ${page.remaining}건은 다음 장에 이어집니다`, X, top + roomPx - DL.noteH + 8, W, th(1, d.tokens.type.meta), { px: d.tokens.type.meta, tone: 'ink2', name: 'part:deadline-more' });
}

// ─────────────────────────────── 단계 화살표 ───────────────────────────────

export const STEP_LABELS = ['지적', '대책', '조치', '확인'] as const;
/** 단계 띠 높이 + 아래 틈(px) — 표를 이만큼 내려 그린다 */
export const STEP_H = 48;
export const STEP_OFFSET = STEP_H + 16;

/** 지적 → 대책 → 조치 → 확인 — 일의 순서. 네 칸 모양·색이 같다(어느 단계에 와 있는지 나타내지 않는다) */
export function drawSteps(c: Ctx, box: HeadBox): void {
  const { d, s, pptx } = c;
  const ed = listFamily(d) === 'editorial';
  const X = d.head.left;
  const W = d.head.right - d.head.left;
  const gap = 10;
  const cw = (W - 3 * gap) / 4;
  const top = box.top / s.k;
  STEP_LABELS.forEach((t, i) => {
    c.slide.addText(t, {
      objectName: 'part:step',
      shape: i ? pptx.ShapeType.chevron : pptx.ShapeType.homePlate,
      x: s.x(X + i * (cw + gap)),
      y: s.y(top),
      w: s.x(cw),
      h: s.y(STEP_H),
      fill: { color: ed ? color(d, 'bg') : color(d, 'accent') },
      line: { color: ed ? color(d, 'rule') : color(d, 'accent'), width: Math.max(0.75, s.pt(2)) },
      fontFace: c.fontFace,
      fontSize: s.pt(d.tokens.type.label),
      bold: true,
      color: ed ? color(d, 'ink') : color(d, 'onAccent'),
      align: 'center',
      valign: 'middle',
      margin: 0,
    });
  });
}

// ─────────────────────────────── 위험요인별 조치 계획 표 ───────────────────────────────

/** 조치 계획 표·회의일 장이 읽는 스냅숏 칸(전파 덱 스냅숏과 designsFor 가 같이 넘긴다) */
export interface PlanHazard extends ResidualInput {
  situation?: string;
  grade?: string;
}
export interface PlanAction {
  id: string;
  targetId?: string;
  hazard?: string;
  measure?: string;
  owner?: string;
  due?: string;
}
export interface PlanSnapshot {
  hazards: readonly PlanHazard[];
  prior: readonly { id: string; hazard?: string }[];
  actions: readonly PlanAction[];
  opinions?: readonly { from?: string; text?: string; relatedIds?: readonly string[] }[];
  actualMeetingDate?: string;
  meetingDate?: string;
  nextPeriod?: string;
}

const posInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
/** 대책 대상 — targetId, 없으면 대책 id */
const targetOf = (a: PlanAction) => a.targetId ?? a.id;
/** 대책 한 건 — 「대책 (담당 · 기한)」, 빈 담당은 「-」, 빈 기한은 「기한 없음」(앞뒤 공백을 걷어 판정) */
const measureLine = (a: PlanAction) => `${measureText(a.measure)} (${String(a.owner ?? '').trim() || '-'} · ${String(a.due ?? '').trim() || '기한 없음'})`;
/** 등급 글 끝 괄호 안 수 — 「보통 (7)」 → 7. 양의 정수만 */
function gradeNumber(g: unknown): number | undefined {
  const m = typeof g === 'string' ? g.trim().match(/\((\d+)\)$/) : null;
  const n = m ? Number(m[1]) : NaN;
  return posInt(n) ? n : undefined;
}

export interface ActionPlan {
  spec: ListSpec;
  rows: ListRow[];
  lead: string;
  /** 「대책 전·뒤」 점수를 두고 낸 경고(코드·프리셋 머리 포함) */
  warnings: string[];
}

/**
 * 위험요인별 조치 계획 표 — (대상 위험, 위험 글)마다 한 행, 입력 순. 대책 칸 = 대책마다 「대책 (담당 · 기한)」을 「 / 」로.
 * 대책 전 = 위험성 등급 글 끝 괄호의 수(입력 값), 없으면 빈도×강도(양의 정수일 때만).
 * 대책 뒤 = residualOf 를 넘을 때만 — 단 등급의 수가 빈도×강도와 다르면 같은 척도로 볼 수 없어 싣지 않고 경고.
 * skipResidual = 다른 장에서 이미 대책 뒤 점수 경고를 낸 위험 id(같은 경고를 되풀이하지 않는다)
 */
export function actionPlan(designId: string, s: PlanSnapshot, skipResidual: ReadonlySet<string> = new Set()): ActionPlan {
  const hazardById = new Map(s.hazards.map((h) => [h.id, h]));
  const situationOf = new Map(s.hazards.map((h) => [h.id, h.situation]));
  const priorOf = new Map(s.prior.map((p) => [p.id, p.hazard]));
  const hazardOf = (a: PlanAction) => {
    const t = targetOf(a);
    return a.hazard ?? situationOf.get(t) ?? priorOf.get(t) ?? t;
  };
  const groups = new Map<string, { target: string; hazard: string; as: PlanAction[] }>();
  for (const a of s.actions) {
    const target = targetOf(a);
    const hazard = hazardOf(a) || '-';
    const key = `${target}\u0000${hazard}`;
    const g = groups.get(key);
    if (g) g.as.push(a);
    else groups.set(key, { target, hazard, as: [a] });
  }
  const warnings: string[] = [];
  const head = `B3(${designId}) 조치 계획:`;
  const seen = new Map<string, number>();
  const srcs = new Set<'grade' | 'product'>();
  const rows = [...groups.values()].map(({ target, hazard, as }) => {
    const h = hazardById.get(target);
    const product = h && posInt(h.frequency) && posInt(h.severity) && posInt(h.frequency * h.severity) ? h.frequency * h.severity : undefined;
    const graded = h ? gradeNumber(h.grade) : undefined;
    const before = graded ?? product;
    const fromGrade = graded !== undefined && graded !== product;
    if (before !== undefined) srcs.add(fromGrade ? 'grade' : 'product');
    const res = h ? residualOf(h) : { show: null };
    const after = !fromGrade && res.show ? String(res.show.rr) : '';
    // 행 id — 같은 대상이 위험 글로 둘 이상 나뉘면 뒤의 것에 번호
    const n = (seen.get(target) ?? 0) + 1;
    seen.set(target, n);
    if (n === 1 && h) {
      if (graded !== undefined && product !== undefined && graded !== product)
        warnings.push(`${head} ${shortId(h.id)} 위험성 등급에 적힌 수(${graded})와 빈도×강도(${product})가 달라 대책 전 칸에 등급의 수를 실었다${res.show ? ' · 대책 뒤 점수는 같은 척도로 볼 수 없어 싣지 않았다' : ''}`);
      if (res.reason && !skipResidual.has(h.id)) warnings.push(`${head} ${res.reason}`);
    }
    const measures = as.map(measureLine);
    return { id: n === 1 ? target : `${target}·${n}`, cells: [{ text: hazard, bold: true }, { text: measures.join(' / '), measures }, { text: before === undefined ? '' : String(before) }, { text: after }] };
  });
  const keep = [0, 1, ...(rows.some((r) => r.cells[2].text) ? [2] : []), ...(rows.some((r) => r.cells[3].text) ? [3] : [])];
  const cols = [
    { key: 'hazard', caption: '위험요인', ratio: 2.4, carry: true },
    { key: 'measure', caption: '대책 (담당 · 기한)', ratio: 6.0 },
    { key: 'before', caption: '대책 전', ratio: 1.0, keep: true },
    { key: 'after', caption: '대책 뒤', ratio: 1.0, keep: true },
  ];
  const base = '위험요인마다 이번에 정한 대책입니다.';
  const lead =
    keep.length <= 2
      ? base
      : !srcs.has('grade')
        ? `${base} 점수는 빈도×강도입니다.`
        : `${base} 대책 전은 위험성 등급에 적힌 수${srcs.has('product') ? '(없으면 빈도×강도)' : ''}${keep.includes(3) ? ', 대책 뒤는 빈도×강도' : ''}입니다.`;
  return { spec: { code: 'B3', cols: keep.map((i) => cols[i]) }, rows: rows.map((r) => ({ id: r.id, cells: keep.map((i) => r.cells[i]) })), lead, warnings };
}

// ─────────────────────────────── 3A·3C 점 척도 ───────────────────────────────

export interface ScaleState {
  when: '대책 전' | '대책 뒤';
  f?: number | null;
  s?: number | null;
}
export interface ScaleEntry {
  id: string;
  name: string;
  /** 대책 전 한 줄 + (대책 뒤 규칙을 넘을 때만) 대책 뒤 한 줄 */
  states: ScaleState[];
  /** 판정 알약 — 대책 전 줄에만. 글은 입력 그대로 */
  pill?: { text: string; tone: DesignColorKey };
}
interface ScalePiece extends ScaleEntry {
  cont: boolean;
  h: number;
}
export type ScaleMode = '3A' | '3C';
/** 3A 한 장 최대 위험 수(이보다 많으면 3C) · 3C 한 장 최대 카드 수 */
export const SCALE_3A_MAX = 4;
export const SCALE_3C_MAX = 8;

const DOT = { '3A': { size: 22, step: 30, px: 24 }, '3C': { size: 18, step: 24, px: 22 } } as const;
/** 3A 칸 비율 — 위험요인 · 평가 시점 · 빈도 · 강도 · 판정 */
const A_COLS = [0.32, 0.13, 0.18, 0.18, 0.19] as const;
const A_CAP_H = 44;
const C_GAP = 56;
const C_ROW_GAP = 24;

const isDot = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5;
const hasNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 점 척도로 그릴 것이 있는 위험(빈도·강도 수 또는 알약) */
export function scaleHasValue(e: ScaleEntry): boolean {
  return !!e.pill || e.states.some((st) => hasNum(st.f) || hasNum(st.s));
}

/** 1~5 정수가 아닌 수 — 점 없이 수만 싣는다는 경고 */
export function scaleWarnings(code: string, designId: string, entries: readonly ScaleEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries)
    for (const st of e.states)
      for (const [k, v] of [['빈도', st.f], ['강도', st.s]] as const)
        if (hasNum(v) && !isDot(v)) out.push(`${code}(${designId}): ${shortId(e.id)} ${st.when} ${k} ${v} — 1~5 정수가 아니어서 점 없이 수만 실었다`);
  return out;
}

function pillSize(s: DesignScale, text: string, maxW: number, px: number): { w: number; h: number; lines: number } {
  const lines = linesOf(text, maxW - 32, px, s);
  const iw = lines > 1 ? maxW - 32 : Math.min(maxW - 32, (textUnits(text) + 1) * px + 0.1 / s.k);
  return { w: iw + 32, h: th(lines, px) + 14, lines };
}

/** 판정 알약 한 개의 최대 줄 수 — 넘는 판정 글은 낱말 경계에서 나눠 이어지는 조각의 알약에 잇는다 */
export const PILL_LINES = 3;
/** 알약 최대 폭·글 크기(px) — 3A 판정 칸 / 3C 카드 오른쪽 */
const pillBox = (d: DeckDesign, mode: ScaleMode, W: number) => (mode === '3A' ? { max: W * A_COLS[4], px: d.tokens.type.table, pad: 12 } : { max: (W - C_GAP) / 2 - 596, px: d.tokens.type.meta, pad: 10 });

/** 한 위험의 줄 높이(px) — 3A 행 / 3C 카드. 시점 줄이 없고 알약만 있는 조각 = 판정 글이 이어지는 조각 */
function entryGeom(d: DeckDesign, s: DesignScale, mode: ScaleMode, e: Pick<ScaleEntry, 'name' | 'states' | 'pill'>, W: number) {
  const pb = pillBox(d, mode, W);
  const rowsN = e.states.length || (e.pill ? 1 : 0);
  const pillOnly = !e.states.length && !!e.pill;
  if (mode === '3A') {
    const npx = d.tokens.type.body;
    const nameW = W * A_COLS[0] - 24;
    const stH = Array.from({ length: rowsN }, (_, k) => Math.max(56, k === 0 && e.pill ? pillSize(s, e.pill.text, pb.max, pb.px).h + pb.pad : 0));
    const nameLines = e.name ? linesOf(e.name, nameW, npx, s) : 0;
    const h = Math.max(16 + th(nameLines, npx) + 16, 8 + stH.reduce((a, b) => a + b, 0) + 8);
    return { npx, nameW, nameLines, stH, pillMax: pb.max, h, statesH: 16 + stH.reduce((a, b) => a + b, 0) };
  }
  const npx = d.tokens.type.table;
  const cw = (W - C_GAP) / 2;
  const nameW = cw;
  const stH = Array.from({ length: rowsN }, (_, k) => Math.max(48, k === 0 && e.pill ? pillSize(s, e.pill.text, pb.max, pb.px).h + pb.pad : 0));
  const nameLines = e.name ? linesOf(e.name, nameW, npx, s) : 0;
  // 이어지는 조각 — 위험 글만이면 「(이어서)」 한 줄, 판정 글이 이어지면 「(이어서)」 옆에 알약
  const statesH = e.states.length || pillOnly ? stH.reduce((a, b) => a + b, 0) : th(1, d.tokens.type.meta) + 4;
  const h = 10 + th(nameLines, npx) + 10 + statesH + 18;
  return { npx, nameW, nameLines, stH, pillMax: pb.max, h, statesH: 10 + 10 + statesH + 18 };
}

export interface ScalePlan {
  mode: ScaleMode;
  pages: ScalePiece[][];
  /** 나눠 실은 위험 — 위험 글(name)·판정 글(pill) 조각 수 */
  split: { id: string; what: 'name' | 'pill'; parts: number }[];
}

/**
 * 3A·3C 장 나누기 — 위험 4건 이하 3A(한 장 4건), 5건부터 3C(한 장 8카드 · 두 단). 본문 높이로도 나눈다.
 * 위험 글이 한 장보다 길면 낱말 경계에서 나눠 이어 싣는다(점은 첫 조각에만). 판정 글은 알약 한 개에 PILL_LINES 줄까지 —
 * 넘으면 낱말 경계에서 나눠 첫 조각 알약 + 이어지는 조각의 알약으로 잇는다. 모든 위험·판정 글은 어느 장엔가 정확히 한 번(이으면 원문)
 */
export function planScale(d: DeckDesign, s: DesignScale, entries: readonly ScaleEntry[], roomPx: number): ScalePlan {
  const mode: ScaleMode = entries.length <= SCALE_3A_MAX ? '3A' : '3C';
  const W = d.head.right - d.head.left;
  const avail = roomPx - (mode === '3A' ? A_CAP_H + 8 : 0);
  const pb = pillBox(d, mode, W);
  const split: ScalePlan['split'] = [];
  const pieces: ScalePiece[] = entries.flatMap((e0): ScalePiece[] => {
    const chunks = e0.pill ? splitText(s, e0.pill.text, pb.max - 32, pb.px, PILL_LINES, PILL_LINES, shortId(e0.id)) : [];
    if (chunks.length > 1) split.push({ id: e0.id, what: 'pill', parts: chunks.length });
    const e: ScaleEntry = { id: e0.id, name: e0.name, states: e0.states, ...(e0.pill ? { pill: { text: chunks[0], tone: e0.pill.tone } } : {}) };
    // 판정 글이 이어지는 조각 — 위험 글 없이 「(이어서)」와 알약
    const pillRest = chunks.slice(1).map((text): ScalePiece => {
      const part: ScaleEntry = { id: e0.id, name: '', states: [], pill: { text, tone: e0.pill!.tone } };
      return { ...part, cont: true, h: entryGeom(d, s, mode, part, W).h };
    });
    const g = entryGeom(d, s, mode, e, W);
    if (g.h <= avail) return [{ ...e, cont: false, h: g.h }, ...pillRest];
    const per = Math.max(1, Math.floor((avail - (mode === '3A' ? 32 : 38 + th(1, d.tokens.type.meta) + 4)) / (LINE_H * g.npx)));
    const first = mode === '3A' ? per : Math.max(1, Math.floor((avail - g.statesH) / (LINE_H * g.npx)));
    const names = splitText(s, e.name, g.nameW, g.npx, per, first, shortId(e.id));
    if (names.length > 1) split.push({ id: e0.id, what: 'name', parts: names.length });
    return [
      ...names.map((name, i) => {
        const part: ScaleEntry = { id: e.id, name, states: i ? [] : e.states, ...(!i && e.pill ? { pill: e.pill } : {}) };
        return { ...part, cont: i > 0, h: entryGeom(d, s, mode, part, W).h };
      }),
      ...pillRest,
    ];
  });
  const cap = mode === '3A' ? SCALE_3A_MAX : SCALE_3C_MAX;
  const pages: ScalePiece[][] = [];
  let cur: ScalePiece[] = [];
  const height = (ps: ScalePiece[]) => {
    if (mode === '3A') return ps.reduce((t, p) => t + p.h, 0);
    let t = 0;
    for (let i = 0; i < ps.length; i += 2) t += Math.max(ps[i].h, ps[i + 1]?.h ?? 0) + (i ? C_ROW_GAP : 0);
    return t;
  };
  for (const p of pieces) {
    const next = [...cur, p];
    if (cur.length && (next.length > cap || height(next) > avail)) {
      pages.push(cur);
      cur = [p];
    } else cur = next;
  }
  if (cur.length) pages.push(cur);
  return { mode, pages, split };
}

function drawDots(c: Ctx, x: number, cy: number, v: number | null | undefined, mode: ScaleMode, tone: DesignColorKey, maxW: number): void {
  if (!hasNum(v)) return;
  const g = DOT[mode];
  const n = isDot(v) ? v : 0;
  for (let i = 0; i < n; i++)
    c.slide.addShape(c.pptx.ShapeType.ellipse, { objectName: 'part:dot', x: c.s.x(x + i * g.step), y: c.s.y(cy - g.size / 2), w: c.s.x(g.size), h: c.s.y(g.size), fill: { color: color(c.d, tone) }, line: { color: color(c.d, tone), width: 0.75 } });
  const vx = x + n * g.step + (n ? 6 : 0);
  put(c, String(v), vx, cy - th(1, g.px) / 2, Math.max(24, maxW - (vx - x)), th(1, g.px), { px: g.px, bold: true, tone, name: 'part:dot-value' });
}

function drawPill(c: Ctx, x: number, cy: number, maxW: number, text: string, tone: DesignColorKey, px: number): void {
  const { s, d } = c;
  const p = pillSize(s, text, maxW, px);
  c.slide.addText(text, {
    objectName: 'part:pill',
    shape: c.pptx.ShapeType.roundRect,
    rectRadius: s.y(Math.min(p.h / 2, 24)),
    x: s.x(x),
    y: s.y(cy - p.h / 2),
    w: s.x(p.w),
    h: s.y(p.h),
    fill: { color: color(d, 'bg') },
    line: { color: color(d, tone), width: Math.max(0.75, s.pt(2)) },
    fontFace: c.fontFace,
    fontSize: s.pt(px),
    bold: true,
    color: color(d, tone),
    align: 'center',
    valign: 'middle',
    margin: 0,
  });
}

/** 3A·3C 한 장 */
export function drawScalePage(c: Ctx, box: HeadBox, mode: ScaleMode, page: readonly ScalePiece[], pillCaption: string): void {
  const { d, s } = c;
  const X = d.head.left;
  const W = d.head.right - d.head.left;
  const top = box.top / s.k;
  const fam = listFamily(d);
  const toneOf = (when: ScaleState['when']): DesignColorKey => (when === '대책 뒤' ? 'accentText' : 'ink');
  if (mode === '3A') {
    const xs: number[] = [];
    let acc = 0;
    for (const r of A_COLS) {
      xs.push(X + acc * W);
      acc += r;
    }
    const ws = A_COLS.map((r) => r * W);
    ['위험요인', '평가 시점', '빈도', '강도', pillCaption].forEach((t, i) =>
      put(c, t, xs[i], top, ws[i] - 12, A_CAP_H - 8, { px: d.tokens.type.meta, bold: true, tone: 'accentText', valign: 'middle', ...(i === 0 ? { name: 'part:risk-scale' } : {}) }),
    );
    hLine(c, X, top + A_CAP_H, W, 'rule', fam === 'editorial' ? 2 : 3);
    let y = top + A_CAP_H + 8;
    for (const e of page) {
      const g = entryGeom(d, s, '3A', e, W);
      if (e.name) put(c, e.name, xs[0], y + 16, g.nameW, th(g.nameLines, g.npx), { px: g.npx, bold: true });
      if (e.cont) put(c, CONT, xs[1], y + 16, ws[1] - 12, th(1, d.tokens.type.table), { px: d.tokens.type.table, tone: 'ink2' });
      // 판정 글이 이어지는 조각 — 판정 칸에 알약만
      if (!e.states.length && e.pill) drawPill(c, xs[4], y + 8 + g.stH[0] / 2, g.pillMax, e.pill.text, e.pill.tone, d.tokens.type.table);
      let sy = y + 8;
      e.states.forEach((st, k) => {
        const h = g.stH[k];
        const cy = sy + h / 2;
        put(c, st.when, xs[1], cy - th(1, d.tokens.type.table) / 2, ws[1] - 12, th(1, d.tokens.type.table), { px: d.tokens.type.table, bold: k > 0, tone: toneOf(st.when) });
        drawDots(c, xs[2], cy, st.f, '3A', toneOf(st.when), ws[2] - 12);
        drawDots(c, xs[3], cy, st.s, '3A', toneOf(st.when), ws[3] - 12);
        if (k === 0 && e.pill) drawPill(c, xs[4], cy, g.pillMax, e.pill.text, e.pill.tone, d.tokens.type.table);
        sy += h;
      });
      y += g.h;
      hLine(c, X, y, W, 'line', 1);
    }
    return;
  }
  // 3C — 두 단 카드: 위 굵은 선 · 위험 글 · 시점마다 빈도·강도 점과 판정 알약
  const cw = (W - C_GAP) / 2;
  let y = top;
  for (let i = 0; i < page.length; i += 2) {
    const pair = page.slice(i, i + 2);
    const rowH = Math.max(...pair.map((e) => entryGeom(d, s, '3C', e, W).h));
    pair.forEach((e, j) => {
      const x = X + j * (cw + C_GAP);
      const g = entryGeom(d, s, '3C', e, W);
      c.slide.addShape(c.pptx.ShapeType.line, { objectName: 'part:risk-cards', x: s.x(x), y: s.y(y), w: s.x(cw), h: 0, line: { color: color(d, 'rule'), width: Math.max(0.5, s.pt(2)) } });
      if (e.name) put(c, e.name, x, y + 10, g.nameW, th(g.nameLines, g.npx), { px: g.npx, bold: true });
      let sy = y + 10 + th(g.nameLines, g.npx) + 10;
      if (e.cont) put(c, CONT, x, sy, 160, th(1, d.tokens.type.meta), { px: d.tokens.type.meta, tone: 'ink2' });
      // 판정 글이 이어지는 조각 — 「(이어서)」 줄 오른쪽에 알약만
      if (!e.states.length && e.pill) {
        const p = pillSize(s, e.pill.text, g.pillMax, d.tokens.type.meta);
        drawPill(c, x + cw - p.w, sy + g.stH[0] / 2, g.pillMax, e.pill.text, e.pill.tone, d.tokens.type.meta);
      }
      e.states.forEach((st, k) => {
        const h = g.stH[k];
        const cy = sy + h / 2;
        const mpx = d.tokens.type.meta;
        put(c, st.when, x, cy - th(1, mpx) / 2, 124, th(1, mpx), { px: mpx, bold: k > 0, tone: toneOf(st.when) });
        put(c, '빈도', x + 128, cy - th(1, mpx) / 2, 56, th(1, mpx), { px: mpx, tone: 'ink2' });
        drawDots(c, x + 188, cy, st.f, '3C', toneOf(st.when), 170);
        put(c, '강도', x + 362, cy - th(1, mpx) / 2, 56, th(1, mpx), { px: mpx, tone: 'ink2' });
        drawDots(c, x + 422, cy, st.s, '3C', toneOf(st.when), 170);
        if (k === 0 && e.pill) {
          const p = pillSize(s, e.pill.text, g.pillMax, mpx);
          drawPill(c, x + cw - p.w, cy, g.pillMax, e.pill.text, e.pill.tone, mpx);
        }
        sy += h;
      });
    });
    y += rowH + C_ROW_GAP;
  }
}

/** 3A·3C 장들 — 그릴 값이 없으면 장을 만들지 않는다. newPage 는 (n/m) 제목을 붙여 장을 연다 */
export function scalePages(a: { kit: Kit; code: string; entries: readonly ScaleEntry[]; pillCaption: string; roomPx: number; newPage: (pi: number, n: number, ids: string[]) => Page; warnings: string[] }): Page[] {
  if (!a.entries.length || !a.entries.some(scaleHasValue)) return [];
  a.warnings.push(...scaleWarnings(a.code, a.kit.d.id, a.entries));
  const plan = planScale(a.kit.d, a.kit.s, a.entries, a.roomPx);
  for (const x of plan.split)
    a.warnings.push(
      x.what === 'pill'
        ? `${a.code}(${a.kit.d.id}): ${shortId(x.id)} ${a.pillCaption} 글이 알약 ${PILL_LINES}줄을 넘어 ${x.parts}조각으로 나눠 이어 실었다(원문 그대로)`
        : `${a.code}(${a.kit.d.id}): ${shortId(x.id)} 위험 글이 척도 장 한 장 높이를 넘어 ${x.parts}조각으로 나눠 이어 실었다(원문 그대로)`,
    );
  return plan.pages.map((pg, pi, all) => {
    const p = a.newPage(pi, all.length, [...new Set(pg.map((e) => e.id))]);
    drawScalePage({ ...a.kit, slide: p.slide }, p.box, plan.mode, pg, a.pillCaption);
    return p;
  });
}

// ─────────────────────────────── 회의일·근로자 의견(큰 날짜·인용) ───────────────────────────────

export interface DateQuote {
  /** 회의일 글(실제 → 예정 순). 없으면 「회의일 미입력」 */
  date?: string;
  /** 실제 회의일이면 「회의일」, 예정만 있으면 「회의 예정일」 */
  dateLabel: string;
  /** 인용으로 싣는 의견 글 — 원문(앞뒤 공백을 걷음)을 큰따옴표로. 원문이 이미 따옴표로 감싸여 있으면 그대로 */
  quote: string;
  /** 의견을 낸 사람(역할) · 관련 위험 글 */
  by: string;
  /** 다음 적용 기간(입력 글, 앞뒤 공백을 걷음) */
  period?: string;
  /** 고른 위험 하나에 걸린 대책 글 — 기한이 이른 것부터(날짜로 읽지 못한 기한·빈 기한은 뒤, 같으면 입력 순) */
  measures: string[];
  /** measures 와 같은 순서의 노트 줄 「대책 (담당 · 기한)」 — 장에 싣지 못한 대책은 노트에 */
  measureNotes: string[];
}

/** 회의일 판정 — 실제 → 예정(앞뒤 공백을 걷음). 기준일은 쓰지 않는다. 머리줄과 회의일 장이 같이 쓴다 */
export function meetingDateOf(s: Pick<PlanSnapshot, 'actualMeetingDate' | 'meetingDate'>): { date?: string; label: string; meta: string } {
  const actual = typeof s.actualMeetingDate === 'string' ? s.actualMeetingDate.trim() : '';
  const planned = typeof s.meetingDate === 'string' ? s.meetingDate.trim() : '';
  if (actual) return { date: actual, label: '회의일', meta: `회의 ${actual}` };
  if (planned) return { date: planned, label: '회의 예정일', meta: `회의 예정일 ${planned}` };
  return { label: '회의일', meta: '회의일 미입력' };
}

/**
 * 회의일 장에 실을 것 — 대책에 걸린 첫 의견(없으면 글이 있는 첫 의견).
 * 위험 하나를 정해 이름·대책을 같은 위험에서: 그 의견의 관련 위험 중 대책이 걸린 첫 위험, 없으면 글이 있는 첫 위험. 의견이 없으면 null
 */
export function dateQuoteOf(s: PlanSnapshot): DateQuote | null {
  const ops = (s.opinions ?? []).filter((o) => typeof o.text === 'string' && o.text.trim());
  const situationOf = new Map(s.hazards.map((h) => [h.id, h.situation]));
  const priorOf = new Map(s.prior.map((p) => [p.id, p.hazard]));
  const withActions = (o: (typeof ops)[number]) => (o.relatedIds ?? []).filter((id) => s.actions.some((a) => targetOf(a) === id));
  const op = ops.find((o) => withActions(o).length) ?? ops[0];
  if (!op) return null;
  const textOf = (id: string) => [situationOf.get(id), priorOf.get(id)].find((t) => typeof t === 'string' && t.trim());
  const pick = withActions(op)[0] ?? (op.relatedIds ?? []).find((id) => textOf(id));
  const linked = pick === undefined ? [] : s.actions.map((a, i) => ({ a, i, v: dueDay(String(a.due ?? '').trim())?.v ?? Infinity })).filter((x) => targetOf(x.a) === pick);
  linked.sort((x, y) => x.v - y.v || x.i - y.i);
  const rel = pick === undefined ? undefined : (textOf(pick) ?? linked.map((x) => x.a.hazard).find((t) => typeof t === 'string' && t.trim()));
  const text = String(op.text).trim();
  const md = meetingDateOf(s);
  const period = typeof s.nextPeriod === 'string' ? s.nextPeriod.trim() : '';
  return {
    date: md.date,
    dateLabel: md.label,
    quote: /^[“"][\s\S]*[”"]$/.test(text) && text.length > 1 ? text : `“${text}”`,
    by: [op.from, rel].map((t) => (typeof t === 'string' ? t.trim() : '')).filter(Boolean).join('  /  '),
    period: period || undefined,
    measures: linked.map((x) => measureText(x.a.measure)),
    measureNotes: linked.map((x) => measureLine(x.a)),
  };
}
interface DqLayout {
  q: DateQuote;
  date: { kind: 'date' | 'raw' | 'none'; big: string; sub: string; bigPx: number; bigH: number; subH: number };
  qpx: number;
  mpx: number;
  quoteH: number;
  byH: number;
  /** 싣는 대책 글(앞 2건까지) · 「외 N건」 */
  shown: string[];
  more: number;
  periodH: number;
  measureH: number[];
  moreH: number;
  bottomH: number;
}
const DQ = { big: 200, eyebrow: 40, gap: 40, block: 56 } as const;
const dqCols = (d: DeckDesign) => {
  const W = d.head.right - d.head.left;
  const LW = Math.round(W * 0.38);
  const x1 = d.head.left + LW + 64;
  return { LW, x1, RW: d.head.right - x1 };
};

/** 회의일 장 배치 — 글 크기를 몇 단계로 줄여 본문 높이에 드는 첫 배치. 대책 글이 들지 않으면 1건 → 건수만. 그래도 들지 않으면 null(장을 만들지 않는다) */
export function fitDateQuote(d: DeckDesign, s: DesignScale, q: DateQuote, roomPx: number): DqLayout | null {
  const { LW, RW } = dqCols(d);
  const t = d.tokens.type;
  const raw = (q.date ?? '').trim();
  const day = raw ? dueDay(raw) : null;
  const date = day
    ? { kind: 'date' as const, big: `${day.m}.${String(day.d).padStart(2, '0')}`, sub: `${day.y}년  /  ${day.dow}요일`, bigPx: DQ.big, bigH: th(1, DQ.big), subH: th(1, t.body) }
    : raw
      ? { kind: 'raw' as const, big: raw, sub: '', bigPx: t.body, bigH: th(linesOf(raw, LW, t.body, s), t.body), subH: 0 }
      : { kind: 'none' as const, big: '회의일 미입력', sub: '', bigPx: t.body, bigH: th(linesOf('회의일 미입력', LW, t.body, s), t.body), subH: 0 };
  const leftTop = DQ.eyebrow + date.bigH + date.subH;
  const quoteText = q.quote;
  const tiers = [
    [42, 30],
    [36, 28],
    [30, 26],
    [26, 24],
    [24, 24],
  ] as const;
  const ms = q.measures;
  // 대책 싣는 방법 — 2건까지(+외 N건) → 1건(+외 N건) → 건수만
  const shows: { shown: string[]; more: number }[] = [
    { shown: ms.slice(0, 2), more: Math.max(0, ms.length - 2) },
    ...(ms.length > 1 ? [{ shown: ms.slice(0, 1), more: ms.length - 1 }] : []),
    ...(ms.length ? [{ shown: [] as string[], more: ms.length }] : []),
  ];
  for (const show of shows)
    for (const [qpx, mpx] of tiers) {
      const quoteH = th(linesOf(quoteText, RW, qpx, s), qpx);
      const byH = th(linesOf(q.by, RW, t.meta, s), t.meta);
      const rightTop = DQ.eyebrow + quoteH + 12 + byH;
      const periodH = q.period ? th(linesOf(q.period, LW, mpx, s), mpx) : 0;
      const measureH = show.shown.length ? show.shown.map((m) => th(linesOf(m, RW, mpx, s), mpx)) : [th(1, mpx)];
      const moreH = show.more ? th(1, t.meta) + 6 : 0;
      const leftBottom = q.period ? 14 + DQ.eyebrow + periodH : 0;
      const rightBottom = 14 + DQ.eyebrow + measureH.reduce((a, b) => a + b + 8, 0) + moreH;
      const bottomH = Math.max(leftBottom, rightBottom);
      if (Math.max(leftTop, rightTop) + DQ.gap + bottomH <= roomPx) return { q, date, qpx, mpx, quoteH, byH, shown: show.shown, more: show.more, periodH, measureH, moreH, bottomH };
    }
  return null;
}

/** 회의일 장 — 왼쪽 회의일 크게 · 세로 선 · 오른쪽 의견 인용 · 아래 다음 적용 기간 · 해당 위험의 대책 */
export function drawDateQuote(c: Ctx, box: HeadBox, L: DqLayout, roomPx: number): void {
  const { d, s } = c;
  const t = d.tokens.type;
  const X = d.head.left;
  const { LW, x1, RW } = dqCols(d);
  const top = box.top / s.k;
  const eyebrow = (text: string, x: number, y: number, w: number) => put(c, text, x, y, w, DQ.eyebrow - 8, { px: t.meta, bold: true, tone: 'accentText' });
  // 왼쪽 — 회의일
  eyebrow(L.q.dateLabel, X, top, LW);
  put(c, L.date.big, X, top + DQ.eyebrow, LW, L.date.bigH, { px: L.date.bigPx, bold: L.date.kind !== 'none', tone: L.date.kind === 'none' ? 'ink2' : 'ink', name: 'part:date-quote' });
  if (L.date.sub) put(c, L.date.sub, X, top + DQ.eyebrow + L.date.bigH, LW, L.date.subH, { px: t.body, tone: 'ink2' });
  const topH = roomPx - L.bottomH - DQ.gap;
  vLine(c, X + LW + 32, top, Math.max(0, topH), 'line', 1);
  // 오른쪽 — 의견 원문
  eyebrow('근로자 의견', x1, top, RW);
  put(c, L.q.quote, x1, top + DQ.eyebrow, RW, L.quoteH, { px: L.qpx, bold: true, name: 'part:quote' });
  put(c, L.q.by, x1, top + DQ.eyebrow + L.quoteH + 12, RW, L.byH, { px: t.meta, tone: 'ink2', name: 'part:quote-by' });
  // 아래 — 다음 적용 기간 · 해당 위험의 대책
  const by = top + roomPx - L.bottomH;
  if (L.q.period) {
    hLine(c, X, by, LW, 'rule', 2);
    eyebrow('다음 적용 기간', X, by + 14, LW);
    put(c, L.q.period, X, by + 14 + DQ.eyebrow, LW, L.periodH, { px: L.mpx, bold: true, name: 'part:period' });
  }
  hLine(c, x1, by, RW, 'rule', 2);
  eyebrow('해당 위험의 대책', x1, by + 14, RW);
  let y = by + 14 + DQ.eyebrow;
  if (!L.shown.length && !L.more) put(c, '연결된 대책 없음', x1, y, RW, L.measureH[0], { px: L.mpx, tone: 'ink2', name: 'part:quote-measure' });
  L.shown.forEach((m, i) => {
    put(c, m, x1, y, RW, L.measureH[i], { px: L.mpx, bold: true, name: 'part:quote-measure' });
    y += L.measureH[i] + 8;
  });
  if (L.more) put(c, L.shown.length ? `외 ${L.more}건` : `연결된 대책 ${L.more}건 — 대책 장에서 확인`, x1, y, RW, th(1, t.meta), { px: t.meta, tone: 'ink2', name: 'part:quote-more' });
}
