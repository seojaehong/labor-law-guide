// 제목 영역(head)·바닥줄(foot) 그리기 — 본문과 분리. 모양 5종:
//   plain      장식 없는 메타 한 줄 + 제목 문장(quiet)
//   left-band  왼쪽 검정 세로 띠 + 장 번호 두 자리(field)
//   pill-meta  회색 알약 머리줄 + 굵은 제목(app)
//   ribbon     전폭 남색 띠 + 명조 제목 + 겹줄(report)
//   capsule    테두리 캡슐 라벨 + 굵은 제목(story)
//   masthead   굵은 머리줄 + 2px 먹선 · 결론 제목 위 작은 강조 줄 · 바닥 장 번호(editorial)
//   action     머리줄 오른쪽 남색 탭 · 남색 결론 제목 + 3px 남색 선(consulting)
// 고르면 본문 시작 y·좌우 끝이 다시 계산된다(HeadBox).
// 결론 제목(conclusion) — masthead·action 만 쓴다. 한 번 줄여 한 줄에 들 때만 제목 자리에 두고 원래 장 제목은 작은 줄(kicker)로 내린다.
// 들지 않으면 원래 제목 그대로(평제목). 다른 모양은 받지 않는다(출력 그대로).
import type { DeckPptx, DeckSlide } from './slide-types';
import { capacityOf, textUnits } from '../text-units';
import { LINE_H, wrapLines } from './b3-geometry';
import { fitHeadTitle, type DeckDesign, type DesignColorKey, type DesignScale } from './index';

type Slide = DeckSlide;

export interface HeadBox {
  /** 본문 왼쪽·오른쪽 끝(in) */
  left: number;
  right: number;
  /** 본문 시작 y(in) */
  top: number;
  /** 본문이 내려갈 수 있는 끝(in) — 바닥줄 위 */
  bottom: number;
  /** 제목을 한 번 줄였으면 true */
  titleShrunk: boolean;
  titleFits: boolean;
}

export interface HeadArgs {
  no: number;
  meta: string;
  title: string;
  lead?: string;
  fontFace: string;
  /** 바닥줄 왼쪽·오른쪽 글 */
  footLeft: string;
  footRight: string;
  /** app B1 — 제목 대신 두 줄 요약 문장(글 조각 배열). 강조 조각은 accent */
  headline?: { text: string; accent?: boolean; breakLine?: boolean }[];
  /**
   * 제목·요점 줄이 입력 원문(작업 이름·위험 글 등)일 때 — 한 줄에 들지 않으면 자르지 않고 줄 수만큼 칸을 늘리고
   * 본문 시작을 그만큼 내린다. 없으면 한 줄 칸(전파 덱 그대로)
   */
  grow?: boolean;
  /** 머리줄 오른쪽 상태 배지(회의 덱 「초안」·「확정 vN」) — 글자색 = 상태색, 바탕 = bg(대비 짝 검사 대상) */
  badge?: { text: string; tone: 'positive' | 'caution' };
  /** 결론 제목 — 입력에서 센 수·입력 글로만 만든 한 줄(덱이 만든다). masthead·action 머리만 쓴다 */
  conclusion?: string;
}

/** 결론 제목을 쓰는 머리 모양 */
const CONCLUSION_SHAPES: ReadonlySet<string> = new Set(['masthead', 'action']);
/** masthead 작은 줄 글자(px) */
const KICKER_PX = 26;
/** action 탭 글자(px) · 탭 폭 = 글 폭 + 안쪽 여백(왼쪽 20 · 화살 36 · 여유) · 최대 폭 */
const TAB_PX = 20;
const TAB_PAD = 96;
const TAB_MAX = 720;
const tabWidthPx = (text: string) => textUnits(text) * TAB_PX + TAB_PAD;

/**
 * 이 머리가 제목 자리에 둘 글 — 결론 제목이 있고 모양이 masthead·action 이며 결론이 한 번 줄여 한 줄에 들고
 * 원래 제목(작은 줄·탭)과 머리줄도 한 줄에 들 때만 { title: 결론, kicker: 원래 제목 }. 아니면 원래 제목 그대로
 */
export function headTitle(d: DeckDesign, s: DesignScale, a: { title: string; conclusion?: string; headline?: unknown; meta?: string; badge?: { text: string } }): { title: string; kicker?: string } {
  const c = a.conclusion?.trim();
  if (!c || a.headline || !CONCLUSION_SHAPES.has(d.head.shape)) return { title: a.title };
  if (!fitHeadTitle(d, s, c).fits) return { title: a.title };
  const W = d.head.right - d.head.left;
  if (d.head.shape === 'masthead') {
    if (capacityOf(s.x(W), s.pt(KICKER_PX), 1) < textUnits(a.title)) return { title: a.title };
  } else {
    const tab = tabWidthPx(a.title);
    if (tab > TAB_MAX) return { title: a.title };
    const badgeW = a.badge ? badgeWidthPx(d, a.badge.text) + 24 : 0;
    if (a.meta !== undefined && capacityOf(s.x(W - badgeW - tab - 24), s.pt(d.tokens.type.meta), 1) < textUnits(a.meta)) return { title: a.title };
  }
  return { title: c, kicker: a.title };
}

export type HeadlinePart = { text: string; accent?: boolean; breakLine?: boolean };

/**
 * 요약 장 두 줄 요약 문장 — 이 프리셋에 문장 자리(headlineY)가 있고 줄마다 96px 한 줄에 들 때만 돌려준다.
 * 아니면 undefined(제목 그대로). 요약 수 부품(B1)이 chip-grid 인 프리셋(app)만 문장 자리가 있다.
 */
export function summaryHeadline(d: DeckDesign, s: DesignScale, parts: HeadlinePart[]): HeadlinePart[] | undefined {
  if (d.head.headlineY === undefined || d.slots.B1.part !== 'chip-grid') return undefined;
  const lines = [''];
  for (const p of parts) {
    lines[lines.length - 1] += p.text;
    if (p.breakLine) lines.push('');
  }
  const per = capacityOf(s.x(d.head.right - d.head.left), s.pt(96), 1);
  if (lines.length > 2 || lines.some((l) => textUnits(l) > per)) return undefined;
  return parts;
}

/** 머리줄 배지 폭(px) — 글 폭 + 안쪽 여백 */
export function badgeWidthPx(d: DeckDesign, text: string): number {
  return textUnits(text) * d.tokens.type.meta + 56;
}

export function color(d: DeckDesign, k: DesignColorKey): string {
  return (d.tokens.colors as Record<string, string>)[k] ?? d.tokens.colors.ink;
}

/** grow 머리에서 늘린 제목·요점 줄 높이(px) — 그리기(drawHead)와 장 나누기(bodyRoomFor)가 같이 쓴다 */
export function headGrowth(d: DeckDesign, s: DesignScale, a: HeadTitleArgs & { lead?: string; grow?: boolean }): { titleExtra: number; titleLines: number; leadExtra: number } {
  let titleExtra = 0;
  let titleLines = 1;
  let leadExtra = 0;
  if (!a.grow) return { titleExtra, titleLines, leadExtra };
  if (!a.headline) {
    const title = headTitle(d, s, a).title;
    const f = fitHeadTitle(d, s, title);
    if (!f.fits) {
      const px = f.pt / (s.k * 72);
      titleLines = wrapLines(title, capacityOf(f.wIn, f.pt, 1));
      titleExtra = Math.max(0, titleLines * px * LINE_H - d.head.titleH);
    }
  }
  if (a.lead) {
    const lines = wrapLines(a.lead, capacityOf(s.x(d.head.right - d.head.left), s.pt(d.tokens.type.note), 1));
    leadExtra = Math.max(0, lines * d.tokens.type.note * LINE_H - d.head.leadH);
  }
  return { titleExtra, titleLines, leadExtra };
}

type HeadTitleArgs = Parameters<typeof headTitle>[2];

/** 이 머리(제목·요점 줄) 아래 본문 높이(px) — 바닥줄 위까지. 결론 제목을 주지 않으면 원래 제목으로 잰다(결론은 한 줄이라 그보다 넓지 않다) */
export function bodyRoomFor(d: DeckDesign, s: DesignScale, a: HeadTitleArgs & { lead?: string; grow?: boolean }): number {
  const g = headGrowth(d, s, a);
  const top = (a.lead ? d.head.bodyTopWithLead : d.head.bodyTop) + g.titleExtra + g.leadExtra;
  return (s.H - s.y(1080 - d.foot.y) - s.y((d.foot.rule ? d.foot.rulePx + 8 : 0) + 16)) / s.k - top;
}

export function drawHead(pptx: DeckPptx, slide: Slide, d: DeckDesign, s: DesignScale, a: HeadArgs): HeadBox {
  const h = d.head;
  const t = d.tokens.type;
  const C = (k: DesignColorKey) => color(d, k);
  const L = s.x(h.left);
  // 배지가 있으면 머리줄 글은 배지 왼쪽까지
  const badgeW = a.badge ? badgeWidthPx(d, a.badge.text) : 0;
  const R = s.x(h.right);
  const metaR = a.badge ? s.x(h.right - badgeW - 24) : R;
  const fontFace = a.fontFace;
  slide.background = { color: C('bg') };
  const metaOpts = { fontFace, fontSize: s.pt(t.meta), color: C('ink2'), valign: 'middle' as const, margin: 0, fit: 'none' as const };
  const { titleExtra, titleLines, leadExtra } = headGrowth(d, s, a);
  const shown = headTitle(d, s, a);

  if (h.shape === 'masthead') {
    // 굵은 머리줄 + 2px 먹선(전폭) · 결론 제목이면 원래 장 제목을 강조색 작은 줄로
    slide.addText(a.meta, { ...metaOpts, x: L, y: s.y(h.metaY), w: metaR - L, h: s.y(h.metaH), bold: true, color: C('ink') });
    slide.addShape(pptx.ShapeType.rect, { objectName: 'head:masthead', x: L, y: s.y(h.metaY + h.metaH + 6), w: R - L, h: s.y(2), fill: { color: C('rule') }, line: { color: C('rule'), width: 0 } });
    if (shown.kicker) slide.addText(shown.kicker, { objectName: 'head:kicker', x: L, y: s.y(h.kickerY!), w: R - L, h: s.y(h.kickerH!), fontFace, fontSize: s.pt(KICKER_PX), bold: true, color: C('accentText'), valign: 'middle', margin: 0, fit: 'none' });
  } else if (h.shape === 'action') {
    // 머리줄(왼쪽) · 결론 제목이면 원래 장 제목을 남색 탭(오른쪽, 배지 왼쪽)에 · 제목 아래 3px 남색 선
    const tabR = a.badge ? h.right - badgeW - 24 : h.right;
    const tabW = shown.kicker ? tabWidthPx(shown.kicker) : 0;
    const metaEnd = shown.kicker ? s.x(tabR - tabW - 24) : metaR;
    slide.addText(a.meta, { ...metaOpts, x: L, y: s.y(h.metaY), w: metaEnd - L, h: s.y(h.metaH) });
    if (shown.kicker) {
      slide.addShape(pptx.ShapeType.homePlate, { objectName: 'head:kicker-tab', x: s.x(tabR - tabW), y: s.y(h.metaY), w: s.x(tabW), h: s.y(h.metaH), fill: { color: C('accent') }, line: { color: C('accent'), width: 0 } });
      slide.addText(shown.kicker, { objectName: 'head:kicker', x: s.x(tabR - tabW + 20), y: s.y(h.metaY), w: s.x(tabW - 56), h: s.y(h.metaH), fontFace, fontSize: s.pt(TAB_PX), bold: true, color: C('onAccent'), valign: 'middle', margin: 0, fit: 'none' });
    }
    slide.addShape(pptx.ShapeType.rect, { objectName: 'head:action', x: L, y: s.y(h.titleY + h.titleH + titleExtra + 6), w: R - L, h: s.y(3), fill: { color: C('accent') }, line: { color: C('accent'), width: 0 } });
  } else if (h.shape === 'left-band') {
    slide.addShape(pptx.ShapeType.rect, { objectName: 'head:left-band', x: 0, y: 0, w: s.x(h.bandW!), h: s.H, fill: { color: C('headBand') }, line: { color: C('headBand'), width: 0 } });
    slide.addText(String(a.no).padStart(2, '0'), { x: 0, y: s.y(h.bandNumberY!), w: s.x(h.bandW!), h: s.y(h.bandNumberPx! * 1.2), fontFace, fontSize: s.pt(h.bandNumberPx!), bold: true, color: C('onHeadBand'), align: 'center', valign: 'middle', margin: 0 });
    slide.addShape(pptx.ShapeType.rect, { x: s.x((h.bandW! - 56) / 2), y: s.y(h.bandNumberY! + h.bandNumberPx! * 1.2 + 28), w: s.x(56), h: s.y(8), fill: { color: C('onHeadBand') }, line: { color: C('onHeadBand'), width: 0 } });
    slide.addText(a.meta, { ...metaOpts, x: L, y: s.y(h.metaY), w: metaR - L, h: s.y(h.metaH), bold: true });
  } else if (h.shape === 'pill-meta') {
    const w = Math.min(metaR - L, s.x(a.meta.length * t.meta * 0.92 + 64));
    slide.addShape(pptx.ShapeType.roundRect, { objectName: 'head:pill-meta', x: L, y: s.y(h.metaY), w, h: s.y(h.metaH), rectRadius: s.y(h.metaH / 2), fill: { color: C('surface') }, line: { color: C('surface'), width: 0 } });
    slide.addText(a.meta, { ...metaOpts, x: L + s.x(28), y: s.y(h.metaY), w: w - s.x(56), h: s.y(h.metaH) });
  } else if (h.shape === 'ribbon') {
    slide.addShape(pptx.ShapeType.rect, { objectName: 'head:ribbon', x: 0, y: 0, w: s.W, h: s.y(h.ribbonH!), fill: { color: C('accent') }, line: { color: C('accent'), width: 0 } });
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: s.y(h.ribbonH! + 6), w: s.W, h: s.y(2), fill: { color: C('accent') }, line: { color: C('accent'), width: 0 } });
    slide.addText(a.meta, { ...metaOpts, x: L, y: s.y(h.metaY), w: metaR - L, h: s.y(h.metaH), bold: true, color: C('onAccent') });
    const ry = h.titleY + h.titleH + titleExtra + 4;
    slide.addShape(pptx.ShapeType.rect, { objectName: 'head:double-rule', x: L, y: s.y(ry), w: R - L, h: s.y(3), fill: { color: C('accent') }, line: { color: C('accent'), width: 0 } });
    slide.addShape(pptx.ShapeType.rect, { x: L, y: s.y(ry + 7), w: R - L, h: s.y(1), fill: { color: C('accent') }, line: { color: C('accent'), width: 0 } });
  } else if (h.shape === 'capsule') {
    // 폭 = 글 폭(textUnits — 숫자·띄어쓰기는 반 글자) + 점·안쪽 여백. 글자 수 × 한 글자 폭으로 재면 시안보다 넓어진다
    const w = Math.min(metaR - L, s.x(textUnits(a.meta) * t.meta + 90));
    slide.addShape(pptx.ShapeType.roundRect, { objectName: 'head:capsule', x: L, y: s.y(h.metaY), w, h: s.y(h.metaH), rectRadius: s.y(h.metaH / 2), fill: { color: C('bg') }, line: { color: C('ink'), width: Math.max(0.75, s.pt(1.5)) } });
    slide.addShape(pptx.ShapeType.ellipse, { x: L + s.x(22), y: s.y(h.metaY + h.metaH / 2 - 4), w: s.x(8), h: s.y(8), fill: { color: C('ink') }, line: { color: C('ink'), width: 0 } });
    slide.addText(a.meta, { ...metaOpts, x: L + s.x(42), y: s.y(h.metaY), w: w - s.x(60), h: s.y(h.metaH), bold: true, color: C('ink') });
  } else {
    slide.addText(a.meta, { ...metaOpts, x: L, y: s.y(h.metaY), w: metaR - L, h: s.y(h.metaH) });
  }

  let titleShrunk = false;
  let titleFits = true;
  const titleFace = h.titleSerif ? '바탕' : fontFace;
  if (a.headline && h.headlineY !== undefined) {
    slide.addText(
      a.headline.map((p) => ({ text: p.text, options: { color: p.accent ? C('accent') : C('ink'), breakLine: p.breakLine } })),
      { objectName: 'title', x: L, y: s.y(h.headlineY), w: R - L, h: s.y(h.headlineH!), fontFace, fontSize: s.pt(96), bold: true, valign: 'top', margin: 0, lineSpacingMultiple: 1.1 },
    );
  } else {
    const f = fitHeadTitle(d, s, shown.title);
    titleShrunk = f.pt < s.pt(d.tokens.type.title);
    titleFits = f.fits || titleLines > 1;
    if (titleLines > 1)
      slide.addText(shown.title, { objectName: 'title', x: L, y: s.y(h.titleY), w: R - L, h: s.y(h.titleH + titleExtra), fontFace: titleFace, fontSize: f.pt, bold: true, color: C(h.titleColor), valign: 'top', margin: 0, fit: 'none' });
    else slide.addText(shown.title, { objectName: 'title', x: L, y: s.y(h.titleY), w: R - L, h: s.y(h.titleH), fontFace: titleFace, fontSize: f.pt, bold: true, color: C(h.titleColor), valign: 'middle', margin: 0, fit: 'none' });
  }
  if (a.lead) {
    slide.addText(a.lead, { x: L, y: s.y(h.leadY + titleExtra), w: R - L, h: s.y(h.leadH + leadExtra), fontFace, fontSize: s.pt(t.note), color: C('ink2'), valign: leadExtra ? 'top' : 'middle', margin: 0 });
  }
  if (a.badge) {
    const bx = h.right - badgeW;
    slide.addShape(pptx.ShapeType.roundRect, { objectName: 'head:badge', x: s.x(bx), y: s.y(h.metaY), w: s.x(badgeW), h: s.y(h.metaH), rectRadius: s.y(h.metaH / 2), fill: { color: C('bg') }, line: { color: C(a.badge.tone), width: Math.max(0.75, s.pt(2)) } });
    slide.addText(a.badge.text, { objectName: 'badge', x: s.x(bx), y: s.y(h.metaY), w: s.x(badgeW), h: s.y(h.metaH), fontFace, fontSize: s.pt(t.meta), bold: true, color: C(a.badge.tone), align: 'center', valign: 'middle', margin: 0 });
  }

  // 바닥줄 — 도형 이름 foot:* (PowerPoint 실측 도구가 바닥줄 위치를 이름으로 찾는다)
  const f = d.foot;
  const fy = s.H - s.y(1080 - f.y);
  if (f.rule) slide.addShape(pptx.ShapeType.rect, { objectName: 'foot:rule', x: L, y: fy - s.y(f.rulePx + 8), w: R - L, h: s.y(f.rulePx), fill: { color: f.rulePx > 2 ? C('ink') : C('line') }, line: { color: f.rulePx > 2 ? C('ink') : C('line'), width: 0 } });
  const footOpts = { fontFace, fontSize: Math.max(8, s.pt(d.tokens.type.meta) - 2), color: C(f.color), valign: 'middle' as const, margin: 0 };
  // masthead — 바닥줄 왼쪽에 강조색 장 번호 두 자리, 그 오른쪽에 바닥줄 글
  const numW = h.shape === 'masthead' ? s.x(72) : 0;
  if (numW) slide.addText(String(a.no).padStart(2, '0'), { ...footOpts, objectName: 'foot:no', x: L, y: fy, w: numW, h: s.y(f.h), bold: true, color: C('accentText') });
  slide.addText(a.footLeft, { ...footOpts, objectName: 'foot:left', x: L + numW, y: fy, w: (R - L) / 2 - numW, h: s.y(f.h) });
  slide.addText(a.footRight, { ...footOpts, objectName: 'foot:right', x: L + (R - L) / 2, y: fy, w: (R - L) / 2, h: s.y(f.h), align: 'right' });

  const top = s.y((a.lead ? h.bodyTopWithLead : h.bodyTop) + titleExtra + leadExtra);
  const bottom = fy - s.y((f.rule ? f.rulePx + 8 : 0) + 16);
  return { left: L, right: R, top, bottom, titleShrunk, titleFits };
}

/** 본문 높이(px) — 제목 영역 아래부터 바닥줄 위까지(grow 로 늘린 머리는 drawHead 가 돌려준 top 으로 다시 잰다) */
export function bodyRoomPx(d: DeckDesign, s: DesignScale, box: HeadBox): number {
  return (box.bottom - box.top) / s.k;
}
