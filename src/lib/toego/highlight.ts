// 퇴고 체험 — 엔진 걸림(줄·칸·길이, 칸·길이는 코드포인트)을 원문의 UTF-16 위치로 옮기고, 화면에 칠할 조각으로 나눈다.
// 판정은 하지 않는다(엔진 몫). 검사마다 줄 나누는 법이 엔진에서 다르므로 그대로 따른다:
//   · 문체(check.mjs) = 원문을 \r\n|\r|\n 으로 · 쉼표(norms.mjs) = \r\n?→\n 으로 맞춘 뒤 \n 으로(같은 결과)
//   · 띄어쓰기·문장 부호(norms.mjs) = \r\n?→\n 뒤 파이썬 splitlines(\n \v \f \x1c-\x1e \x85 U+2028 U+2029)
// 화면에는 엔진의 word(문체는 24자에서 잘리고, 문장 부호는 따옴표 안을 채운 글에서 나온다)가 아니라 원문 조각을 칠한다.

export const CHECKS = ['prose', 'spacing', 'punct', 'comma'] as const;
export type CheckKey = (typeof CHECKS)[number];
export type Grade = 'A' | 'B';

export interface EngineHit {
  line: number;
  col: number;
  len: number;
  grade: Grade;
  reason: string;
  word?: string;
  fix?: string;
  rule?: string;
  basis?: string;
}

export interface Mark {
  check: CheckKey;
  start: number;
  end: number;
  grade: Grade;
  line: number;
  col: number;
  reason: string;
  /** 원문 조각 */
  piece: string;
  fix?: string;
  rule?: string;
  basis?: string;
}

export interface Segment {
  start: number;
  text: string;
  /** 이 조각을 덮는 걸림(collectMarks 순번) */
  marks: number[];
}

const BREAK_PROSE = /\r\n|\r|\n/g;
// 파이썬 splitlines 의 줄 나눔(U+2028·U+2029 는 정규식 글자에 그대로 두면 줄 끝으로 읽혀 이스케이프로 쓴다)
const BREAK_SPLITLINES = /\r\n|\r|[\n\v\f\x1c-\x1e\x85\u2028\u2029]/g;

// A pair occupies two UTF-16 units but one code point. BMP-only text needs no table.
export function codePointOffsets(text: string) {
  let units: Uint32Array | undefined;
  let points: Uint32Array | undefined;
  if (/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(text)) {
    units = new Uint32Array(text.length + 1);
    points = new Uint32Array(text.length + 1);
    let unit = 0, point = 0;
    for (const char of text) {
      if (char.length === 2) points[unit + 1] = point;
      unit += char.length;
      points[unit] = ++point;
      units[point] = unit;
    }
  }
  return {
    toUnit: (point: number) => units ? units[point] : point,
    toPoint: (unit: number) => points ? points[unit] : unit,
  };
}

function lineRanges(text: string, breaks: RegExp) {
  const lines: { head: number; stop: number }[] = [];
  let head = 0;
  for (const match of text.matchAll(breaks)) {
    lines.push({ head, stop: match.index });
    head = match.index + match[0].length;
  }
  lines.push({ head, stop: text.length });
  return lines;
}

type HitPosition = Pick<EngineHit, 'line' | 'col' | 'len'>;

function hitLocator(text: string, offsets: ReturnType<typeof codePointOffsets>) {
  let splitLines: ReturnType<typeof lineRanges> | undefined;
  let proseLines: ReturnType<typeof lineRanges> | undefined;
  return (check: CheckKey, hit: HitPosition) => {
    const lines = check === 'spacing' || check === 'punct'
      ? splitLines ??= lineRanges(text, BREAK_SPLITLINES)
      : proseLines ??= lineRanges(text, BREAK_PROSE);
    const line = lines[hit.line - 1];
    if (!line) return { start: text.length, end: text.length };
    const limit = offsets.toPoint(line.stop);
    const start = Math.min(limit, offsets.toPoint(line.head) + Math.max(0, hit.col - 1));
    const end = Math.min(limit, start + Math.max(0, hit.len));
    return { start: offsets.toUnit(start), end: offsets.toUnit(end) };
  };
}

export function hitRange(text: string, check: CheckKey, hit: HitPosition) {
  return hitLocator(text, codePointOffsets(text))(check, hit);
}

type ResultLike = {
  ok?: boolean;
  prose?: { hits?: EngineHit[] };
  norms?: Partial<Record<Exclude<CheckKey, 'prose'>, { hits?: EngineHit[] }>>;
};

/** 응답의 걸림 전부를 원문 위치와 함께(문서 순서 · 같은 자리는 A 먼저) */
export function collectMarks(text: string, r: ResultLike, offsets = codePointOffsets(text)): Mark[] {
  const locate = hitLocator(text, offsets);
  const out: Mark[] = [];
  for (const check of CHECKS) {
    const hits = check === 'prose' ? r.prose?.hits : r.norms?.[check]?.hits;
    for (const h of hits ?? []) {
      const { start, end } = locate(check, h);
      out.push({ check, start, end, grade: h.grade, line: h.line, col: h.col, reason: h.reason, piece: text.slice(start, end), fix: h.fix, rule: h.rule, basis: h.basis });
    }
  }
  return out.sort((a, b) => a.start - b.start || (a.grade === b.grade ? 0 : a.grade === 'A' ? -1 : 1) || CHECKS.indexOf(a.check) - CHECKS.indexOf(b.check));
}

/** 원문을 칠할 조각으로 — 경계마다 끊고, 조각마다 덮는 걸림 순번. 이어 붙이면 원문 그대로 */
export function segments(text: string, marks: Pick<Mark, 'start' | 'end'>[]): Segment[] {
  const cuts = new Set<number>([0, text.length]);
  for (const m of marks) {
    if (m.end <= m.start) continue;
    cuts.add(Math.min(m.start, text.length));
    cuts.add(Math.min(m.end, text.length));
  }
  const pts = [...cuts].sort((a, b) => a - b);
  // 시작 위치 순으로 걸림을 훑으며 열린 것만 들고 간다(걸림 수 × 조각 수가 되지 않게)
  const order = marks.map((m, i) => i).filter((i) => marks[i].end > marks[i].start).sort((a, b) => marks[a].start - marks[b].start);
  const out: Segment[] = [];
  let open: number[] = [];
  let k = 0;
  for (let j = 0; j < pts.length - 1; j++) {
    const a = pts[j];
    const b = pts[j + 1];
    if (a === b) continue;
    while (k < order.length && marks[order[k]].start <= a) open.push(order[k++]);
    open = open.filter((i) => marks[i].end > a);
    out.push({ start: a, text: text.slice(a, b), marks: open.filter((i) => marks[i].start <= a && marks[i].end >= b).sort((x, y) => x - y) });
  }
  return out;
}
