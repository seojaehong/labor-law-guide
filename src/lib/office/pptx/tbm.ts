// TBM 카드 덱 — 위험성평가 원장에서 고른 작업별 위험을 작업 전에 근로자에게 전하는 덱(전파 덱 3종 중 1).
// 근거: 고시 제16조①3(매 작업일 공유) · 법 제36조④ 후단(중대재해 우려 요인 작업 전 상시 주지).
// 문장은 입력 원문 그대로 싣는다(지어 쓰지 않음). 실명 칸 없음 — 서명란은 빈칸. fs·네트워크 없음.
import PptxGenJS from 'pptxgenjs';
import { MEETING_THEME } from './meeting-theme';
import { capacityOf, textUnits } from './text-units';
import type { MeetingAnchor, OverflowEstimate } from './meeting';
import { designValueError, getDeckDesign, isDesignId, type DeckDesign, type DesignId } from './design/index';
import { bodyRoomFor, drawHead } from './design/head';
import { isConclusionDesign } from './design/conclusion';
import { koSlide } from './design/lang';
import { LINE_H, wrapLines } from './design/b3-geometry';
import { CONTINUED, nativeTableLayout } from './design/native-table';
import { DeckWorkloadError, MAX_SPLIT_ROWS, drawSign, fitKeepCols, listLayout, shortId, tableRowBudget, takeLines, type ListRow, type ListSpec } from './design/lists';
import { checkCallout, drawCallout, listPages, pickLayout, recordChecks, type Kit, type Page } from './design/deck';
import { tbmFirstPage, tbmLead, tbmQuestionParts, tbmRight, tbmTitle } from './design/tbm-geometry';
import { deckOptErrors, neutralDocProps, residualErrors } from './deck-common';
import { PHOTOS_MAX, readDeckPhotos, type DeckPhoto } from './photo';
import { designSiteBox, designSiteStyle, drawSitePages, siteShots, siteWarnings, type SiteHazard } from './site-photos';

export const TBM_TEMPLATE_VERSION = 'tbm-v0';

export type TbmAcceptability = 'unacceptable' | 'conditional' | 'acceptable';

export interface TbmHazard {
  id: string;
  situation: string;
  cause?: string;
  consequence?: string;
  measures: string[];
  acceptability?: TbmAcceptability;
  kind?: 'new' | 'changed' | 'unchanged';
  /** 중대재해 우려 요인(법 제36조④ 후단) */
  seriousConcern?: boolean;
  frequency?: number;
  severity?: number;
  /** 대책 뒤 빈도(1~5 정수, 선택, null = 없음) — residualSeverity 와 둘 다 주거나 둘 다 비운다. 받아서 검사만 하고 TBM 장에는 그리지 않는다 */
  residualFrequency?: number | null;
  /** 대책 뒤 강도(1~5 정수, 선택, null = 없음) — residualFrequency 와 짝 */
  residualSeverity?: number | null;
  grade?: string;
  anchors?: string[];
}

export interface TbmTask {
  id: string;
  /** 공정·작업 이름 */
  process: string;
  place?: string;
  hazards: TbmHazard[];
  /** 확인 질문 원문(1~2개 권장). 없으면 손으로 적을 빈 줄 */
  questions?: string[];
}

export interface TbmSnapshot {
  site: string;
  workDate: string;
  basisDate: string;
  cycle?: string;
  revision?: string;
  tasks: TbmTask[];
  anchors?: MeetingAnchor[];
  /**
   * 현장 사진(선택) — side 는 'site' 만, itemId = 위험요인 id(tasks[].hazards[].id). 작업 카드에 실린 위험의 사진만
   * 그 작업 장 뒤 「현장 사진」 장에 두 장씩(카드 번호와 같은 번호). 카드에서 빠진 위험·없는 id 의 사진은 경고.
   * 사진은 덱 전체에서 한 번만 — taskId 가 있으면 그 작업, 없으면 그 위험요인을 카드에 처음 실은 작업 뒤에
   */
  photos?: DeckPhoto[];
}

export interface TbmOptions {
  /** 장당 위험 개수 1~3. 기본 3 */
  maxHazards?: number;
  /** 서명란 행 수 1~20. 기본 8 */
  signatureRows?: number;
  /** 글꼴. 기본 「맑은 고딕」 */
  fontFace?: string;
  /** 판형. 기본 A4 가로 — 단 design 을 고르고 판형을 주지 않으면 16:9 */
  layout?: 'A4' | '16:9';
  /** 디자인 프리셋. 미지정이면 지금 출력 그대로 */
  design?: DesignId;
}

export interface TbmSlideInfo {
  no: number;
  code: string;
  taskId: string;
  title: string;
  anchors: string[];
}

export interface TbmPick {
  taskId: string;
  shown: string[];
  omitted: string[];
}

export interface TbmPptxResult {
  ok: boolean;
  bytes?: Uint8Array;
  slides: TbmSlideInfo[];
  picks: TbmPick[];
  overflowEstimates: OverflowEstimate[];
  warnings: string[];
  errors?: string[];
}

const T = MEETING_THEME;
const ACC_LABEL: Record<TbmAcceptability, string> = { unacceptable: '허용 불가', conditional: '조건부', acceptable: '허용' };
const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrs = (v: unknown) => Array.isArray(v) && v.every(isStr);
const optStr = (v: unknown) => v === undefined || isStr(v);
const optNum = (v: unknown) => v === undefined || (typeof v === 'number' && Number.isFinite(v));
/** 허용 여부 값 — 자기 속성만(「constructor」·「toString」 같은 상속 속성 이름은 받지 않는다) */
export const isAcceptability = (v: unknown): v is TbmAcceptability => typeof v === 'string' && Object.hasOwn(ACC_LABEL, v);

/** 위험요인 하나의 모양 검사 — TBM·교안이 같이 쓴다(고르는 순서 pick 에 넘기기 전에). ht = 오류 글 앞에 붙는 위치 */
export function hazardErrors(h: unknown, ht: string): string[] {
  if (!h || typeof h !== 'object') return [`${ht}: 객체여야 한다`];
  const e: string[] = [];
  const hz = h as Record<string, unknown>;
  if (!isStr(hz.id) || !hz.id.trim()) e.push(`${ht}.id: 글자 필수`);
  if (!isStr(hz.situation) || !hz.situation.trim()) e.push(`${ht}.situation: 글자 필수`);
  if (!isStrs(hz.measures)) e.push(`${ht}.measures: 글자 배열 필수`);
  for (const k of ['cause', 'consequence', 'grade']) if (!optStr(hz[k])) e.push(`${ht}.${k}: 글자여야 한다`);
  for (const k of ['frequency', 'severity']) if (!optNum(hz[k])) e.push(`${ht}.${k}: 숫자여야 한다`);
  e.push(...residualErrors(hz, ht));
  if (hz.acceptability !== undefined && !isAcceptability(hz.acceptability)) e.push(`${ht}.acceptability: unacceptable·conditional·acceptable 중 하나`);
  if (hz.kind !== undefined && !['new', 'changed', 'unchanged'].includes(hz.kind as string)) e.push(`${ht}.kind: new·changed·unchanged 중 하나`);
  if (hz.seriousConcern !== undefined && typeof hz.seriousConcern !== 'boolean') e.push(`${ht}.seriousConcern: 참·거짓이어야 한다`);
  if (hz.anchors !== undefined && !isStrs(hz.anchors)) e.push(`${ht}.anchors: 글자 배열이어야 한다`);
  return e;
}

/**
 * 카드에서 빠진 위험요인 중 중대재해 우려 — 경고(id)를 남기고 「외 N건」 줄에 덧붙일 말을 돌려준다(없으면 빈 글).
 * 조용히 빠지면 작업자에게 가장 알려야 할 위험이 TBM 에서 사라진다
 */
function seriousOmitted(taskId: string, omitted: TbmHazard[], warnings: string[]): string {
  const serious = omitted.filter((h) => h.seriousConcern === true);
  if (!serious.length) return '';
  warnings.push(`${taskId}: 중대재해 우려 위험요인 ${serious.length}건(${serious.map((h) => shortId(h.id)).join('·')})이 카드에서 빠졌다 — maxHazards 를 늘리거나 위험성평가표로 함께 알려 주세요`);
  return `(중대재해 우려 ${serious.length}건 포함)`;
}

/** 개수 상한 — MCP 스키마(zod)와 같은 값. 작업자·라이브러리 직접 호출도 그리기 전에 거른다 */
export const TBM_MAX = Object.freeze({ tasks: 100, hazards: 200, questions: 10, anchors: 5000, photos: PHOTOS_MAX });

/** 입력 모양 검사 — 던지지 않고 errors 로 */
/** photoErrors = 사진 목록 읽기(readDeckPhotos)의 오류 — 사진은 make 에서 한 번만 읽는다 */
function validate(s: unknown, opts: TbmOptions, photoErrors: readonly string[]): string[] {
  const e: string[] = deckOptErrors(opts);
  if (!s || typeof s !== 'object') return ['스냅숏이 객체가 아니다', ...e];
  const o = s as Record<string, unknown>;
  for (const k of ['site', 'workDate', 'basisDate']) if (!isStr(o[k]) || !(o[k] as string).trim()) e.push(`${k}: 글자 필수`);
  for (const k of ['cycle', 'revision']) if (!optStr(o[k])) e.push(`${k}: 글자여야 한다`);
  if (o.anchors !== undefined && !(Array.isArray(o.anchors) && o.anchors.every((a) => a && isStr((a as MeetingAnchor).id)))) e.push('anchors: {id} 배열이어야 한다');
  if (Array.isArray(o.anchors) && o.anchors.length > TBM_MAX.anchors) e.push(`anchors: ${TBM_MAX.anchors}개까지`);
  // 현장 사진 — side·caption 과 머리(형식·크기)까지 그리기 전에 읽는다
  e.push(...photoErrors);
  // taskId(선택) — 실을 작업 id. 있는 작업인지는 그릴 때 보고 경고로
  if (Array.isArray(o.photos))
    (o.photos as unknown[]).forEach((p, i) => {
      const t = (p as DeckPhoto | null)?.taskId;
      if (t !== undefined && !(isStr(t) && t.trim())) e.push(`photos[${i}].taskId: 글자여야 한다(사진을 실을 작업 id)`);
    });
  const mh = opts.maxHazards ?? 3;
  if (!Number.isInteger(mh) || mh < 1 || mh > 3) e.push('maxHazards 는 1~3');
  const sr = opts.signatureRows ?? 8;
  if (!Number.isInteger(sr) || sr < 1 || sr > 20) e.push('signatureRows 는 1~20');
  if (!Array.isArray(o.tasks) || !o.tasks.length) {
    e.push('tasks: 작업이 하나 이상 있어야 한다');
    return e;
  }
  if (o.tasks.length > TBM_MAX.tasks) {
    e.push(`tasks: ${TBM_MAX.tasks}개까지(받은 수 ${o.tasks.length})`);
    return e;
  }
  (o.tasks as unknown[]).forEach((t, i) => {
    const at = `tasks[${i}]`;
    if (!t || typeof t !== 'object') return e.push(`${at}: 객체여야 한다`);
    const tk = t as Record<string, unknown>;
    const name = isStr(tk.id) ? tk.id : at;
    if (!isStr(tk.id) || !tk.id.trim()) e.push(`${at}.id: 글자 필수`);
    if (!isStr(tk.process) || !tk.process.trim()) e.push(`${name}.process: 글자 필수`);
    if (!optStr(tk.place)) e.push(`${name}.place: 글자여야 한다`);
    if (tk.questions !== undefined && !isStrs(tk.questions)) e.push(`${name}.questions: 글자 배열이어야 한다`);
    else if (Array.isArray(tk.questions) && tk.questions.length > TBM_MAX.questions) e.push(`${name}.questions: ${TBM_MAX.questions}개까지`);
    if (!Array.isArray(tk.hazards) || !tk.hazards.length) return e.push(`${name}: 위험요인이 없다 — 원장에서 이 작업의 위험요인을 먼저 고른다`);
    if (tk.hazards.length > TBM_MAX.hazards) return e.push(`${name}.hazards: ${TBM_MAX.hazards}개까지(받은 수 ${tk.hazards.length})`);
    (tk.hazards as unknown[]).forEach((h, j) => e.push(...hazardErrors(h, `${name}.hazards[${j}]`)));
  });
  return e;
}

/** 현장 사진 장 요점 줄 */
const TBM_SITE_LEAD = '카드 번호와 같은 위험의 현장 사진';
/** 현장 사진 아래 굵은 줄 — 카드 번호 + 위험(카드와 같은 번호로 맞춰 본다) */
const tbmSiteHazards = (shown: TbmHazard[]): SiteHazard[] => shown.map((h, k) => ({ id: h.id, subject: h.situation, label: `${k + 1}  ${h.situation}` }));
/** 싣지 않은 현장 사진 — 없는 id · 어느 작업 카드에도 안 실린 위험 */
const tbmSiteWarnings = (s: TbmSnapshot, used: ReadonlySet<number>): string[] =>
  siteWarnings(s.photos, used, new Set(s.tasks.flatMap((t) => t.hazards.map((h) => h.id))), '어느 작업 카드에도 실리지 않는다(작업마다 maxHazards 개만 싣는다)');

/**
 * 현장 사진마다 실을 작업(번호) — 사진은 덱 전체에서 한 번만 싣는다. taskId 가 있으면 그 작업, 없으면 그 위험요인을 카드에 처음 실은 작업.
 * skip = taskId 때문에 싣지 못한 사진의 경고, warnings = 같은 위험요인 id 가 여러 작업에 있는데 taskId 가 없는 사진의 알림
 */
function tbmSiteOwners(s: TbmSnapshot, shown: readonly TbmHazard[][]): { owner: Map<number, number>; skip: Map<number, string>; warnings: string[] } {
  const owner = new Map<number, number>();
  const skip = new Map<number, string>();
  const warnings: string[] = [];
  (s.photos ?? []).forEach((p, i) => {
    if (p.side !== 'site') return;
    const at = `photos[${i}](${shortId(p.itemId)})`;
    if (p.taskId !== undefined) {
      const ti = s.tasks.findIndex((t) => t.id === p.taskId);
      const tid = shortId(p.taskId);
      if (ti < 0) skip.set(i, `${at}: taskId ${tid} 의 작업이 없다 — 현장 사진을 싣지 않았다`);
      else if (shown[ti].some((h) => h.id === p.itemId)) owner.set(i, ti);
      else if (s.tasks[ti].hazards.some((h) => h.id === p.itemId)) skip.set(i, `${at}: 작업 ${tid} 카드에 이 위험요인이 실리지 않는다(작업마다 maxHazards 개만 싣는다) — 현장 사진을 싣지 않았다`);
      else skip.set(i, `${at}: 작업 ${tid} 카드에 이 위험요인이 없다 — 현장 사진을 싣지 않았다`);
      return;
    }
    // taskId 없음 — 처음 실은 작업. 어느 카드에도 없으면 일반 경고(tbmSiteWarnings)
    const ti = shown.findIndex((hs) => hs.some((h) => h.id === p.itemId));
    if (ti < 0) return;
    owner.set(i, ti);
    const has = s.tasks.filter((t) => t.hazards.some((h) => h.id === p.itemId)).map((t) => shortId(t.id));
    if (has.length > 1) warnings.push(`${at}: 이 위험요인 id 가 작업 ${has.length}개(${has.join('·')})에 있다 — 첫 작업(${shortId(s.tasks[ti].id)}) 뒤에만 실었다(다른 작업이면 taskId 를 주세요)`);
  });
  return { owner, skip, warnings };
}

/** 한 작업 안에서 겹치는 위험요인 id — 사진·근거가 엉뚱한 위험에 붙을 수 있어 알린다 */
const tbmDupIds = (s: TbmSnapshot): string[] =>
  s.tasks.flatMap((t) => {
    const seen = new Set<string>();
    const dup = new Set<string>();
    for (const h of t.hazards) (seen.has(h.id) ? dup : seen).add(h.id);
    return dup.size ? [`${t.id}: 위험요인 id 가 겹친다(${[...dup].map(shortId).join('·')}) — 현장 사진·근거가 엉뚱한 위험에 붙을 수 있으니 id 를 나눠 주세요`] : [];
  });

/** 고르는 순서(설계 §3): 허용 불가 → 조건부 → 신규·변경 → 중대재해 우려 → 위험도 큰 것 → 입력 순 */
function rank(h: TbmHazard, i: number): number[] {
  const acc = h.acceptability === 'unacceptable' ? 0 : h.acceptability === 'conditional' ? 1 : 2;
  const fresh = h.kind === 'new' || h.kind === 'changed' ? 0 : 1;
  const serious = h.seriousConcern ? 0 : 1;
  const risk = typeof h.frequency === 'number' && typeof h.severity === 'number' ? -(h.frequency * h.severity) : 0;
  return [acc, fresh, serious, risk, i];
}

/** 고르는 순서대로 n 개 + 나머지. 교안(education)도 같은 순서를 쓴다 */
export function pick(hazards: TbmHazard[], n: number): { shown: TbmHazard[]; omitted: TbmHazard[] } {
  const order = hazards
    .map((h, i) => ({ h, k: rank(h, i) }))
    .sort((a, b) => {
      for (let x = 0; x < a.k.length; x++) if (a.k[x] !== b.k[x]) return a.k[x] - b.k[x];
      return 0;
    })
    .map((x) => x.h);
  return { shown: order.slice(0, n), omitted: order.slice(n) };
}

export async function makeTbmPptx(snapshot: TbmSnapshot, opts: TbmOptions = {}): Promise<TbmPptxResult> {
  // 사진은 여기서 한 번 읽는다 — 검사를 지난 사진은 정리한 그림을 붙여 그리기에 넘긴다
  const read = readDeckPhotos(snapshot && typeof snapshot === 'object' ? snapshot.photos : undefined, ['site']);
  const errors = validate(snapshot, opts, read.errors);
  if (opts.design !== undefined && !isDesignId(opts.design)) errors.push(designValueError(opts.design));
  if (errors.length) return { ok: false, slides: [], picks: [], overflowEstimates: [], warnings: [], errors };
  if (read.photos.length) snapshot = { ...snapshot, photos: read.photos };
  if (opts.design) return makeTbmDesign(snapshot, opts, getDeckDesign(opts.design));

  const maxHazards = opts.maxHazards ?? 3;
  const signatureRows = opts.signatureRows ?? 8;
  const fontFace = opts.fontFace ?? T.fonts.fallback;
  const warnings: string[] = tbmDupIds(snapshot);
  const anchorMap = new Map((snapshot.anchors ?? []).map((a) => [a.id, a]));

  const pptx = new PptxGenJS();
  const countRows = tableRowBudget();
  neutralDocProps(pptx, '작업 전 안전점검(TBM)');
  let W = 11.69;
  let H = 8.27;
  if (opts.layout === '16:9') {
    pptx.layout = 'LAYOUT_WIDE';
    W = 13.33;
    H = 7.5;
  } else {
    pptx.defineLayout({ name: 'A4_LANDSCAPE', width: W, height: H });
    pptx.layout = 'A4_LANDSCAPE';
  }
  const X0 = 0.45;
  const contentW = W - X0 * 2;
  const leftW = contentW * 0.62;
  const rx = X0 + leftW + 0.3;
  const rw = contentW - leftW - 0.3;

  const slides: TbmSlideInfo[] = [];
  const picks: TbmPick[] = [];
  const overflow: OverflowEstimate[] = [];
  const check = (no: number, code: string, ref: string, field: string, text: string | undefined, widthIn: number, fontPt: number, maxLines: number) => {
    if (!text) return;
    const capacity = capacityOf(widthIn, fontPt, maxLines);
    if (textUnits(text) > capacity) overflow.push({ slide: no, code, ref, field, chars: text.length, capacity });
  };

  const SITU_PT = T.typeScale.h2 + 3; // 현장에서 읽어 주는 글 — 회의 덱보다 크게
  const BODY_PT = T.typeScale.body + 2;
  const NONE = { type: 'none' as const };
  const INNER = { type: 'solid' as const, pt: T.table.innerLinePt, color: T.colors.line };
  const RULE = { type: 'solid' as const, pt: T.table.ruleLinePt, color: T.colors.primary };

  // 장 머리(키커·제목) · 꼬리(선·사업장·기준일·쪽) + 노트(근거 anchor) — 작업 장과 현장 사진 장이 같이 쓴다
  const openSlide = (title: string) => {
    const slide = pptx.addSlide();
    slide.background = { color: T.colors.bg };
    slide.addText(`작업 전 안전점검(TBM)  ·  ${snapshot.workDate}${snapshot.cycle ? `  ·  ${snapshot.cycle}` : ''}`, {
      x: X0, y: 0.28, w: W - 0.9, h: 0.28, fontFace, fontSize: T.typeScale.kicker, bold: true, color: T.colors.accent, charSpacing: 0.5,
    });
    slide.addText(title, { objectName: 'title', x: X0, y: 0.55, w: W - 0.9, h: 0.6, fontFace, fontSize: T.typeScale.title + 4, bold: true, color: T.colors.primary });
    return slide;
  };
  const closeSlide = (slide: ReturnType<typeof openSlide>, no: number, anchors: string[]) => {
    slide.addShape(pptx.ShapeType.line, { x: X0, y: H - 0.5, w: contentW, h: 0, line: { color: T.colors.line, width: 0.5 } });
    slide.addText(`${snapshot.site}  ·  작업 전 안전점검(TBM)`, { x: X0, y: H - 0.46, w: contentW / 2, h: 0.28, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted });
    slide.addText(
      `데이터 기준 ${snapshot.basisDate}${snapshot.revision ? ` · ${snapshot.revision}` : ''} · ${TBM_TEMPLATE_VERSION}   ${no}`,
      { x: X0 + contentW / 2, y: H - 0.46, w: contentW / 2, h: 0.28, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted, align: 'right' },
    );
    slide.addNotes(
      anchors.length
        ? ['근거 anchor:', ...anchors.map((a) => {
            const m = anchorMap.get(a);
            return `- ${a}${m ? ` — ${[m.source, m.location].filter(Boolean).join(' ')}` : ''}`;
          })].join('\n')
        : '근거 anchor: 없음',
    );
  };
  const siteUsed = new Set<number>();
  const picked = snapshot.tasks.map((t) => pick(t.hazards, maxHazards));
  const sites = tbmSiteOwners(snapshot, picked.map((x) => x.shown));

  snapshot.tasks.forEach((task, ti) => {
    // 장 번호 = 쌓인 장 수 + 1(현장 사진 장이 끼면 작업 번호와 갈린다) · 코드 = 작업 번호
    const no = slides.length + 1;
    const code = `T${ti + 1}`;
    const { shown, omitted } = picked[ti];
    picks.push({ taskId: task.id, shown: shown.map((h) => h.id), omitted: omitted.map((h) => h.id) });
    const anchors = [...new Set(shown.flatMap((h) => h.anchors ?? []))];
    for (const a of anchors) if (!anchorMap.has(a)) warnings.push(`anchors 에 없는 근거 id: ${a}`);
    const title = task.place ? `${task.process}  ·  ${task.place}` : task.process;
    slides.push({ no, code, taskId: task.id, title, anchors });
    if (!task.questions?.length) warnings.push(`${task.id}: 확인 질문이 없어 빈 줄로 둔다(지어 쓰지 않음)`);

    const slide = openSlide(title);
    slide.addText(`오늘 이 작업에서 조심할 것 ${shown.length}가지`, { x: X0, y: 1.15, w: leftW, h: 0.34, fontFace, fontSize: T.typeScale.lead, color: T.colors.muted });

    // 왼쪽 — 위험 블록(색 띠는 뜻에만: 허용 불가 빨강 · 조건부 황토 · 그 밖 파랑)
    const top = 1.6;
    const bottom = H - 0.95;
    const blockH = Math.min(2.1, (bottom - top) / shown.length);
    const extra: { cells: { text: string }[] }[] = [];
    const tw = leftW - 0.45;
    const heightPt = (text: string, pt: number) => wrapLines(text, capacityOf(tw, pt, 1)) * pt * LINE_H * T.lineSpacing;
    const nextTable = '다음 장의 대책 표 참조';
    const plans = shown.map((h, k) => {
      const bar = h.acceptability === 'unacceptable' ? T.colors.negative : h.acceptability === 'conditional' ? T.colors.caution : T.colors.accent;
      const chips = [
        h.acceptability && h.acceptability !== 'acceptable' ? ACC_LABEL[h.acceptability] : '',
        h.kind === 'new' ? '신규' : h.kind === 'changed' ? '변경' : '',
        h.seriousConcern ? '중대재해 우려' : '',
      ].filter(Boolean);
      const cc = [h.cause, h.consequence].filter(Boolean).join(' → ');
      const measures = h.measures.length ? h.measures.join('  /  ') : '-';
      const measureH = heightPt(`대책  ${measures}`, BODY_PT);
      // 상태 글은 상황 글과 같은 문단에 이어 적는다 — 줄 수는 그 문단에서 가장 큰 글자로 잰다
      const fixedH = heightPt(`${k + 1}  ${h.situation}${chips.length ? `   ${chips.join(' · ')}` : ''}`, SITU_PT) + (cc ? heightPt(cc, T.typeScale.body) : 0);
      const move = measureH > heightPt('대책', BODY_PT) && fixedH + measureH > (blockH - 0.28) * 72;
      if (move) {
        for (const text of h.measures) extra.push({ cells: [{ text: String(k + 1) }, { text: h.situation }, { text }] });
      }
      return { h, k, bar, chips, cc, measures, move, need: fixedH + (move ? heightPt(`대책  ${nextTable}`, BODY_PT) : measureH) };
    });
    type Plan = (typeof plans)[number];
    const drawBlock = (target: typeof slide, y: number, bh: number, bar: string, runs: unknown[]) => {
      target.addShape(pptx.ShapeType.rect, { x: X0, y, w: leftW, h: bh - 0.12, fill: { color: T.colors.band }, line: { color: T.colors.band, width: 0 } });
      target.addShape(pptx.ShapeType.rect, { x: X0, y, w: 0.08, h: bh - 0.12, fill: { color: bar }, line: { color: bar, width: 0 } });
      target.addText(runs as never, { x: X0 + 0.25, y: y + 0.08, w: tw, h: bh - 0.28, fontFace, valign: 'top', lineSpacingMultiple: T.lineSpacing });
    };
    const tall = plans.some(p => p.need > (blockH - 0.28) * 72);
    const notice = tall ? '뒤쪽 대책 표 참조' : nextTable;
    const inlineRuns = ({ h, k, bar, chips, cc, measures, move }: Plan) => [
      { text: `${k + 1}  `, options: { bold: true, color: bar, fontSize: SITU_PT } },
      { text: h.situation, options: { bold: true, color: T.colors.primary, fontSize: SITU_PT, breakLine: !chips.length } },
      ...(chips.length ? [{ text: `   ${chips.join(' · ')}`, options: { bold: true, color: bar, fontSize: T.typeScale.kicker, breakLine: true } }] : []),
      ...(cc ? [{ text: cc, options: { color: T.colors.muted, fontSize: T.typeScale.body, breakLine: true } }] : []),
      { text: '대책  ', options: { bold: true, color: T.colors.text, fontSize: BODY_PT } },
      { text: move ? notice : measures, options: { color: T.colors.text, fontSize: BODY_PT } },
    ];
    // 블록 글이 균등 높이에 다 들면 예전 배치 그대로. 넘치면 블록 높이를 글에 맞추고, 한 장에 안 들면 이어지는 장으로 넘긴다
    /** 이어지는 장에 그릴 블록 묶음(넘칠 때만) */
    const morePages: { y: number; bh: number; bar: string; runs: unknown[] }[][] = [];
    if (!tall) {
      for (const p of plans) {
        drawBlock(slide, top + p.k * blockH, blockH, p.bar, inlineRuns(p));
        check(no, code, p.h.id, 'situation', p.h.situation, tw, SITU_PT, 2);
        if (!p.move) check(no, code, p.h.id, 'measures', p.measures, tw, BODY_PT, 2);
      }
    } else {
      const room = bottom - top;
      const roomPt = (room - 0.28) * 72;
      type Frag = { mark: string; lead: string; text: string; pt: number; kind: 'situ' | 'chips' | 'cc' | 'tail' };
      const blocks: { p: Plan; part: number; needPt: number; runs: unknown[]; hasMeasures: boolean }[] = [];
      for (const p of plans) {
        // 한 장 높이에 드는 블록 — 문단 구성은 예전 그대로
        if (p.need <= roomPt) {
          blocks.push({ p, part: 0, needPt: p.need, runs: inlineRuns(p), hasMeasures: !p.move });
          continue;
        }
        // 한 장보다 긴 블록 — 글을 줄이지 않고 문단을 줄 경계에서 나눠 이어지는 블록으로(이으면 원문)
        const queue: Omit<Frag, 'mark'>[] = [
          { lead: `${p.k + 1}  `, text: p.h.situation, pt: SITU_PT, kind: 'situ' },
          ...(p.chips.length ? [{ lead: '', text: p.chips.join(' · '), pt: T.typeScale.kicker, kind: 'chips' as const }] : []),
          ...(p.cc ? [{ lead: '', text: p.cc, pt: T.typeScale.body, kind: 'cc' as const }] : []),
          { lead: '대책  ', text: p.move ? notice : p.measures, pt: BODY_PT, kind: 'tail' },
        ];
        let parts = 0;
        while (queue.length) {
          if (parts >= MAX_SPLIT_ROWS) throw new DeckWorkloadError(`${code}: ${shortId(p.h.id)} 카드 글이 ${MAX_SPLIT_ROWS}블록으로 나눠도 다 들지 않는다 — 일부만 싣지 않고 멈췄다, 입력에서 줄여 주세요`);
          const frags: Frag[] = [];
          let avail = roomPt;
          while (queue.length) {
            const q = queue[0];
            const mark = parts && !frags.length ? `${p.k + 1} ${CONTINUED}  ` : '';
            const per = capacityOf(tw, q.pt, 1);
            const lineH = q.pt * LINE_H * T.lineSpacing;
            const full = mark + q.lead + q.text;
            const lines = wrapLines(full, per);
            const fit = Math.floor(avail / lineH);
            if (lines <= fit) {
              frags.push({ ...q, mark });
              queue.shift();
              avail -= lines * lineH;
              continue;
            }
            // 새 블록에는 통째로 드는 문단은 자르지 않고 다음 블록으로
            if (fit < 1 || (frags.length && lines * lineH <= roomPt)) break;
            // Measure the prefix without consuming it as source text.
            const prefix = mark + q.lead;
            const [head, rest] = takeLines(q.text, per, fit, prefix);
            const used = wrapLines(prefix + head, per);
            if (frags.length && used > fit) break;
            frags.push({ ...q, mark, text: head });
            queue[0] = { ...q, lead: '', text: rest };
            avail -= used * lineH;
            break;
          }
          const colorOf = { situ: T.colors.primary, chips: p.bar, cc: T.colors.muted, tail: T.colors.text };
          const runs = frags.flatMap((f, fi) => {
            const out = [
              ...(f.mark ? [{ text: f.mark, options: { bold: true, color: p.bar, fontSize: f.pt } }] : []),
              ...(f.lead ? [{ text: f.lead, options: { bold: true, color: f.kind === 'situ' ? p.bar : T.colors.text, fontSize: f.pt } }] : []),
              ...(f.text ? [{ text: f.text, options: { bold: f.kind === 'situ' || f.kind === 'chips', color: colorOf[f.kind], fontSize: f.pt } }] : []),
            ] as { text: string; options: Record<string, unknown> }[];
            if (fi < frags.length - 1 && out.length) out[out.length - 1].options.breakLine = true;
            return out;
          });
          blocks.push({ p, part: parts, needPt: roomPt - avail, runs, hasMeasures: !p.move && frags.some(f => f.kind === 'tail' && f.lead) });
          parts++;
        }
        warnings.push(`${code}: ${shortId(p.h.id)} 카드 글이 한 장 높이를 넘어 이어지는 블록 ${parts}개에 나눠 실었다(원문 그대로)`);
      }
      // 장 나누기 — 블록 높이 = 글 높이 + 여백. 한 장에 다 들면 남는 높이를 고르게 나눈다(블록마다 2.1in 까지)
      const pages: (typeof blocks)[] = [[]];
      let used = 0;
      for (const b of blocks) {
        const bh = b.needPt / 72 + 0.28;
        if (pages[pages.length - 1].length && used + bh > room + 1e-6) {
          pages.push([]);
          used = 0;
        }
        pages[pages.length - 1].push(b);
        used += bh;
      }
      const spare = pages.length === 1 ? (room - used) / blocks.length : 0;
      pages.forEach((page, pi) => {
        let y = top;
        const placed = page.map(b => {
          const { h, measures } = b.p;
          if (!b.part) check(no + pi, code, h.id, 'situation', h.situation, tw, SITU_PT, 2);
          if (b.hasMeasures) check(no + pi, code, h.id, 'measures', measures, tw, BODY_PT, 2);
          const need = b.needPt / 72 + 0.28;
          const bh = need + Math.max(0, Math.min(spare, 2.1 - need));
          const at = { y, bh, bar: b.p.bar, runs: b.runs };
          y += bh;
          return at;
        });
        if (pi === 0) for (const b of placed) drawBlock(slide, b.y, b.bh, b.bar, b.runs);
        else morePages.push(placed);
      });
      if (pages.length > 1) warnings.push(`${code}: 위험 블록이 한 장에 다 들지 않아 이어지는 장 ${pages.length - 1}장에 실었다`);
    }
    const seriousNote = seriousOmitted(task.id, omitted, warnings);
    if (omitted.length) {
      slide.addText(`외 ${omitted.length}건${seriousNote} — 위험성평가표에서 확인`, { x: X0, y: bottom - 0.02, w: leftW, h: 0.3, fontFace, fontSize: T.typeScale.body, color: T.colors.muted });
    }

    // 오른쪽 — 확인 질문 + 서명란(빈칸)
    const qs = task.questions?.length ? task.questions.slice(0, 2) : ['', ''];
    if ((task.questions?.length ?? 0) > 2) warnings.push(`${task.id}: 확인 질문은 앞 2개만 싣는다`);
    slide.addText('확인 질문', { x: rx, y: 1.15, w: rw, h: 0.34, fontFace, fontSize: T.typeScale.h2, bold: true, color: T.colors.primary });
    slide.addShape(pptx.ShapeType.rect, { x: rx, y: 1.6, w: rw, h: 1.7, fill: { color: T.colors.band }, line: { color: T.colors.band, width: 0 } });
    slide.addText(
      qs.flatMap((q, i) => [{ text: `${i + 1}. ${q || '______________________'}\n`, options: { color: q ? T.colors.text : T.colors.muted, fontSize: BODY_PT } }]),
      { x: rx + 0.15, y: 1.7, w: rw - 0.3, h: 1.5, fontFace, valign: 'top', lineSpacingMultiple: 1.4 },
    );
    qs.forEach((q, i) => check(no, code, task.id, `questions[${i}]`, q, rw - 0.3, BODY_PT, 2));

    slide.addText('확인 서명', { x: rx, y: 3.5, w: rw, h: 0.34, fontFace, fontSize: T.typeScale.h2, bold: true, color: T.colors.primary });
    const headCell = (t: string) => ({ text: t, options: { bold: true, fill: { color: T.table.headerFill }, color: T.colors.primary, align: 'center' } });
    const rows: { text: string; options?: Record<string, unknown> }[][] = [[headCell('번호'), headCell('소속·역할'), headCell('서명')]];
    for (let r = 1; r <= signatureRows; r++) rows.push([{ text: String(r), options: { align: 'center' } }, { text: '' }, { text: '' }]);
    const styled = rows.map((row, ri) =>
      row.map((cell) => ({
        ...cell,
        options: { color: T.colors.text, margin: [2, 5, 2, 5], ...cell.options, border: [ri <= 1 ? RULE : INNER, NONE, ri === 0 || ri === rows.length - 1 ? RULE : INNER, NONE] },
      })),
    );
    const rowH = Math.min(0.4, (H - 0.95 - 3.95) / (signatureRows + 1));
    slide.addTable(styled as never, { x: rx, y: 3.95, w: rw, colW: [rw * 0.18, rw * 0.42, rw * 0.4], rowH, fontFace, fontSize: T.typeScale.table, valign: 'middle' });

    // 꼬리
    closeSlide(slide, no, anchors);

    // 이어지는 위험 블록 장(블록 글이 한 장을 넘을 때만)
    for (const placed of morePages) {
      const pno = slides.length + 1;
      const t = `${title} ${CONTINUED}`;
      slides.push({ no: pno, code, taskId: task.id, title: t, anchors });
      const ps = openSlide(t);
      for (const b of placed) drawBlock(ps, b.y, b.bh, b.bar, b.runs);
      closeSlide(ps, pno, anchors);
    }

    // Keep questions and signatures on the card; move complete measures together.
    if (extra.length) {
      const header = ['번호', '위험', '대책'].map(headCell);
      const colW = [0.8, contentW * 0.3, contentW * 0.7 - 0.8];
      const margin: [number, number, number, number] = [4, 6, 4, 6];
      const layout = nativeTableLayout(header, colW, BODY_PT, H - 0.6 - top, margin, countRows);
      const split = { carry: 1, context: code, onSplit: (_r: unknown, n: number) => void warnings.push(`${code}: 대책 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) };
      layout.pages(extra, Infinity, split).forEach((page, pi) => {
        const pno = slides.length + 1;
        const t = `${title} — 대책${pi ? ' (계속)' : ''}`;
        slides.push({ no: pno, code, taskId: task.id, title: t, anchors });
        const ps = openSlide(t);
        ps.addTable([header, ...page.map(row => row.cells)] as never, {
          x: X0, y: top, w: contentW, colW, margin, fontFace, fontSize: BODY_PT, valign: 'middle',
        });
        closeSlide(ps, pno, anchors);
      });
    }

    // 현장 사진 — 이 카드에 실린 위험의 사진(side site, 이 작업에 실을 것)을 두 장씩, 번호는 카드 번호
    const shots = siteShots(snapshot.photos, tbmSiteHazards(shown)).filter((x) => sites.owner.get(x.at) === ti);
    for (const x of shots) siteUsed.add(x.at);
    drawSitePages(
      shots,
      (pi, _n, page) => {
        const pno = slides.length + 1;
        const t = `${title} — 현장 사진${pi ? ' (계속)' : ''}`;
        const pa = [...new Set(page.flatMap((x) => shown.find((h) => h.id === x.id)?.anchors ?? []))];
        slides.push({ no: pno, code, taskId: task.id, title: t, anchors: pa });
        const ps = openSlide(t);
        ps.addText(TBM_SITE_LEAD, { x: X0, y: 1.15, w: contentW, h: 0.34, fontFace, fontSize: T.typeScale.lead, color: T.colors.muted });
        closeSlide(ps, pno, pa);
        return { slide: ps, no: pno, box: { x: X0, y: 1.6, w: contentW, h: H - 0.75 - 1.6 } };
      },
      { fontFace, labelPt: T.typeScale.h2, subPt: T.typeScale.body, ink: T.colors.primary, muted: T.colors.muted, gapIn: 0.5 },
      (pno, checks, note) => {
        checks.forEach((k) => check(pno, code, k.ref, k.field, k.text, k.wIn, k.pt, k.lines));
        if (note) warnings.push(`${code} ${pno}장: ${note}`);
      },
    );
  });
  warnings.push(...sites.warnings, ...sites.skip.values(), ...tbmSiteWarnings(snapshot, new Set([...siteUsed, ...sites.skip.keys()])));

  const out = await pptx.write({ outputType: 'arraybuffer' });
  return { ok: true, bytes: new Uint8Array(out as ArrayBuffer), slides, picks, overflowEstimates: overflow, warnings };
}

/** 프리셋 판 TBM 위험 목록 칸 — 그리기와 designsFor 가 같이 쓴다 */
export const TBM_DESIGN_SPEC: Omit<ListSpec, 'area'> = {
  code: 'T',
  cols: [
    { key: 'flags', caption: '구분', ratio: 1.3, status: true, keep: true },
    { key: 'situation', caption: '위험', ratio: 2.6, dot: true },
    { key: 'cause', caption: '원인 → 결과', ratio: 1.9 },
    { key: 'measures', caption: '대책', ratio: 2.6 },
  ],
  stripe: true,
};
// 왼쪽 위험 목록 폭 비율 · 오른쪽 칸 사이 간격 · 작업 장 제목은 담기 판정과 같이 쓴다(design/tbm-geometry)
export { TBM_GAP, TBM_LEFT, tbmTitle } from './design/tbm-geometry';

export function tbmDesignRows(shown: TbmHazard[]): ListRow[] {
  return shown.map((h, k) => {
    const chips = [
      h.acceptability && h.acceptability !== 'acceptable' ? ACC_LABEL[h.acceptability] : '',
      h.kind === 'new' ? '신규' : h.kind === 'changed' ? '변경' : '',
      h.seriousConcern ? '중대재해 우려' : '',
    ].filter(Boolean);
    const tone = h.acceptability === 'unacceptable' ? 'negative' : h.acceptability === 'conditional' ? 'caution' : 'ink2';
    return {
      id: h.id,
      cells: [
        { text: [String(k + 1), ...chips].join(' · '), bold: true, color: tone },
        { text: h.situation, bold: true },
        { text: [h.cause, h.consequence].filter(Boolean).join(' → ') || '-' },
        { text: h.measures.length ? h.measures.join('  /  ') : '-', measures: h.measures },
      ],
    };
  });
}


// ───── 프리셋 판(design) — 작업마다 한 장(글이 길면 이어지는 장) · 왼쪽 위험 목록 · 오른쪽 확인 질문 + 서명란 ─────
// 고르는 순서·싣는 글·확인 질문 2개·노트(근거 anchor)는 기본 출력과 같다. 글 언어 ko-KR.
async function makeTbmDesign(snapshot: TbmSnapshot, opts: TbmOptions, D: DeckDesign): Promise<TbmPptxResult> {
  const maxHazards = opts.maxHazards ?? 3;
  const signatureRows = opts.signatureRows ?? 8;
  const fontFace = opts.fontFace ?? T.fonts.fallback;
  const warnings: string[] = tbmDupIds(snapshot);
  const overflow: OverflowEstimate[] = [];
  const slides: TbmSlideInfo[] = [];
  const picks: TbmPick[] = [];
  const anchorMap = new Map((snapshot.anchors ?? []).map((a) => [a.id, a]));
  const pptx = new PptxGenJS();
  const countRows = tableRowBudget();
  neutralDocProps(pptx, '작업 전 안전점검(TBM)');
  const { S } = pickLayout(pptx, opts.layout, true);
  const kit: Kit = { pptx, d: D, s: S, fontFace };
  const X = D.head.left;
  const { x: rx, w: rw, leftW } = tbmRight(D);
  const meta = `작업 전 안전점검(TBM)  ·  ${snapshot.workDate}${snapshot.cycle ? `  ·  ${snapshot.cycle}` : ''}`;
  const siteUsed = new Set<number>();
  const notesOf = (anchors: string[]) =>
    anchors.length
      ? ['근거 anchor:', ...anchors.map((a) => {
          const m = anchorMap.get(a);
          return `- ${a}${m ? ` — ${[m.source, m.location].filter(Boolean).join(' ')}` : ''}`;
        })].join('\n')
      : '근거 anchor: 없음';

  const picked = snapshot.tasks.map((t) => pick(t.hazards, maxHazards));
  const sites = tbmSiteOwners(snapshot, picked.map((x) => x.shown));
  const cd = isConclusionDesign(D);

  snapshot.tasks.forEach((task, ti) => {
    const code = `T${ti + 1}`;
    const { shown, omitted } = picked[ti];
    picks.push({ taskId: task.id, shown: shown.map((h) => h.id), omitted: omitted.map((h) => h.id) });
    const anchors = [...new Set(shown.flatMap((h) => h.anchors ?? []))];
    for (const a of anchors) if (!anchorMap.has(a)) warnings.push(`anchors 에 없는 근거 id: ${a}`);
    if (!task.questions?.length) warnings.push(`${task.id}: 확인 질문이 없어 빈 줄로 둔다(지어 쓰지 않음)`);
    if ((task.questions?.length ?? 0) > 2) warnings.push(`${task.id}: 확인 질문은 앞 2개만 싣는다`);
    const title = tbmTitle(task);
    const seriousNote = seriousOmitted(task.id, omitted, warnings);
    const lead = tbmLead(shown.length, omitted.length, seriousNote);
    // 결론 제목(보이는 기본 프리셋만) — 실을 위험 수·못 실은 수(입력에서 센 수). 작업 장에만(서명 이어짐·현장 사진 장은 평제목)
    const conclusion = cd && shown.length ? `오늘 확인할 위험 ${shown.length}건${omitted.length ? ` · 외 ${omitted.length}건` : ''}` : undefined;
    // o = 현장 사진 장 — 요점 줄·근거 anchor 를 그 장의 것으로
    const page = (pi: number, n: number, override?: string, o?: { lead: string; anchors: string[] }): Page => {
      const t = override ?? `${title}${n > 1 ? ` (${pi + 1}/${n})` : ''}`;
      const slide = koSlide(pptx.addSlide());
      const no = slides.length + 1;
      const an = o?.anchors ?? anchors;
      slides.push({ no, code, taskId: task.id, title: t, anchors: an });
      const box = drawHead(pptx, slide, D, S, {
        no, meta, title: t, lead: o?.lead ?? lead, fontFace, grow: true, conclusion: override === undefined ? conclusion : undefined,
        footLeft: `${snapshot.site}  ·  작업 전 안전점검(TBM)`,
        footRight: `데이터 기준 ${snapshot.basisDate}${snapshot.revision ? ` · ${snapshot.revision}` : ''} · ${TBM_TEMPLATE_VERSION}   ${no}`,
      });
      (slide as unknown as { addNotes(t: string): void }).addNotes(notesOf(an));
      return { slide, no, box };
    };
    const spec = { ...TBM_DESIGN_SPEC, code, area: { x: X, w: leftW } };
    const rows = tbmDesignRows(shown);
    const roomPx = bodyRoomFor(D, S, { title: `${title} (9/9)`, lead, grow: true });
    // Use the compact layout only if even one intact measure needs more than a page.
    const fitted = fitKeepCols(D, S, spec, rows).spec;
    const dense = shown.some(h => h.measures.some(text => {
      const cells = fitted.cols.map(col => ({ text: col.key === 'measures' ? text : '' }));
      return listLayout(D, S, fitted, [{ id: h.id, cells }]).total > roomPx;
    }));
    const pages = listPages({
      kit, code, countRows, cap: maxHazards, emptyText: '', overflow, warnings,
      roomPx, spec: { ...spec, dense }, rows,
      newPage: (pi, n) => page(pi, n),
    });
    // 오른쪽 — 확인 질문(입력 원문, 없으면 빈 줄) + 확인 서명(빈칸). 첫 장에만
    const p = pages[0];
    const ctx = { ...kit, slide: p.slide };
    const top = p.box.top / S.k;
    const { qs, parts: qParts } = tbmQuestionParts(task.questions);
    const qh = drawCallout(ctx, { x: rx, y: top, w: rw }, qParts);
    const room = (p.box.bottom - p.box.top) / S.k;
    checkCallout(kit, p.no, code, task.id, 'questions', qs.join(' '), rw, qh, room, overflow, warnings);
    // 세로 배치는 담기 판정(designsFor)과 같은 계산(tbm-geometry)
    const g = tbmFirstPage(D, S, room, qh);
    const labelY = top + g.labelY;
    const labelH = g.labelH;
    const signTop = top + g.signTop;
    const signOpts = { headers: ['번호', '소속·역할', '서명'], ratios: [0.9, 2.1, 2.0] };
    // 질문이 길어 머리 행과 한 행도 들 자리가 없으면 첫 장에는 「확인 서명」 머리 글도 표도 그리지 않고 서명란 전체를 이어지는 장으로
    const firstFits = g.signFits;
    if (firstFits) p.slide.addText('확인 서명', { x: S.x(rx), y: S.y(labelY), w: S.x(rw), h: S.y(labelH), fontFace, fontSize: S.pt(D.tokens.type.label), bold: true, color: D.tokens.colors.ink, valign: 'middle', margin: 0 });
    const r = firstFits ? drawSign(ctx, { ...p.box, top: S.y(signTop) }, signatureRows, { ...signOpts, area: { x: rx, w: rw }, tables: 1 }) : { pt: 0, shrunk: false, drawn: 0, rest: signatureRows };
    if (r.shrunk) warnings.push(`${code}(${D.id}) ${p.no}장: 서명란 ${r.drawn}행이 본문 높이에 들도록 글자를 ${r.pt}pt 로 줄였다`);
    // 본문 높이에 다 들지 않으면 남은 행은 이어지는 장(본문 전체 폭, 두 표)에 — 번호는 이어서
    let next = r.drawn + 1;
    let rest = r.rest;
    if (!firstFits) warnings.push(`${code}(${D.id}) ${p.no}장: 확인 질문이 길어 서명란 자리가 없다 — 서명란 ${signatureRows}행은 이어지는 장에 실었다`);
    else if (rest > 0) warnings.push(`${code}(${D.id}) ${p.no}장: 서명란 ${signatureRows}행 중 ${r.drawn}행만 본문 높이에 들어 ${rest}행은 이어지는 장에 실었다`);
    while (rest > 0) {
      const q = page(0, 1, `${title} — 확인 서명${next > 1 ? '(이어서)' : ''}`);
      const rr = drawSign({ ...kit, slide: q.slide }, q.box, rest, { ...signOpts, startNo: next });
      // 이어지는 장은 머리(제목·안내)가 같아 자리가 늘지 않는다 — 한 행도 못 그리면 빈 장을 더 만들지 않고 멈춘다
      if (!rr.drawn) {
        warnings.push(`${code}(${D.id}) ${q.no}장: 서명란 ${rest}행(${next}번부터)을 실을 자리가 없다 — 작업 이름·안내 글을 줄여 주세요`);
        break;
      }
      next += rr.drawn;
      rest = rr.rest;
    }
    // 현장 사진 — 이 카드에 실린 위험의 사진(side site, 이 작업에 실을 것)을 두 장씩, 번호는 카드 번호. 서명란 장 뒤에
    const shots = siteShots(snapshot.photos, tbmSiteHazards(shown)).filter((x) => sites.owner.get(x.at) === ti);
    for (const x of shots) siteUsed.add(x.at);
    drawSitePages(
      shots,
      (pi, n, pg) => {
        const pa = [...new Set(pg.flatMap((x) => shown.find((h) => h.id === x.id)?.anchors ?? []))];
        const ps = page(0, 1, `${title} — 현장 사진${n > 1 ? ` (${pi + 1}/${n})` : ''}`, { lead: TBM_SITE_LEAD, anchors: pa });
        return { slide: ps.slide, no: ps.no, box: designSiteBox(kit, ps.box) };
      },
      designSiteStyle(kit),
      (no, checks, note) => {
        recordChecks(no, code, D.id, checks, overflow, warnings);
        if (note) warnings.push(`${code}(${D.id}) ${no}장: ${note}`);
      },
    );
  });
  warnings.push(...sites.warnings, ...sites.skip.values(), ...tbmSiteWarnings(snapshot, new Set([...siteUsed, ...sites.skip.keys()])));

  const out = await pptx.write({ outputType: 'arraybuffer' });
  return { ok: true, bytes: new Uint8Array(out as ArrayBuffer), slides, picks, overflowEstimates: overflow, warnings };
}
