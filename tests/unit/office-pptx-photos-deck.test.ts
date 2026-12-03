// 덱 사진(사진 조각) — 회의 P5 조치 전·후 사진을 placeImage 로(늘리지 않음·대체 텍스트·메타데이터 제거·EXIF 방향),
// 깨진 사진은 그리기 전 입력 검사에서 INVALID_ARGS. 사진이 들어간 덱은 그림 블록만 바뀐다(블록 밖은 base 와 같다).
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { makeMeetingPptx, type MeetingPhoto, type MeetingSnapshot } from '../../src/lib/office/pptx/meeting';
import { DEFAULT_LIMITS, makeMeetingPptx as libMeeting } from '../../src/lib/office';
import { meetingFinal, meetingPre, PNG_1PX } from './office-pptx-decks.fixture';
import { exifSeg, jpegWith, leaks, phoneJpeg, rgbJpeg, taggedPng, tiff } from './office-pptx-photo.fixture';

const DESIGNS = [undefined, 'quiet', 'field', 'app', 'report', 'story'] as const;

async function entries(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  return { zip, names };
}
/** 장마다 그림 블록 — 이름·대체 텍스트·크기·회전 */
async function picsOf(bytes: Uint8Array) {
  const { zip, names } = await entries(bytes);
  const out: { slide: number; name: string; descr: string; ext: [number, number]; rot: number; flipH: boolean }[] = [];
  for (const n of names.filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x)).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))) {
    const xml = await zip.file(n)!.async('string');
    for (const m of xml.matchAll(/<p:pic>[\s\S]*?<\/p:pic>/g)) {
      const p = m[0];
      const x = p.match(/<a:xfrm([^>]*)>/)![1];
      out.push({
        slide: Number(n.match(/\d+/)![0]),
        name: p.match(/<p:cNvPr [^>]*name="([^"]*)"/)![1],
        descr: p.match(/<p:cNvPr [^>]*descr="([^"]*)"/)![1],
        ext: [Number(p.match(/<a:ext cx="(\d+)"/)![1]), Number(p.match(/<a:ext cx="\d+" cy="(\d+)"/)![1])],
        rot: Number(x.match(/rot="(-?\d+)"/)?.[1] ?? 0) / 60000,
        flipH: /flipH="1"/.test(x),
      });
    }
  }
  return out;
}
/** 장·노트 XML 해시 — 그림 블록을 뺀 것 */
async function noPicHash(bytes: Uint8Array) {
  const { zip, names } = await entries(bytes);
  const h = createHash('sha256');
  for (const n of names.filter((x) => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(x)).sort()) h.update((await zip.file(n)!.async('string')).replace(/<p:pic>[\s\S]*?<\/p:pic>/g, ''));
  return h.digest('hex');
}
const withPhotos = (photos: MeetingPhoto[], base = meetingPre()): MeetingSnapshot => ({ ...base, photos });
const hazardOf = (id: string) => meetingPre().prior.find((p) => p.id === id)!.hazard;

describe('회의 P5 — 사진은 그림 블록만 바뀐다', () => {
  // base 670925c7 에서 뽑은 「<p:pic> 블록을 뺀 장·노트 XML」 해시(견본 meetingPre 의 사진 3장). 사진 조각은 그림 블록 밖을 바꾸지 않는다
  const BASE: Record<string, string> = {
    'none|A4': '52933619403d16f4a02c076c6f01fd72e6e679595e8752500a67879b95661c83',
    'none|16:9': '52bec2ccde55c77a6c2d1ead640e32e9239ba0743767061bc09e2420a6ec18aa',
    'quiet|A4': 'c9de668933de419998d30fa6475effbd2fc53c88c0561b3e205650cc06d74879',
    'quiet|16:9': 'e977c580041ba617f59995435032a5a5aba9936738781394049470874dc7479b',
    'field|A4': '1c25e1f79f53996930ecea3d707e93f8eeaad8e3879cd90befd4d2dd95adbabd',
    'field|16:9': 'dc7fee7e5cda8450ee94fa75c3d60e93b14c3d728b24b50d850c7ee8e1e4cc7f',
    'app|A4': 'b2c37c64c02a1c3ae2c4c14fd3530a91b945afcbab1db3ba967a3567aee41550',
    'app|16:9': '93cfbbc5939e6a89004bfcdf4b2139c524b2a4922f918958fb530a348beffe04',
    'report|A4': '4fa042b4316ed0af1e405395caa47fb07af6da44e8ef10319ff042fc5d312f24',
    'report|16:9': '92b226f8464e0509c7adb04cefaf127e70cac58433c50983e60098144858693d',
    'story|A4': '9818e0da4cfedddaff646e3160b7ba86488c2bc2f846d99b1df0ba26f0ab71b8',
    'story|16:9': 'f55acebd9b85ff14baca7d4ab1bfba2eb426f6d3eaefd07726c4bd6ae80fa3da',
  };
  for (const design of DESIGNS)
    for (const layout of ['A4', '16:9'] as const)
      it(`${design ?? '기본'} ${layout}`, async () => {
        const r = await makeMeetingPptx(meetingPre(), { kind: 'pre', design, layout });
        expect(r.ok, (r.errors ?? []).join()).toBe(true);
        expect(await noPicHash(r.bytes!)).toBe(BASE[`${design ?? 'none'}|${layout}`]);
        expect((await picsOf(r.bytes!)).length).toBe(3);
      });
});

describe('회의 P5 — placeImage(늘리지 않음·대체 텍스트·이름·caption)', () => {
  it('원본 비율 그대로(기본 판·프리셋 판) — 세로 1:3 JPEG·가로 3:1 PNG', async () => {
    const tall = (await rgbJpeg(10, 30)).toString('base64');
    const wide = (await sharp({ create: { width: 30, height: 10, channels: 3, background: '#808080' } }).png().toBuffer()).toString('base64');
    for (const design of DESIGNS) {
      const r = await makeMeetingPptx(withPhotos([{ itemId: 'R-01', side: 'before', data: tall, mime: 'image/jpeg' }, { itemId: 'R-01', side: 'after', data: wide, mime: 'image/png' }]), { kind: 'pre', design });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const ps = await picsOf(r.bytes!);
      expect(ps.map((p) => p.name), String(design)).toEqual(['img:before', 'img:after']);
      expect(Math.abs(ps[0].ext[0] / ps[0].ext[1] - 1 / 3), `${design} 세로`).toBeLessThan(0.01);
      expect(Math.abs(ps[1].ext[0] / ps[1].ext[1] - 3), `${design} 가로`).toBeLessThan(0.03);
    }
  });

  it('대체 텍스트 = 「조치 전 사진 — 〈위험요인〉」·「조치 후 사진 — …」, caption 이 있으면 caption', async () => {
    for (const design of [undefined, 'quiet'] as const) {
      const r = await makeMeetingPptx(withPhotos([
        { itemId: 'R-01', side: 'before', data: PNG_1PX, mime: 'image/png' },
        { itemId: 'R-01', side: 'after', data: PNG_1PX, mime: 'image/png', caption: '합성 — 난간 설치 뒤' },
      ]), { kind: 'pre', design });
      const ps = await picsOf(r.bytes!);
      expect(ps.map((p) => p.descr), String(design)).toEqual([`조치 전 사진 — ${hazardOf('R-01')}`, '합성 — 난간 설치 뒤']);
    }
  });

  it('caption 은 머리 줄에도 보인다(「조치 후 · caption」) — 없으면 머리 줄은 그대로', async () => {
    for (const design of [undefined, 'quiet'] as const) {
      const r = await makeMeetingPptx(withPhotos([{ itemId: 'R-01', side: 'after', data: PNG_1PX, caption: '합성 난간' }]), { kind: 'pre', design });
      const { zip } = await entries(r.bytes!);
      const p5 = r.slides.find((s) => s.code === 'P5')!;
      const xml = await zip.file(`ppt/slides/slide${p5.no}.xml`)!.async('string');
      expect(xml, String(design)).toContain('조치 후 · 합성 난간');
      expect(xml).toContain('>조치 전<');
    }
  });

  it('mime 을 안 준 JPEG 는 JPEG 로 싣는다(전에는 PNG 이름표)', async () => {
    const r = await makeMeetingPptx(withPhotos([{ itemId: 'R-01', side: 'before', data: (await rgbJpeg(4, 4)).toString('base64') }]), { kind: 'pre' });
    expect(r.ok, (r.errors ?? []).join()).toBe(true);
    const { names } = await entries(r.bytes!);
    expect(names.filter((n) => n.startsWith('ppt/media/')).some((n) => /\.jpe?g$/.test(n))).toBe(true);
  });

  it('EXIF 방향 6 사진 — 도형 90° 회전, 보이는 비율 세로', async () => {
    const stored = jpegWith(await rgbJpeg(30, 10), [exifSeg(tiff({ orientation: 6 }))]).toString('base64');
    for (const design of [undefined, 'quiet'] as const) {
      const r = await makeMeetingPptx(withPhotos([{ itemId: 'R-01', side: 'before', data: stored }]), { kind: 'pre', design });
      const [p] = await picsOf(r.bytes!);
      expect(p.rot, String(design)).toBe(90);
      // 회전 전 상자는 저장 비율(가로 3:1)
      expect(Math.abs(p.ext[0] / p.ext[1] - 3)).toBeLessThan(0.03);
    }
  });
});

describe('회의 사진 — 메타데이터가 덱에 남지 않는다', () => {
  it('EXIF(기기·GPS)·XMP·COM·MPF·꼬리 JPEG, 글·eXIf PNG — 덱 안 모든 항목에 마커 글이 없다', async () => {
    const photos: MeetingPhoto[] = [
      { itemId: 'R-01', side: 'before', data: await phoneJpeg(12, 8, 6), mime: 'image/jpeg' },
      { itemId: 'R-01', side: 'after', data: await taggedPng(8, 6), mime: 'image/png' },
    ];
    for (const design of [undefined, 'quiet'] as const) {
      const r = await makeMeetingPptx(withPhotos(photos), { kind: 'pre', design });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const { zip, names } = await entries(r.bytes!);
      for (const n of names) expect(leaks(Buffer.from(await zip.file(n)!.async('uint8array'))), `${design} ${n}`).toEqual([]);
    }
  });
});

describe('깨진 사진 — 그리기 전 입력 검사에서 INVALID_ARGS(INTERNAL 아님)', () => {
  const gif = Buffer.from('GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;', 'latin1').toString('base64');
  const bad = async (): Promise<[string, MeetingPhoto][]> => {
    const jpg = await rgbJpeg(4, 4);
    return [
      ['GIF', { itemId: 'R-01', side: 'before', data: gif }],
      ['잘린 JPEG', { itemId: 'R-01', side: 'before', data: jpg.subarray(0, jpg.length - 40).toString('base64') }],
      ['mime 불일치', { itemId: 'R-01', side: 'before', data: PNG_1PX, mime: 'image/jpeg' }],
      ['받지 않는 mime', { itemId: 'R-01', side: 'before', data: PNG_1PX, mime: 'image/webp' }],
      ['base64 아님', { itemId: 'R-01', side: 'before', data: 'data:image/png;base64,AAAA' }],
    ];
  };
  it('엔진 — ok:false·errors 에 사진 위치, 회의 사전·확정 둘 다', async () => {
    for (const [why, ph] of await bad())
      for (const [kind, base] of [['pre', meetingPre()], ['final', meetingFinal()]] as const) {
        const r = await makeMeetingPptx({ ...base, photos: [ph] }, { kind });
        expect(r.ok, `${why} ${kind}`).toBe(false);
        expect((r.errors ?? []).join(' '), `${why} ${kind}`).toMatch(/photos\[0\]/);
      }
  });
  it('라이브러리 입구 — code INVALID_ARGS', async () => {
    // 정상 사진은 통과(한도·다른 이유로 INVALID_ARGS 가 나는 거짓 통과가 아님을 먼저 본다)
    expect((await libMeeting(meetingPre(), { kind: 'pre', limits: DEFAULT_LIMITS })).ok).toBe(true);
    for (const [why, ph] of await bad()) {
      const r = await libMeeting(withPhotos([ph]), { kind: 'pre', limits: DEFAULT_LIMITS });
      expect(r.ok, why).toBe(false);
      if (!r.ok) {
        expect(r.code, why).toBe('INVALID_ARGS');
        expect(r.message, why).toMatch(/photos\[0\]/);
      }
    }
  });
});
