// 현장 사진 장 — 위험요인(id)을 가리키는 사진(side 'site')을 덱에 실린 위험요인 순서대로 한 장에 두 장씩 싣는다.
// 회의 사전(P6 뒤)·확정본(F4 뒤)·전파본(B2 뒤)·TBM(작업 장 뒤)·교안(E3 뒤)이 같이 쓴다. 회의 확정본·전파본의 조치 전·후 사진(side before·after)도
// 같은 꼴로 한 조치에 한 장. 장 머리는 덱마다(부르는 쪽), 본문은 인치 칸에 그린다. fs·네트워크 없음.
// 덱에 실리지 않은 위험요인의 사진은 싣지 않고 경고로 남긴다(카드에 없는 위험의 사진이 홀로 나오지 않게).
import type { DeckSlide } from './design/slide-types';
import { placeImageIn, type Kit } from './design/deck';
import { color } from './design/head';
import { LINE_H } from './design/b3-geometry';
import { shortId } from './design/lists';
import { capacityOf, textUnits } from './text-units';
import { photoAlt, photoCaption, photoImage, type DeckPhoto, type PhotoSide } from './photo';

/** 한 장에 싣는 사진 수 */
export const SITE_PER_PAGE = 2;
/** 대체 텍스트 앞말(「〈앞말〉 사진 — 〈대상〉」) — 그림 도형 이름은 side 그대로(img:site·img:before·img:after) */
const SIDE_ALT: Record<PhotoSide, string> = { site: '현장', before: '조치 전', after: '조치 후' };
/** 사진 칸 최소 높이(in) — 회의 P5 프리셋 판의 사진 최소 160px 과 비슷한 값. 본문 칸이 이보다 좁으면 사진 아래 글을 줄인다 */
export const SITE_MIN_PHOTO_IN = 1.1;
/** 이보다 낮은 칸에는 사진을 싣지 않는다(in) — 머리 글이 본문 칸을 다 먹은 경우 */
const SITE_NO_PHOTO_IN = 0.1;
/** 사진 아래 글 단계 — 굵은 줄 줄 수·둘째 줄. 본문 칸이 좁으면 둘째 줄 → 굵은 줄 한 줄(말줄임) → 글 없음 순으로 줄인다 */
const SITE_TEXT_LEVELS = [
  { lines: 2, sub: true },
  { lines: 2, sub: false },
  { lines: 1, sub: false },
  { lines: 0, sub: false },
] as const;

/** 한 줄에 들게 자른다 — 넘치면 끝에 말줄임 */
function fitLine(text: string, wIn: number, pt: number): string {
  const cap = capacityOf(wIn, pt, 1);
  if (textUnits(text) <= cap) return text;
  let out = '';
  let u = 0;
  for (const ch of text) {
    const cu = textUnits(ch);
    if (u + cu > cap - 1) break;
    out += ch;
    u += cu;
  }
  return `${out.trimEnd()}\u2026`;
}

/** 덱에 실린 위험요인 하나 — 사진 아래 굵은 줄(label)·둘째 줄 앞 글(sub)·대체 텍스트 대상(subject) */
export interface SiteHazard {
  id: string;
  subject: string;
  label: string;
  sub?: string;
}
export interface SiteShot extends SiteHazard {
  /** 입력 photos 의 자리(경고 위치) */
  at: number;
  photo: DeckPhoto;
}
export interface SiteCheck {
  ref: string;
  field: string;
  text: string;
  wIn: number;
  pt: number;
  lines: number;
}
export interface SiteStyle {
  fontFace: string;
  labelPt: number;
  subPt: number;
  ink: string;
  muted: string;
  /** 두 사진 사이 간격(in) */
  gapIn: number;
}

/** 덱에 실린 위험요인(실린 순서) → 그 위험요인을 가리키는 현장 사진(위험요인 순서, 같은 위험요인 안에서는 입력 순) */
export function siteShots(photos: readonly DeckPhoto[] | undefined, shown: readonly SiteHazard[]): SiteShot[] {
  const list = photos ?? [];
  const out: SiteShot[] = [];
  const seen = new Set<string>();
  for (const h of shown) {
    if (seen.has(h.id)) continue;
    seen.add(h.id);
    list.forEach((p, at) => {
      if (p.side === 'site' && p.itemId === h.id) out.push({ ...h, at, photo: p });
    });
  }
  return out;
}

/** 싣지 않은 현장 사진 → 경고. known = 스냅숏의 위험요인 id · notShown = 덱에 안 실린 까닭 */
export function siteWarnings(photos: readonly DeckPhoto[] | undefined, used: ReadonlySet<number>, known: ReadonlySet<string>, notShown: string): string[] {
  const out: string[] = [];
  (photos ?? []).forEach((p, i) => {
    if (p.side !== 'site' || used.has(i)) return;
    const at = `photos[${i}](${shortId(p.itemId)})`;
    out.push(known.has(p.itemId) ? `${at}: ${notShown} — 현장 사진을 싣지 않았다` : `${at}: 이 id 의 위험요인이 없다 — 현장 사진을 싣지 않았다`);
  });
  return out;
}

/**
 * 현장 사진 장들 — 두 장씩 나눠 장마다 open 으로 머리를 그리고(부르는 쪽) 본문 칸(box, in)에 사진을 나란히.
 * 사진 아래 굵은 줄(label, 두 줄 자리) + 둘째 줄(sub · caption). 글 칸 점검은 record 로.
 * 그림·글은 본문 칸(box) 안에만 — 머리 글이 길어 칸이 좁으면 사진 아래 글을 줄이고(SITE_TEXT_LEVELS), 칸이 거의 없으면 사진을 싣지 않고 알린다
 */
export function drawSitePages(
  shots: readonly SiteShot[],
  open: (pageIndex: number, pageCount: number, page: readonly SiteShot[]) => { slide: DeckSlide; no: number; box: { x: number; y: number; w: number; h: number } },
  st: SiteStyle,
  record: (no: number, checks: SiteCheck[], note?: string) => void,
): void {
  const pages: SiteShot[][] = [];
  for (let i = 0; i < shots.length; i += SITE_PER_PAGE) pages.push(shots.slice(i, i + SITE_PER_PAGE));
  pages.forEach((page, pi) => {
    const { slide, no, box } = open(pi, pages.length, page);
    const colW = (box.w - st.gapIn) / SITE_PER_PAGE;
    const lineH = (st.labelPt * LINE_H) / 72;
    const subH = (st.subPt * LINE_H) / 72 + 0.04;
    const gap = 0.12;
    const textH = (lv: (typeof SITE_TEXT_LEVELS)[number]) => (lv.lines ? gap + lv.lines * lineH + 0.04 + (lv.sub ? subH : 0) : 0);
    // 머리(제목·요점 줄)가 길어 본문이 좁으면 사진 아래 글을 줄여 그림 칸을 지킨다. 그림·글은 칸 안(꼬리 위)에만
    const lv = SITE_TEXT_LEVELS.find((l) => box.h - textH(l) >= SITE_MIN_PHOTO_IN) ?? SITE_TEXT_LEVELS[SITE_TEXT_LEVELS.length - 1];
    const photoH = box.h - textH(lv);
    if (!(photoH >= SITE_NO_PHOTO_IN)) {
      record(no, [], `머리 글이 길어 현장 사진 칸이 좁다 — 이 장의 사진 ${page.length}장을 싣지 못했다(제목·장소 글을 줄여 주세요)`);
      return;
    }
    const note = lv === SITE_TEXT_LEVELS[0] ? undefined : `머리 글이 길어 현장 사진 칸이 좁다 — 사진 아래 글을 ${lv.lines ? '줄였다' : '뺐다'}(제목·장소 글을 줄여 주세요)`;
    const labelH = lv.lines * lineH + 0.04;
    const checks: SiteCheck[] = [];
    page.forEach((s, i) => {
      // 한 장뿐이면 가운데
      const x = page.length === 1 ? box.x + (box.w - colW) / 2 : box.x + i * (colW + st.gapIn);
      placeImageIn(slide, photoImage(s.photo), { x, y: box.y, w: colW, h: photoH }, photoAlt(SIDE_ALT[s.photo.side], s.subject, s.photo), s.photo.side);
      if (!lv.lines) return;
      const ty = box.y + photoH + gap;
      const label = lv.lines === 1 ? fitLine(s.label, colW, st.labelPt) : s.label;
      slide.addText(label, { x, y: ty, w: colW, h: labelH, fontFace: st.fontFace, fontSize: st.labelPt, bold: true, color: st.ink, valign: 'top', margin: 0 });
      checks.push({ ref: s.id, field: 'site.label', text: label, wIn: colW, pt: st.labelPt, lines: lv.lines });
      const sub = lv.sub ? [s.sub, photoCaption(s.photo)].filter(Boolean).join('  ·  ') : '';
      if (sub) {
        slide.addText(sub, { x, y: ty + labelH, w: colW, h: subH, fontFace: st.fontFace, fontSize: st.subPt, color: st.muted, valign: 'top', margin: 0 });
        checks.push({ ref: s.id, field: 'site.caption', text: sub, wIn: colW, pt: st.subPt, lines: 1 });
      }
    });
    record(no, checks, note);
  });
}

/** 프리셋 판 글자·색·간격(굵은 줄 = label, 둘째 줄 = note) */
export function designSiteStyle(kit: Kit): SiteStyle {
  const { d, s } = kit;
  return { fontFace: kit.fontFace, labelPt: s.pt(d.tokens.type.label), subPt: s.pt(d.tokens.type.note), ink: color(d, 'ink'), muted: color(d, 'ink2'), gapIn: s.x(72) };
}
/** 프리셋 판 본문 칸(in) — 머리가 돌려준 본문 위·아래, 좌우는 머리 기준선. safePx = 바닥 여유 */
export function designSiteBox(kit: Kit, box: { top: number; bottom: number }, safePx = 0): { x: number; y: number; w: number; h: number } {
  const { d, s } = kit;
  return { x: s.x(d.head.left), y: box.top, w: s.x(d.head.right - d.head.left), h: box.bottom - box.top - s.y(safePx) };
}
