// 현장 사진 장 — 위험요인(id)을 가리키는 사진(side 'site')을 덱에 실린 위험요인 순서대로 한 장에 두 장씩 싣는다.
// 회의 사전(P6 뒤)·TBM(작업 장 뒤)·교안(E3 뒤)이 같이 쓴다. 장 머리는 덱마다(부르는 쪽), 본문은 인치 칸에 그린다. fs·네트워크 없음.
// 덱에 실리지 않은 위험요인의 사진은 싣지 않고 경고로 남긴다(카드에 없는 위험의 사진이 홀로 나오지 않게).
import type { DeckSlide } from './design/slide-types';
import { placeImageIn, type Kit } from './design/deck';
import { color } from './design/head';
import { LINE_H } from './design/b3-geometry';
import { shortId } from './design/lists';
import { photoAlt, photoCaption, photoImage, type DeckPhoto } from './photo';

/** 한 장에 싣는 사진 수 */
export const SITE_PER_PAGE = 2;
/** 사진 칸 최소 높이(in) — 회의 P5 프리셋 판의 사진 최소 160px 과 비슷한 값 */
export const SITE_MIN_PHOTO_IN = 1.1;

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

/** 현장 사진 수(싣지 않는 덱의 경고용) */
export const siteCount = (photos: unknown): number => (Array.isArray(photos) ? photos.filter((p) => (p as DeckPhoto | null)?.side === 'site').length : 0);

/**
 * 현장 사진 장들 — 두 장씩 나눠 장마다 open 으로 머리를 그리고(부르는 쪽) 본문 칸(box, in)에 사진을 나란히.
 * 사진 아래 굵은 줄(label, 두 줄 자리) + 둘째 줄(sub · caption). 글 칸 점검은 record 로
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
    const labelH = (2 * st.labelPt * LINE_H) / 72 + 0.04;
    const subH = (st.subPt * LINE_H) / 72 + 0.04;
    const gap = 0.12;
    // 머리(제목·요점 줄)가 길어 본문이 좁으면 사진은 최소 높이로 싣고 알린다(그리기에서 던지지 않는다 — 칸 높이 0 이하)
    const room = box.h - gap - labelH - subH;
    const photoH = Math.max(SITE_MIN_PHOTO_IN, room);
    const note = room < SITE_MIN_PHOTO_IN ? `머리 글이 길어 현장 사진 칸이 좁다 — 사진을 최소 높이 ${SITE_MIN_PHOTO_IN}in 로 실어 바닥을 넘을 수 있다(제목·장소 글을 줄여 주세요)` : undefined;
    const checks: SiteCheck[] = [];
    page.forEach((s, i) => {
      // 한 장뿐이면 가운데
      const x = page.length === 1 ? box.x + (box.w - colW) / 2 : box.x + i * (colW + st.gapIn);
      placeImageIn(slide, photoImage(s.photo), { x, y: box.y, w: colW, h: photoH }, photoAlt('현장', s.subject, s.photo), 'site');
      const ty = box.y + photoH + gap;
      slide.addText(s.label, { x, y: ty, w: colW, h: labelH, fontFace: st.fontFace, fontSize: st.labelPt, bold: true, color: st.ink, valign: 'top', margin: 0 });
      checks.push({ ref: s.id, field: 'site.label', text: s.label, wIn: colW, pt: st.labelPt, lines: 2 });
      const sub = [s.sub, photoCaption(s.photo)].filter(Boolean).join('  ·  ');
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
