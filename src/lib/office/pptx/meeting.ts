// 회의 PPTX — 스냅숏(JSON) → 회의 전 검토안 덱(바이트). fs·네트워크 없음.
// 사양 = .ralph/spec-office-v0.md §3·§4. 판형 기본 A4 가로(29.7×21.0cm).
// 넘침 정밀 판정은 엔진 밖(PowerPoint 검수)이다 — 여기서는 칸 글자 수로 추정만 한다.
import PptxGenJS from 'pptxgenjs';
import { meetingLabels, priorLabel, shownId } from './meeting-labels';
import { MEETING_THEME } from './meeting-theme';
import { capacityOf, textUnits } from './text-units';
import { designValueError, getDeckDesign, isDesignId, type DeckDesign, type DesignColorKey, type DesignId } from './design/index';
import { bodyRoomFor, color, drawHead, summaryHeadline, type HeadlinePart } from './design/head';
import { attendanceCountPrefix, blankDecisionWarnings, isConclusionDesign, meetingConclusions, residualOf, residualSuffix, residualWarnings, type Conclusions } from './design/conclusion';
import { scalePages } from './design/special';
import { koSlide } from './design/lang';
import { DeckWorkloadError, MAX_SPLIT_ROWS, drawList, drawListEmpty, fitKeepCols, listLayout, shortId, tableRowBudget, splitRowAtLines, takeLines, type ListRow, type ListSpec } from './design/lists';
import { drawB1, type Kpi } from './design/parts';
import { LINE_H, wrapLines } from './design/b3-geometry';
import { CONTINUED, nativeTableLayout } from './design/native-table';
import { calloutHeight, checkCallout, drawCallout, drawPlannedList, listPages, pagedTitle, pickLayout, placeImage, placeImageIn, planListPages, recordChecks, statusTone, type CalloutPart, type Kit, type Page } from './design/deck';
import { deckOptErrors, neutralDocProps, residualErrors } from './deck-common';
import { photoAlt, photoCaption, photoImage, readDeckPhotos, type DeckPhoto, type ReadyPhoto } from './photo';
import { designSiteBox, designSiteStyle, drawSitePages, siteShots, siteWarnings, type SiteCheck, type SiteHazard, type SiteShot } from './site-photos';

export const MEETING_TEMPLATE_VERSION = 'meeting-v0';
/** 문서 속성 제목 — 덱 종류 고정 글(입력 글을 넣지 않는다) */
const DOC_TITLE = '위험성평가 회의 자료';

export type MeetingStatus = { label: '초안' } | { label: '확정'; version: number };

export interface MeetingAnchor {
  id: string;
  source?: string;
  location?: string;
}

export interface PriorItem {
  id: string;
  displayId?: string | null;
  hazard: string;
  frequency?: number;
  severity?: number;
  grade?: string;
  measure?: string;
  owner?: string;
  due?: string;
  /** 완료 · 미완료 · 기한초과 · 재조치 */
  status: string;
  result?: string;
  verifier?: string;
  scaleId?: string;
  legal?: string;
  effect?: string;
  residual?: string;
  anchors?: string[];
  /** 같은 위험요인에 조치가 여러 건이라 id 에 「#n」 을 붙였을 때 원래 위험요인 ID(회차 대비 변화는 이것으로 맞춘다) */
  hazardId?: string;
}

export interface HazardItem {
  id: string;
  displayId?: string | null;
  situation: string;
  cause: string;
  consequence: string;
  tags?: string[];
  measures?: { technical?: string; education?: string; management?: string; unclassified?: string | null };
  owner?: string | null;
  due?: string | null;
  frequency?: number;
  severity?: number;
  /** 대책 뒤 빈도(1~5 정수, 선택, null = 없음) — residualSeverity 와 둘 다 주거나 둘 다 비운다. editorial·consulting 프리셋의 회의 전 검토안·전파본만 그린다(회의 P6 위험성 칸 「대책 뒤 rr」 · 전파 B2 「대책 전 r → 대책 뒤 rr」 · 전파 B1 위험도 합계). 대책 전 빈도·강도가 양의 정수이고 빈도·강도가 축마다 대책 전보다 크지 않을 때만, 척도 상한은 보지 않는다 */
  residualFrequency?: number | null;
  /** 대책 뒤 강도(1~5 정수, 선택, null = 없음) — residualFrequency 와 짝 */
  residualSeverity?: number | null;
  grade?: string;
  /** new · changed · unchanged */
  kind?: string;
  sourceType?: string;
  anchors?: string[];
}

/**
 * 회의 사진 — side before·after = 전회 조치(itemId → prior[].id)의 조치 전·후(사전 P5, 확정본 F4 뒤·전파본 B5 뒤 「조치 전·후」 장 — 완료된 조치만),
 * site = 위험요인(itemId → hazards[].id)의 현장 사진(신규·변경 위험요인만 — 사전 P6 뒤·확정본 F4 뒤·전파본 B2 뒤 「현장 사진」 장). 못 싣는 사진은 경고.
 * PNG·JPEG 만, 그리기 전 입력 검사에서 머리·구조까지 읽는다(픽셀은 풀지 않는다, 깨진 사진은 errors). 실을 때 메타데이터(EXIF·글 덩어리)를 걷어 내고 EXIF 방향을 반영한다
 */
export type MeetingPhoto = DeckPhoto;

/** 신규·변경 위험요인 — 사전 P6 카드·목록, 전파본 B2, 현장 사진(사전·확정본·전파본)이 같은 목록을 쓴다 */
export const changedHazards = (s: MeetingSnapshot): HazardItem[] => s.hazards.filter((h) => h.kind === 'new' || h.kind === 'changed');

/** 현장 사진 아래 — 굵은 줄 = 위험(상황), 둘째 줄 = id(P6 의 ID 칸과 맞춰 본다) */
/** F7 이월 칸 — 이월 배열에는 원번호를 두고(다음 회차 prior 로 그대로 쓰게), 전 회차에서만 온 항목은 그릴 때 「전회 N」 */
const carryLabel = (s: MeetingSnapshot, x: PriorItem): string => {
  const shown = x.displayId?.trim();
  if (!shown) return shownId(x);
  return s.hazards.some((h) => h.id === (x.hazardId ?? x.id)) ? shown : `전회 ${shown}`;
};
// numbered = 회의 덱(표시 번호 사용). 전파본은 master 와 같게 원래 id(displayId 전파본 적용은 다음 판)
const siteHazard = (numbered: boolean) => (h: HazardItem): SiteHazard => {
  const shown = numbered ? shownId(h) : h.id;
  return { id: h.id, subject: h.situation?.trim() || shown, label: h.situation?.trim() || shown, sub: shown };
};
/** 조치 전·후 쪽 이름 */
const SIDE_LABEL = { before: '조치 전', after: '조치 후' } as const;

/** 회의 사진 배치 — 현장 사진(신규·변경 위험요인 순) · 조치 전·후(완료된 전회 조치 순, 한 조치에 전 → 후) · 못 싣는 사진의 경고 */
export interface MeetingPhotoPlan {
  site: SiteShot[];
  beforeAfter: { item: PriorItem; shots: SiteShot[] }[];
  warnings: string[];
}

/**
 * 회의 사진 배치(사전·확정본·전파본 공용). 현장 사진은 신규·변경 위험요인의 것, 조치 전·후는 완료된 전회 조치의 쪽마다 첫 사진.
 * 싣지 못하는 사진은 모두 photos[i] 경고로 — 넣은 사진이 말없이 빠지지 않게. notShown = 위험요인은 있지만 신규·변경이 아닐 때의 까닭
 */
export function meetingPhotoPlan(s: MeetingSnapshot, notShown: string, numbered = false): MeetingPhotoPlan {
  const site = siteShots(s.photos, changedHazards(s).map(siteHazard(numbered)));
  const warnings = siteWarnings(s.photos, new Set(site.map((x) => x.at)), new Set(s.hazards.map((h) => h.id)), notShown);
  const prior = new Map<string, PriorItem>();
  for (const p of s.prior) if (!prior.has(p.id)) prior.set(p.id, p);
  const first = new Map<string, { before?: number; after?: number }>();
  s.photos.forEach((p, i) => {
    if (p.side !== 'before' && p.side !== 'after') return;
    const at = `photos[${i}](${shortId(p.itemId)})`;
    const it = prior.get(p.itemId);
    const got = first.get(p.itemId) ?? {};
    const prev = got[p.side];
    if (!it) warnings.push(`${at}: 이 id 의 전회 조치가 없다 — 조치 전·후 사진을 싣지 않았다`);
    else if (it.status !== '완료') warnings.push(`${at}: 완료된 전회 조치가 아니다(상태 ${it.status || '-'}) — 조치 전·후 사진을 싣지 않았다`);
    else if (prev !== undefined) warnings.push(`${at}: 같은 조치의 ${SIDE_LABEL[p.side]} 사진이 앞에 있다(photos[${prev}]) — 첫 사진만 실었다`);
    else first.set(p.itemId, { ...got, [p.side]: i });
  });
  const beforeAfter = [...prior.values()]
    .filter((item) => first.has(item.id))
    .map((item) => {
      const got = first.get(item.id)!;
      const subject = item.hazard?.trim() || item.id;
      const shots = (['before', 'after'] as const).flatMap((k) => {
        const at = got[k];
        return at === undefined ? [] : [{ id: item.id, subject, label: SIDE_LABEL[k], at, photo: s.photos[at] }];
      });
      return { item, shots };
    });
  return { site, beforeAfter, warnings };
}

export interface MeetingOpinion {
  id: string;
  from: string;
  text: string;
  relatedIds?: string[];
  anchors?: string[];
}

export interface MeetingQuestion {
  id: string;
  question: string;
  targetIds?: string[] | null;
  options?: string[];
  anchors?: string[];
}

export interface MeetingAttendee {
  role: string;
  name?: string;
  /** 근로자대표 여부. 없으면 role 에 「근로자대표」 가 있는지로 본다 */
  workerRepresentative?: boolean;
}

export interface ActualMeetingAttendee extends MeetingAttendee {
  participantCount?: number;
}

function attendeeDetail(a: ActualMeetingAttendee, actual: boolean): string | undefined {
  if (!actual || a.participantCount === undefined) return a.name;
  const count = `${a.participantCount}명`;
  const name = a.name?.trim();
  if (!name) return count;
  const prefix = attendanceCountPrefix(name);
  if (prefix !== undefined) return prefix === a.participantCount ? a.name : count;
  return `${a.name} · ${count}`;
}

function representativeParticipation(attendees: MeetingSnapshot['attendees']): boolean | null {
  if (attendees?.workerRepresentativeParticipated !== undefined) return attendees.workerRepresentativeParticipated;
  if (!attendees?.actual?.length) return null;
  return attendees.actual.some(a => a.participantCount !== 0 && (a.workerRepresentative ?? a.role.includes('근로자대표')));
}

function participationLabel(value: boolean | null): string {
  return `근로자대표 참여: ${value === null ? '미확인' : value ? '예' : '아니오'}`;
}

function reviewSpec(idCaption: string): ListSpec {
  return { code: 'P9', dense: true, cols: [
    { key: 'id', caption: idCaption, ratio: 1, repeat: true },
    { key: 'situation', caption: '위험요인', ratio: 2.2, repeat: true },
    { key: 'technical', caption: '기술', ratio: 1.1 },
    { key: 'education', caption: '교육', ratio: 1.1 },
    { key: 'management', caption: '관리', ratio: 1.1 },
    { key: 'unclassified', caption: '미분류 대책', ratio: 2 },
    { key: 'owner', caption: '담당', ratio: 1.3, repeat: true },
    { key: 'due', caption: '기한', ratio: 1.4, repeat: true },
  ] };
}

function currentReviewRows(s: MeetingSnapshot, reference: (id: string) => string) {
  if (!s.hazards.some(h => h.measures?.unclassified?.trim() || h.owner?.trim() || h.due?.trim())) return [];
  return s.hazards.map(h => ({
    anchors: [h.anchors],
    row: { id: h.id, cells: [reference(h.id), h.situation, h.measures?.technical, h.measures?.education,
      h.measures?.management, h.measures?.unclassified, h.owner, h.due].map(value => ({ text: value?.trim() ? value : '' })) },
  }));
}

export interface MeetingDecision {
  id: string;
  questionId?: string;
  targetIds?: string[] | null;
  decision: string;
  reason?: string;
  anchors?: string[];
}

export interface MeetingAction {
  id: string;
  /** 대상 위험요인 ID(다음 회차 이월 ID). 없으면 id */
  targetId?: string;
  hazard?: string;
  measure: string;
  owner?: string;
  due?: string;
  verifier?: string;
  anchors?: string[];
}

export interface MeetingDeferred {
  id: string;
  hazard?: string;
  reason: string;
  reevaluateBy?: string;
  anchors?: string[];
}

export interface MeetingBestPractice {
  id: string;
  title: string;
  text: string;
  anchors?: string[];
}

export interface MeetingSnapshot {
  kind?: 'pre' | 'final';
  site: string;
  cycle: string;
  meetingDate?: string;
  basisDate: string;
  period?: string;
  author?: string;
  revision?: string;
  status: MeetingStatus;
  scaleId: string;
  scaleName: string;
  agenda?: string[];
  safetyCase?: string;
  prior: PriorItem[];
  hazards: HazardItem[];
  photos: MeetingPhoto[];
  opinions: MeetingOpinion[];
  questions: MeetingQuestion[];
  attendees?: { planned?: MeetingAttendee[]; actual?: ActualMeetingAttendee[]; workerRepresentativeParticipated?: boolean | null };
  anchors: MeetingAnchor[];
  /** 확정본: 실제 회의일 · 다음 적용기간 */
  actualMeetingDate?: string;
  nextPeriod?: string;
  decisions?: MeetingDecision[];
  actions?: MeetingAction[];
  deferred?: MeetingDeferred[];
  bestPractices?: MeetingBestPractice[];
}

export interface MeetingOptions {
  kind?: 'pre' | 'final';
  /** 글꼴. 기본 「맑은 고딕」 */
  fontFace?: string;
  /** 판형. 기본 A4 가로 — 단 design 을 고르고 판형을 주지 않으면 16:9 */
  layout?: 'A4' | '16:9';
  /** 디자인 프리셋. 미지정이면 지금 출력 그대로 */
  design?: DesignId;
}

export interface MeetingSlideInfo {
  no: number;
  code: string;
  title: string;
  anchors: string[];
}

export interface OverflowEstimate {
  slide: number;
  code: string;
  ref: string;
  field: string;
  chars: number;
  capacity: number;
}

export interface MeetingChange {
  id: string;
  priorRisk: number | null;
  currentRisk: number | null;
  delta: number | '비교 안 함' | '현재 평가 없음' | '산정 불가';
}

export interface MeetingPptxResult {
  ok: boolean;
  bytes?: Uint8Array;
  slides: MeetingSlideInfo[];
  overflowEstimates: OverflowEstimate[];
  changes?: MeetingChange[];
  /** 확정본 F7 — 다음 회차 prior[] 로 그대로 넣을 수 있는 이월 목록 */
  carryOver?: PriorItem[];
  warnings: string[];
  errors?: string[];
}

const P4_ROWS_PER_SLIDE = 6;
// 표 장 쪽 나눔(G4 Act on 10) — 한 장에 넣는 행 수. 긴 글 칸이 있는 표는 적게, 짧은 칸뿐인 표는 많이
const ROWS_PER_SLIDE = { P7: 8, P8: 10, P9: 8, P10: 14, F3: 8, F5: 8, F6: 6, F7: 10, F8: 12 } as const;

/** n 개씩 나눈다. 비면 빈 쪽 하나 */
function paginate<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  if (!out.length) out.push([]);
  return out;
}

// ── 입력 모양 검사(G4 Act on 8) — 원격 스키마가 느슨해도 엔진이 던지지 않고 errors 로 돌린다
type Kind = 'string' | 'string?' | 'number?' | 'boolean?' | 'strings?' | 'object?';
const S = 'string' as const;
const SO = 'string?' as const;
const NO = 'number?' as const;
const AO = 'strings?' as const;
const ITEM_SHAPES: Record<string, Record<string, Kind>> = {
  prior: { id: S, displayId: SO, hazard: S, status: S, frequency: NO, severity: NO, grade: SO, measure: SO, owner: SO, due: SO, result: SO, verifier: SO, scaleId: SO, legal: SO, effect: SO, residual: SO, anchors: AO, hazardId: SO },
  hazards: { id: S, displayId: SO, situation: S, cause: SO, consequence: SO, tags: AO, measures: 'object?', owner: SO, due: SO, frequency: NO, severity: NO, grade: SO, kind: SO, sourceType: SO, anchors: AO },
  photos: { itemId: S, side: S, data: SO, mime: SO, caption: SO },
  opinions: { id: S, from: SO, text: S, relatedIds: AO, anchors: AO },
  questions: { id: S, question: S, targetIds: AO, options: AO, anchors: AO },
  anchors: { id: S, source: SO, location: SO },
  decisions: { id: S, questionId: SO, targetIds: AO, decision: S, reason: SO, anchors: AO },
  actions: { id: S, targetId: SO, hazard: SO, measure: SO, owner: SO, due: SO, verifier: SO, anchors: AO },
  deferred: { id: S, hazard: SO, reason: SO, reevaluateBy: SO, anchors: AO },
  bestPractices: { id: S, title: S, text: S, anchors: AO },
};
const ATTENDEE_SHAPE: Record<string, Kind> = { role: S, name: SO, workerRepresentative: 'boolean?' };
const TOP_SHAPE: Record<string, Kind> = {
  site: S, cycle: S, basisDate: S, scaleId: S, scaleName: S, meetingDate: SO, period: SO, author: SO, revision: SO, agenda: AO, safetyCase: SO, actualMeetingDate: SO, nextPeriod: SO,
};

function kindOk(v: unknown, k: Kind): boolean {
  if (k.endsWith('?') && (v === undefined || v === null)) return true;
  switch (k) {
    case 'string':
    case 'string?':
      return typeof v === 'string';
    case 'number?':
      return typeof v === 'number' && Number.isFinite(v);
    case 'boolean?':
      return typeof v === 'boolean';
    case 'strings?':
      return Array.isArray(v) && v.every((x) => typeof x === 'string');
    case 'object?':
      return typeof v === 'object' && v !== null && !Array.isArray(v);
  }
}

function checkShape(o: unknown, shape: Record<string, Kind>, at: string, errors: string[]): void {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) {
    errors.push(`${at}: 객체여야 한다`);
    return;
  }
  for (const [key, k] of Object.entries(shape)) {
    const v = (o as Record<string, unknown>)[key];
    if (!kindOk(v, k)) errors.push(`${at}.${key}: ${k.replace('?', '')}${k === 'strings?' ? '(글자 배열)' : ''} 이어야 한다`);
  }
}

function checkTypes(s: unknown): string[] {
  const errors: string[] = [];
  if (typeof s !== 'object' || s === null || Array.isArray(s)) return ['snapshot 은 객체여야 한다'];
  const snap = s as Record<string, unknown>;
  checkShape(snap, TOP_SHAPE, 'snapshot', errors);
  const st = snap.status as Record<string, unknown> | undefined;
  if (typeof st !== 'object' || st === null) errors.push('status 는 {label} 객체여야 한다');
  else if (st.label === '확정' && !(typeof st.version === 'number' && Number.isInteger(st.version) && st.version >= 1)) {
    // 검토안이든 확정본이든 「확정」 배지에는 판 번호가 있어야 한다(「확정 vundefined」 방지)
    errors.push('status 가 확정이면 version(1 이상 정수)이 있어야 한다');
  }
  for (const [key, shape] of Object.entries(ITEM_SHAPES)) {
    const list = snap[key];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list)) {
      errors.push(`${key} 는 배열이어야 한다`);
      continue;
    }
    list.forEach((o, i) => checkShape(o, shape, `${key}[${i}]`, errors));
    if (key === 'hazards') list.forEach((o, i) => {
      errors.push(...residualErrors(o, `hazards[${i}]`));
      if (o?.measures != null && kindOk(o.measures, 'object?')) checkShape(o.measures, { technical: SO, education: SO, management: SO, unclassified: SO }, `hazards[${i}].measures`, errors);
    });
  }
  const att = snap.attendees as Record<string, unknown> | undefined | null;
  if (att !== undefined && att !== null) {
    if (typeof att !== 'object' || Array.isArray(att)) errors.push('attendees 는 객체여야 한다');
    else {
      checkShape(att, { workerRepresentativeParticipated: 'boolean?' }, 'attendees', errors);
      for (const k of ['planned', 'actual']) {
        const list = att[k];
        if (list === undefined || list === null) continue;
        if (!Array.isArray(list)) errors.push(`attendees.${k} 는 배열이어야 한다`);
        else list.forEach((o, i) => {
          const at = `attendees.${k}[${i}]`;
          checkShape(o, ATTENDEE_SHAPE, at, errors);
          const count = o?.participantCount;
          if (k === 'actual' && count !== undefined && (!Number.isInteger(count) || count < 0)) errors.push(`${at}.participantCount: 0 이상 정수여야 한다`);
        });
      }
    }
  }
  return errors.slice(0, 50);
}
const T = MEETING_THEME;
// 표 본문 하한 10pt(rules.json profiles.reading.min.table)
const FONT_PT = T.typeScale.table;
const NONE = { type: 'none' as const };
const INNER = { type: 'solid' as const, pt: T.table.innerLinePt, color: T.colors.line };
const RULE = { type: 'solid' as const, pt: T.table.ruleLinePt, color: T.colors.primary };
const HEAD_FILL = { color: T.table.headerFill };

type Slide = ReturnType<PptxGenJS['addSlide']>;
type Cell = { text: string; options?: Record<string, unknown> };

// 글자 폭 추정은 잎 모듈(text-units)에 — 여기서 다시 내보내 기존 가져오기를 그대로 둔다
export { textUnits, capacityOf };

function badgeText(status: MeetingStatus): string {
  return status.label === '확정' ? `확정 v${status.version}` : '초안';
}

/** photoErrors = 사진 목록 읽기(readDeckPhotos)의 오류 — 사진은 한 번만 읽는다 */
function validate(s: MeetingSnapshot, kind: string, photoErrors: readonly string[]): string[] {
  const errors: string[] = [];
  if (kind !== 'pre' && kind !== 'final') errors.push(`kind ${kind} 은 pre·final 중 하나`);
  if (kind === 'final') {
    if (s.status?.label !== '확정' || typeof s.status.version !== 'number') errors.push('확정본은 status {label:확정, version} 이어야 한다');
    const actual = s.attendees?.actual;
    if (s.attendees?.workerRepresentativeParticipated === true && actual?.length && actual.every(a => a.participantCount === 0)) {
      errors.push('attendees.workerRepresentativeParticipated: 실제 참석이 0명인데 대표 참여가 예로 기록되었다');
    }
    for (const a of s.actions ?? []) if (!a.measure?.trim()) errors.push(`actions ${a.id}: measure 가 비었다`);
    for (const d of s.deferred ?? []) if (!d.reason?.trim()) errors.push(`deferred ${d.id}: reason 이 비었다`);
  }
  if (!s.site?.trim()) errors.push('site 가 비었다');
  if (!s.cycle?.trim()) errors.push('cycle 이 비었다');
  if (!s.basisDate?.trim()) errors.push('basisDate 가 비었다');
  if (!s.scaleId?.trim()) errors.push('scaleId 가 비었다');
  if (!s.status || (s.status.label !== '초안' && s.status.label !== '확정')) errors.push('status.label 은 초안·확정 중 하나');
  const dup = (label: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (!id?.trim()) errors.push(`${label} 에 빈 id`);
      else if (seen.has(id)) errors.push(`${label} id 중복: ${id}`);
      seen.add(id);
    }
  };
  dup('prior', (s.prior ?? []).map((p) => p.id));
  dup('hazards', (s.hazards ?? []).map((h) => h.id));
  dup('anchors', (s.anchors ?? []).map((a) => a.id));
  dup('decisions', (s.decisions ?? []).map((d) => d.id));
  dup('actions', (s.actions ?? []).map((a) => a.id));
  dup('deferred', (s.deferred ?? []).map((d) => d.id));
  // 표시 번호는 엑셀 번호 같은 짧은 글 — 번호 칸 폭을 넘는 긴 글은 그리기 전에 막는다(넘침 추정 대신 입력 오류)
  for (const [label, items] of [['prior', s.prior ?? []], ['hazards', s.hazards ?? []]] as const) {
    for (const item of items) {
      const shown = typeof item.displayId === 'string' ? item.displayId.trim() : '';
      if ([...shown].length > MAX_DISPLAY_ID) errors.push(`${label} ${item.id} displayId 는 ${MAX_DISPLAY_ID}자 이하`);
    }
  }
  // 사진 — side·caption 과 머리(형식·크기)까지 그리기 전에 읽는다(깨진 사진은 입력 오류, 그리기 중 예외가 아니다)
  errors.push(...photoErrors);
  return errors;
}

/** 회의 사진이 받는 쪽 */
const MEETING_SIDES = ['before', 'after', 'site'] as const;

/** 표시 번호 최대 글자 수(공백 뺀 뒤) */
const MAX_DISPLAY_ID = 12;

/** 회의 스냅숏 읽기(모양 + 내용 검사) — 검사를 지난 사진은 정리한 그림을 붙여 돌려준다. 같은 스냅숏을 받는 다른 덱(전파본)이 회의 덱과 같은 기준으로 거르고 같은 사진을 싣는다 */
export function readMeetingSnapshot(s: unknown, kind: 'pre' | 'final'): { errors: string[]; photos: ReadyPhoto[] } {
  const typeErrors = checkTypes(s);
  if (typeErrors.length) return { errors: typeErrors, photos: [] };
  const read = readDeckPhotos((s as MeetingSnapshot).photos, MEETING_SIDES);
  return { errors: validate(s as MeetingSnapshot, kind, read.errors), photos: read.photos };
}

/** 회의 스냅숏 검사(모양 + 내용) — readMeetingSnapshot 의 오류 글만 */
export function meetingSnapshotErrors(s: unknown, kind: 'pre' | 'final'): string[] {
  return readMeetingSnapshot(s, kind).errors;
}

function uniq(list: (string[] | undefined)[]): string[] {
  const out: string[] = [];
  for (const l of list) for (const a of l ?? []) if (!out.includes(a)) out.push(a);
  return out;
}

function risk(f?: number, s?: number): number | null {
  return typeof f === 'number' && typeof s === 'number' ? f * s : null;
}

export async function makeMeetingPptx(
  snapshot: MeetingSnapshot,
  opts: MeetingOptions = {},
): Promise<MeetingPptxResult> {
  const kind = opts.kind ?? snapshot?.kind ?? 'pre';
  const typeErrors = checkTypes(snapshot);
  if (typeErrors.length) return { ok: false, slides: [], overflowEstimates: [], warnings: [], errors: typeErrors };
  snapshot = { ...snapshot };
  for (const k of ['prior', 'hazards', 'photos', 'opinions', 'questions', 'anchors'] as const) if (!Array.isArray(snapshot[k])) (snapshot as unknown as Record<string, unknown[]>)[k] = [];
  // 사진은 여기서 한 번 읽는다 — 검사를 지난 사진은 정리한 그림을 붙여 그리기에 넘긴다
  const read = readDeckPhotos(snapshot.photos, MEETING_SIDES);
  const errors = [...validate(snapshot, kind, read.errors), ...deckOptErrors(opts)];
  if (opts.design !== undefined && !isDesignId(opts.design)) errors.push(designValueError(opts.design));
  if (errors.length) return { ok: false, slides: [], overflowEstimates: [], warnings: [], errors };
  if (read.photos.length) snapshot.photos = read.photos;

  const fontFace = opts.fontFace ?? T.fonts.fallback;
  const pre = kind === 'pre';
  const warnings: string[] = [];
  const anchorMap = new Map(snapshot.anchors.map((a) => [a.id, a]));
  const allRefs = uniq([
    ...snapshot.prior.map((p) => p.anchors),
    ...snapshot.hazards.map((h) => h.anchors),
    ...snapshot.opinions.map((o) => o.anchors),
    ...snapshot.questions.map((q) => q.anchors),
    ...(kind === 'final'
      ? [
          ...(snapshot.decisions ?? []).map((d) => d.anchors),
          ...(snapshot.actions ?? []).map((a) => a.anchors),
          ...(snapshot.deferred ?? []).map((d) => d.anchors),
          ...(snapshot.bestPractices ?? []).map((b) => b.anchors),
        ]
      : []),
  ]);
  for (const a of allRefs) if (!anchorMap.has(a)) warnings.push(`anchors 에 없는 근거 id: ${a}`);
  // 사진 — 현장 사진은 신규·변경 위험요인의 것(사전 P6 뒤·확정본 F4 뒤), 조치 전·후는 완료된 전회 조치의 것(사전 P5·확정본 F4 뒤). 못 싣는 사진은 경고
  const plan = meetingPhotoPlan(snapshot, pre ? 'P6 신규·변경 후보가 아니라 덱에 실리지 않는다' : '신규·변경 위험요인이 아니라 덱에 실리지 않는다', true);
  warnings.push(...plan.warnings);
  const siteShown = plan.site;
  if (opts.design) return makeMeetingDesign(snapshot, pre, opts, getDeckDesign(opts.design), warnings, anchorMap, plan);

  const pptx = new PptxGenJS();
  const countRows = tableRowBudget();
  neutralDocProps(pptx, DOC_TITLE);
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
  // 좌우 여백 0.45in — 머리·꼬리·표가 같은 세로 기준선에 선다
  const X0 = 0.45;
  const contentW = W - X0 * 2;

  const slides: MeetingSlideInfo[] = [];
  const overflow: OverflowEstimate[] = [];
  const labels = meetingLabels(snapshot.hazards, snapshot.prior);
  const badge = badgeText(snapshot.status);

  const check = (no: number, code: string, ref: string, field: string, text: string | undefined, widthIn: number, maxLines: number, fontPt = FONT_PT) => {
    if (!text) return;
    const capacity = capacityOf(widthIn, fontPt, maxLines);
    if (textUnits(text) > capacity) overflow.push({ slide: no, code, ref, field, chars: text.length, capacity });
  };

  const confirmed = snapshot.status.label === '확정';
  /** 머리 = 키커(장 번호·회차) + 제목(라벨) + 요점 줄(선택) · 오른쪽 위 상태 배지 · 꼬리 = 가는 선 + 사업장·기준일·쪽 */
  const coverPanelX = W * 0.66;
  const newSlide = (code: string, title: string, anchors: string[], lead?: string, cover?: string): { slide: Slide; no: number } => {
    const slide = pptx.addSlide();
    const no = slides.length + 1;
    slides.push({ no, code, title, anchors });
    slide.background = { color: T.colors.bg };
    const label = title.replace(/^[PF]\d+\s*/, '');
    if (cover) {
      // 표지 — 오른쪽 1/3 남색 패널을 먼저 깔고(배지가 그 위에 온다), 큰 제목이 title 도형
      slide.addShape(pptx.ShapeType.rect, { x: coverPanelX, y: 0, w: W - coverPanelX, h: H, fill: { color: T.colors.primary }, line: { color: T.colors.primary, width: 0 } });
      slide.addText(cover, { objectName: 'title', x: 0.7, y: 2.3, w: coverPanelX - 1.2, h: 0.9, fontFace, fontSize: T.typeScale.cover, bold: true, color: T.colors.primary });
    } else {
      slide.addText(`${code}  ·  ${snapshot.cycle}`, { x: 0.45, y: 0.28, w: W - 2.6, h: 0.28, fontFace, fontSize: T.typeScale.kicker, bold: true, color: T.colors.accent, charSpacing: 0.5 });
      slide.addText(label, { objectName: 'title', x: 0.45, y: 0.55, w: W - 2.6, h: 0.55, fontFace, fontSize: T.typeScale.title, bold: true, color: T.colors.primary });
      if (lead) slide.addText(lead, { objectName: 'lead', x: 0.45, y: 1.08, w: W - 0.9, h: 0.36, fontFace, fontSize: T.typeScale.lead, color: T.colors.muted, valign: 'top' });
    }
    slide.addText(badge, {
      objectName: 'badge', x: W - 1.65, y: 0.32, w: 1.2, h: 0.34, fontFace, fontSize: T.typeScale.kicker, bold: true, align: 'center', valign: 'middle',
      color: confirmed ? T.colors.bg : T.colors.caution,
      fill: { color: confirmed ? T.colors.positive : T.colors.bg },
      line: { color: confirmed ? T.colors.positive : T.colors.caution, width: 1 },
      rectRadius: 0.17, shape: pptx.ShapeType.roundRect,
    });
    // 표지는 꼬리를 흰 영역(패널 왼쪽)에만 둔다 — 선이 남색 패널을 가로지르지 않게
    const footW = (cover ? coverPanelX - 0.45 : W - 0.45) - 0.45;
    slide.addShape(pptx.ShapeType.line, { x: 0.45, y: H - 0.5, w: footW, h: 0, line: { color: T.colors.line, width: 0.5 } });
    slide.addText(`${snapshot.site}  ·  위험성평가 회의`, { x: 0.45, y: H - 0.46, w: footW / 2, h: 0.28, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted });
    slide.addText(
      `데이터 기준 ${snapshot.basisDate} · ${snapshot.revision ?? '-'} · ${MEETING_TEMPLATE_VERSION}   ${no}`,
      { x: 0.45 + footW / 2, y: H - 0.46, w: footW / 2, h: 0.28, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted, align: 'right' },
    );
    const notes = anchors.length
      ? ['근거 anchor:', ...anchors.map((a) => {
          const m = anchorMap.get(a);
          return `- ${a}${m ? ` — ${[m.source, m.location].filter(Boolean).join(' ')}` : ''}`;
        })].join('\n')
      : '근거 anchor: 없음';
    slide.addNotes(notes);
    return { slide, no };
  };

  /** 가는 선 표(rules.json tables.styles.line) — 머리행 옅은 채움 + 아래 굵은 선, 안쪽 가로선만, 세로선 없음, 맨 아래 굵은 선 */
  const tableMargin = [3, 5, 3, 5];
  const lineTable = (rows: Cell[][]): Cell[][] =>
    rows.map((row, ri) =>
      row.map((cell) => {
        const top = ri === 0 ? RULE : ri === 1 ? RULE : INNER;
        const bottom = ri === 0 || ri === rows.length - 1 ? RULE : INNER;
        return { ...cell, options: { color: T.colors.text, margin: tableMargin, ...cell.options, border: [top, NONE, bottom, NONE] } };
      }),
    );
  const table = (slide: Slide, rows: Cell[][], colW: number[], y: number) => {
    slide.addTable(lineTable(rows) as never, { x: 0.45, y, w: colW.reduce((a, b) => a + b, 0), colW, fontFace, fontSize: FONT_PT, valign: 'middle' });
  };
  const head = (labels: string[]): Cell[] => labels.map((t) => ({ text: t, options: { bold: true, fill: HEAD_FILL, color: T.colors.primary, align: 'center' } }));
  const c = (t: string | number | undefined | null): Cell => ({ text: t === undefined || t === null || t === '' ? '-' : String(t) });
  /** 상태 칸 — 색은 뜻에만: 완료 초록 · 미완료·기한초과 빨강 · 재조치 주황 */
  const statusColor = (st?: string) => (st === '완료' ? T.colors.positive : st === '미완료' || st === '기한초과' ? T.colors.negative : st === '재조치' ? T.colors.caution : T.colors.text);
  const sc = (st?: string): Cell => ({ text: st || '-', options: { bold: !!st, color: statusColor(st), align: 'center' } });
  /** 열 폭 비율을 본문 폭에 맞춰 늘린다 */
  const fit = (ratio: number[]) => {
    const sum = ratio.reduce((a, b) => a + b, 0);
    return ratio.map((r) => (r / sum) * contentW);
  };
  /** 빈 장 안내 — 표 대신 옅은 띠 한 줄 */
  const emptyNote = (slide: Slide, text: string, y = 1.75) =>
    slide.addText(text, { x: X0, y, w: contentW, h: 0.7, fontFace, fontSize: T.typeScale.body, color: T.colors.muted, align: 'center', valign: 'middle', fill: { color: T.colors.band } });

  // P1 표지
  if (pre) {
    // 표지 — 왼쪽 제목·메타, 오른쪽 1/3 남색 패널(회차·상태)
    const { slide } = newSlide('P1', 'P1 표지', [], undefined, '회의 전 검토안');
    const panelX = coverPanelX;
    slide.addText([
      { text: '회차\n', options: { fontSize: T.typeScale.kicker, color: 'A6C4EE', bold: true } },
      { text: `${snapshot.cycle}\n\n`, options: { fontSize: T.typeScale.h2 + 4, color: T.colors.bg, bold: true } },
      { text: '상태\n', options: { fontSize: T.typeScale.kicker, color: 'A6C4EE', bold: true } },
      { text: badge, options: { fontSize: T.typeScale.h2 + 4, color: T.colors.bg, bold: true } },
    ], { x: panelX + 0.45, y: H * 0.38, w: W - panelX - 0.9, h: 2.4, fontFace, valign: 'top' });
    slide.addText('위험성평가 회의', { x: 0.7, y: 1.9, w: panelX - 1.2, h: 0.4, fontFace, fontSize: T.typeScale.h2, bold: true, color: T.colors.accent });
    slide.addShape(pptx.ShapeType.line, { x: 0.7, y: 3.45, w: 1.0, h: 0, line: { color: T.colors.accent, width: 2 } });
    const meta: [string, string][] = [
      ['사업장', snapshot.site],
      ['회의 예정일', snapshot.meetingDate ?? '-'],
      ['데이터 기준일', snapshot.basisDate],
      ['적용기간', snapshot.period ?? '-'],
      ['작성자', snapshot.author ?? '-'],
    ];
    slide.addText(
      meta.flatMap(([k, v]) => [
        { text: `${k}   `, options: { color: T.colors.muted, fontSize: T.typeScale.body } },
        { text: `${v}\n`, options: { color: T.colors.text, fontSize: T.typeScale.body + 1, bold: true } },
      ]),
      { x: 0.7, y: 3.7, w: panelX - 1.2, h: 2.4, fontFace, valign: 'top', lineSpacingMultiple: 1.5 },
    );
  }

  // P2 회의 개요
  if (pre) {
    // 목차형 — 왼쪽 큰 번호 의제 목록, 오른쪽 참석 예정 표 + 안전 사례 상자
    const { slide } = newSlide('P2', 'P2 회의 개요', []);
    const agenda = snapshot.agenda?.length
      ? snapshot.agenda
      : ['전회 조치 이행 확인', '신규·변경 위험요인 검토', '근로자 의견 검토', '결정 필요 사항'];
    const leftW = contentW * 0.55;
    const rowH = Math.min(0.8, (H - 2.6) / Math.max(agenda.length, 1));
    slide.addText('의제', { x: X0, y: 1.3, w: leftW, h: 0.35, fontFace, fontSize: T.typeScale.h2, bold: true, color: T.colors.primary });
    agenda.forEach((a, i) => {
      const y = 1.8 + i * rowH;
      slide.addText(String(i + 1).padStart(2, '0'), { x: X0, y, w: 0.8, h: rowH - 0.1, fontFace, fontSize: 26, bold: true, color: T.colors.accent, valign: 'middle' });
      slide.addText(a, { x: X0 + 0.9, y, w: leftW - 1.0, h: rowH - 0.1, fontFace, fontSize: T.typeScale.h2, color: T.colors.text, valign: 'middle' });
      slide.addShape(pptx.ShapeType.line, { x: X0, y: y + rowH - 0.05, w: leftW - 0.2, h: 0, line: { color: T.colors.line, width: 0.5 } });
    });
    const rx = X0 + leftW + 0.3;
    const rw = contentW - leftW - 0.3;
    slide.addText('참석 예정', { x: rx, y: 1.3, w: rw, h: 0.35, fontFace, fontSize: T.typeScale.h2, bold: true, color: T.colors.primary });
    const planned = snapshot.attendees?.planned ?? [];
    const rows: Cell[][] = [head(['역할', '참석 예정자'])];
    for (const a of planned) rows.push([c(a.role), c(a.name)]);
    if (!planned.length) rows.push([c('참석 예정자 미입력'), c('')]);
    slide.addTable(lineTable(rows) as never, { x: rx, y: 1.8, w: rw, colW: [rw * 0.45, rw * 0.55], fontFace, fontSize: FONT_PT, valign: 'middle' });
    const caseY = H - 2.3;
    slide.addShape(pptx.ShapeType.rect, { x: rx, y: caseY, w: rw, h: 1.55, fill: { color: T.colors.band }, line: { color: T.colors.band, width: 0 } });
    slide.addShape(pptx.ShapeType.rect, { x: rx, y: caseY, w: 0.06, h: 1.55, fill: { color: T.colors.accent }, line: { color: T.colors.accent, width: 0 } });
    slide.addText([
      { text: '안전 사례\n', options: { bold: true, color: T.colors.primary, fontSize: T.typeScale.body } },
      { text: snapshot.safetyCase ?? '(선택 — 비워 둠)', options: { color: snapshot.safetyCase ? T.colors.text : T.colors.muted, fontSize: T.typeScale.body } },
    ], { x: rx + 0.2, y: caseY + 0.1, w: rw - 0.3, h: 1.35, fontFace, valign: 'top' });
  }

  // P3 한눈 요약
  if (pre) {
    const count = (st: string) => snapshot.prior.filter((p) => p.status === st).length;
    const candidates = snapshot.hazards.filter((h) => h.kind === 'new' || h.kind === 'changed').length;
    const unchanged = snapshot.hazards.filter((h) => h.kind === 'unchanged').length;
    // KPI 큰 숫자 3개 — 전회 조치(C) · 신규·변경 후보(P) · 결정 필요(A). 강조는 한 곳: 못 끝낸 전회 조치가 있으면 그 카드
    const total = snapshot.prior.length;
    const done = count('완료');
    const open = total - done;
    const questions = snapshot.questions.length;
    const lead = `전회 조치 ${total}건 중 ${done}건 완료 · 신규·변경 후보 ${candidates}건 · 결정 필요 ${questions}건`;
    const { slide } = newSlide('P3', 'P3 한눈 요약', uniq([...snapshot.prior.map((p) => p.anchors), ...snapshot.hazards.map((h) => h.anchors)]), lead);
    const gap = 0.3;
    const cardW = (W - 0.9 - gap * 2) / 3;
    const cardY = 1.75;
    const cardH = 4.0;
    const cards: { kicker: string; big: string; unit: string; note: string; hot: boolean }[] = [
      {
        kicker: '확인 · 전회 조치',
        big: total ? `${done}/${total}` : '0',
        unit: total ? '완료' : '건',
        note: total ? `미완료 ${count('미완료')} · 기한초과 ${count('기한초과')} · 재조치 ${count('재조치')}` : '전회 항목 없음',
        hot: open > 0,
      },
      { kicker: '평가 · 신규·변경 후보', big: String(candidates), unit: '건', note: `변동 없음 ${unchanged}건`, hot: false },
      { kicker: '개선 · 결정 필요', big: String(questions), unit: '건', note: questions ? '이번 회의에서 정할 것' : '정할 것 없음', hot: false },
    ];
    cards.forEach((k, i) => {
      const x = 0.45 + i * (cardW + gap);
      const edge = k.hot ? T.colors.negative : T.colors.line;
      slide.addShape(pptx.ShapeType.rect, { x, y: cardY, w: cardW, h: cardH, fill: { color: k.hot ? 'FBF1EF' : T.colors.bg }, line: { color: edge, width: k.hot ? 1.5 : 0.75 } });
      slide.addShape(pptx.ShapeType.rect, { x, y: cardY, w: cardW, h: 0.08, fill: { color: k.hot ? T.colors.negative : T.colors.primary }, line: { color: k.hot ? T.colors.negative : T.colors.primary, width: 0 } });
      slide.addText(k.kicker, { x: x + 0.3, y: cardY + 0.3, w: cardW - 0.6, h: 0.35, fontFace, fontSize: T.typeScale.body, bold: true, color: T.colors.muted });
      slide.addText([
        { text: k.big, options: { fontSize: T.typeScale.kpi, bold: true, color: k.hot ? T.colors.negative : T.colors.primary } },
        { text: ` ${k.unit}`, options: { fontSize: T.typeScale.h2, bold: true, color: T.colors.muted } },
      ], { x: x + 0.3, y: cardY + 0.8, w: cardW - 0.6, h: 1.8, fontFace, valign: 'middle' });
      slide.addShape(pptx.ShapeType.line, { x: x + 0.3, y: cardY + 2.85, w: cardW - 0.6, h: 0, line: { color: T.colors.line, width: 0.5 } });
      slide.addText(k.note, { x: x + 0.3, y: cardY + 3.0, w: cardW - 0.6, h: 0.7, fontFace, fontSize: T.typeScale.body, color: T.colors.text, valign: 'top' });
    });
    // 결론 바 — 척도와 비교 기준
    slide.addText(
      [
        { text: '척도  ', options: { bold: true, color: 'A6C4EE' } },
        { text: `${snapshot.scaleName}`, options: { bold: true, color: T.colors.bg } },
        { text: '     회차 대비 증감은 같은 척도일 때만 비교합니다', options: { color: T.colors.bg } },
      ],
      { x: 0.45, y: cardY + cardH + 0.35, w: W - 0.9, h: 0.6, fontFace, fontSize: T.typeScale.body, fill: { color: T.colors.primary }, valign: 'middle', inset: 0.25 },
    );
  }

  // P4 전회 이행 현황(6행씩)
  if (pre) {
    const colW = fit([snapshot.prior.some(p => p.displayId?.trim()) ? 1.0 : 0.6, 2.0, 0.45, 0.45, 0.8, 1.6, 1.0, 0.95, 0.7, 1.5, 1.0]);
    // 6행씩 — 행 높이를 재어 장에 안 들면 더 일찍 넘기고, 한 행이 장보다 크면 줄 경계에서 나눈다(짧은 글은 예전 행 수 그대로)
    const header = head([labels.heading, '위험요인', '빈도', '강도', '등급', '전회 대책', '1차 조치자', '기한', '상태', '조치결과', '2차 확인자']);
    const layout = nativeTableLayout(header, colW, FONT_PT, H - 0.6 - 1.15, tableMargin, countRows);
    const pages = layout.pages(
      snapshot.prior.map(p => ({ p, cells: [c(priorLabel(p)), c(p.hazard), c(p.frequency), c(p.severity), c(p.grade), c(p.measure), c(p.owner), c(p.due), sc(p.status), c(p.result), c(p.verifier)] })),
      P4_ROWS_PER_SLIDE,
      { carry: 0, context: 'P4', idOf: r => r.p.id, onSplit: (r, n) => void warnings.push(`P4: ${shortId(r.p.id)} 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) },
    );
    pages.forEach((items, pi) => {
      const title = pi === 0 ? 'P4 전회 이행 현황' : 'P4 전회 이행 현황 (계속)';
      const { slide, no } = newSlide('P4', title, uniq(items.map(({ p }) => p.anchors)));
      const rows: Cell[][] = [header, ...items.map(item => item.cells)];
      for (const { p, part } of items) {
        if (part) continue;
        check(no, 'P4', p.id, 'hazard', p.hazard, colW[1], 4);
        check(no, 'P4', p.id, 'measure', p.measure, colW[5], 4);
        check(no, 'P4', p.id, 'result', p.result, colW[9], 4);
      }
      if (!items.length) rows.push([c('전회 항목 없음'), ...Array.from({ length: 10 }, () => c(''))]);
      table(slide, rows, colW, 1.15);
    });
  }

  // P5 조치 전·후(완료 항목당 1장)
  if (pre) {
    const done = snapshot.prior.filter((p) => p.status === '완료');
    if (!done.length) emptyNote(newSlide('P5', 'P5 조치 전·후 — 해당 항목 없음', []).slide, '전회 조치 중 완료된 항목이 없어 전·후 비교 장이 없습니다');
    for (const p of done) {
      // As-Is/To-Be — 왼쪽 회색 머리 「조치 전」, 오른쪽 남색 머리 「조치 후」, 가운데 화살표
      const { slide, no } = newSlide('P5', `P5 조치 전·후 — ${priorLabel(p)}`, uniq([p.anchors]), `${priorLabel(p)}  ${p.hazard}`);
      check(no, 'P5', p.id, 'hazard', p.displayId?.trim() ? `${priorLabel(p)}  ${p.hazard}` : p.hazard, contentW, 1, T.typeScale.lead);
      const gapX = 0.5;
      const boxW = (contentW - gapX) / 2;
      const photoY = 2.05;
      const photoH = H - 4.6;
      (['before', 'after'] as const).forEach((side, i) => {
        const x = X0 + i * (boxW + gapX);
        const headFill = side === 'before' ? T.colors.line : T.colors.primary;
        const photo = snapshot.photos.find((ph) => ph.itemId === p.id && ph.side === side);
        const label = side === 'before' ? '조치 전' : '조치 후';
        // caption 은 머리 줄에(없으면 머리 줄 그대로)
        const cap = photo ? photoCaption(photo) : '';
        const headText = cap ? `${label} · ${cap}` : label;
        if (cap) check(no, 'P5', p.id, `${side}.caption`, headText, boxW, 1, T.typeScale.body);
        slide.addText(headText, { x, y: 1.6, w: boxW, h: 0.4, fontFace, fontSize: T.typeScale.body, bold: true, align: 'center', valign: 'middle', color: side === 'before' ? T.colors.primary : T.colors.bg, fill: { color: headFill } });
        if (photo) {
          placeImageIn(slide, photoImage(photo), { x, y: photoY, w: boxW, h: photoH }, photoAlt(label, p.hazard?.trim() || p.id, photo), side);
        } else {
          slide.addText('사진 없음', { x, y: photoY, w: boxW, h: photoH, fontFace, fontSize: T.typeScale.h2, align: 'center', valign: 'middle', color: T.colors.muted, fill: { color: T.colors.band }, line: { color: T.colors.line, width: 0.5, dashType: 'dash' } });
        }
      });
      slide.addText('▶', { x: X0 + boxW, y: photoY + photoH / 2 - 0.25, w: gapX, h: 0.5, fontFace, fontSize: 18, color: T.colors.accent, align: 'center', valign: 'middle' });
      const legalY = photoY + photoH + 0.15;
      slide.addText([
        { text: '법조  ', options: { bold: true, color: T.colors.caution } },
        { text: p.legal ?? '-', options: { color: T.colors.text } },
      ], { x: X0, y: legalY, w: contentW, h: 0.32, fontFace, fontSize: T.typeScale.body, valign: 'middle' });
      const rows: Cell[][] = [
        head(['조치 결과', '효과', '잔여 위험', '확인']),
        [c(p.result), c(p.effect), c(p.residual), c(p.verifier)],
      ];
      const colW = fit([2, 1, 1, 1]);
      table(slide, rows, colW, legalY + 0.42);
      check(no, 'P5', p.id, 'result', p.result, colW[0], 3);
    }
  }

  // P6 신규·변경 후보(카드 2×2)
  if (pre) {
    const gapC = 0.3;
    const cw = (contentW - gapC) / 2;
    const top = 1.2;
    const room = H - 0.75 - top;
    const titlePt = T.typeScale.h2 - 1;
    const perLine = capacityOf(cw - 0.45, titlePt, 1);
    const perBody = capacityOf(cw - 0.45, FONT_PT, 1);
    const titleLinePt = titlePt * LINE_H;
    const bodyLinePt = FONT_PT * LINE_H * 1.15;
    /** 라벨·값 한 문단 — k 가 빈 글이면 앞 카드에서 이어지는 값 */
    type Para = { k: string; v: string };
    /** part = 한 위험을 여러 카드에 나눠 실을 때의 조각 번호(0부터) */
    /** flow = 카드 한 장보다 긴 글을 나눈 조각 */
    type Card = { h: HazardItem; title: string; titleH: number; tall: boolean; paras: Para[]; part: number; flow?: true };
    const paraText = (p: Para) => `${p.k ? `${p.k}  ` : ''}${p.v}`;
    const paraLines = (p: Para) => wrapLines(paraText(p), perBody);
    const bodyTopOf = (titleH: number) => 0.5 + titleH + (titleH > 0.5 ? 0.05 : 0);
    const cards: Card[] = changedHazards(snapshot).flatMap((h): Card[] => {
      const m = h.measures ?? {};
      const paras: Para[] = ([['원인', h.cause], ['결과', h.consequence], ['대책·기술', m.technical], ['대책·교육', m.education], ['대책·관리', m.management]] as const).map(([k, v]) => ({ k, v: v || '-' }));
      const lines = wrapLines(h.situation, perLine);
      const bodyPt = paras.reduce((t, p) => t + paraLines(p), 0) * bodyLinePt;
      // 두 줄까지의 제목과 반 칸에 드는 본문 — 2×2 카드 그대로
      if (lines <= 2 && bodyPt <= ((room - gapC) / 2 - 1.35) * 72) return [{ h, title: h.situation, titleH: 0.5, tall: false, paras, part: 0 }];
      // 두 행 높이 카드 한 장에 다 드는가 — 제목 칸을 글 줄 수만큼 늘리고 본문을 그만큼 내린다
      const titleH = Math.max(0.5, Math.ceil(lines * titlePt * LINE_H) / 72);
      if (bodyTopOf(titleH) + bodyPt / 72 + 0.35 <= room) return [{ h, title: h.situation, titleH, tall: true, paras, part: 0 }];
      // 카드 한 장보다 길다 — 글을 줄이지 않고 줄 경계에서 이어지는 카드로 넘긴다(이으면 원문)
      const availPt = (room - 0.5 - 0.35) * 72;
      const out: Card[] = [];
      const queue = [...paras];
      let rest = h.situation;
      while (rest || queue.length) {
        if (out.length >= MAX_SPLIT_ROWS) throw new DeckWorkloadError(`P6: ${shortId(h.id)} 카드 글이 ${MAX_SPLIT_ROWS}장으로 나눠도 다 들지 않는다 — 일부만 싣지 않고 멈췄다, 입력에서 줄여 주세요`);
        let avail = availPt;
        let title = '';
        let pieceH = 0;
        const body: Para[] = [];
        if (rest) {
          const fit = Math.max(1, Math.floor(avail / titleLinePt));
          const [head, next] = wrapLines(rest, perLine) <= fit ? [rest, ''] : takeLines(rest, perLine, fit);
          title = head;
          rest = next;
          const used = Math.ceil(wrapLines(head, perLine) * titleLinePt);
          pieceH = used / 72;
          avail -= used + 0.05 * 72;
        }
        while (!rest && queue.length) {
          const p = queue[0];
          const fit = Math.floor(avail / bodyLinePt);
          const need = paraLines(p);
          if (need <= fit) {
            body.push(p);
            queue.shift();
            avail -= need * bodyLinePt;
            continue;
          }
          // 새 카드에는 통째로 드는 문단은 자르지 않고 다음 카드로
          if (fit < 1 || ((title || body.length) && need <= Math.floor(availPt / bodyLinePt))) break;
          const label = p.k ? `${p.k}  ` : '';
          const [head, next] = takeLines(p.v, perBody, fit, label);
          if ((title || body.length) && (!head.trim() || wrapLines(label + head, perBody) > fit)) break;
          body.push({ k: p.k, v: head });
          queue[0] = { k: '', v: next };
          break;
        }
        out.push({ h, title, titleH: pieceH, tall: true, paras: body, part: out.length, flow: true });
      }
      if (out.length > 1) warnings.push(`P6: ${shortId(h.id)} 카드 글이 카드 한 장 높이를 넘어 이어지는 카드 ${out.length}장에 나눠 실었다(원문 그대로)`);
      return out;
    });
    // A tall card occupies both grid rows. Keep the original grid for short cards.
    const pages: (typeof cards)[] = [];
    for (const pair of paginate(cards, 2)) {
      const prev = pages[pages.length - 1];
      if (prev?.length === 2 && [...prev, ...pair].every(c => !c.tall)) prev.push(...pair);
      else pages.push(pair);
    }
    pages.forEach((items, pi) => {
      const { slide, no } = newSlide('P6', pi === 0 ? 'P6 신규·변경 후보' : 'P6 신규·변경 후보 (계속)', uniq(items.map(({ h }) => h.anchors)));
      if (!items.length) emptyNote(slide, '이번 회차 신규·변경 위험요인 후보가 없습니다');
      // 카드 2×2 — 머리 띠(신규/변경 칩 · 위험성 칩) + 제목(상황) + 라벨·값 본문. ID 는 카드 아래 작은 글씨(긴 UUID 가 제목을 차지하지 않게)
      items.forEach(({ h, title, titleH, tall, paras, part, flow }, i) => {
        const ch = tall ? room : (room - gapC) / 2;
        // 이어지는 카드에서 제목 조각이 없으면 본문을 머리 띠 바로 아래에
        const bodyTop = flow ? (title ? 0.55 + titleH : 0.5) : bodyTopOf(titleH);
        const x = X0 + (i % 2) * (cw + gapC);
        const y = top + Math.floor(i / 2) * (ch + gapC);
        const isNew = h.kind === 'new';
        const kindColor = isNew ? T.colors.accent : T.colors.caution;
        slide.addShape(pptx.ShapeType.rect, { x, y, w: cw, h: ch, fill: { color: T.colors.bg }, line: { color: T.colors.line, width: 0.75 } });
        slide.addShape(pptx.ShapeType.rect, { x, y, w: 0.07, h: ch, fill: { color: kindColor }, line: { color: kindColor, width: 0 } });
        slide.addText(isNew ? '신규' : '변경', { x: x + 0.25, y: y + 0.15, w: 0.65, h: 0.28, fontFace, fontSize: T.typeScale.kicker, bold: true, align: 'center', valign: 'middle', color: T.colors.bg, fill: { color: kindColor } });
        const r = risk(h.frequency, h.severity);
        slide.addText(`빈도 ${h.frequency ?? '-'} × 강도 ${h.severity ?? '-'} = ${r ?? '-'}  ·  ${h.grade ?? '-'}${part ? `  ·  ${CONTINUED}` : ''}`, { x: x + 1.0, y: y + 0.15, w: cw - 1.2, h: 0.28, fontFace, fontSize: T.typeScale.kicker, bold: true, color: T.colors.primary, valign: 'middle' });
        if (title || !flow) slide.addText(title, { x: x + 0.25, y: y + 0.5, w: cw - 0.45, h: titleH, fontFace, fontSize: titlePt, bold: true, color: T.colors.primary, valign: 'top' });
        // 나눈 조각은 상자를 글 높이에 맞춰 채운다 — 마지막 문단 뒤에 빈 줄을 두지 않는다(PowerPoint 실측: 빈 줄만큼 상자를 넘었다)
        const lab = (p: Para, pi: number) => [
          ...(p.k ? [{ text: `${p.k}  `, options: { bold: true, color: T.colors.muted } }] : []),
          { text: flow && pi === paras.length - 1 ? p.v : `${p.v}\n`, options: { color: T.colors.text } },
        ];
        if (paras.length)
          slide.addText(paras.flatMap(lab), { x: x + 0.25, y: y + bodyTop, w: cw - 0.45, h: ch - bodyTop - 0.35, fontFace, fontSize: FONT_PT, valign: 'top', lineSpacingMultiple: 1.15 });
        slide.addText(`${h.displayId?.trim() ? `번호 ${h.displayId.trim()}` : h.id}  ·  출처 ${h.sourceType ?? '-'}${h.tags?.length ? `  ·  ${h.tags.join('·')}` : ''}`, { x: x + 0.25, y: y + ch - 0.33, w: cw - 0.45, h: 0.25, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted, valign: 'middle' });
        if (!part) for (const f of ['situation', 'cause', 'consequence'] as const) check(no, 'P6', h.id, f, h[f], cw - 0.45, 2);
      });
    });
    // P6 현장 사진 — 카드에 실린 위험요인의 사진(side site)을 두 장씩
    const hz = new Map(snapshot.hazards.map((h) => [h.id, h]));
    drawSitePages(
      siteShown,
      (pi, _n, page) => {
        const { slide, no } = newSlide('P6', pi === 0 ? 'P6 현장 사진' : 'P6 현장 사진 (계속)', uniq(page.map((x) => hz.get(x.id)?.anchors)), '신규·변경 후보 위험요인의 현장 사진');
        return { slide, no, box: { x: X0, y: 1.6, w: contentW, h: H - 0.75 - 1.6 } };
      },
      { fontFace, labelPt: T.typeScale.h2, subPt: T.typeScale.body, ink: T.colors.primary, muted: T.colors.muted, gapIn: 0.5 },
      (no, checks, note) => {
        checks.forEach((k) => check(no, 'P6', k.ref, k.field, k.text, k.wIn, k.lines, k.pt));
        if (note) warnings.push(`P6 ${no}장: ${note}`);
      },
    );
  }

  // P7 근로자 의견
  if (pre) {
    paginate(snapshot.opinions, ROWS_PER_SLIDE.P7).forEach((items, pi) => {
      const { slide, no } = newSlide('P7', pi === 0 ? 'P7 근로자 의견' : 'P7 근로자 의견 (계속)', uniq(items.map((o) => o.anchors)));
      const colW = [0.8, 2.0, contentW - 4.6, 1.8];
      const rows: Cell[][] = [head([labels.heading, '의견자', '의견', `관련 ${labels.heading}`])];
      for (const o of items) {
        rows.push([c(o.id), c(o.from), c(o.text), c((o.relatedIds ?? []).map(labels.reference).join(', '))]);
        check(no, 'P7', o.id, 'text', o.text, colW[2], 3);
      }
      if (!items.length) rows.push([c('의견 없음'), c(''), c(''), c('')]);
      table(slide, rows, colW, 1.15);
    });
  }

  // P8 회차 대비 변화 — 같은 척도 ID 일 때만 증감
  const changes: MeetingChange[] = [];
  if (pre) {
    const comparisons = priorChanges(snapshot);
    const numbered = comparisons.some(({ p, cur }) => p.displayId?.trim() || cur?.displayId?.trim());
    const colW = numbered
      ? [1.6, 3.6, 1.4, 1.4, 1.4, contentW - 9.4]
      : [0.8, 3.6, 1.6, 1.6, 1.6, contentW - 9.2];
    const rowsAll: { cells: Cell[]; anchors: (string[] | undefined)[]; p: PriorItem }[] = [];
    for (const { p, cur, pr, cr, delta } of comparisons) {
      changes.push({ id: p.id, priorRisk: pr, currentRisk: cr, delta });
      rowsAll.push({
        p,
        anchors: [p.anchors, cur?.anchors],
        cells: [
          c(priorLabel(p, cur)), c(p.hazard), c(pr !== null ? `${pr} (${p.grade ?? '-'})` : p.grade), c(cr !== null ? `${cr} (${cur?.grade ?? '-'})` : cur?.grade),
          typeof delta === 'number'
            ? { text: delta > 0 ? `▲ +${delta}` : delta < 0 ? `▼ ${delta}` : '0', options: { bold: delta !== 0, align: 'center', color: delta > 0 ? T.colors.negative : delta < 0 ? T.colors.positive : T.colors.muted } }
            : { text: delta, options: { align: 'center', color: T.colors.muted } },
          c(p.scaleId === snapshot.scaleId ? snapshot.scaleName : `전회 ${p.scaleId ?? '미상'}`),
        ],
      });
    }
    paginate(rowsAll, ROWS_PER_SLIDE.P8).forEach((page, pi) => {
      const rows: Cell[][] = [head([labels.heading, '위험요인', '전회 위험도', '현재 위험도', '증감', '척도']), ...page.map((x) => x.cells)];
      if (!page.length) rows.push([c('비교 항목 없음'), c(''), c(''), c(''), c(''), c('')]);
      const { slide, no } = newSlide('P8', pi === 0 ? 'P8 회차 대비 변화' : 'P8 회차 대비 변화 (계속)', uniq(page.flatMap((x) => x.anchors)));
      for (const { p } of page) check(no, 'P8', p.id, 'hazard', p.hazard, colW[1], 2);
      table(slide, rows, colW, 1.15);
    });
  }

  // P9 결정 필요 사항
  if (pre) {
    const prMap = new Map<string, string[] | undefined>([
      ...snapshot.prior.map((p) => [p.id, p.anchors] as [string, string[] | undefined]),
      ...snapshot.hazards.map((h) => [h.id, h.anchors] as [string, string[] | undefined]),
    ]);
    const colW = [0.8, contentW - 7.3, 1.6, 2.4, 2.5];
    paginate(snapshot.questions, ROWS_PER_SLIDE.P9).forEach((items, pi) => {
      const anchors = uniq(items.flatMap((q) => [q.anchors, ...(q.targetIds ?? []).map((t) => prMap.get(t))]));
      const { slide, no } = newSlide('P9', pi === 0 ? 'P9 결정 필요 사항' : 'P9 결정 필요 사항 (계속)', anchors);
      const rows: Cell[][] = [head([labels.heading, '질문', `대상 ${labels.heading}`, '선택지', '결정'])];
      for (const q of items) {
        // 결정 칸은 회의에서 적는 자리 — 옅은 채움으로 기입란임을 보인다
        rows.push([c(q.id), c(q.question), c((q.targetIds ?? []).map(labels.reference).join(', ')), c((q.options ?? []).join(' / ')), { text: '', options: { fill: { color: T.colors.band } } }]);
        check(no, 'P9', q.id, 'question', q.question, colW[1], 3);
      }
      if (!items.length) rows.push([c('결정 필요 사항 없음'), c(''), c(''), c(''), { text: '' }]);
      table(slide, rows, colW, 1.15);
    });
  }

  if (pre) {
    const review = currentReviewRows(snapshot, labels.reference);
    if (review.length) {
      const spec = reviewSpec(labels.heading);
      const widths = fit(spec.cols.map(col => col.ratio));
      // Native table margins are 5pt horizontally and 3pt vertically on each side.
      const per = widths.map(w => capacityOf(w - 10 / 72, FONT_PT, 1));
      const captions = spec.cols.map(col => col.caption);
      const rowHeight = (cells: Cell[]) => 6 + FONT_PT * LINE_H * Math.max(...cells.map((cell, i) => wrapLines(cell.text, per[i])));
      const header = head(captions);
      const room = (H - 0.6 - 1.15) * 72 - rowHeight(header);
      const maxLines = Math.max(1, Math.floor((room - 6) / (FONT_PT * LINE_H)));
      let pageRows: Cell[][] = [];
      let pageAnchors: (string[] | undefined)[] = [];
      let used = 0;
      const flush = () => {
        const { slide } = newSlide('P9', 'P9 이번 회차 위험과 대책', uniq(pageAnchors));
        table(slide, [header, ...pageRows], widths, 1.15);
        pageRows = [];
        pageAnchors = [];
        used = 0;
      };
      for (const { row, anchors } of review) {
        const pieces = rowHeight(row.cells) <= room ? [row] : splitRowAtLines(spec, row, per, maxLines);
        for (const piece of pieces) {
          const height = rowHeight(piece.cells);
          if (pageRows.length && (used + height > room || pageRows.length >= ROWS_PER_SLIDE.P9)) flush();
          pageRows.push(piece.cells);
          pageAnchors.push(...anchors);
          used += height;
        }
      }
      if (pageRows.length) flush();
    }
  }

  // P10 근거 목록
  if (pre) {
    paginate(snapshot.anchors, ROWS_PER_SLIDE.P10).forEach((items, pi) => {
      const { slide } = newSlide('P10', pi === 0 ? 'P10 근거 목록' : 'P10 근거 목록 (계속)', items.map((a) => a.id));
      const rows: Cell[][] = [head(['근거 ID', '출처', '위치'])];
      for (const a of items) rows.push([c(a.id), c(a.source), c(a.location)]);
      if (!items.length) rows.push([c('근거 없음'), c(''), c('')]);
      table(slide, rows, [2.0, 5.0, contentW - 7.0], 1.15);
    });
  }

  const carryOver = pre ? undefined : buildFinal();

  const out = await pptx.write({ outputType: 'arraybuffer' });
  return {
    ok: true,
    bytes: new Uint8Array(out as ArrayBuffer),
    slides,
    overflowEstimates: overflow,
    ...(pre ? { changes } : { carryOver }),
    warnings,
  };

  // ───── 회의 후 확정본 F1~F8 ─────
  function buildFinal(): PriorItem[] {
    const hzMap = new Map(snapshot.hazards.map((h) => [h.id, h]));
    const prMap = new Map(snapshot.prior.map((p) => [p.id, p]));
    const refAnchors = (id: string) => uniq([prMap.get(id)?.anchors, hzMap.get(id)?.anchors]);
    const hazardOf = (id: string, given?: string) => given ?? hzMap.get(id)?.situation ?? prMap.get(id)?.hazard;
    const decisions = snapshot.decisions ?? [];
    const deferred = snapshot.deferred ?? [];
    const best = snapshot.bestPractices ?? [];
    const actions = actionsByDue(snapshot);

    // F1 표지
    {
      // 표지 — P1 과 같은 틀, 오른쪽 패널에 회차·확정 버전·다음 적용기간
      const { slide } = newSlide('F1', 'F1 표지', [], undefined, '회의 후 확정본');
      const panelX = coverPanelX;
      slide.addText([
        { text: '회차\n', options: { fontSize: T.typeScale.kicker, color: 'A6C4EE', bold: true } },
        { text: `${snapshot.cycle}\n\n`, options: { fontSize: T.typeScale.h2 + 4, color: T.colors.bg, bold: true } },
        { text: '확정 버전\n', options: { fontSize: T.typeScale.kicker, color: 'A6C4EE', bold: true } },
        { text: `${badge}\n\n`, options: { fontSize: T.typeScale.h2 + 4, color: T.colors.bg, bold: true } },
        { text: '다음 적용기간\n', options: { fontSize: T.typeScale.kicker, color: 'A6C4EE', bold: true } },
        { text: snapshot.nextPeriod ?? '-', options: { fontSize: T.typeScale.h2, color: T.colors.bg, bold: true } },
      ], { x: panelX + 0.45, y: H * 0.3, w: W - panelX - 0.9, h: 3.2, fontFace, valign: 'top' });
      slide.addText('위험성평가 회의', { x: 0.7, y: 1.9, w: panelX - 1.2, h: 0.4, fontFace, fontSize: T.typeScale.h2, bold: true, color: T.colors.accent });
      slide.addShape(pptx.ShapeType.line, { x: 0.7, y: 3.45, w: 1.0, h: 0, line: { color: T.colors.accent, width: 2 } });
      const meta: [string, string][] = [
        ['사업장', snapshot.site],
        ['실제 회의일', snapshot.actualMeetingDate ?? '-'],
        ['데이터 기준일', snapshot.basisDate],
        ['작성자', snapshot.author ?? '-'],
      ];
      slide.addText(
        meta.flatMap(([k, v]) => [
          { text: `${k}   `, options: { color: T.colors.muted, fontSize: T.typeScale.body } },
          { text: `${v}\n`, options: { color: T.colors.text, fontSize: T.typeScale.body + 1, bold: true } },
        ]),
        { x: 0.7, y: 3.7, w: panelX - 1.2, h: 2.4, fontFace, valign: 'top', lineSpacingMultiple: 1.5 },
      );
    }

    // F2 참석(예정 vs 실제)
    {
      const { slide } = newSlide('F2', 'F2 참석', []);
      // 2단 비교 — 예정 / 실제 표, 아래 근로자대표 참여 결론 바(참여 = 초록, 불참 = 빨강)
      const gapF = 0.4;
      const half = (contentW - gapF) / 2;
      (['planned', 'actual'] as const).forEach((k, i) => {
        const list = snapshot.attendees?.[k] ?? [];
        const label = k === 'planned' ? '참석 예정' : '실제 참석';
        const rows: Cell[][] = [head(['역할', label])];
        for (const a of list) rows.push([c(a.role), c(attendeeDetail(a, k === 'actual'))]);
        if (!list.length) rows.push([c(`${label} 미입력`), c('')]);
        slide.addTable(lineTable(rows) as never, { x: X0 + i * (half + gapF), y: 1.3, w: half, colW: [half * 0.45, half * 0.55], fontFace, fontSize: FONT_PT, valign: 'middle' });
      });
      const repActual = representativeParticipation(snapshot.attendees);
      const repColor = repActual === null ? T.colors.muted : repActual ? T.colors.positive : T.colors.negative;
      slide.addText(participationLabel(repActual), { x: X0, y: H - 1.35, w: contentW, h: 0.55, fontFace, fontSize: T.typeScale.body + 1, bold: true, color: T.colors.bg, fill: { color: repColor }, valign: 'middle', inset: 0.25 });
    }

    // F3 확정 결정
    paginate(decisions, ROWS_PER_SLIDE.F3).forEach((items, pi) => {
      const anchors = uniq(items.flatMap((d) => [d.anchors, ...(d.targetIds ?? []).map(refAnchors)]));
      const { slide, no } = newSlide('F3', pi === 0 ? 'F3 확정 결정' : 'F3 확정 결정 (계속)', anchors);
      const colW = [0.8, 1.0, 1.6, contentW - 7.4, 4.0];
      const rows: Cell[][] = [head([labels.heading, '질문 ID', `대상 ${labels.heading}`, '결정', '사유'])];
      for (const d of items) {
        rows.push([{ text: labels.rowId(d.id, d.targetIds) }, c(d.questionId), c((d.targetIds ?? []).map(labels.reference).join(', ')), c(d.decision), c(d.reason)]);
        check(no, 'F3', d.id, 'decision', d.decision, colW[3], 3);
        check(no, 'F3', d.id, 'reason', d.reason, colW[4], 3);
      }
      if (!items.length) rows.push([c('확정 결정 없음'), c(''), c(''), c(''), c('')]);
      table(slide, rows, colW, 1.15);
    });

    // F4 action plan, in due date order with up to six rows per page.
    {
      const colW = [0.8, 0.9, 2.4, contentW - 8.5, 1.6, 1.0, 1.8];
      const header = head([labels.heading, `대상 ${labels.heading}`, '위험요인', '대책', '1차 조치자', '기한', '2차 확인자']);
      const layout = nativeTableLayout(header, colW, FONT_PT, H - 0.6 - 1.15, tableMargin, countRows);
      const pages = layout.pages(actions.map(a => {
        const tid = a.targetId ?? a.id;
        const hz = hazardOf(tid, a.hazard);
        return { a, tid, hz, cells: [{ text: labels.rowId(a.id, [tid]) }, c(labels.reference(tid)), c(hz), c(a.measure), c(a.owner), c(a.due), c(a.verifier)] };
      }), P4_ROWS_PER_SLIDE, { carry: 0, context: 'F4', idOf: r => r.a.id, onSplit: (r, n) => void warnings.push(`F4: ${shortId(r.a.id)} 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) });
      pages.forEach((items, pi) => {
        const anchors = uniq(items.flatMap(({ a, tid }) => [a.anchors, refAnchors(tid)]));
        const { slide, no } = newSlide('F4', pi === 0 ? 'F4 조치 계획' : 'F4 조치 계획 (계속)', anchors);
        const rows: Cell[][] = [header, ...items.map(item => item.cells)];
        for (const { a, hz, part } of items) {
          if (part) continue;
          check(no, 'F4', a.id, 'hazard', hz, colW[2], 4);
          check(no, 'F4', a.id, 'measure', a.measure, colW[3], 4);
        }
        if (!items.length) rows.push([c('조치 계획 없음'), ...Array.from({ length: 6 }, () => c(''))]);
        table(slide, rows, colW, 1.15);
      });
    }

    // F4 뒤 — 현장 사진(신규·변경 위험요인, 사전 P6 뒤와 같은 꼴) · 조치 전·후(완료된 전회 조치, 한 조치에 한 장). 사진이 없으면 장이 없다
    {
      const box = { x: X0, y: 1.6, w: contentW, h: H - 0.75 - 1.6 };
      const style = { fontFace, labelPt: T.typeScale.h2, subPt: T.typeScale.body, ink: T.colors.primary, muted: T.colors.muted, gapIn: 0.5 };
      const rec = (no: number, checks: SiteCheck[], note?: string) => {
        checks.forEach((k) => check(no, 'F4', k.ref, k.field, k.text, k.wIn, k.lines, k.pt));
        if (note) warnings.push(`F4 ${no}장: ${note}`);
      };
      drawSitePages(
        plan.site,
        (pi, _n, page) => {
          const { slide, no } = newSlide('F4', pi === 0 ? 'F4 현장 사진' : 'F4 현장 사진 (계속)', uniq(page.map((x) => hzMap.get(x.id)?.anchors)), '신규·변경 위험요인의 현장 사진');
          return { slide, no, box };
        },
        style,
        rec,
      );
      for (const ba of plan.beforeAfter)
        drawSitePages(
          ba.shots,
          () => {
            const { slide, no } = newSlide('F4', `F4 조치 전·후 — ${priorLabel(ba.item)}`, uniq([ba.item.anchors]), `${priorLabel(ba.item)}  ${ba.item.hazard}`);
            return { slide, no, box };
          },
          style,
          rec,
        );
    }

    // F5 보류·재평가
    {
      const colW = [0.8, 3.6, contentW - 6.2, 1.8];
      const header = head([labels.heading, '위험요인', '보류 사유', '재평가 기한']);
      const layout = nativeTableLayout(header, colW, FONT_PT, H - 0.6 - 1.15, tableMargin, countRows);
      const pages = layout.pages(
        deferred.map(d => ({ d, cells: [c(labels.reference(d.id)), c(hazardOf(d.id, d.hazard)), c(d.reason), c(d.reevaluateBy)] })),
        ROWS_PER_SLIDE.F5,
        { carry: 0, context: 'F5', idOf: r => r.d.id, onSplit: (r, n) => void warnings.push(`F5: ${shortId(r.d.id)} 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) },
      );
      pages.forEach((items, pi) => {
        const anchors = uniq(items.flatMap(({ d }) => [d.anchors, refAnchors(d.id)]));
        const { slide, no } = newSlide('F5', pi === 0 ? 'F5 보류·재평가' : 'F5 보류·재평가 (계속)', anchors);
        const rows: Cell[][] = [header, ...items.map(item => item.cells)];
        for (const { d, part } of items) {
          if (part) continue;
          check(no, 'F5', d.id, 'reason', d.reason, colW[2], 3);
        }
        if (!items.length) rows.push([c('보류 항목 없음'), c(''), c(''), c('')]);
        table(slide, rows, colW, 1.15);
      });
    }

    // F6 우수 사례(선택 — 없으면 장을 만들지 않는다)
    if (best.length) {
      paginate(best, ROWS_PER_SLIDE.F6).forEach((items, pi) => {
        const { slide, no } = newSlide('F6', pi === 0 ? 'F6 우수 사례' : 'F6 우수 사례 (계속)', uniq(items.map((b) => b.anchors)));
        const colW = [0.8, 2.8, contentW - 3.6];
        const rows: Cell[][] = [head([labels.heading, '사례', '내용'])];
        for (const b of items) {
          rows.push([c(b.id), c(b.title), c(b.text)]);
          check(no, 'F6', b.id, 'text', b.text, colW[2], 4);
        }
        table(slide, rows, colW, 1.15);
      });
    }

    // F7 다음 회차로 넘길 목록 — prior[] 와 같은 키
    const carry: PriorItem[] = carryOverOf(snapshot, actions, warnings);
    {
      const colW = [0.8, 3.2, contentW - 7.2, 1.0, 1.0, 1.2];
      const header = head([labels.heading, '위험요인', '대책·비고', '기한', '상태', '척도']);
      const layout = nativeTableLayout(header, colW, FONT_PT, H - 0.6 - 1.15, tableMargin, countRows);
      const pages = layout.pages(carry.map(p => ({
        p, cells: [c(carryLabel(snapshot, p)), c(p.hazard), c(p.measure ?? p.result), c(p.due), c(p.status), c(p.scaleId ?? '미상')],
      })), ROWS_PER_SLIDE.F7, { carry: 0, context: 'F7', idOf: r => r.p.id, onSplit: (r, n) => void warnings.push(`F7: ${shortId(r.p.id)} 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) });
      pages.forEach((items, pi) => {
        const { slide, no } = newSlide('F7', pi === 0 ? 'F7 다음 회차로 넘길 목록' : 'F7 다음 회차로 넘길 목록 (계속)', uniq(items.map(({ p }) => p.anchors)));
        const rows: Cell[][] = [header, ...items.map(item => item.cells)];
        for (const { p, part } of items) {
          if (part) continue;
          check(no, 'F7', p.id, 'hazard', p.hazard, colW[1], 3);
        }
        if (!items.length) rows.push([c('이월 항목 없음'), c(''), c(''), c(''), c(''), c('')]);
        table(slide, rows, colW, 1.15);
      });
    }

    // F8 근거·버전
    paginate(snapshot.anchors, ROWS_PER_SLIDE.F8).forEach((items, pi) => {
      const { slide } = newSlide('F8', pi === 0 ? 'F8 근거·버전' : 'F8 근거·버전 (계속)', items.map((a) => a.id));
      slide.addText(
        `확정 버전 ${badge} · revision ${snapshot.revision ?? '-'} · template ${MEETING_TEMPLATE_VERSION} · 척도 ${snapshot.scaleName}(${snapshot.scaleId})`,
        { x: X0, y: 1.15, w: contentW, h: 0.32, fontFace, fontSize: T.typeScale.body, color: T.colors.muted },
      );
      const rows: Cell[][] = [head(['근거 ID', '출처', '위치'])];
      for (const a of items) rows.push([c(a.id), c(a.source), c(a.location)]);
      if (!items.length) rows.push([c('근거 없음'), c(''), c('')]);
      table(slide, rows, [2.0, 5.0, contentW - 7.0], 1.55);
    });

    return carry;
  }
}

/** P8 회차 대비 변화 — 같은 척도 ID 일 때만 증감. 기본 출력·프리셋 판이 같이 쓴다 */
export function priorChanges(snapshot: MeetingSnapshot): { p: PriorItem; cur?: HazardItem; pr: number | null; cr: number | null; delta: MeetingChange['delta'] }[] {
  const hz = new Map(snapshot.hazards.map((h) => [h.id, h]));
  return snapshot.prior.map((p) => {
    const cur = hz.get(p.hazardId ?? p.id);
    const pr = risk(p.frequency, p.severity);
    const cr = cur ? risk(cur.frequency, cur.severity) : null;
    let delta: MeetingChange['delta'];
    if (p.scaleId !== snapshot.scaleId) delta = '비교 안 함';
    else if (!cur) delta = '현재 평가 없음';
    else if (pr === null || cr === null) delta = '산정 불가';
    else delta = cr - pr;
    return { p, cur, pr, cr, delta };
  });
}

/** 기한 오름차순(기한 없는 행은 끝, 같은 기한은 입력 순서) — F4·F7 과 프리셋 판이 같이 쓴다 */
export function actionsByDue(snapshot: MeetingSnapshot): MeetingAction[] {
  return (snapshot.actions ?? [])
    .map((a, i) => ({ a, i }))
    .sort((x, y) => {
      if (!x.a.due && !y.a.due) return x.i - y.i;
      if (!x.a.due) return 1;
      if (!y.a.due) return -1;
      return x.a.due < y.a.due ? -1 : x.a.due > y.a.due ? 1 : x.i - y.i;
    })
    .map((x) => x.a);
}

/** F7 다음 회차로 넘길 목록(prior[] 와 같은 키) — 그리기와 따로 계산해 기본 출력·프리셋 판이 같은 값을 돌려준다 */
export function carryOverOf(snapshot: MeetingSnapshot, actions: MeetingAction[], warnings: string[]): PriorItem[] {
  const hzMap = new Map(snapshot.hazards.map((h) => [h.id, h]));
  const prMap = new Map(snapshot.prior.map((p) => [p.id, p]));
  const refAnchors = (id: string) => uniq([prMap.get(id)?.anchors, hzMap.get(id)?.anchors]);
  const hazardOf = (id: string, given?: string) => given ?? hzMap.get(id)?.situation ?? prMap.get(id)?.hazard;
  const deferred = snapshot.deferred ?? [];
  const carry: PriorItem[] = [];
    // 척도는 지어내지 않는다(G4 Act on 5) — 이번 회차에 평가한 위험요인이면 이번 척도, 전회 항목이면 전회에 적힌 척도,
    // 그 밖(척도 미상)이면 scaleId 를 비워 두어 다음 회차 P8 이 「비교 안 함」 으로 처리하게 한다
    const scoreOf = (id: string) => {
      const h = hzMap.get(id);
      if (h) return { displayId: h.displayId?.trim() || undefined, frequency: h.frequency, severity: h.severity, grade: h.grade, scaleId: snapshot.scaleId };
      const p = prMap.get(id);
      if (p) {
        if (!p.scaleId && (p.frequency !== undefined || p.severity !== undefined || p.grade !== undefined)) {
          warnings.push(`F7 이월 ${id}: 전회 척도가 적혀 있지 않아 척도를 비워 둡니다(다음 회차 증감 비교 안 함).`);
        }
        return { displayId: p.displayId?.trim() || undefined, frequency: p.frequency, severity: p.severity, grade: p.grade, scaleId: p.scaleId };
      }
      return {};
    };
    // 같은 위험요인에 조치가 여러 건이면 모두 넘긴다(G4 Act on 13) — 둘째부터 id 에 「#n」 을 붙이고 hazardId 에 원래 ID 를 둔다
    const seen = new Map<string, number>();
    const push = (item: PriorItem) => {
      const base = item.id;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      if (n > 1) {
        let id = `${base}#${n}`;
        for (let k = n; carry.some((x) => x.id === id); k++) id = `${base}#${k + 1}`;
        item = { ...item, id, hazardId: base };
        warnings.push(`F7 이월 ${base}: 같은 위험요인의 이월이 여러 건이라 ${id} 로 넘깁니다.`);
      }
      if (!item.hazard) {
        warnings.push(`F7 이월 ${item.id}: 위험요인 글이 없다`);
        item.hazard = '(위험요인 미기재)';
      }
      carry.push(compact(item));
    };
    for (const a of actions) {
      const tid = a.targetId ?? a.id;
      push({
        id: tid,
        hazard: hazardOf(tid, a.hazard) ?? '',
        ...scoreOf(tid),
        measure: a.measure,
        owner: a.owner,
        due: a.due,
        status: '미완료',
        verifier: a.verifier,
        anchors: uniq([a.anchors, refAnchors(tid)]),
      });
    }
    for (const d of deferred) {
      push({
        id: d.id,
        hazard: hazardOf(d.id, d.hazard) ?? '',
        ...scoreOf(d.id),
        due: d.reevaluateBy,
        status: '미완료',
        result: `보류 — ${d.reason}`,
        anchors: uniq([d.anchors, refAnchors(d.id)]),
      });
    }
  return carry;
}

// ───── 프리셋 판(design) — 전 장 프리셋 머리(상태 배지 포함)·목록 부품 · 글 언어 ko-KR ─────
// 장 종류·순서·싣는 글·노트(근거 anchor)·결과 데이터(changes·carryOver)는 기본 출력과 같다.
// 표는 목록 부품으로 — 칸은 글 줄 수만큼 늘리고 본문 높이로 장을 나눈다(말줄임 없음).
async function makeMeetingDesign(
  snapshot: MeetingSnapshot,
  pre: boolean,
  opts: MeetingOptions,
  D: DeckDesign,
  warnings: string[],
  anchorMap: Map<string, MeetingAnchor>,
  plan: MeetingPhotoPlan,
): Promise<MeetingPptxResult> {
  const siteShown = plan.site;
  const fontFace = opts.fontFace ?? T.fonts.fallback;
  const pptx = new PptxGenJS();
  const countRows = tableRowBudget();
  neutralDocProps(pptx, DOC_TITLE);
  const { S } = pickLayout(pptx, opts.layout, true);
  const kit: Kit = { pptx, d: D, s: S, fontFace };
  const X = D.head.left;
  const BW = D.head.right - D.head.left;
  const slides: MeetingSlideInfo[] = [];
  const overflow: OverflowEstimate[] = [];
  const labels = meetingLabels(snapshot.hazards, snapshot.prior);
  const badge = badgeText(snapshot.status);
  /** 장 나누기 여유(px) — PowerPoint 가 표 행을 추정보다 조금 높게 그린다(COM 실측 최대 4pt) */
  const SAFE = 12;
  const badgeTone = snapshot.status.label === '확정' ? ('positive' as const) : ('caution' as const);
  const v = (t: string | number | undefined | null) => (t === undefined || t === null || t === '' ? '-' : String(t));
  const titled = pagedTitle;
  // 보이는 기본 프리셋(editorial·consulting)만 — 결론 제목(입력에서 센 수) · 대책 뒤 점수(P6). 숨김 프리셋은 빈 값(출력 그대로)
  const cd = isConclusionDesign(D);
  const concl: Conclusions = cd ? meetingConclusions(snapshot, pre) : {};
  if (cd && pre) warnings.push(...residualWarnings('P6', D.id, changedHazards(snapshot)));
  if (cd && !pre) warnings.push(...blankDecisionWarnings('F3', D.id, snapshot.decisions));
  const notesOf = (anchors: string[]) =>
    anchors.length
      ? ['근거 anchor:', ...anchors.map((a) => {
          const m = anchorMap.get(a);
          return `- ${a}${m ? ` — ${[m.source, m.location].filter(Boolean).join(' ')}` : ''}`;
        })].join('\n')
      : '근거 anchor: 없음';
  // Supplemental pages use their own title instead of the section conclusion.
  const page = (code: string, title: string, anchors: string[], lead?: string, headline?: HeadlinePart[], ownTitle = false): Page => {
    const slide = koSlide(pptx.addSlide());
    const no = slides.length + 1;
    slides.push({ no, code, title: `${code} ${title}`, anchors });
    const box = drawHead(pptx, slide, D, S, {
      no,
      meta: `${code}  ·  위험성평가 회의  ·  ${snapshot.cycle}`,
      title,
      lead,
      headline,
      fontFace,
      grow: true,
      badge: { text: badge, tone: badgeTone },
      conclusion: ownTitle ? undefined : concl[code],
      footLeft: `${snapshot.site}  ·  위험성평가 회의`,
      footRight: `데이터 기준 ${snapshot.basisDate} · ${snapshot.revision ?? '-'} · ${MEETING_TEMPLATE_VERSION}   ${no}`,
    });
    (slide as unknown as { addNotes(t: string): void }).addNotes(notesOf(anchors));
    return { slide, no, box };
  };
  type Item = { row: ListRow; anchors: (string[] | undefined)[] };
  const list = (code: string, title: string, spec: Omit<ListSpec, 'code'>, items: Item[], cap: number, emptyText: string, o: { lead?: string; ownTitle?: boolean; offsetPx?: number; after?: (p: Page) => void } = {}) => {
    const am = new Map(items.map((x) => [x.row.id, x.anchors]));
    return listPages({
      kit,
      code,
      countRows: ['P4', 'F4', 'F5', 'F7'].includes(code) ? countRows : undefined,
      spec: { ...spec, code },
      rows: items.map((x) => x.row),
      cap,
      emptyText,
      overflow,
      warnings,
      offsetPx: o.offsetPx,
      roomPx: bodyRoomFor(D, S, { title: `${title} (9/9)`, lead: o.lead, grow: true }) - SAFE,
      newPage: (pi, n, rows) => {
        const p = page(code, titled(title, pi, n), uniq(rows.flatMap((r) => am.get(r.id) ?? [])), o.lead, undefined, o.ownTitle);
        o.after?.(p);
        return p;
      },
    });
  };
  const col = (key: string, caption: string, ratio: number, more: { status?: boolean; dot?: boolean; keep?: boolean } = {}) => ({ key, caption, ratio, ...more });
  /** 낱말 가운데서 끊지 않는 칸(ID·날짜·상태·조치자·확인자) — 칸 폭을 낱말에 맞춰 넓힌다 */
  const K = { keep: true };
  const roomOf = (p: Page) => (p.box.bottom - p.box.top) / S.k;
  const cover = (code: string, title: string, rows: [string, string][]) => {
    const p = page(code, title, [], `${snapshot.site}  ·  위험성평가 회의`);
    const parts = rows.flatMap(([k, val], i) => [
      { text: `${k}   `, tone: 'ink2' as const },
      { text: val, bold: true, breakLine: i < rows.length - 1 },
    ]);
    const h = drawCallout({ ...kit, slide: p.slide }, { x: X, y: p.box.top / S.k, w: BW }, parts);
    checkCallout(kit, p.no, code, 'cover', 'meta', parts.map((x) => x.text).join(''), BW, h, roomOf(p), overflow, warnings);
  };
  /** 본문 일부 폭에 목록 하나(장 나누기 없이 — 개요·참석 장). 그린 높이(px) */
  const areaList = (p: Page, spec: ListSpec, rows: ListRow[], emptyText: string): number => {
    const ctx = { ...kit, slide: p.slide };
    if (!rows.length) {
      drawListEmpty(ctx, p.box, emptyText, spec.area);
      return 120;
    }
    const L = drawList(ctx, p.box, fitKeepCols(D, S, spec, rows).spec, rows);
    if (L.total > roomOf(p)) warnings.push(`${spec.code}(${D.id}) ${p.no}장: 목록이 본문 높이를 넘는다 — 원문 그대로 실었으니 입력에서 줄여 주세요`);
    return L.total;
  };
  const attendeeRows = (list: MeetingAttendee[], k: string): ListRow[] => list.map((a, i) => ({ id: `${k}[${i}]`, cells: [{ text: a.role, bold: true }, { text: v(attendeeDetail(a, k === 'actual')) }] }));
  type Side = { spec: ListSpec; rows: ListRow[]; emptyText: string; cap?: number };
  /**
   * 나란한 목록 + 끝 상자(보이는 기본 프리셋) — 회의 개요 P2(의제·참석 예정 + 안전 사례) · 확정 참석 F2(예정·실제 + 근로자대표 참여).
   * 목록마다 본문 높이로 행을 나눠(한 행이 본문보다 길면 이어지는 행으로) 같은 순번 장에 나란히 싣는다 — 장 수 = 긴 쪽, 나눌 때 맞춘 칸 폭으로 그린다.
   * 빈 목록 글은 첫 장에만. 끝 상자는 마지막 장 under 목록 아래 남은 자리로 재고, 들지 않으면 이어지는 장에 본문 폭으로(alone 이 있으면 그 제목, 없으면 번호를 잇는다)
   */
  const sideLists = (code: string, title: string, sides: Side[], tail: { parts: CalloutPart[]; area: { x: number; w: number }; under: number[]; alone?: string; check?: { ref: string; field: string; text: string } }) => {
    const room = bodyRoomFor(D, S, { title: `${title} (9/9)`, grow: true }) - SAFE;
    const plans = sides.map((x) => planListPages(kit, code, x.spec, x.rows, room, x.cap ?? Infinity, warnings));
    const n = Math.max(...plans.map((q) => q.pages.length));
    const EMPTY_H = 120;
    const heightOn = (i: number, pi: number) => {
      const rows = plans[i].pages[pi] ?? [];
      if (rows.length) return listLayout(D, S, plans[i].spec, rows).total;
      return !sides[i].rows.length && pi === 0 ? EMPTY_H : 0;
    };
    const below = (pi: number) => Math.max(0, ...tail.under.map((i) => heightOn(i, pi)));
    const fits = below(n - 1) + 32 + calloutHeight(kit, tail.area.w, tail.parts) <= room;
    const total = fits || tail.alone ? n : n + 1;
    for (let pi = 0; pi < n; pi++) {
      const p = page(code, titled(title, pi, total), []);
      sides.forEach((x, i) => {
        if (x.rows.length) drawPlannedList(kit, p, code, plans[i], pi, room, overflow, warnings);
        else if (pi === 0) drawListEmpty({ ...kit, slide: p.slide }, p.box, x.emptyText, x.spec.area);
      });
      if (pi === n - 1 && fits) drawCallout({ ...kit, slide: p.slide }, { x: tail.area.x, y: p.box.top / S.k + below(pi) + 32, w: tail.area.w }, tail.parts);
    }
    if (fits) return;
    const p = page(code, tail.alone ?? titled(title, n, total), []);
    const h = drawCallout({ ...kit, slide: p.slide }, { x: X, y: p.box.top / S.k, w: BW }, tail.parts);
    if (tail.check) checkCallout(kit, p.no, code, tail.check.ref, tail.check.field, tail.check.text, BW, h, roomOf(p), overflow, warnings);
  };

  if (pre) {
    // P1 표지
    cover('P1', '회의 전 검토안', [
      ['회차', snapshot.cycle],
      ['상태', badge],
      ['사업장', snapshot.site],
      ['회의 예정일', v(snapshot.meetingDate)],
      ['데이터 기준일', snapshot.basisDate],
      ['적용기간', v(snapshot.period)],
      ['작성자', v(snapshot.author)],
    ]);

    // P2 회의 개요 — 왼쪽 의제 목록, 오른쪽 참석 예정 목록 + 안전 사례 상자
    // 의제가 길면 장을 나눈다. 안전 사례 상자가 참석 목록 아래 들지 않으면 이어지는 장에 본문 폭으로
    // editorial·consulting 은 참석 예정 목록도 의제와 나란히 장을 나누고, 안전 사례는 끝 장 참석 목록 아래(들지 않으면 이어지는 장). 숨김 프리셋은 그대로
    {
      const gap = 48;
      const lw = BW * 0.55;
      const rx = X + lw + gap;
      const rw = BW - lw - gap;
      const agenda = snapshot.agenda?.length ? snapshot.agenda : ['전회 조치 이행 확인', '신규·변경 위험요인 검토', '근로자 의견 검토', '결정 필요 사항'];
      const parts = [
        { text: '안전 사례', bold: true, breakLine: true },
        { text: snapshot.safetyCase ?? '(선택 — 비워 둠)', tone: snapshot.safetyCase ? ('ink' as const) : ('ink2' as const) },
      ];
      const agendaRows: ListRow[] = agenda.map((a, i) => ({ id: `agenda[${i}]`, cells: [{ text: String(i + 1).padStart(2, '0'), bold: true, color: 'accentText' }, { text: a, bold: true }] }));
      const plannedSpec: ListSpec = { code: 'P2', area: { x: rx, w: rw }, cols: [col('role', '역할', 1, K), col('name', '참석 예정자', 1.2, K)] };
      if (cd)
        sideLists(
          'P2',
          '회의 개요',
          [
            { spec: { code: 'P2', area: { x: X, w: lw }, cols: [col('no', '순서', 1), col('agenda', '의제', 6)] }, rows: agendaRows, emptyText: '', cap: 8 },
            { spec: plannedSpec, rows: attendeeRows(snapshot.attendees?.planned ?? [], 'planned'), emptyText: '참석 예정자 미입력' },
          ],
          { parts, area: { x: rx, w: rw }, under: [1], alone: '회의 개요 — 안전 사례', check: { ref: 'safetyCase', field: 'safetyCase', text: snapshot.safetyCase ?? '' } },
        );
      let safetyLater = false;
      if (!cd) list(
        'P2',
        '회의 개요',
        { area: { x: X, w: lw }, cols: [col('no', '순서', 1), col('agenda', '의제', 6)] },
        agendaRows.map((row) => ({ anchors: [], row })),
        8,
        '',
        {
          after: (p) => {
            if (slides.filter((x) => x.code === 'P2').length > 1) return;
            const h = areaList(p, { code: 'P2', area: { x: rx, w: rw }, cols: [col('role', '역할', 1, K), col('name', '참석 예정자', 1.2, K)] }, attendeeRows(snapshot.attendees?.planned ?? [], 'planned'), '참석 예정자 미입력');
            const ch = calloutHeight(kit, rw, parts);
            if (h + 32 + ch > roomOf(p) - SAFE) {
              safetyLater = true;
              return;
            }
            drawCallout({ ...kit, slide: p.slide }, { x: rx, y: p.box.top / S.k + h + 32, w: rw }, parts);
          },
        },
      );
      if (safetyLater) {
        const p = page('P2', '회의 개요 — 안전 사례', []);
        const ch = drawCallout({ ...kit, slide: p.slide }, { x: X, y: p.box.top / S.k, w: BW }, parts);
        checkCallout(kit, p.no, 'P2', 'safetyCase', 'safetyCase', snapshot.safetyCase ?? '', BW, ch, roomOf(p), overflow, warnings);
      }
    }

    // P3 한눈 요약 — 요약 수 부품(B1). 강조는 한 곳: 못 끝낸 전회 조치가 있으면 그 수
    {
      const count = (st: string) => snapshot.prior.filter((x) => x.status === st).length;
      const candidates = snapshot.hazards.filter((h) => h.kind === 'new' || h.kind === 'changed').length;
      const unchanged = snapshot.hazards.filter((h) => h.kind === 'unchanged').length;
      const total = snapshot.prior.length;
      const done = count('완료');
      const open = total - done;
      const questions = snapshot.questions.length;
      const lead = `전회 조치 ${total}건 중 ${done}건 완료 · 신규·변경 후보 ${candidates}건 · 결정 필요 ${questions}건`;
      // app — 제목 자리에 두 줄 요약 문장(이 장의 「정할 것」 수). 문장이 요점 줄을 대신한다(같은 수가 요약 칸에 있다)
      const headline = summaryHeadline(D, S, questions ? [{ text: '이번 회의에서', breakLine: true }, { text: `정할 것 ${questions}건`, accent: true }, { text: '이 있어요' }] : [{ text: '이번 회의에서', breakLine: true }, { text: '새로 정할 것', accent: true }, { text: '은 없어요' }]);
      const p = page('P3', '한눈 요약', uniq([...snapshot.prior.map((x) => x.anchors), ...snapshot.hazards.map((h) => h.anchors)]), headline ? undefined : lead, headline);
      const kpis: Kpi[] = [
        { key: 'prior', label: total ? `확인 · 전회 조치 ${total}건 중 완료` : '확인 · 전회 조치', value: String(done), risk: open > 0 },
        { key: 'candidates', label: '평가 · 신규·변경 후보', value: String(candidates), risk: false },
        { key: 'questions', label: questions ? '개선 · 이번 회의에서 정할 것' : '개선 · 정할 것 없음', value: String(questions), risk: false },
      ];
      const note = `${total ? `미완료 ${count('미완료')} · 기한초과 ${count('기한초과')} · 재조치 ${count('재조치')}` : '전회 항목 없음'} · 변동 없음 ${unchanged}건 · 척도 ${snapshot.scaleName} — 회차 대비 증감은 같은 척도일 때만 비교합니다`;
      const r = drawB1({ ...kit, slide: p.slide }, kpis, { note, accentKey: open > 0 ? 'prior' : '', mutedKey: '', flowLabels: ['확인할 것', '정할 것'] });
      if (r.shrunk.length) warnings.push(`P3(${D.id}): 한 번 축소 — ${r.shrunk.join(', ')}`);
      recordChecks(p.no, 'P3', D.id, r.checks, overflow, warnings);
    }

    // P4 전회 이행 현황 — 11칸 그대로(촘촘)
    list(
      'P4',
      '전회 이행 현황',
      {
        dense: true,
        cols: [col('id', labels.heading, 0.6, K), col('hazard', '위험요인', 2.0, { dot: true }), col('frequency', '빈도', 0.45, K), col('severity', '강도', 0.45, K), col('grade', '등급', 0.8, K), col('measure', '전회 대책', 1.6), col('owner', '1차 조치자', 1.0, K), col('due', '기한', 0.95, K), col('status', '상태', 0.7, { status: true, keep: true }), col('result', '조치결과', 1.5), col('verifier', '2차 확인자', 1.0, K)],
      },
      snapshot.prior.map((x) => ({
        anchors: [x.anchors],
        row: { id: x.id, cells: [{ text: priorLabel(x) }, { text: x.hazard, bold: true }, { text: v(x.frequency) }, { text: v(x.severity) }, { text: v(x.grade) }, { text: v(x.measure) }, { text: v(x.owner) }, { text: v(x.due) }, { text: v(x.status), bold: !!x.status, color: statusTone(x.status) }, { text: v(x.result) }, { text: v(x.verifier) }] },
      })),
      6,
      '전회 항목 없음',
    );

    // P5 조치 전·후(완료 항목당 1장) — 사진 둘 · 법조 줄 · 조치 결과 목록
    {
      const done = snapshot.prior.filter((x) => x.status === '완료');
      if (!done.length) {
        const p = page('P5', '조치 전·후 — 해당 항목 없음', []);
        drawListEmpty({ ...kit, slide: p.slide }, p.box, '전회 조치 중 완료된 항목이 없어 전·후 비교 장이 없습니다');
      }
      const C = (k: DesignColorKey) => color(D, k);
      for (const it of done) {
        const p = page('P5', `조치 전·후 — ${priorLabel(it)}`, uniq([it.anchors]), `${priorLabel(it)}  ${it.hazard}`);
        const ctx = { ...kit, slide: p.slide };
        const top = p.box.top / S.k;
        const rspec: ListSpec = { code: 'P5', cols: [col('result', '조치 결과', 2), col('effect', '효과', 1), col('residual', '잔여 위험', 1), col('verifier', '확인', 1)] };
        const rrows: ListRow[] = [{ id: it.id, cells: [{ text: v(it.result) }, { text: v(it.effect) }, { text: v(it.residual) }, { text: v(it.verifier) }] }];
        const listH = listLayout(D, S, rspec, rrows).total;
        const body = D.tokens.type.body;
        const legal = `법조  ${it.legal ?? '-'}`;
        const legalH = wrapLines(legal, capacityOf(S.x(BW), S.pt(body), 1)) * body * LINE_H + 8;
        const labelH = D.tokens.type.label * 1.6;
        // 조치 결과 목록이 사진 아래 들지 않으면(사진 최소 160px) 결과 목록은 이어지는 장으로
        const split = labelH + 12 + 160 + 28 + legalH + 28 + listH > roomOf(p) - SAFE;
        const photoH = Math.max(160, roomOf(p) - SAFE - labelH - 12 - 28 - legalH - (split ? 0 : 28 + listH));
        const gap = 72;
        const bw = (BW - gap) / 2;
        const py = top + labelH + 12;
        (['before', 'after'] as const).forEach((side, i) => {
          const x = X + i * (bw + gap);
          const photo = snapshot.photos.find((ph) => ph.itemId === it.id && ph.side === side);
          const label = side === 'before' ? '조치 전' : '조치 후';
          // caption 은 머리 줄에(없으면 머리 줄 그대로)
          const cap = photo ? photoCaption(photo) : '';
          const headText = cap ? `${label} · ${cap}` : label;
          if (cap) recordChecks(p.no, 'P5', D.id, [{ ref: it.id, field: `${side}.caption`, text: headText, wIn: S.x(bw), pt: S.pt(D.tokens.type.label), lines: 1 }], overflow, warnings);
          p.slide.addText(headText, { x: S.x(x), y: S.y(top), w: S.x(bw), h: S.y(labelH), fontFace, fontSize: S.pt(D.tokens.type.label), bold: true, color: C(side === 'before' ? 'ink2' : 'ink'), valign: 'middle', margin: 0 });
          p.slide.addShape(pptx.ShapeType.line, { x: S.x(x), y: S.y(top + labelH + 4), w: S.x(bw), h: 0, line: { color: C(side === 'before' ? 'line' : 'rule'), width: S.pt(side === 'before' ? 1 : 2) } });
          if (photo) placeImage(ctx, photoImage(photo), { x, y: py, w: bw, h: photoH }, photoAlt(label, it.hazard?.trim() || it.id, photo), side);
          else
            p.slide.addText('사진 없음', { x: S.x(x), y: S.y(py), w: S.x(bw), h: S.y(photoH), fontFace, fontSize: S.pt(D.tokens.type.label), align: 'center', valign: 'middle', color: C('ink2'), fill: { color: C('surface') }, line: { color: C('line'), width: Math.max(0.5, S.pt(1)), dashType: 'dash' }, margin: 0 });
        });
        p.slide.addText('▶', { x: S.x(X + bw), y: S.y(py + photoH / 2 - 30), w: S.x(gap), h: S.y(60), fontFace, fontSize: S.pt(D.tokens.type.label), color: C('accentText'), align: 'center', valign: 'middle', margin: 0 });
        const ly = py + photoH + 28;
        p.slide.addText(
          [
            { text: '법조  ', options: { bold: true, color: C('caution') } },
            { text: it.legal ?? '-', options: { color: C('ink') } },
          ],
          { x: S.x(X), y: S.y(ly), w: S.x(BW), h: S.y(legalH), fontFace, fontSize: S.pt(body), valign: 'top', margin: 0 },
        );
        if (!split) drawList(ctx, { ...p.box, top: S.y(ly + legalH + 28) }, rspec, rrows);
        else list('P5', `조치 전·후 — ${priorLabel(it)} 조치 결과`, rspec, [{ anchors: [it.anchors], row: rrows[0] }], 1, '');
      }
    }

    // P6 신규·변경 후보 — 목록 카드(신규/변경 · 위험성 · 원인→결과 · 대책 3종 · ID·출처)
    list(
      'P6',
      '신규·변경 후보',
      { dense: true, stripe: true, cols: [col('kind', '구분', 0.7, { status: true }), col('situation', '위험', 2.2, { dot: true }), col('risk', '위험성', 1.4), col('cause', '원인 → 결과', 2.0), col('measures', '대책', 2.6), col('id', `${labels.heading}·출처`, 1.3)] },
      changedHazards(snapshot)
        .map((h) => {
          const m = h.measures ?? {};
          const ms = ([['기술', m.technical], ['교육', m.education], ['관리', m.management]] as const).filter(([, t]) => t).map(([k, t]) => `${k}: ${t}`).join(' / ');
          return {
            anchors: [h.anchors],
            row: {
              id: h.id,
              cells: [
                { text: h.kind === 'new' ? '신규' : '변경', bold: true, color: h.kind === 'new' ? 'accentText' : 'caution' },
                { text: h.situation, bold: true },
                { text: `빈도 ${h.frequency ?? '-'} × 강도 ${h.severity ?? '-'} = ${risk(h.frequency, h.severity) ?? '-'}  ·  ${h.grade ?? '-'}${residualSuffix(cd, h, true)}` },
                { text: `${v(h.cause)} → ${v(h.consequence)}` },
                { text: ms || '-' },
                { text: `${shownId(h)}  ·  출처 ${h.sourceType ?? '-'}${h.tags?.length ? `  ·  ${h.tags.join('·')}` : ''}` },
              ],
            },
          };
        }),
      4,
      '이번 회차 신규·변경 위험요인 후보가 없습니다',
    );
    // P6 빈도·강도 점 척도(위험 4건까지 표, 5건부터 두 단 카드) — 보이는 기본 프리셋만. 대책 뒤 줄은 residualOf 를 넘을 때만, 알약 = 등급 글 그대로
    if (cd) {
      const hz6 = changedHazards(snapshot);
      const am = new Map(hz6.map((h) => [h.id, h.anchors]));
      const title = '빈도·강도로 본 위험요인';
      const lead = '채운 점의 수가 빈도·강도 값입니다.';
      scalePages({
        kit,
        code: 'P6',
        pillCaption: '위험성',
        warnings,
        roomPx: bodyRoomFor(D, S, { title: `${title} (9/9)`, lead, grow: true }) - SAFE,
        entries: hz6.map((h) => {
          const after = residualOf(h).show;
          return {
            id: h.id,
            name: h.situation || '-',
            states: [{ when: '대책 전' as const, f: h.frequency, s: h.severity }, ...(after ? [{ when: '대책 뒤' as const, f: h.residualFrequency, s: h.residualSeverity }] : [])],
            ...(h.grade?.trim() ? { pill: { text: h.grade, tone: 'ink' as const } } : {}),
          };
        }),
        newPage: (pi, n, ids) => page('P6', titled(title, pi, n), uniq(ids.map((id) => am.get(id))), lead),
      });
    }
    // P6 현장 사진 — 목록에 실린 위험요인의 사진(side site)을 두 장씩
    {
      const hz = new Map(snapshot.hazards.map((h) => [h.id, h]));
      const lead = '신규·변경 후보 위험요인의 현장 사진';
      drawSitePages(
        siteShown,
        (pi, n, ps) => {
          const p = page('P6', titled('현장 사진', pi, n), uniq(ps.map((x) => hz.get(x.id)?.anchors)), lead, undefined, true);
          return { slide: p.slide, no: p.no, box: designSiteBox(kit, p.box, SAFE) };
        },
        designSiteStyle(kit),
        (no, checks, note) => {
          recordChecks(no, 'P6', D.id, checks, overflow, warnings);
          if (note) warnings.push(`P6(${D.id}) ${no}장: ${note}`);
        },
      );
    }

    // P7 근로자 의견
    list(
      'P7',
      '근로자 의견',
      { cols: [col('id', labels.heading, 1.0), col('from', '의견자', 2.0), col('text', '의견', 5.0), col('relatedIds', `관련 ${labels.heading}`, 1.8)] },
      snapshot.opinions.map((o) => ({ anchors: [o.anchors], row: { id: o.id, cells: [{ text: o.id }, { text: o.from, bold: true }, { text: o.text }, { text: v((o.relatedIds ?? []).map(labels.reference).join(', ')) }] } })),
      8,
      '의견 없음',
    );
  }

  // P8 회차 대비 변화 — 같은 척도 ID 일 때만 증감(값은 기본 출력과 같은 함수)
  const changes: MeetingChange[] = [];
  if (pre) {
    const comparisons = priorChanges(snapshot);
    const numbered = comparisons.some(({ p, cur }) => p.displayId?.trim() || cur?.displayId?.trim());
    const items: Item[] = comparisons.map(({ p, cur, pr, cr, delta }) => {
      changes.push({ id: p.id, priorRisk: pr, currentRisk: cr, delta });
      const num = typeof delta === 'number';
      return {
        anchors: [p.anchors, cur?.anchors],
        row: {
          id: p.id,
          cells: [
            { text: priorLabel(p, cur) },
            { text: p.hazard, bold: true },
            { text: v(pr !== null ? `${pr} (${p.grade ?? '-'})` : p.grade) },
            { text: v(cr !== null ? `${cr} (${cur?.grade ?? '-'})` : cur?.grade) },
            num ? { text: delta > 0 ? `▲ +${delta}` : delta < 0 ? `▼ ${delta}` : '0', bold: delta !== 0, color: delta > 0 ? 'negative' : delta < 0 ? 'positive' : 'ink2' } : { text: String(delta), color: 'ink2' },
            { text: p.scaleId === snapshot.scaleId ? snapshot.scaleName : `전회 ${p.scaleId ?? '미상'}` },
          ],
        },
      };
    });
    list('P8', '회차 대비 변화', { cols: [col('id', labels.heading, numbered ? 2.0 : 1.0), col('hazard', '위험요인', 3.6, { dot: true }), col('priorRisk', '전회 위험도', 1.6), col('currentRisk', '현재 위험도', 1.6), col('delta', '증감', 1.4, { status: true }), col('scale', '척도', 2.2)] }, items, 10, '비교 항목 없음');

    // P9 결정 필요 사항 — 결정 칸은 회의에서 적는 빈칸
    const refMap = new Map<string, string[] | undefined>([...snapshot.prior.map((x) => [x.id, x.anchors] as [string, string[] | undefined]), ...snapshot.hazards.map((h) => [h.id, h.anchors] as [string, string[] | undefined])]);
    list(
      'P9',
      '결정 필요 사항',
      { cols: [col('id', labels.heading, 1.0), col('question', '질문', 4.0), col('targetIds', `대상 ${labels.heading}`, 1.6), col('options', '선택지', 2.4), col('decision', '결정(회의에서 적는다)', 2.5)] },
      snapshot.questions.map((q) => ({
        anchors: [q.anchors, ...(q.targetIds ?? []).map((t) => refMap.get(t))],
        row: { id: q.id, cells: [{ text: q.id }, { text: q.question, bold: true }, { text: v((q.targetIds ?? []).map(labels.reference).join(', ')) }, { text: v((q.options ?? []).join(' / ')) }, { text: '' }] },
      })),
      8,
      '결정 필요 사항 없음',
    );

    const review = currentReviewRows(snapshot, labels.reference);
    if (review.length) {
      list('P9', '이번 회차 위험과 대책', reviewSpec(labels.heading), review, ROWS_PER_SLIDE.P9, '', { ownTitle: true });
    }

    // P10 근거 목록
    list('P10', '근거 목록', { cols: [col('id', '근거 ID', 2.0), col('source', '출처', 5.0), col('location', '위치', 3.0)] }, snapshot.anchors.map((a) => ({ anchors: [[a.id]], row: { id: a.id, cells: [{ text: a.id, bold: true }, { text: v(a.source) }, { text: v(a.location) }] } })), 14, '근거 없음');
  }

  let carryOver: PriorItem[] | undefined;
  if (!pre) {
    const hzMap = new Map(snapshot.hazards.map((h) => [h.id, h]));
    const prMap = new Map(snapshot.prior.map((x) => [x.id, x]));
    const refAnchors = (id: string) => uniq([prMap.get(id)?.anchors, hzMap.get(id)?.anchors]);
    const hazardOf = (id: string, given?: string) => given ?? hzMap.get(id)?.situation ?? prMap.get(id)?.hazard;
    const actions = actionsByDue(snapshot);

    // F1 표지
    cover('F1', '회의 후 확정본', [
      ['회차', snapshot.cycle],
      ['확정 버전', badge],
      ['다음 적용기간', v(snapshot.nextPeriod)],
      ['사업장', snapshot.site],
      ['실제 회의일', v(snapshot.actualMeetingDate)],
      ['데이터 기준일', snapshot.basisDate],
      ['작성자', v(snapshot.author)],
    ]);

    // F2 참석 — 예정 / 실제 두 목록 + 근로자대표 참여 상자(참여 = 긍정색, 불참 = 부정색)
    // editorial·consulting 은 두 목록을 나란히 장을 나눠 「참석 (1/2)」로 잇고, 참여 상자는 끝 장 남은 자리에(들지 않으면 이어지는 장). 숨김 프리셋은 그대로 한 장
    {
      const gap = 48;
      const half = (BW - gap) / 2;
      const rep = representativeParticipation(snapshot.attendees);
      const repParts: CalloutPart[] = [{ text: participationLabel(rep), bold: true, tone: rep === null ? 'ink2' : rep ? 'positive' : 'negative' }];
      const lists = (['planned', 'actual'] as const).map((k, i) => {
        const label = k === 'planned' ? '참석 예정' : '실제 참석';
        const spec: ListSpec = { code: 'F2', area: { x: X + i * (half + gap), w: half }, cols: [col('role', '역할', 1, K), col('name', label, 1.2, K)] };
        return { label, spec, rows: attendeeRows(snapshot.attendees?.[k] ?? [], k) };
      });
      if (cd) sideLists('F2', '참석', lists.map((x) => ({ spec: x.spec, rows: x.rows, emptyText: `${x.label} 미입력` })), { parts: repParts, area: { x: X, w: BW }, under: [0, 1] });
      else {
        const p = page('F2', '참석', []);
        const hs = lists.map((x) => areaList(p, x.spec, x.rows, `${x.label} 미입력`));
        drawCallout({ ...kit, slide: p.slide }, { x: X, y: p.box.top / S.k + Math.max(...hs) + 32, w: BW }, repParts);
      }
    }

    // F3 확정 결정
    list(
      'F3',
      '확정 결정',
      { cols: [col('id', labels.heading, 1.0), col('questionId', '질문 ID', 1.0), col('targetIds', `대상 ${labels.heading}`, 1.6), col('decision', '결정', 4.0), col('reason', '사유', 4.0)] },
      (snapshot.decisions ?? []).map((d) => ({ anchors: [d.anchors, ...(d.targetIds ?? []).map(refAnchors)], row: { id: d.id, cells: [{ text: labels.rowId(d.id, d.targetIds) }, { text: v(d.questionId) }, { text: v((d.targetIds ?? []).map(labels.reference).join(', ')) }, { text: d.decision, bold: true }, { text: v(d.reason) }] } })),
      8,
      '확정 결정 없음',
    );

    // F4 조치 계획(기한순)
    list(
      'F4',
      '조치 계획',
      { dense: true, cols: [col('id', labels.heading, 1.0, K), col('targetId', `대상 ${labels.heading}`, 0.9, K), col('hazard', '위험요인', 2.4, { dot: true }), col('measure', '대책', 3.2), col('owner', '1차 조치자', 1.6, K), col('due', '기한', 1.0, K), col('verifier', '2차 확인자', 1.8, K)] },
      actions.map((a) => {
        const tid = a.targetId ?? a.id;
        return { anchors: [a.anchors, refAnchors(tid)], row: { id: a.id, cells: [{ text: labels.rowId(a.id, [tid]) }, { text: labels.reference(tid) }, { text: v(hazardOf(tid, a.hazard)), bold: true }, { text: a.measure }, { text: v(a.owner) }, { text: v(a.due) }, { text: v(a.verifier) }] } };
      }),
      6,
      '조치 계획 없음',
    );

    // F4 뒤 — 현장 사진 · 조치 전·후(기본 판과 같은 자리·같은 꼴)
    {
      const rec = (no: number, checks: SiteCheck[], note?: string) => {
        recordChecks(no, 'F4', D.id, checks, overflow, warnings);
        if (note) warnings.push(`F4(${D.id}) ${no}장: ${note}`);
      };
      drawSitePages(
        plan.site,
        (pi, n, ps) => {
          const p = page('F4', titled('현장 사진', pi, n), uniq(ps.map((x) => hzMap.get(x.id)?.anchors)), '신규·변경 위험요인의 현장 사진', undefined, true);
          return { slide: p.slide, no: p.no, box: designSiteBox(kit, p.box, SAFE) };
        },
        designSiteStyle(kit),
        rec,
      );
      for (const ba of plan.beforeAfter)
        drawSitePages(
          ba.shots,
          () => {
            const p = page('F4', `조치 전·후 — ${priorLabel(ba.item)}`, uniq([ba.item.anchors]), `${priorLabel(ba.item)}  ${ba.item.hazard}`, undefined, true);
            return { slide: p.slide, no: p.no, box: designSiteBox(kit, p.box, SAFE) };
          },
          designSiteStyle(kit),
          rec,
        );
    }

    // F5 보류·재평가
    list(
      'F5',
      '보류·재평가',
      { cols: [col('id', labels.heading, 1.0, K), col('hazard', '위험요인', 3.6, { dot: true }), col('reason', '보류 사유', 4.0), col('reevaluateBy', '재평가 기한', 1.8, K)] },
      (snapshot.deferred ?? []).map((d) => ({ anchors: [d.anchors, refAnchors(d.id)], row: { id: d.id, cells: [{ text: labels.reference(d.id) }, { text: v(hazardOf(d.id, d.hazard)), bold: true }, { text: d.reason }, { text: v(d.reevaluateBy) }] } })),
      8,
      '보류 항목 없음',
    );

    // F6 우수 사례(선택 — 없으면 장을 만들지 않는다)
    const best = snapshot.bestPractices ?? [];
    if (best.length)
      list('F6', '우수 사례', { cols: [col('id', labels.heading, 1.0), col('title', '사례', 2.8), col('text', '내용', 6.4)] }, best.map((b) => ({ anchors: [b.anchors], row: { id: b.id, cells: [{ text: b.id }, { text: b.title, bold: true }, { text: b.text }] } })), 6, '');

    // F7 다음 회차로 넘길 목록 — 값은 기본 출력과 같은 함수
    carryOver = carryOverOf(snapshot, actions, warnings);
    if (cd && carryOver.length) concl.F7 = `다음 회차로 넘길 것 ${carryOver.length}건`;
    list(
      'F7',
      '다음 회차로 넘길 목록',
      { cols: [col('id', labels.heading, 1.2, K), col('hazard', '위험요인', 3.0, { dot: true }), col('measure', '대책·비고', 3.2), col('due', '기한', 1.0, K), col('status', '상태', 1.0, { status: true, keep: true }), col('scaleId', '척도', 1.2, K)] },
      carryOver.map((x) => ({ anchors: [x.anchors], row: { id: x.id, cells: [{ text: carryLabel(snapshot, x) }, { text: x.hazard, bold: true }, { text: v(x.measure ?? x.result) }, { text: v(x.due) }, { text: v(x.status), bold: true, color: statusTone(x.status) }, { text: x.scaleId ?? '미상' }] } })),
      10,
      '이월 항목 없음',
    );

    // F8 근거·버전 — 버전 줄(상자) + 근거 목록
    const ver = `확정 버전 ${badge} · revision ${snapshot.revision ?? '-'} · template ${MEETING_TEMPLATE_VERSION} · 척도 ${snapshot.scaleName}(${snapshot.scaleId})`;
    const verH = calloutHeight(kit, BW, [{ text: ver }], D.tokens.type.note);
    list(
      'F8',
      '근거·버전',
      { cols: [col('id', '근거 ID', 2.0), col('source', '출처', 5.0), col('location', '위치', 3.0)] },
      snapshot.anchors.map((a) => ({ anchors: [[a.id]], row: { id: a.id, cells: [{ text: a.id, bold: true }, { text: v(a.source) }, { text: v(a.location) }] } })),
      12,
      '근거 없음',
      { offsetPx: verH + 24, after: (p) => drawCallout({ ...kit, slide: p.slide }, { x: X, y: p.box.top / S.k, w: BW }, [{ text: ver, tone: 'ink2' }], { px: D.tokens.type.note }) },
    );
  }

  const out = await pptx.write({ outputType: 'arraybuffer' });
  return { ok: true, bytes: new Uint8Array(out as ArrayBuffer), slides, overflowEstimates: overflow, ...(pre ? { changes } : { carryOver }), warnings };
}

/** 값이 undefined 인 키를 뺀다(이월 목록을 prior[] 입력으로 깔끔하게) */
function compact<T extends object>(o: T): T {
  const out = {} as T;
  for (const [k, v] of Object.entries(o)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  return out;
}
