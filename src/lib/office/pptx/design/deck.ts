// 프리셋 판 덱 공용 — 판형 고르기 · 목록 장 나누기(planList → drawList, 넘침 후보 기록) · 안내 상자(callout).
// 전파·회의·TBM·교안 덱이 같이 쓴다(덱마다 따로 짜지 않는다). 좌표는 1920×1080 시안 px. fs·네트워크 없음.
import type { DeckPptx, DeckSlide } from './slide-types';
import { designScale, type DeckDesign, type DesignColorKey, type DesignScale } from './index';
import { color, type HeadBox } from './head';
import { LINE_H, wrapLines } from './b3-geometry';
import { drawList, drawListEmpty, fitKeepCols, listCapacity, listFamily, planList, shortId, splitTallRow, type ListRow, type ListSpec } from './lists';
import { capacityOf, textUnits } from '../text-units';
import type { OverflowEstimate } from '../meeting';
import { iconLabel, iconPngData, isDeckIconName, type DeckIconName } from './icons';

export interface Kit {
  pptx: DeckPptx;
  d: DeckDesign;
  s: DesignScale;
  fontFace: string;
}
export interface Page {
  slide: DeckSlide;
  no: number;
  box: HeadBox;
}

interface LayoutHost {
  layout: string;
  defineLayout(o: { name: string; width: number; height: number }): void;
}

/** 판형 — 기본 A4 가로, 단 프리셋을 고르고 판형을 주지 않으면 16:9. 돌려준 W·H(in) 와 프리셋 배율 */
export function pickLayout(pptx: LayoutHost, layout: 'A4' | '16:9' | undefined, design: boolean): { W: number; H: number; S: DesignScale } {
  if (layout === '16:9' || (design && layout === undefined)) {
    pptx.layout = 'LAYOUT_WIDE';
    return { W: 13.33, H: 7.5, S: designScale(13.33, 7.5) };
  }
  pptx.defineLayout({ name: 'A4_LANDSCAPE', width: 11.69, height: 8.27 });
  pptx.layout = 'A4_LANDSCAPE';
  return { W: 11.69, H: 8.27, S: designScale(11.69, 8.27) };
}

/** 머리 아래 본문 높이(px) — 머리가 한 줄일 때(요점 줄 유무로) */
export function roomPxOf(d: DeckDesign, s: DesignScale, lead: boolean): number {
  return (s.H - s.y(1080 - d.foot.y) - s.y((d.foot.rule ? d.foot.rulePx + 8 : 0) + 16) - s.y(lead ? d.head.bodyTopWithLead : d.head.bodyTop)) / s.k;
}

export interface ListPagesArgs {
  kit: Kit;
  code: string;
  spec: ListSpec;
  rows: ListRow[];
  /** 한 장 최대 행 수 */
  cap: number;
  emptyText: string;
  /** 장 하나를 연다(제목에 (n/m) 를 붙이는 것은 부르는 쪽) */
  newPage: (pageIndex: number, pageCount: number, rows: ListRow[]) => Page;
  /** 본문 높이(px). 없으면 newPage 와 같은 머리(lead 여부)로 잰 roomPxOf */
  roomPx: number;
  overflow: OverflowEstimate[];
  warnings: string[];
  /** 장마다 목록 시작을 본문 위에서 이만큼 내린다(px) — 목록 위에 다른 부품이 있을 때 */
  offsetPx?: number;
}

/**
 * 목록 장 — 칸은 글 줄 수만큼 늘리고 본문 높이로 장을 나눈다. 말줄임 없음.
 * 한 행만으로 본문 높이를 넘으면 원문 그대로 싣고, 본문 높이에 들지 않는 칸만 넘침 후보로 남긴다.
 */
export function listPages(a: ListPagesArgs): Page[] {
  const { kit, code } = a;
  // 낱말 가운데서 끊지 않는 칸(keep) — 목록 전체로 한 번 칸 폭을 맞춰 모든 장이 같은 폭을 쓴다
  const fit = fitKeepCols(kit.d, kit.s, a.spec, a.rows);
  const spec = fit.spec;
  if (fit.short.length) a.warnings.push(`${code}(${kit.d.id}): ${fit.short.map((x) => `${x.key} 칸 낱말(${Math.ceil(x.need)}자)이 한 줄(${x.perLine}자)에 들지 않는다`).join('·')} — 칸이 많아 넓힐 폭이 없다, 원문 그대로 실었다`);
  const room = a.roomPx - (a.offsetPx ?? 0);
  // 한 행만으로 본문 높이를 넘는 행 — 낱말 경계에서 이어지는 행으로 나눠 다음 장에(글은 그대로, 이으면 원문)
  const rows = a.rows.flatMap((r) => {
    const parts = splitTallRow(kit.d, kit.s, spec, r, room);
    if (parts.length > 1) a.warnings.push(`${code}(${kit.d.id}): ${shortId(r.id)} 한 행의 글이 본문 높이를 넘어 ${parts.length}행으로 나눠 이어지는 장에 실었다`);
    return parts;
  });
  const plan = planList(kit.d, kit.s, spec, rows, room, a.cap);
  return plan.pages.map((page, pi, all) => {
    const p = a.newPage(pi, all.length, page);
    const box = a.offsetPx ? { ...p.box, top: p.box.top + kit.s.y(a.offsetPx) } : p.box;
    const ctx = { ...kit, slide: p.slide };
    if (!page.length) {
      drawListEmpty(ctx, box, a.emptyText, spec.area);
      return p;
    }
    drawList(ctx, box, spec, page);
    for (const r of page.filter((x) => plan.overPage.includes(x.id))) {
      for (const k of listCapacity(kit.d, kit.s, spec, r, room)) if (textUnits(k.text) > k.capacity) a.overflow.push({ slide: p.no, code, ref: r.id, field: k.key, chars: k.text.length, capacity: k.capacity });
      a.warnings.push(`${code}(${kit.d.id}) ${p.no}장: ${shortId(r.id)} 한 행의 글만으로도 본문 높이를 넘는다 — 원문 그대로 실었으니 입력에서 줄여 주세요`);
    }
    return p;
  });
}

/** 부품이 돌려준 글자 칸 점검(TextCheck) → 넘침 후보 · 경고(글은 자르지 않고 어느 칸이 넘치는지만 알린다) */
export function recordChecks(
  no: number,
  code: string,
  designId: string,
  checks: { ref: string; field: string; text: string; wIn: number; pt: number; lines: number }[],
  overflow: OverflowEstimate[],
  warnings: string[],
): void {
  const over: string[] = [];
  for (const k of checks) {
    if (!k.text) continue;
    const capacity = capacityOf(k.wIn, k.pt, k.lines);
    if (textUnits(k.text) > capacity) {
      overflow.push({ slide: no, code, ref: k.ref, field: k.field, chars: k.text.length, capacity });
      over.push(`${shortId(k.ref)}.${k.field}`);
    }
  }
  if (over.length) warnings.push(`${code}(${designId}) ${no}장: ${over.join('·')} 글이 칸보다 길다 — 원문은 그대로 실었으니 입력에서 줄여 주세요`);
}

/** 안내 상자 하나가 본문 높이를 넘으면 넘침 후보로 — 상자 글은 나눠 싣지 않는다(문단 중간을 자르지 않음) */
export function checkCallout(kit: Kit, no: number, code: string, ref: string, field: string, text: string, wPx: number, hPx: number, roomPx: number, overflow: OverflowEstimate[], warnings: string[]): void {
  if (hPx <= roomPx) return;
  const px = kit.d.tokens.type.body;
  const lines = Math.max(1, Math.floor((roomPx - 52) / (px * LINE_H)));
  overflow.push({ slide: no, code, ref, field, chars: text.length, capacity: capacityOf(kit.s.x(wPx - 80), kit.s.pt(px), lines) });
  warnings.push(`${code}(${kit.d.id}) ${no}장: ${shortId(ref)} ${field} 글이 본문 높이를 넘는다 — 원문 그대로 실었으니 입력에서 줄여 주세요`);
}

/** 그림 칸(1920×1080 시안 px) */
export interface ImageBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type ImageMime = 'image/png' | 'image/jpeg';
// 머리 없는 base64 — 길이 4의 배수와 함께 본다. 글자 하나짜리 반복이라 되짚기가 없다(4글자 묶음 반복식은 약 3.2MB 넘는 그림에서 스택을 넘겼다)
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const isBase64 = (s: string) => s.length % 4 === 0 && BASE64.test(s);
const finite = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** PNG 명세 한 변 상한(2^31 − 1) */
const PNG_MAX_SIDE = 0x7fffffff;
const EMU_PER_IN = 914400;
/** 도형 이름(img:<name>) 꼴 — 입력 글이 이름으로 새지 않게 영문 소문자·숫자·- 만 */
const IMAGE_NAME = /^[a-z0-9-]{1,40}$/;
// XML 1.0 에 쓸 수 없는 글자(제어 글자 · U+FFFE·U+FFFF · 짝 없는 대리 글자) — 그대로 실으면 장 XML 이 깨져 파일이 안 열린다
const XML_BAD = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu;

/**
 * 대체 텍스트 정리 — XML 에 못 쓰는 글자는 지우고, 줄바꿈·탭은 빈칸 하나로 바꾼다.
 * 속성값 안의 줄바꿈은 읽는 쪽(XML 속성값 정규화)에서 어차피 빈칸이 된다 — 미리 바꿔 결과 검사가 읽는 쪽과 같은 한 줄을 보게 한다.
 * 정리하고 빈 칸이면 TypeError.
 */
function cleanAlt(alt: unknown, what: string): string {
  const a = typeof alt === 'string' ? alt.replace(XML_BAD, '').replace(/\r\n?|[\n\t]/g, ' ') : '';
  if (!a.trim()) throw new TypeError(`${what} 대체 텍스트(alt)는 빈 칸 아닌 글자여야 한다`);
  return a;
}

/** 그림 원본 크기(px) — PNG 는 IHDR, JPEG 는 프레임 머리(SOF)에서 읽는다. 형식이 맞지 않거나 못 읽거나 0 크기·명세 밖 크기면 null */
function imagePixelSize(b: Uint8Array, mime: ImageMime): { w: number; h: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  let w = 0;
  let h = 0;
  if (mime === 'image/png') {
    // IHDR 덩어리 길이는 늘 13
    if (b.length < 24 || PNG_SIG.some((v, i) => b[i] !== v) || u32(8) !== 13 || String.fromCharCode(...b.subarray(12, 16)) !== 'IHDR') return null;
    w = u32(16);
    h = u32(20);
    if (w > PNG_MAX_SIDE || h > PNG_MAX_SIDE) return null;
  } else {
    if (b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    for (;;) {
      while (b[i] === 0xff && b[i + 1] === 0xff) i++; // 채움 바이트
      if (i + 4 > b.length || b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xd9 || m === 0xda) return null; // 프레임 머리 전에 그림 끝·스캔 시작
      if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
        i += 2;
        continue;
      }
      const len = u16(i + 2);
      if (len < 2) return null;
      // SOF0~SOF15(허프만 표 C4·산술 부호 DAC CC·예약 C8 제외)
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        if (i + 9 > b.length) return null;
        h = u16(i + 5);
        w = u16(i + 7);
        break;
      }
      i += 2 + len;
    }
  }
  return w > 0 && h > 0 ? { w, h } : null;
}

/**
 * 그림 하나를 장에 — 칸 안에 원본 가로세로 비율을 지켜 가운데에 맞춘다(contain, 자르거나 늘리지 않는다).
 * 원본 크기는 PNG IHDR·JPEG SOF 머리에서 읽는다 — pptxgenjs 의 sizing contain 은 원본 크기를 모르고 w·h 를 원본으로 보아 칸에 늘린다.
 * 대체 텍스트(alt)는 필수(비면 pptxgenjs 가 파일 이름을 넣는다) — 줄바꿈·탭은 빈칸, XML 에 못 쓰는 글자는 지운다(cleanAlt).
 * PNG·JPEG 만 받는다 — SVG 는 pptxgenjs 가 대체 PNG 를 만들지 못해 옛판·변환기에서 빈 그림이 된다.
 * name 은 도형 이름(img:<name>) — 엔진이 정한 이름(영문 소문자·숫자·- 1~40자)만. 결과 검사는 도형 이름도 본다.
 * 잘못된 값(크기를 읽을 수 없는 그림·형식과 다른 바이트·칸에 넣으면 1 EMU 가 안 되는 크기 포함)은 TypeError — pptxgenjs 는 던지지 않고 그림을 빼고 넘어간다.
 */
export function placeImage(c: Kit & { slide: DeckSlide }, img: { data: string; mime: ImageMime }, at: ImageBox, alt: string, name = 'image'): void {
  const altText = cleanAlt(alt, '그림');
  if (typeof name !== 'string' || !IMAGE_NAME.test(name)) throw new TypeError('그림 이름(name)은 영문 소문자·숫자·- 1~40자');
  if (img?.mime !== 'image/png' && img?.mime !== 'image/jpeg') throw new TypeError(`그림 형식 「${String(img?.mime)}」 — image/png·image/jpeg 만`);
  if (typeof img.data !== 'string' || !img.data || !isBase64(img.data)) throw new TypeError('그림 data 는 머리 없는 base64 여야 한다');
  if (!finite(at?.x) || !finite(at?.y) || !finite(at?.w) || !finite(at?.h) || at.w <= 0 || at.h <= 0) throw new TypeError('그림 칸은 유한한 x·y 와 0 보다 큰 w·h');
  const px = imagePixelSize(Buffer.from(img.data, 'base64'), img.mime);
  if (!px) throw new TypeError(`그림 크기를 읽을 수 없다 — ${img.mime} 머리(PNG IHDR·JPEG SOF)가 없거나 0 크기·명세 밖 크기`);
  const { s } = c;
  // 인치 칸에서 맞춘다(가로·세로 배율이 달라도 원본 비율이 유지된다)
  const box = { x: s.x(at.x), y: s.y(at.y), w: s.x(at.w), h: s.y(at.h) };
  const r = Math.min(box.w / px.w, box.h / px.h);
  const w = px.w * r;
  const h = px.h * r;
  // pptxgenjs 는 인치를 EMU 로 반올림한다 — 0 EMU 면 안 보이는 그림이 오류 없이 실린다
  if (!(Math.round(w * EMU_PER_IN) >= 1 && Math.round(h * EMU_PER_IN) >= 1)) throw new TypeError(`그림이 칸에 맞추면 1 EMU 보다 작다(원본 ${px.w}×${px.h}px)`);
  c.slide.addImage({ data: `${img.mime};base64,${img.data}`, x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, altText, objectName: `img:${name}` });
}

/**
 * 아이콘 하나를 장에 — 정사각 size(시안 px). color = 프리셋 색 이름(ink·accent …) 또는 # 없는 6자리 hex.
 * 대체 텍스트를 주지 않으면 아이콘 한국어 이름(줄바꿈·XML 금지 글자 정리는 placeImage 와 같다). 없는 아이콘·색은 TypeError.
 */
export function drawIcon(c: Kit & { slide: DeckSlide }, name: DeckIconName, at: { x: number; y: number; size: number }, o: { color: DesignColorKey | string; alt?: string }): void {
  if (!isDeckIconName(name)) throw new TypeError(`아이콘 「${String(name)}」 은 없다`);
  if (!finite(at?.size) || at.size <= 0) throw new TypeError('아이콘 size 는 0 보다 큰 수');
  const colors = c.d.tokens.colors as Record<string, string>;
  const hex = typeof o?.color === 'string' && Object.hasOwn(colors, o.color) ? colors[o.color] : o?.color;
  const url = iconPngData(name, hex);
  const s = c.s;
  const box = { x: s.x(at.x), y: s.y(at.y), w: s.x(at.size), h: s.y(at.size) };
  if (!finite(box.x) || !finite(box.y)) throw new TypeError('아이콘 x·y 는 유한한 수');
  const altText = cleanAlt(o.alt ?? iconLabel(name), '아이콘');
  c.slide.addImage({ data: url, ...box, altText, objectName: `icon:${name}` });
}

export type Tone ='ink' | 'ink2' | 'positive' | 'caution' | 'negative' | 'accentText';

/** 이행 상태 글자색 — 완료 positive · 미완료·기한초과 negative · 재조치 caution · 그 밖 ink(전파·회의 덱 공용) */
export const statusTone = (st?: string): 'positive' | 'negative' | 'caution' | 'ink' => (st === '완료' ? 'positive' : st === '미완료' || st === '기한초과' ? 'negative' : st === '재조치' ? 'caution' : 'ink');

/** 여러 장으로 나뉜 목록 제목 — 2장 이상이면 「제목 (n/m)」(회의·교안 덱 공용) */
export const pagedTitle = (t: string, pi: number, n: number) => (n > 1 ? `${t} (${pi + 1}/${n})` : t);
export interface CalloutPart {
  text: string;
  bold?: boolean;
  tone?: Tone;
  /** 이 조각 뒤에서 줄을 바꾼다 */
  breakLine?: boolean;
}

/** 안내 상자 높이(px) — 글 줄 수만큼(위아래 여백 포함). 그리기와 장 나누기가 같이 쓴다 */
export function calloutHeight(kit: Pick<Kit, 'd' | 's'>, wPx: number, parts: CalloutPart[], px = kit.d.tokens.type.body): number {
  const fam = listFamily(kit.d);
  const padX = fam === 'hairline' ? 0 : 40;
  const padY = fam === 'hairline' ? 18 : 26;
  const lines = paragraphs(parts).reduce((n, para) => n + wrapLines(para, capacityOf(kit.s.x(wPx - 2 * padX), kit.s.pt(px), 1)), 0);
  return lines * px * LINE_H + 2 * padY;
}

function paragraphs(parts: CalloutPart[]): string[] {
  const out: string[] = [''];
  for (const p of parts) {
    out[out.length - 1] += p.text;
    if (p.breakLine) out.push('');
  }
  if (out.length > 1 && out[out.length - 1] === '') out.pop();
  return out;
}

/**
 * 안내 상자 — 프리셋 면 문법(가는선 위아래 · 남색 테두리 · 검정 굵은 테두리 · 회색 둥근 면 · 흰 둥근 면+가는선).
 * 글은 원문 그대로, 칸은 글 줄 수만큼 높인다. 그린 높이(px)를 돌려준다.
 */
export function drawCallout(c: Kit & { slide: DeckSlide }, at: { x: number; y: number; w: number }, parts: CalloutPart[], o: { px?: number; name?: string } = {}): number {
  const { d, s, slide, pptx, fontFace } = c;
  const C = (k: DesignColorKey) => color(d, k);
  const fam = listFamily(d);
  const px = o.px ?? d.tokens.type.body;
  const h = calloutHeight(c, at.w, parts, px);
  const padX = fam === 'hairline' ? 0 : 40;
  const shape = { objectName: o.name ?? `part:callout-${fam}`, x: s.x(at.x), y: s.y(at.y), w: s.x(at.w), h: s.y(h) };
  const hair = Math.max(0.5, s.pt(1));
  if (fam === 'hairline') {
    for (const ly of [at.y, at.y + h]) slide.addShape(pptx.ShapeType.line, { x: s.x(at.x), y: s.y(ly), w: s.x(at.w), h: 0, line: { color: C(ly === at.y ? 'rule' : 'line'), width: ly === at.y ? s.pt(2) : hair } });
  } else if (fam === 'grid') slide.addShape(pptx.ShapeType.rect, { ...shape, fill: { color: C('bg') }, line: { color: C('accent'), width: hair } });
  else if (fam === 'rowcard') slide.addShape(pptx.ShapeType.rect, { ...shape, fill: { color: C('bg') }, line: { color: C('ink'), width: s.pt(d.tokens.lines.rule) } });
  else if (fam === 'chipcard') slide.addShape(pptx.ShapeType.roundRect, { ...shape, rectRadius: s.y(Math.min(d.tokens.radius.card, h / 2)), fill: { color: C('surface') }, line: { color: C('surface'), width: 0 } });
  else slide.addShape(pptx.ShapeType.roundRect, { ...shape, rectRadius: s.y(Math.min(d.tokens.radius.card, h / 2)), fill: { color: C('surface') }, line: { color: C('line'), width: hair } });
  slide.addText(
    parts.map((p) => ({ text: p.text, options: { bold: p.bold ?? fam === 'rowcard', color: C(p.tone ?? 'ink'), breakLine: p.breakLine } })),
    { x: s.x(at.x + padX), y: s.y(at.y), w: s.x(at.w - 2 * padX), h: s.y(h), fontFace, fontSize: s.pt(px), valign: 'middle', margin: 0 },
  );
  return h;
}
