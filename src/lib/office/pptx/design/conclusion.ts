// 결론 제목 · 대책 뒤 점수 — 보이는 기본 프리셋(editorial·consulting)만 쓴다(head.headTitle 이 masthead·action 머리에서만 받는다).
// 결론 제목 = 장 코드별 고정 틀 + 입력에서 센 수 + 입력 글(날짜). 셀 것이 0 이면 만들지 않는다(평제목).
// 수치·평가어를 지어내지 않는다 — 백분율·「낮춘다·막는다」 같은 말 없음, 척도 상한도 추정하지 않는다.
// 다른 덱 모듈은 타입만 가져온다. fs·네트워크 없음.
import type { MeetingSnapshot } from '../meeting';
import type { DeckDesign } from './index';

/** 결론 제목·대책 뒤 점수를 그리는 프리셋 — masthead·action 머리(editorial·consulting). 숨김 5종·미지정은 그리지 않는다(출력 그대로) */
export function isP2Design(d: DeckDesign | null | undefined): boolean {
  return !!d && (d.head.shape === 'masthead' || d.head.shape === 'action');
}

/** 장 코드 → 결론 제목 */
export type Conclusions = Partial<Record<string, string>>;

/** 날짜(YYYY-MM-DD) 입력 중 가장 이른 것 — 형식이 아닌 글은 보지 않는다. 없으면 undefined */
export function earliestDue(dues: (string | undefined)[]): string | undefined {
  const ok = dues.filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return ok[0];
}

/** 전파본(B1~B6). reflected·opinionCount 는 덱이 센 의견 처리 결과 */
export function broadcastConclusions(s: MeetingSnapshot, reflected: number, opinionCount: number): Conclusions {
  const out: Conclusions = {};
  const actions = s.actions ?? [];
  if (actions.length) out.B1 = `대책 ${actions.length}건을 정했습니다`;
  const kinds = changedKinds(s);
  if (kinds) out.B2 = kinds;
  if (actions.length) {
    const due = earliestDue(actions.map((a) => a.due));
    out.B3 = due ? `대책 ${actions.length}건 · 가장 이른 기한 ${due}` : `대책 ${actions.length}건`;
  }
  if (opinionCount) out.B4 = `의견 ${opinionCount}건 중 ${reflected}건에 결정이 났습니다`;
  const prior = s.prior ?? [];
  if (prior.length) out.B5 = `지난 대책 ${prior.length}건 중 ${prior.filter((p) => p.status === '완료').length}건 완료`;
  if (s.deferred?.length) out.B6 = `다음으로 미룬 것 ${s.deferred.length}건`;
  return out;
}

/** 회의 덱 — 사전(P) · 확정(F). 확정본 F7(이월)은 덱이 센 수로 따로 넣는다 */
export function meetingConclusions(s: MeetingSnapshot, pre: boolean): Conclusions {
  const out: Conclusions = {};
  if (pre) {
    const q = s.questions.length;
    const total = s.prior.length;
    const done = s.prior.filter((p) => p.status === '완료').length;
    if (q) out.P3 = `이번 회의에서 정할 것 ${q}건`;
    if (total) out.P4 = `전회 조치 ${total}건 중 ${done}건 완료`;
    const kinds = changedKinds(s, '신규', '변경');
    if (kinds) out.P6 = kinds;
    if (s.opinions.length) out.P7 = `근로자 의견 ${s.opinions.length}건`;
    if (q) out.P9 = `회의에서 정할 것 ${q}건`;
    if (s.anchors.length) out.P10 = `근거 ${s.anchors.length}건`;
    return out;
  }
  const actual = s.attendees?.actual?.length ?? 0;
  if (actual) out.F2 = `실제 참석 ${actual}명`;
  if (s.decisions?.length) out.F3 = `확정 결정 ${s.decisions.length}건`;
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

// ── 대책 뒤 점수(판정표 19) ──
export interface ResidualInput {
  id: string;
  frequency?: number;
  severity?: number;
  residualFrequency?: number | null;
  residualSeverity?: number | null;
}

/**
 * 대책 뒤 점수 표시 — 대책 뒤 빈도·강도가 있고, 대책 전 빈도·강도도 숫자이고, 대책 뒤 점수(빈도×강도)가 대책 전 이하일 때만 { r, rr }.
 * 값이 없으면 null(조용히 뺀다). 값은 있는데 못 싣는 경우(대책 전 없음 · 대책 뒤가 더 큼)는 null 과 이유(경고 글).
 * 척도 상한은 스냅숏에 없어 보지 않는다(scaleName 글을 풀어 상한을 지어내지 않는다).
 */
export function residualOf(h: ResidualInput): { show: { r: number; rr: number } | null; reason?: string } {
  const rf = h.residualFrequency;
  const rs = h.residualSeverity;
  if (typeof rf !== 'number' || typeof rs !== 'number') return { show: null };
  if (typeof h.frequency !== 'number' || typeof h.severity !== 'number') return { show: null, reason: `${h.id}: 대책 전 빈도·강도가 없어 대책 뒤 점수를 싣지 않았다` };
  const r = h.frequency * h.severity;
  const rr = rf * rs;
  if (rr > r) return { show: null, reason: `${h.id}: 대책 뒤 점수(${rr})가 대책 전(${r})보다 커 싣지 않았다 — 입력을 확인해 주세요` };
  return { show: { r, rr } };
}

/** 위험도 합계 — 위험요인 전부가 표시 조건을 넘을 때만(하나라도 빠지면 null — 일부만 더한 합계를 내지 않는다) */
export function residualTotal(hs: ResidualInput[]): { before: number; after: number; count: number } | null {
  if (!hs.length) return null;
  let before = 0;
  let after = 0;
  for (const h of hs) {
    const v = residualOf(h).show;
    if (!v) return null;
    before += v.r;
    after += v.rr;
  }
  return { before, after, count: hs.length };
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

/** 표시 못 한 대책 뒤 점수의 이유(경고 글) — 덱마다 한 번 */
export function residualWarnings(code: string, designId: string, hs: ResidualInput[]): string[] {
  return hs.map((h) => residualOf(h).reason).filter((x): x is string => !!x).map((x) => `${code}(${designId}): ${x}`);
}
