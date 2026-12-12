// 결론 제목 · 대책 뒤 점수 — 보이는 기본 프리셋(editorial·consulting)만 쓴다(head.headTitle 이 masthead·action 머리에서만 받는다).
// 결론 제목 = 장 코드별 고정 틀 + 입력에서 센 수 + 입력 글(날짜). 셀 것이 0 이면 만들지 않는다(평제목) — 「N건 중 M건」은 M 이 0 이어도.
// 수치·평가어를 지어내지 않는다 — 백분율·「낮춘다·막는다」 같은 말 없음, 척도 상한도 추정하지 않는다.
// 다른 덱 모듈은 타입만 가져온다. fs·네트워크 없음.
import type { MeetingDecision, MeetingSnapshot } from '../meeting';
import type { DeckDesign } from './index';

/** Legacy actual-attendance rows can store a headcount at the start of the name. */
export function attendanceCountPrefix(name?: string): number | undefined {
  const match = name?.match(/^\s*(\d+)명/);
  return match ? Number(match[1]) : undefined;
}

/** 결론 제목·대책 뒤 점수를 그리는 프리셋 — masthead·action 머리(editorial·consulting). 숨김 5종·미지정은 그리지 않는다(출력 그대로) */
export function isConclusionDesign(d: DeckDesign | null | undefined): boolean {
  return !!d && (d.head.shape === 'masthead' || d.head.shape === 'action');
}

/** 장 코드 → 결론 제목 */
export type Conclusions = Partial<Record<string, string>>;

/** 결정 글이 있는 결정 — 공백뿐인 결정은 결정으로 세지 않는다(결론 제목·의견 처리 수 같은 기준) */
export const hasDecisionText = (d: Pick<MeetingDecision, 'decision'>): boolean => typeof d.decision === 'string' && d.decision.trim() !== '';

/** 빈 결정 글 경고 — 결정 수에서 뺀 결정 id */
export function blankDecisionWarnings(code: string, designId: string, ds: MeetingDecision[] | undefined): string[] {
  const blank = (ds ?? []).filter((d) => !hasDecisionText(d)).map((d) => d.id);
  return blank.length ? [`${code}(${designId}): ${blank.join('·')}: 결정 글이 비어 있어 결정 수에 넣지 않았다`] : [];
}

const DAY = /^(?:월|화|수|목|금|토|일)$/;
/** 기한 글 → 달력 날짜 수(YYYYMMDD). 지원 형식 = YYYY-MM-DD · YYYY.MM.DD · YYYY/MM/DD(월·일 한 자리 가능, 구분자는 하나로), 앞뒤 공백·요일 괄호 「(화)」 허용. 달력에 없으면 null */
function dueValue(t: string): number | null {
  const m = t.trim().match(/^(\d{4})([-./])(\d{1,2})\2(\d{1,2})(?:\s*\(([^()]*)\))?$/);
  if (!m || (m[5] !== undefined && !DAY.test(m[5]))) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[3]), Number(m[4])];
  if (y < 1 || mo < 1 || mo > 12 || d < 1) return null;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return d > days ? null : y * 10000 + mo * 100 + d;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'] as const;
/**
 * 기한·회의일 글 → 달력 날짜와 요일(dueValue 와 같은 형식). 요일은 그레고리력으로 센다.
 * 괄호 요일이 그 날짜의 요일과 다르면 null — 날짜·요일 중 어느 쪽이 맞는지 단정하지 않는다(글 그대로 싣는 쪽으로)
 */
export function dueDay(t: string): { y: number; m: number; d: number; v: number; dow: string } | null {
  const v = dueValue(t);
  if (v === null) return null;
  const y = Math.floor(v / 10000);
  const m = Math.floor(v / 100) % 100;
  const d = v % 100;
  const at = new Date(0);
  at.setUTCFullYear(y, m - 1, d);
  const dow = WEEK[at.getUTCDay()];
  const paren = t.trim().match(/\(([^()]*)\)$/)?.[1];
  return paren !== undefined && paren !== dow ? null : { y, m, d, v, dow };
}

/**
 * 가장 이른 기한(입력 글 그대로, 앞뒤 공백만 걷음) — 빈 기한은 보지 않는다.
 * 비어 있지 않은 기한 중 하나라도 지원 형식·달력 날짜가 아니면 undefined(어느 것이 이른지 단정하지 않는다). 같은 날이면 입력 순서 앞의 것.
 * weekday = true 면 괄호 요일이 그 날짜와 다른 기한도 읽지 못한 것으로 본다 — 전파본 대책 장(기한별 열과 같은 판정). 확정본 F4 는 종전 판정(바이트 그대로)
 */
export function earliestDue(dues: (string | undefined)[], weekday = false): string | undefined {
  let best: { v: number; t: string } | undefined;
  for (const d of dues) {
    if (typeof d !== 'string' || !d.trim()) continue;
    const v = weekday ? (dueDay(d)?.v ?? null) : dueValue(d);
    if (v === null) return undefined;
    if (!best || v < best.v) best = { v, t: d.trim() };
  }
  return best?.t;
}

/** 전파본(B1~B6). decided·opinionCount 는 덱이 센 의견 처리 결과(빈 결정 글 뺌) */
export function broadcastConclusions(s: MeetingSnapshot, decided: number, opinionCount: number): Conclusions {
  const out: Conclusions = {};
  const actions = s.actions ?? [];
  if (actions.length) out.B1 = `대책 ${actions.length}건을 정했습니다`;
  const kinds = changedKinds(s);
  if (kinds) out.B2 = kinds;
  if (actions.length) {
    // 대책 장 = 기한별 열 — 열과 같은 판정(괄호 요일이 날짜와 다르면 단정하지 않음)
    const due = earliestDue(actions.map((a) => a.due), true);
    out.B3 = due ? `대책 ${actions.length}건 · 가장 이른 기한 ${due}` : `대책 ${actions.length}건`;
  }
  if (opinionCount && decided) out.B4 = `의견 ${opinionCount}건 중 ${decided}건에 결정이 났습니다`;
  const prior = s.prior ?? [];
  const done = prior.filter((p) => p.status === '완료').length;
  if (done) out.B5 = `지난 대책 ${prior.length}건 중 ${done}건 완료`;
  if (s.deferred?.length) out.B6 = `다음으로 미룬 것 ${s.deferred.length}건`;
  return out;
}

/** 회의 덱 — 사전(P) · 확정(F). 확정본 F7(이월)은 덱이 센 수로 따로 넣는다 */
export function meetingConclusions(s: MeetingSnapshot, pre: boolean): Conclusions {
  const out: Conclusions = {};
  if (pre) {
    const q = s.questions.length;
    const done = s.prior.filter((p) => p.status === '완료').length;
    if (q) out.P3 = `이번 회의에서 정할 것 ${q}건`;
    if (done) out.P4 = `전회 조치 ${s.prior.length}건 중 ${done}건 완료`;
    const kinds = changedKinds(s, '신규', '변경');
    if (kinds) out.P6 = kinds;
    if (s.opinions.length) out.P7 = `근로자 의견 ${s.opinions.length}건`;
    if (q) out.P9 = `회의에서 정할 것 ${q}건`;
    if (s.anchors.length) out.P10 = `근거 ${s.anchors.length}건`;
    return out;
  }
  const actual = s.attendees?.actual ?? [];
  if (actual.length) {
    const count = actual.reduce((sum, a) => sum + (a.participantCount ?? attendanceCountPrefix(a.name) ?? 1), 0);
    out.F2 = `실제 참석 ${count}명`;
  }
  const decisions = (s.decisions ?? []).filter(hasDecisionText).length;
  if (decisions) out.F3 = `확정 결정 ${decisions}건`;
  const actions = s.actions ?? [];
  if (actions.length) {
    const due = earliestDue(actions.map((a) => a.due));
    out.F4 = due ? `조치 ${actions.length}건 · 가장 이른 기한 ${due}` : `조치 ${actions.length}건`;
  }
  if (s.deferred?.length) out.F5 = `보류·재평가 ${s.deferred.length}건`;
  if (s.bestPractices?.length) out.F6 = `우수 사례 ${s.bestPractices.length}건`;
  if (s.anchors.length) out.F8 = `근거 ${s.anchors.length}건`;
  return out;
}

/** 새로 생긴·바뀐 위험 수 — 0 인 쪽은 뺀다. 둘 다 0 이면 undefined */
function changedKinds(s: MeetingSnapshot, a = '새로 생긴 위험', b = '바뀐 위험'): string | undefined {
  const nw = s.hazards.filter((h) => h.kind === 'new').length;
  const ch = s.hazards.filter((h) => h.kind === 'changed').length;
  const parts = [nw ? `${a} ${nw}건` : '', ch ? `${b} ${ch}건` : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

// ── 대책 뒤 점수 ──
export interface ResidualInput {
  id: string;
  frequency?: number;
  severity?: number;
  residualFrequency?: number | null;
  residualSeverity?: number | null;
}

const posInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

/**
 * 대책 뒤 점수 표시 — 대책 뒤 빈도·강도가 있고, 대책 전 빈도·강도가 양의 정수(곱도 안전한 정수)이고,
 * 빈도·강도가 축마다 대책 전보다 크지 않을 때만 { r, rr }(r = 대책 전 빈도×강도, rr = 대책 뒤). 곱만 줄고 한 축이 늘면 싣지 않는다.
 * 값이 없으면 null(조용히 뺀다). 값은 있는데 못 싣는 경우는 null 과 이유(경고 글).
 * 척도 상한은 스냅숏에 없어 보지 않는다(scaleName 글을 풀어 상한을 지어내지 않는다).
 */
export function residualOf(h: ResidualInput): { show: { r: number; rr: number } | null; reason?: string } {
  const rf = h.residualFrequency;
  const rs = h.residualSeverity;
  if (typeof rf !== 'number' || typeof rs !== 'number') return { show: null };
  if (h.frequency === undefined || h.frequency === null || h.severity === undefined || h.severity === null) return { show: null, reason: `${h.id}: 대책 전 빈도·강도가 없어 대책 뒤 점수를 싣지 않았다` };
  const f = h.frequency;
  const s = h.severity;
  if (!posInt(f) || !posInt(s) || !posInt(f * s)) return { show: null, reason: `${h.id}: 대책 전 빈도·강도(${f}·${s})가 양의 정수가 아니어서 대책 뒤 점수를 싣지 않았다` };
  if (rf > f || rs > s) return { show: null, reason: `${h.id}: 대책 뒤 빈도·강도(${rf}·${rs})가 대책 전(${f}·${s})보다 큰 축이 있어 싣지 않았다 — 입력을 확인해 주세요` };
  return { show: { r: f * s, rr: rf * rs } };
}

/**
 * 위험도 합계 — 위험요인 전부가 표시 조건을 넘을 때만 total(하나라도 빠지면 null — 일부만 더한 합계를 내지 않는다).
 * given = 대책 뒤 값을 준 위험 수, skipped = 싣지 못한 위험 id(값 없음 포함)
 */
export function residualTotal(hs: ResidualInput[]): { total: { before: number; after: number; count: number } | null; given: number; skipped: string[] } {
  let before = 0;
  let after = 0;
  let given = 0;
  const skipped: string[] = [];
  for (const h of hs) {
    if (typeof h.residualFrequency === 'number' && typeof h.residualSeverity === 'number') given++;
    const v = residualOf(h).show;
    if (!v) {
      skipped.push(h.id);
      continue;
    }
    before += v.r;
    after += v.rr;
  }
  return { total: hs.length && !skipped.length ? { before, after, count: hs.length } : null, given, skipped };
}

/** 합계를 싣지 못한 이유(B1 경고) — 대책 뒤 값을 하나라도 줬는데 합계가 빠질 때만 */
export function residualTotalWarnings(code: string, designId: string, hs: ResidualInput[]): string[] {
  const t = residualTotal(hs);
  if (t.total || !t.given) return [];
  const ids = t.skipped.slice(0, 3).join('·') + (t.skipped.length > 3 ? ` 외 ${t.skipped.length - 3}건` : '');
  return [`${code}(${designId}): 위험도 합계를 싣지 않았다 — 위험요인 ${hs.length}건 중 ${hs.length - t.skipped.length}건만 대책 뒤 점수를 실을 수 있다(${ids})`];
}

/**
 * 위험성 칸 뒤에 붙이는 대책 뒤 점수 — on(그리는 프리셋)이고 표시 조건을 넘을 때만, 아니면 빈 글.
 * afterOnly = 칸에 대책 전 점수(빈도×강도=r)가 이미 있을 때(회의 P6) — 「대책 뒤 rr」만
 */
export function residualSuffix(on: boolean, h: ResidualInput, afterOnly = false): string {
  if (!on) return '';
  const v = residualOf(h).show;
  if (!v) return '';
  return afterOnly ? `  ·  대책 뒤 ${v.rr}` : `  ·  대책 전 ${v.r} → 대책 뒤 ${v.rr}`;
}

/** 표시 못 한 대책 뒤 점수의 이유(경고 글) — 그 장(code)에 실린 위험만 넘긴다 */
export function residualWarnings(code: string, designId: string, hs: ResidualInput[]): string[] {
  return hs.map((h) => residualOf(h).reason).filter((x): x is string => !!x).map((x) => `${code}(${designId}): ${x}`);
}
