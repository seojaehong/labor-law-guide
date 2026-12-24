// 회의 결과 전파본 — 확정된 회의 스냅숏(회의 덱 final 과 같은 입력)을 근로자에게 전하는 덱으로 다시 그린다(전파 덱 3종 중 2).
// 근거: 법 제36조④ 전단(평가 결과 공유) · 규칙 제37조의3 2호(이행 결과 포함) · 고시 제17조(공유 방법).
// 문장은 스냅숏 원문 그대로(지어 쓰지 않음). 확인 서명란은 빈칸. fs·네트워크 없음.
// 디자인 프리셋(design)을 고르면 전 장이 프리셋 부품 배치로 — 숨김 5종은 B1·B3 이 design/parts, B2·B4~B7 이 design/lists(대책 장 문법).
// 보이는 기본 프리셋(editorial·consulting)은 맨 앞 회의일·의견 장(B0), 대책 장 = 기한별 열 + 위험요인별 조치 계획(design/special), 나머지는 design/lists. 글 언어 ko-KR.
// 고르지 않으면 지금 출력 그대로(먹색 MEETING_THEME, 슬라이드 XML 이 같음 — 시험으로 고정).
import PptxGenJS from 'pptxgenjs';
import { MEETING_THEME } from './meeting-theme';
import { capacityOf, changedHazards, meetingPhotoPlan, readMeetingSnapshot, textUnits, type MeetingSnapshot, type OverflowEstimate } from './meeting';
import { broadcastKpis, designValueError, designScale, getDeckDesign, isDesignId, type DeckDesign, type DesignId, type DesignScale } from './design/index';
import { drawHead, type HeadBox } from './design/head';
import { drawB1, drawB3Page, type ActionItem, type TextCheck } from './design/parts';
import { b3PageLayout } from './design/b3-geometry';
import { nativeTableLayout } from './design/native-table';
import { koSlide } from './design/lang';
import { drawListEmpty, drawSign, shortId, tableRowBudget, type ListRow, type ListSpec } from './design/lists';
import { listPages, roomPxOf, statusTone } from './design/deck';
import { blankDecisionWarnings, broadcastConclusions, hasDecisionText, isConclusionDesign, residualOf, residualSuffix, residualTotal, residualTotalWarnings, residualWarnings, type Conclusions } from './design/conclusion';
import { STEP_OFFSET, actionPlan, dateQuoteOf, drawDateQuote, drawDeadlinePage, drawSteps, fitDateQuote, meetingDateOf, planDeadlines } from './design/special';
import { deckOptErrors, neutralDocProps } from './deck-common';
import { designSiteBox, designSiteStyle, drawSitePages, type SiteShot } from './site-photos';

export const BROADCAST_TEMPLATE_VERSION = 'broadcast-v0';

export interface BroadcastOptions {
  /** 공유 확인 서명란 행 수 1~30. 기본 12 */
  signatureRows?: number;
  /** 글꼴. 기본 「맑은 고딕」 */
  fontFace?: string;
  /** 판형. 기본 A4 가로 — 단 design 을 고르고 판형을 주지 않으면 16:9 */
  layout?: 'A4' | '16:9';
  /** 디자인 프리셋. 미지정이면 지금 출력 그대로 */
  design?: DesignId;
}

export interface BroadcastSlideInfo {
  no: number;
  code: string;
  title: string;
}

export interface OpinionResult {
  opinionId: string;
  /** 이어진 결정 원문(여럿이면 「 / 」로). 없으면 「이번 회의에서 결정 없음」 */
  result: string;
  decisionIds: string[];
}

export interface BroadcastPptxResult {
  ok: boolean;
  bytes?: Uint8Array;
  slides: BroadcastSlideInfo[];
  opinionResults: OpinionResult[];
  overflowEstimates: OverflowEstimate[];
  warnings: string[];
  errors?: string[];
}

const T = MEETING_THEME;
const NO_DECISION = '이번 회의에서 결정 없음';
const ROWS = { B2: 6, B3: 7, B4: 6, B5: 8, B6: 7 } as const;

function paginate<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  if (!out.length) out.push([]);
  return out;
}

/** 의견 → 결정: 의견의 relatedIds 와 결정의 targetIds 가 겹치거나, 결정의 질문이 그 대상을 가리키면 이어진 것으로 본다 */
export function opinionResultsOf(s: MeetingSnapshot): OpinionResult[] {
  const qTargets = new Map((s.questions ?? []).map((q) => [q.id, q.targetIds ?? []]));
  return (s.opinions ?? []).map((o) => {
    const rel = new Set(o.relatedIds ?? []);
    const hit = (s.decisions ?? []).filter((d) => {
      const targets = [...(d.targetIds ?? []), ...(d.questionId ? (qTargets.get(d.questionId) ?? []) : [])];
      return targets.some((t) => rel.has(t));
    });
    return { opinionId: o.id, result: hit.length ? hit.map((d) => d.decision).join(' / ') : NO_DECISION, decisionIds: hit.map((d) => d.id) };
  });
}

/**
 * 대책 목록을 장으로 나눈다 — 넘침 순서: 한 장 한도(maxItems) 안이고 높이도 들면 그대로 → 아니면 한 번만 축소(shrunkMaxItems)
 * → 그래도 넘으면 장마다 「외 N건」 칸을 두고 다음 장으로. 말줄임 없음(모든 대책이 어느 장엔가 실린다).
 * fits(장, 「외 N건」 칸 있음, 축소) — 늘린 칸 높이까지 넣어 그 장이 본문 높이에 드는지. 없으면 건수로만 나눈다.
 * 한 건만으로도 높이를 넘으면 그 한 건을 한 장에 싣는다(넘침 후보로 남는다).
 */
export function planDesignB3<T>(
  items: T[],
  maxItems: number,
  shrunkMaxItems: number,
  fits: (page: T[], more: boolean, shrunk: boolean) => boolean = () => true,
): { shrunk: boolean; pages: { items: T[]; more: number }[] } {
  if (items.length <= maxItems && fits(items, false, false)) return { shrunk: false, pages: [{ items, more: 0 }] };
  const cap = Math.max(2, shrunkMaxItems);
  const pages: { items: T[]; more: number }[] = [];
  let rest = items;
  while (rest.length) {
    if (rest.length <= cap && fits(rest, false, true)) {
      pages.push({ items: rest, more: 0 });
      break;
    }
    if (rest.length === 1) {
      pages.push({ items: rest, more: 0 });
      break;
    }
    let k = Math.min(cap - 1, rest.length - 1);
    while (k > 1 && !fits(rest.slice(0, k), true, true)) k--;
    // 한 건에 「외 N건」 칸까지는 안 들면 그 칸을 빼고 한 건만 싣는다(장 제목의 (n/m) 으로 이어짐을 알린다)
    const more = k === 1 && !fits(rest.slice(0, 1), true, true) ? 0 : rest.length - k;
    pages.push({ items: rest.slice(0, k), more });
    rest = rest.slice(k);
  }
  return { shrunk: true, pages };
}

export async function makeBroadcastPptx(snapshot: MeetingSnapshot, opts: BroadcastOptions = {}): Promise<BroadcastPptxResult> {
  const fail = (errors: string[]): BroadcastPptxResult => ({ ok: false, slides: [], opinionResults: [], overflowEstimates: [], warnings: [], errors });
  if (!snapshot || typeof snapshot !== 'object') return fail(['snapshot 은 객체여야 한다']);
  if ((snapshot as MeetingSnapshot).status?.label !== '확정') return fail(['전파본은 확정된 회의 스냅숏(status 확정)에서만 만든다 — 초안을 근로자에게 전하지 않는다']);
  const signatureRows = opts.signatureRows ?? 12;
  if (!Number.isInteger(signatureRows) || signatureRows < 1 || signatureRows > 30) return fail(['signatureRows 는 1~30']);
  if (opts.design !== undefined && !isDesignId(opts.design)) return fail([designValueError(opts.design)]);
  const optErrors = deckOptErrors(opts);
  if (optErrors.length) return fail(optErrors);
  // 생략 가능한 목록은 주지 않았을 때만 빈 배열 — 배열이 아닌 값을 덮으면 「위험 없음」 확정본이 나간다. 모양 검사는 readMeetingSnapshot 이 한다
  const s: MeetingSnapshot = { ...snapshot };
  for (const k of ['prior', 'hazards', 'photos', 'opinions', 'questions', 'anchors'] as const) if (s[k] === undefined || s[k] === null) (s as unknown as Record<string, unknown[]>)[k] = [];
  // 사진은 회의 덱과 같은 검사로 한 번 읽는다 — 현장 사진은 B2 뒤, 조치 전·후는 B5 뒤에 싣고 못 싣는 사진은 경고
  const read = readMeetingSnapshot(s, 'final');
  if (read.errors.length) return fail(read.errors);
  if (read.photos.length) s.photos = read.photos;
  const plan = meetingPhotoPlan(s, '신규·변경 위험요인이 아니라 덱에 실리지 않는다');

  const D: DeckDesign | null = opts.design ? getDeckDesign(opts.design) : null;
  const fontFace = opts.fontFace ?? T.fonts.fallback;
  const warnings: string[] = [...plan.warnings];
  const pptx = new PptxGenJS();
  const countRows = tableRowBudget();
  neutralDocProps(pptx, '위험성평가 결과 전파');
  let W = 11.69;
  let H = 8.27;
  if (opts.layout === '16:9' || (D && opts.layout === undefined)) {
    pptx.layout = 'LAYOUT_WIDE';
    W = 13.33;
    H = 7.5;
  } else {
    pptx.defineLayout({ name: 'A4_LANDSCAPE', width: W, height: H });
    pptx.layout = 'A4_LANDSCAPE';
  }
  const S: DesignScale | null = D ? designScale(W, H) : null;
  const X0 = D && S ? S.x(D.head.left) : 0.45;
  const contentW = D && S ? S.x(D.head.right - D.head.left) : W - X0 * 2;
  const slides: BroadcastSlideInfo[] = [];
  const overflow: OverflowEstimate[] = [];
  // 기본 출력(먹색) 표 색·글자. 프리셋 판은 장마다 design/ 부품이 프리셋 토큰으로 그린다
  const P = { headFill: T.table.headerFill, headText: T.colors.primary, text: T.colors.text, muted: T.colors.muted, line: T.colors.line, rule: T.colors.primary, accent: T.colors.accent, band: T.colors.band };
  const BODY = T.typeScale.body + 2; // 근로자가 읽는 글 — 회의 덱 표보다 크게
  const NONE = { type: 'none' as const };
  const INNER = { type: 'solid' as const, pt: T.table.innerLinePt, color: P.line };
  const RULE = { type: 'solid' as const, pt: T.table.ruleLinePt, color: P.rule };
  // 보이는 기본 프리셋(editorial·consulting)만 — 결론 제목(입력에서 센 수) · 대책 뒤 점수 · 특수 장. 숨김 프리셋·미지정은 빈 값(출력 그대로)
  const cd = isConclusionDesign(D);
  const meetingDay = s.actualMeetingDate ?? s.meetingDate ?? s.basisDate;
  const metaLine = `위험성평가 회의 결과 안내  ·  ${s.cycle}  ·  ${cd ? meetingDateOf(s).meta : `회의 ${meetingDay}`}`;
  const footLeft = `${s.site}  ·  위험성평가 결과 공유`;
  const footRight = (no: number) => `데이터 기준 ${s.basisDate} · 확정 v${(s.status as { version: number }).version} · ${BROADCAST_TEMPLATE_VERSION}   ${no}`;
  const defaultBox: HeadBox = { left: X0, right: X0 + contentW, top: 1.6, bottom: H - 0.6, titleShrunk: false, titleFits: true };

  // extra.photo = 사진 장 · extra.plain = 같은 코드라도 결론 제목이 맞지 않는 장(조치 계획 표) — 결론 제목 없이 그 장의 제목 그대로
  const newSlide = (code: string, title: string, lead?: string, extra: { metaSuffix?: string; headline?: { text: string; accent?: boolean; breakLine?: boolean }[]; photo?: boolean; plain?: boolean } = {}) => {
    const added = pptx.addSlide();
    // 프리셋 판은 전 장 글 언어 ko-KR(낱말 사이 줄바꿈). 기본 출력은 그대로
    const slide = D ? koSlide(added) : added;
    const no = slides.length + 1;
    slides.push({ no, code, title });
    if (D && S) {
      const box = drawHead(pptx, slide, D, S, { no, meta: metaLine + (extra.metaSuffix ?? ''), title, lead, fontFace, footLeft, footRight: footRight(no), headline: extra.headline, conclusion: extra.photo || extra.plain ? undefined : concl[code] });
      if (!box.titleFits) warnings.push(`${code}(${D.id}): 제목 「${title}」 이 한 번 줄여도 한 줄에 들지 않음`);
      return { slide, no, box };
    }
    slide.background = { color: T.colors.bg };
    slide.addText(metaLine, { x: X0, y: 0.28, w: W - 0.9, h: 0.28, fontFace, fontSize: T.typeScale.kicker, bold: true, color: T.colors.accent, charSpacing: 0.5 });
    slide.addText(title, { objectName: 'title', x: X0, y: 0.55, w: W - 0.9, h: 0.6, fontFace, fontSize: T.typeScale.title + 2, bold: true, color: T.colors.primary });
    if (lead) slide.addText(lead, { x: X0, y: 1.12, w: contentW, h: 0.34, fontFace, fontSize: T.typeScale.lead, color: T.colors.muted });
    slide.addShape(pptx.ShapeType.line, { x: X0, y: H - 0.5, w: contentW, h: 0, line: { color: T.colors.line, width: 0.5 } });
    slide.addText(footLeft, { x: X0, y: H - 0.46, w: contentW / 2, h: 0.28, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted });
    slide.addText(footRight(no), {
      x: X0 + contentW / 2, y: H - 0.46, w: contentW / 2, h: 0.28, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted, align: 'right',
    });
    return { slide, no, box: defaultBox };
  };
  const fit = (ratio: number[]) => {
    const sum = ratio.reduce((a, b) => a + b, 0);
    return ratio.map((r) => (r / sum) * contentW);
  };
  const c = (v: string | number | undefined | null) => ({ text: v === undefined || v === null || v === '' ? '-' : String(v) });
  const head = (labels: string[]) => labels.map((t) => ({ text: t, options: { bold: true, fill: { color: P.headFill }, color: P.headText, align: 'center' } }));
  const tableMargin = [4, 6, 4, 6];
  const table = (slide: ReturnType<typeof pptx.addSlide>, rows: { text: string; options?: Record<string, unknown> }[][], colW: number[], y = 1.6) => {
    const styled = rows.map((row, ri) =>
      row.map((cell) => ({ ...cell, options: { color: P.text, margin: tableMargin, ...cell.options, border: [ri <= 1 ? RULE : INNER, NONE, ri === 0 || ri === rows.length - 1 ? RULE : INNER, NONE] } })),
    );
    slide.addTable(styled as never, { x: X0, y, w: colW.reduce((a, b) => a + b, 0), colW, fontFace, fontSize: BODY, valign: 'middle' });
  };
  const emptyNote = (slide: ReturnType<typeof pptx.addSlide>, text: string, y = 1.75) =>
    slide.addText(text, { x: X0, y, w: contentW, h: 0.7, fontFace, fontSize: BODY, color: P.muted, align: 'center', valign: 'middle', fill: { color: P.band } });
  const check = (no: number, code: string, ref: string, field: string, text: string | undefined, widthIn: number, maxLines: number) => {
    if (!text) return;
    const capacity = capacityOf(widthIn, BODY, maxLines);
    if (textUnits(text) > capacity) overflow.push({ slide: no, code, ref, field, chars: text.length, capacity });
  };
  const checkParts = (no: number, code: string, list: TextCheck[]) => {
    const over: string[] = [];
    for (const k of list) {
      if (!k.text) continue;
      const capacity = capacityOf(k.wIn, k.pt, k.lines);
      if (textUnits(k.text) > capacity) {
        overflow.push({ slide: no, code, ref: k.ref, field: k.field, chars: k.text.length, capacity });
        over.push(`${k.ref}.${k.field}`);
      }
    }
    // 넘침 1단계(축약 표시) — 글은 자르지 않고 어느 칸이 넘치는지만 알린다
    if (over.length && D) warnings.push(`${code}(${D.id}) ${no}장: ${over.join('·')} 글이 칸보다 길다 — 원문은 그대로 실었으니 입력에서 줄여 주세요`);
  };

  const changed = changedHazards(s);
  const actions = s.actions ?? [];
  const deferred = s.deferred ?? [];
  const opinionResults = opinionResultsOf(s);
  const situationOf = new Map(s.hazards.map((h) => [h.id, h.situation]));
  const priorOf = new Map(s.prior.map((p) => [p.id, p.hazard]));
  // 보이는 기본 프리셋은 빈 결정 글을 결정으로 보지 않는다(결론 제목·요약 수·의견 처리 표 같은 기준). 돌려주는 opinionResults 는 입력 그대로
  const shownResults = cd ? opinionResultsOf({ ...s, decisions: (s.decisions ?? []).filter(hasDecisionText) }) : opinionResults;
  const decided = shownResults.filter((o) => o.decisionIds.length).length;
  const concl: Conclusions = cd ? broadcastConclusions(s, decided, shownResults.length) : {};
  // 대책 뒤 점수를 못 실은 이유 — B2 는 그 장에 실린 위험만, 합계가 빠진 이유는 B1
  if (cd) warnings.push(...residualWarnings('B2', D!.id, changed), ...residualTotalWarnings('B1', D!.id, s.hazards), ...blankDecisionWarnings('B4', D!.id, s.decisions));

  // B0 회의일·근로자 의견(큰 날짜·인용) — 보이는 기본 프리셋만, 글이 있는 의견이 있을 때만.
  // 인용 = 대책 대상에 걸린 첫 의견(없으면 첫 의견) 원문 · 회의일 = 실제 → 예정(기준일은 쓰지 않음) · 대책 = 고른 위험 하나의 대책(이른 기한부터, 못 실은 것은 노트)
  if (cd && D && S) {
    const q = dateQuoteOf({ ...s, actions });
    if (q) {
      const room = roomPxOf(D, S, false);
      const L = fitDateQuote(D, S, q, room);
      if (L) {
        const { slide, box } = newSlide('B0', '회의일과 근로자 의견');
        drawDateQuote({ pptx, slide, d: D, s: S, fontFace }, box, L, room);
        const rest = q.measureNotes.slice(L.shown.length);
        if (rest.length) (slide as unknown as { addNotes(t: string): void }).addNotes(['이 장에 싣지 못한 대책(기한 순)', ...rest].join('\n'));
      } else warnings.push(`B0(${D.id}): 회의일·의견·적용 기간·대책 글이 길어 회의일·의견 장 한 장에 들지 않아 이 장을 싣지 않았다 — 의견 원문은 B4 에 있다`);
    }
  }

  // B1 한눈 요약 — 큰 숫자 4개
  if (D && S) {
    const kpis = broadcastKpis(s, decided, shownResults.length);
    const headline = D.slots.B1.part === 'chip-grid' ? [{ text: '이번 회의에서', breakLine: true }, { text: `대책 ${actions.length}개`, accent: true }, { text: '를 정했어요' }] : undefined;
    const { slide, no } = newSlide('B1', '이번 회의에서 정한 것', undefined, { metaSuffix: s.nextPeriod ? `  ·  다음 적용기간 ${s.nextPeriod}` : '', headline });
    // 위험도 합계(대책 전 → 대책 뒤) — 위험요인 전부가 표시 조건을 넘을 때만
    const riskTotal = cd ? residualTotal(s.hazards).total : null;
    const r = drawB1({ pptx, slide, d: D, s: S, fontFace }, kpis, riskTotal ? { riskTotal } : {});
    if (r.shrunk.length) warnings.push(`B1(${D.id}): 한 번 축소 — ${r.shrunk.join(', ')}`);
    checkParts(no, 'B1', r.checks);
  } else {
    const { slide } = newSlide('B1', '이번 회의에서 정한 것', `${s.site} · 회의 ${meetingDay} · 다음 적용기간 ${s.nextPeriod ?? '-'}`);
    const reflected = opinionResults.filter((o) => o.decisionIds.length).length;
    const kpis: [string, string][] = [
      ['새로 생기거나 바뀐 위험', `${changed.length}`],
      ['이번에 정한 대책', `${actions.length}`],
      ['근로자 의견 중 결정이 난 것', `${reflected}/${opinionResults.length}`],
      ['다음으로 미룬 것', `${deferred.length}`],
    ];
    const cw = (contentW - 0.3 * 3) / 4;
    kpis.forEach(([label, value], i) => {
      const x = X0 + i * (cw + 0.3);
      slide.addShape(pptx.ShapeType.rect, { x, y: 1.9, w: cw, h: 2.6, fill: { color: T.colors.band }, line: { color: T.colors.band, width: 0 } });
      slide.addShape(pptx.ShapeType.rect, { x, y: 1.9, w: cw, h: 0.06, fill: { color: T.colors.primary }, line: { color: T.colors.primary, width: 0 } });
      slide.addText(label, { x: x + 0.2, y: 2.1, w: cw - 0.4, h: 0.5, fontFace, fontSize: T.typeScale.body, bold: true, color: T.colors.muted });
      slide.addText(value, { x: x + 0.2, y: 2.8, w: cw - 0.4, h: 1.2, fontFace, fontSize: T.typeScale.kpi - 6, bold: true, color: T.colors.primary });
    });
    slide.addText('자세한 내용은 다음 장부터 이어집니다. 궁금한 점은 관리감독자에게 물어 주세요.', { x: X0, y: 5.0, w: contentW, h: 0.4, fontFace, fontSize: BODY, color: T.colors.text });
  }

  // 프리셋 판 목록 장(B2·B4·B5·B6) — 프리셋 부품(listFamily)으로, 칸은 글 줄 수만큼 늘리고 본문 높이로 장을 나눈다
  const designList = (code: keyof typeof ROWS, title: string, lead: string | undefined, spec: ListSpec, rows: ListRow[], emptyText: string) => {
    listPages({
      kit: { pptx, d: D!, s: S!, fontFace },
      code,
      spec,
      rows,
      countRows: code === 'B5' || code === 'B6' ? countRows : undefined,
      cap: ROWS[code],
      emptyText,
      roomPx: roomPxOf(D!, S!, !!lead),
      newPage: (pi, n) => newSlide(code, `${title}${n > 1 ? ` (${pi + 1}/${n})` : ''}`, lead),
      overflow,
      warnings,
    });
  };

  // B2 새로 생기거나 바뀐 위험
  if (D && S)
    designList(
      'B2',
      '새로 생기거나 바뀐 위험',
      undefined,
      { code: 'B2', stripe: true, cols: [{ key: 'kind', caption: '구분', ratio: 0.9, status: true }, { key: 'situation', caption: '위험', ratio: 4.2, dot: true }, { key: 'cause', caption: '원인 → 결과', ratio: 2.6 }, { key: 'grade', caption: '위험성', ratio: 1.5 }] },
      changed.map((h) => ({
        id: h.id,
        cells: [
          { text: h.kind === 'new' ? '신규' : '변경', bold: true, color: h.kind === 'new' ? 'accentText' : 'caution' },
          { text: h.situation || '-', bold: true },
          { text: [h.cause, h.consequence].filter(Boolean).join(' → ') || '-' },
          { text: (h.grade || '-') + residualSuffix(cd, h) },
        ],
      })),
      '이번 회차에 새로 생기거나 바뀐 위험요인 없음',
    );
  else paginate(changed, ROWS.B2).forEach((page, pi, all) => {
    const { slide, no } = newSlide('B2', `새로 생기거나 바뀐 위험${all.length > 1 ? ` (${pi + 1}/${all.length})` : ''}`);
    if (!page.length) return emptyNote(slide, '이번 회차에 새로 생기거나 바뀐 위험요인 없음', 1.75);
    const w = fit([0.9, 4.2, 2.6, 1.5]);
    table(slide, [head(['구분', '위험', '원인 → 결과', '위험성']), ...page.map((h) => [
      { text: h.kind === 'new' ? '신규' : '변경', options: { bold: true, align: 'center', color: h.kind === 'new' ? P.accent : T.colors.caution } },
      c(h.situation), c([h.cause, h.consequence].filter(Boolean).join(' → ')), c(h.grade),
    ])], w, 1.6);
    page.forEach((h) => check(no, 'B2', h.id, 'situation', h.situation, w[1], 2));
  });

  // 사진 장 — 기본 판은 본문 칸(인치), 프리셋 판은 머리가 돌려준 본문. 사진이 없으면 장이 없다
  const sitePages = (code: 'B2' | 'B5', shots: readonly SiteShot[], title: (pi: number, n: number) => string, lead: string) =>
    drawSitePages(
      shots,
      (pi, n) => {
        const { slide, no, box } = newSlide(code, title(pi, n), lead, { photo: true });
        return { slide, no, box: D && S ? designSiteBox({ pptx, d: D, s: S, fontFace }, box) : { x: X0, y: 1.6, w: contentW, h: H - 0.75 - 1.6 } };
      },
      D && S ? designSiteStyle({ pptx, d: D, s: S, fontFace }) : { fontFace, labelPt: T.typeScale.h2, subPt: T.typeScale.body, ink: T.colors.primary, muted: T.colors.muted, gapIn: 0.5 },
      (no, checks, note) => {
        checkParts(no, code, checks);
        if (note) warnings.push(`${code}${D ? `(${D.id})` : ''} ${no}장: ${note}`);
      },
    );
  // B2 뒤 — 새로 생기거나 바뀐 위험의 현장 사진(두 장씩)
  sitePages('B2', plan.site, (pi, n) => `새로 생기거나 바뀐 위험 — 현장 사진${n > 1 ? ` (${pi + 1}/${n})` : ''}`, '위험이 있는 자리의 사진입니다');

  // B3 꼭 지킬 대책 — 대상 위험 원문·대책·담당·기한
  // 요점 줄은 입력대로 — 담당·기한이 모두 채워졌을 때만 「정했습니다」(빈 칸은 「-」로 그린다)
  const blankOwnerDue = actions.some((a) => !String(a.owner ?? '').trim() || !String(a.due ?? '').trim());
  const B3_LEAD = !actions.length
    ? '이번 회의에서 새로 정한 대책은 없습니다. 위험하면 바로 알려 주세요.'
    : blankOwnerDue
      ? '담당·기한이 비어 있는 칸은 「-」로 두었습니다. 기한 전이라도 위험하면 바로 알려 주세요.'
      : '담당과 기한까지 정했습니다. 기한 전이라도 위험하면 바로 알려 주세요.';
  const hazardOf = (a: (typeof actions)[number]) => {
    const target = a.targetId ?? a.id;
    return a.hazard ?? situationOf.get(target) ?? priorOf.get(target) ?? target;
  };
  if (cd && D && S) {
    // 보이는 기본 프리셋 — 기한별 열 뒤에 위험요인별 조치 계획. 기한별 열 = 기한마다 대책·담당, 조치 계획 = 위험마다 대책·담당·기한·점수
    const kit = { pptx, d: D, s: S, fontFace };
    // 빈 칸은 종류대로 — 대책·담당은 「-」, 기한은 「기한 없음」 열(앞뒤 공백을 걷어 판정)
    const blankOf = (k: 'measure' | 'owner' | 'due') => actions.filter((a) => !String(a[k] ?? '').trim());
    const [bm, bo, bd] = [blankOf('measure'), blankOf('owner'), blankOf('due')];
    const idsOf = (as: typeof actions) => as.map((a) => shortId(a.id)).join('·');
    const blanks = [...(bm.length ? [`대책 ${idsOf(bm)} 은 대책 글이 비어 「-」로`] : []), ...(bo.length ? [`대책 ${idsOf(bo)} 은 담당이 비어 「-」로`] : []), ...(bd.length ? [`대책 ${idsOf(bd)} 은 기한이 비어 「기한 없음」 열에`] : [])];
    if (blanks.length) warnings.push(`B3(${D.id}): ${blanks.join(' · ')} 실었다`);
    const dash = [bm.length ? '대책' : '', bo.length ? '담당' : ''].filter(Boolean).join('·');
    const ask = '기한 전이라도 위험하면 바로 알려 주세요.';
    const lead = !actions.length ? B3_LEAD : dash && bd.length ? `빈 ${dash}은 「-」, 빈 기한은 「기한 없음」 열에 두었습니다. ${ask}` : dash ? `비어 있는 ${dash} 칸은 「-」로 두었습니다. ${ask}` : bd.length ? `기한이 빈 대책은 「기한 없음」 열에 두었습니다. ${ask}` : B3_LEAD;
    const room = roomPxOf(D, S, true);
    countRows('B3', actions.length);
    const plan = planDeadlines(D, S, actions.map((a) => ({ id: a.id, measure: a.measure ?? '', owner: a.owner ?? '', due: a.due ?? '' })), room);
    for (const part of plan.split) countRows('B3', part.parts - 1);
    if (!plan.pages.length) {
      const { slide, box } = newSlide('B3', '이번에 정한 대책', lead);
      drawListEmpty({ ...kit, slide }, box, '이번 회의에서 새로 정한 대책 없음');
    }
    plan.pages.forEach((page, pi, all) => {
      const { slide, box } = newSlide('B3', `이번에 정한 대책${all.length > 1 ? ` (${pi + 1}/${all.length})` : ''}`, lead);
      drawDeadlinePage({ ...kit, slide }, box, page, room);
    });
    if (plan.raw.length) warnings.push(`B3(${D.id}): 기한 ${plan.raw.map((t) => `「${shortId(t)}」`).join('·')} 은 날짜로 읽지 못해 「그 밖의 기한」 열에 글 그대로 적었다(요일 없음)`);
    if (plan.narrowed.length) warnings.push(`B3(${D.id}): 대책 글이 다섯 열 폭에서는 열 높이를 넘어 잘려, 기한 열 수를 줄여(${plan.narrowed.join('·')}열) 문장을 한 덩이로 실었다`);
    for (const x of plan.split) warnings.push(`B3(${D.id}): ${shortId(x.id)} 대책 글이 기한 열 한 장 높이를 넘어 ${x.parts}조각으로 나눠 이어지는 장에 실었다(원문 그대로)`);
    if (plan.pages.length > 1) warnings.push(`B3(${D.id}): 대책 ${actions.length}건 · 열 ${plan.dueCount}개 — 기한별 열 한 장에 다 들지 않아 「외 ${plan.pages[0].remaining}건」 표기 후 다음 장으로 이어 ${plan.pages.length}장`);
    // 위험요인별 조치 계획 — (대상 위험, 위험 글)마다 한 행 · 대책 칸에 담당·기한 · 대책 전·뒤 점수(규칙은 actionPlan). 결론 제목(기한)은 이 장에 맞지 않아 싣지 않는다
    if (actions.length) {
      // B2 에서 이미 대책 뒤 점수 경고를 낸 위험(새로 생기거나 바뀐 위험)은 되풀이하지 않는다
      const ap = actionPlan(D.id, { ...s, actions }, new Set(changed.map((h) => h.id)));
      listPages({
        kit,
        code: 'B3',
        spec: ap.spec,
        rows: ap.rows,
        cap: 8,
        emptyText: '',
        roomPx: roomPxOf(D, S, true),
        offsetPx: STEP_OFFSET,
        overflow,
        warnings,
        newPage: (pi, n) => {
          const p = newSlide('B3', `위험요인별 조치 계획${n > 1 ? ` (${pi + 1}/${n})` : ''}`, ap.lead, { plain: true });
          drawSteps({ ...kit, slide: p.slide }, p.box);
          return p;
        },
      });
      warnings.push(...ap.warnings);
    }
  } else if (D && S) {
    const slot = D.slots.B3;
    // 이 배치에 필요한 값(needs)이 빈 대책 — designsFor 를 거치지 않고 직접 만들 때도 알린다(빈 칸은 「-」)
    const lacking = actions.filter((a) => slot.needs.some((k) => !String((a as unknown as Record<string, unknown>)[k] ?? '').trim()));
    if (lacking.length) warnings.push(`B3(${D.id}): 대책 ${lacking.map((a) => shortId(a.id)).join('·')} 에 ${slot.needs.join('·')} 중 빈 값이 있어 「-」로 채웠다`);
    let items: ActionItem[] =actions.map((a) => ({ id: a.id, risk: hazardOf(a) || '-', measure: a.measure || '-', owner: a.owner || '-', due: a.due || '-' }));
    if (slot.part === 'deadline-timeline') items = [...items].sort((x, y) => (x.due === '-' ? 1 : y.due === '-' ? -1 : x.due < y.due ? -1 : x.due > y.due ? 1 : 0));
    // 본문 높이(px) — 늘린 칸까지 넣어 한 장에 드는지 잰다
    const roomPx = (H - S.y(1080 - D.foot.y) - S.y((D.foot.rule ? D.foot.rulePx + 8 : 0) + 16) - S.y(D.head.bodyTopWithLead)) / S.k;
    countRows('B3', items.length);
    const plan = planDesignB3(items, slot.maxItems, slot.shrunkMaxItems, (page, more, shrunk) => b3PageLayout(D, S, page, { shrunk, more: more ? 1 : 0 }).total <= roomPx);
    plan.pages.forEach((page, pi, all) => {
      const { slide, no, box } = newSlide('B3', `이번에 정한 대책${all.length > 1 ? ` (${pi + 1}/${all.length})` : ''}`, B3_LEAD);
      if (!page.items.length) return drawListEmpty({ pptx, slide, d: D, s: S, fontFace }, box, '이번 회의에서 새로 정한 대책 없음');
      const r = drawB3Page({ pptx, slide, d: D, s: S, fontFace }, box, page.items, { shrunk: plan.shrunk, more: page.more, accentFirst: pi === 0 });
      if (r.grown?.length) warnings.push(`B3(${D.id}) ${no}장: ${r.grown.join('·')} 글이 프리셋 칸 줄 수보다 길다 — 행·카드 높이를 글 줄 수만큼 잡았다(원문 그대로)`);
      if (r.overPage) warnings.push(`B3(${D.id}) ${no}장: 대책 한 건의 글만으로도 본문 높이를 넘는다 — 입력에서 줄여 주세요`);
      checkParts(no, 'B3', r.checks);
    });
    if (plan.shrunk) {
      const first = plan.pages[0];
      // 실제 첫 장에 실은 건수 — 「외 N건」 칸을 두면 cap-1, 높이로 더 줄 수도 있다
      const why = items.length > slot.maxItems ? `한 장 ${slot.maxItems}건 한도를 넘어` : '글이 길어 한 장 높이에 다 들지 않아';
      warnings.push(
        `B3(${D.id}): 대책 ${items.length}건 — ${why} 한 번 축소(한 장 ${first.items.length}건)` +
          (plan.pages.length > 1 ? `, ${first.more ? `「외 ${first.more}건」 표기 후 ` : ''}다음 장으로 이어 ${plan.pages.length}장` : ''),
      );
    }
  } else {
    const w = fit([3.2, 3.4, 1.8, 1.3]);
    const header = head(['대상 위험', '대책', '담당', '기한']);
    const layout = nativeTableLayout(header, w, BODY, H - 0.6 - 1.6, tableMargin, countRows);
    const rows = actions.map(a => ({ a, cells: [c(hazardOf(a)), c(a.measure), c(a.owner), c(a.due)] }));
    const split = { carry: 0, context: 'B3', idOf: (r: (typeof rows)[number]) => r.a.id, onSplit: (r: (typeof rows)[number], n: number) => void warnings.push(`B3: ${shortId(r.a.id)} 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) };
    layout.pages(rows, ROWS.B3, split).forEach((page, pi, all) => {
      const { slide, no } = newSlide('B3', `이번에 정한 대책${all.length > 1 ? ` (${pi + 1}/${all.length})` : ''}`, B3_LEAD);
      if (!page.length) return emptyNote(slide, '이번 회의에서 새로 정한 대책 없음');
      table(slide, [header, ...page.map(row => row.cells)], w);
      page.forEach(({ a, part }) => !part && check(no, 'B3', a.id, 'measure', a.measure, w[1], 2));
    });
  }

  // B4 근로자 의견 반영 결과
  const opinionById = new Map(s.opinions.map((o) => [o.id, o]));
  if (D && S)
    designList(
      'B4',
      '여러분 의견은 이렇게 처리했습니다',
      undefined,
      { code: 'B4', cols: [{ key: 'text', caption: '의견', ratio: 5.2 }, { key: 'result', caption: '결과', ratio: 3.5 }] },
      shownResults.map((r) => ({
        id: r.opinionId,
        cells: [{ text: opinionById.get(r.opinionId)?.text || '-' }, { text: r.result, bold: r.decisionIds.length > 0, color: r.decisionIds.length ? 'positive' : 'ink2' }],
      })),
      '이번 회차에 받은 근로자 의견 없음',
    );
  else paginate(opinionResults, ROWS.B4).forEach((page, pi, all) => {
    const { slide, no } = newSlide('B4', `여러분 의견은 이렇게 처리했습니다${all.length > 1 ? ` (${pi + 1}/${all.length})` : ''}`);
    if (!page.length) return emptyNote(slide, '이번 회차에 받은 근로자 의견 없음', 1.75);
    const w = fit([5.2, 3.5]);
    table(slide, [head(['의견', '결과']), ...page.map((r) => [
      c(opinionById.get(r.opinionId)?.text),
      { text: r.result, options: { bold: r.decisionIds.length > 0, color: r.decisionIds.length ? T.colors.positive : P.muted } },
    ])], w, 1.6);
    page.forEach((r) => check(no, 'B4', r.opinionId, 'text', opinionById.get(r.opinionId)?.text, w[0], 2));
  });

  // B5 지난 조치 이행 결과(규칙 제37조의3 2호)
  if (D && S)
    designList(
      'B5',
      '지난번 대책은 어떻게 됐나',
      undefined,
      { code: 'B5', cols: [{ key: 'hazard', caption: '위험', ratio: 4.4, dot: true }, { key: 'status', caption: '상태', ratio: 1.2, status: true }, { key: 'result', caption: '조치 결과', ratio: 3.6 }] },
      s.prior.map((p) => ({ id: p.id, cells: [{ text: p.hazard || '-', bold: true }, { text: p.status || '-', bold: true, color: statusTone(p.status) }, { text: p.result || '-' }] })),
      '지난 회차에서 넘어온 조치 없음',
    );
  else {
    // 8행씩 — 행 높이를 재어 장에 안 들면 더 일찍 넘기고, 한 행이 장보다 크면 줄 경계에서 나눈다(짧은 글은 예전 행 수 그대로)
    const w = fit([4.4, 1.2, 3.6]);
    const header = head(['위험', '상태', '조치 결과']);
    const color = (st: string) => (st === '완료' ? T.colors.positive : st === '미완료' || st === '기한초과' ? T.colors.negative : st === '재조치' ? T.colors.caution : P.text);
    const rows = s.prior.map((p) => ({ p, cells: [c(p.hazard), { text: p.status || '-', options: { bold: true, align: 'center', color: color(p.status) } }, c(p.result)] }));
    const split = { carry: 0, context: 'B5', idOf: (r: (typeof rows)[number]) => r.p.id, onSplit: (r: (typeof rows)[number], n: number) => void warnings.push(`B5: ${shortId(r.p.id)} 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) };
    nativeTableLayout(header, w, BODY, H - 0.6 - 1.6, tableMargin, countRows).pages(rows, ROWS.B5, split).forEach((page, pi, all) => {
      const { slide } = newSlide('B5', `지난번 대책은 어떻게 됐나${all.length > 1 ? ` (${pi + 1}/${all.length})` : ''}`);
      if (!page.length) return emptyNote(slide, '지난 회차에서 넘어온 조치 없음', 1.75);
      table(slide, [header, ...page.map((row) => row.cells)], w, 1.6);
    });
  }
  // B5 뒤 — 완료된 지난 대책의 조치 전·후 사진(한 대책에 한 장, 왼쪽 조치 전 · 오른쪽 조치 후)
  for (const ba of plan.beforeAfter) sitePages('B5', ba.shots, () => '지난번 대책 — 조치 전·후', ba.item.hazard?.trim() || ba.item.id);

  // B6 다음으로 미룬 것
  const B6_LEAD = '미룬 동안에도 위험은 남아 있습니다. 작업 전에 한 번 더 확인해 주세요.';
  if (D && S)
    designList(
      'B6',
      '다음으로 미룬 것',
      B6_LEAD,
      { code: 'B6', cols: [{ key: 'hazard', caption: '위험', ratio: 3.8, dot: true }, { key: 'reason', caption: '미룬 이유', ratio: 3.8 }, { key: 'reevaluateBy', caption: '다시 볼 날', ratio: 1.4 }] },
      deferred.map((d) => ({ id: d.id, cells: [{ text: d.hazard ?? situationOf.get(d.id) ?? priorOf.get(d.id) ?? d.id, bold: true }, { text: d.reason || '-' }, { text: d.reevaluateBy || '-' }] })),
      '다음 회차로 미룬 것 없음',
    );
  else {
    const w = fit([3.8, 3.8, 1.4]);
    const header = head(['위험', '미룬 이유', '다시 볼 날']);
    const rows = deferred.map((d) => ({ d, cells: [c(d.hazard ?? situationOf.get(d.id) ?? priorOf.get(d.id) ?? d.id), c(d.reason), c(d.reevaluateBy)] }));
    const split = { carry: 0, context: 'B6', idOf: (r: (typeof rows)[number]) => r.d.id, onSplit: (r: (typeof rows)[number], n: number) => void warnings.push(`B6: ${shortId(r.d.id)} 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) };
    nativeTableLayout(header, w, BODY, H - 0.6 - 1.6, tableMargin, countRows).pages(rows, ROWS.B6, split).forEach((page, pi, all) => {
      const { slide } = newSlide('B6', `다음으로 미룬 것${all.length > 1 ? ` (${pi + 1}/${all.length})` : ''}`, B6_LEAD);
      if (!page.length) return emptyNote(slide, '다음 회차로 미룬 것 없음', 1.75);
      table(slide, [header, ...page.map((row) => row.cells)], w, 1.6);
    });
  }

  // B7 공유 확인 서명(빈칸)
  const B7_LEAD = '위 내용을 듣거나 읽었으면 서명해 주세요. 새로 오셨거나 작업이 바뀐 분은 작업 전에 확인합니다.';
  if (D && S) {
    const { slide, no, box } = newSlide('B7', '공유 확인', B7_LEAD);
    const r = drawSign({ pptx, slide, d: D, s: S, fontFace }, box, signatureRows);
    if (r.shrunk) warnings.push(`B7(${D.id}) ${no}장: 서명란 ${r.drawn}행이 본문 높이에 들도록 글자를 ${r.pt}pt 로 줄였다`);
    // 다 들지 않으면 남은 행은 이어지는 장에(번호 이어서)
    if (r.rest > 0) warnings.push(`B7(${D.id}) ${no}장: 서명란 ${signatureRows}행 중 ${r.drawn}행만 본문 높이에 들어 ${r.rest}행은 이어지는 장에 실었다`);
    for (let next = r.drawn + 1, rest = r.rest; rest > 0; ) {
      const q = newSlide('B7', '공유 확인(이어서)', B7_LEAD);
      const rr = drawSign({ pptx, slide: q.slide, d: D, s: S, fontFace }, q.box, rest, { startNo: next });
      // 머리가 같은 장이라 자리가 늘지 않는다 — 한 행도 못 그리면 멈춘다(끝없이 장을 만들지 않는다)
      if (!rr.drawn) {
        warnings.push(`B7(${D.id}) ${q.no}장: 서명란 ${rest}행(${next}번부터)을 실을 자리가 없다`);
        break;
      }
      next += rr.drawn;
      rest = rr.rest;
    }
  } else {
    const { slide } = newSlide('B7', '공유 확인', B7_LEAD);
    const half = Math.ceil(signatureRows / 2);
    const colW = [0.6, 2.0, 1.5, 1.2];
    const tw = colW.reduce((a, b) => a + b, 0);
    const top = 1.7;
    for (let part = 0; part < 2; part++) {
      const start = part * half;
      const n = Math.min(half, signatureRows - start);
      if (n <= 0) break;
      const rows = [head(['번호', '소속·역할', '날짜', '서명']), ...Array.from({ length: n }, (_, i) => [{ text: String(start + i + 1), options: { align: 'center' } }, { text: '' }, { text: '' }, { text: '' }])];
      const styled = rows.map((row, ri) => row.map((cell) => ({ ...cell, options: { color: P.text, margin: [2, 5, 2, 5], ...(cell as { options?: object }).options, border: [ri <= 1 ? RULE : INNER, NONE, ri === 0 || ri === rows.length - 1 ? RULE : INNER, NONE] } })));
      const rowH = Math.min(0.42, (H - 0.95 - 1.7) / (half + 1));
      slide.addTable(styled as never, { x: X0 + part * (tw + 0.4), y: top, w: tw, colW, rowH, fontFace, fontSize: T.typeScale.table, valign: 'middle' });
    }
  }

  if (!actions.length) warnings.push('actions 가 비어 B3 을 「없음」으로 두었다');
  const out = await pptx.write({ outputType: 'arraybuffer' });
  return { ok: true, bytes: new Uint8Array(out as ArrayBuffer), slides, opinionResults, overflowEstimates: overflow, warnings };
}
