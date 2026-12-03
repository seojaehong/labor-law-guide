// 현장 사진(사진 조각) — 위험요인을 가리키는 사진(side 'site')을 회의 사전(P6 뒤)·확정본(F4 뒤)·전파본(B2 뒤)·TBM(작업 장 뒤)·교안(E3 뒤)에 싣는다.
// 덱에 실린 위험요인의 사진만, 한 장에 두 장씩. 확정본·전파본은 조치 전·후도 같은 꼴로. 싣지 않는 사진(없는 id·덱에 안 실린 위험요인·완료 아닌 조치)은 경고.
// 사진이 없으면 지금 출력 그대로(고정 해시 시험), 깨진 사진은 그리기 전 INVALID_ARGS.
import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import { makeMeetingPptx, type MeetingPhoto } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import type { DeckPhoto } from '../../src/lib/office/pptx/photo';
import { DEFAULT_LIMITS, makeEducationPptx as libEducation, makeTbmPptx as libTbm } from '../../src/lib/office';
import { DESIGN_IDS } from '../../src/lib/office/pptx/design';
import { education, meetingFinal, meetingPre, PNG_1PX, tbm } from './office-pptx-decks.fixture';
import { deckEntries, deckLeaks, deckNotes, deckPics, deckShapes, deckSize, deckSlides, exifSeg, jpegWith, phoneJpeg, pngChunk, rgbJpeg, rgbPng, slideText, taggedPng, tiff, xmlHash as deckHash } from './office-pptx-photo.fixture';

const site = (itemId: string, data = PNG_1PX, more: Partial<DeckPhoto> = {}): DeckPhoto => ({ itemId, side: 'site', data, ...more });
const codes = (r: { slides: { code: string }[] }) => r.slides.map((s) => s.code).join(',');

describe('회의 사전 — P6 뒤 「현장 사진」 장', () => {
  for (const design of [undefined, 'quiet'] as const)
    it(`${design ?? '기본'} — 신규·변경 위험요인 사진만, 두 장씩, 대체 텍스트 「현장 사진 — 〈위험〉」`, async () => {
      const tall = (await rgbJpeg(10, 30)).toString('base64');
      const photos: MeetingPhoto[] = [
        site('N-01', tall, { caption: '합성 — 통로 조명 꺼짐' }),
        site('R-02'),
        site('R-01'), // 변동 없음 → P6 에 없다
        site('Z-99'), // 없는 위험요인
        { itemId: 'R-01', side: 'before', data: PNG_1PX },
      ];
      const base = await makeMeetingPptx(meetingPre(), { kind: 'pre', design });
      const r = await makeMeetingPptx({ ...meetingPre(), photos }, { kind: 'pre', design });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      // P6 바로 뒤에 한 장(P6 코드), 나머지 장 순서는 그대로
      const b = base.slides.map((s) => s.code);
      const lastP6 = b.lastIndexOf('P6');
      expect(codes(r)).toBe([...b.slice(0, lastP6 + 1), 'P6', ...b.slice(lastP6 + 1)].join(','));
      const at = lastP6 + 1;
      expect(r.slides[at].title).toContain('현장 사진');
      const pics = (await deckPics(r.bytes!)).filter((p) => p.name === 'img:site');
      expect(pics.map((p) => p.slide)).toEqual([at + 1, at + 1]);
      // P6 순서(R-02 변경 → N-01 신규)
      expect(pics.map((p) => p.descr)).toEqual([`현장 사진 — ${meetingPre().hazards.find((h) => h.id === 'R-02')!.situation}`, '합성 — 통로 조명 꺼짐']);
      // 원본 비율(세로 1:3)
      expect(Math.abs(pics[1].ext[0] / pics[1].ext[1] - 1 / 3)).toBeLessThan(0.01);
      // 사진 아래 위험요인 이름 + caption
      const xml = (await deckSlides(r.bytes!))[at];
      expect(slideText(xml)).toContain('합성 — 통로 조명 꺼짐');
      expect(slideText(xml)).toContain(meetingPre().hazards.find((h) => h.id === 'N-01')!.situation);
      // 싣지 않은 사진은 경고(사진 위치·id)
      const w = r.warnings.join('\n');
      expect(w).toMatch(/photos\[2\][^\n]*R-01/);
      expect(w).toMatch(/photos\[3\][^\n]*Z-99/);
      expect(w).not.toMatch(/photos\[[014]\]/);
    });

  it('세 장 이상이면 이어지는 장(두 장씩) — 제목에 (계속)·(n/m)', async () => {
    const photos = [site('N-01'), site('N-01'), site('N-10'), site('N-11'), site('R-02')];
    for (const design of [undefined, 'quiet'] as const) {
      const r = await makeMeetingPptx({ ...meetingPre(), photos }, { kind: 'pre', design });
      const sitePages = r.slides.filter((s) => s.title.includes('현장 사진'));
      expect(sitePages.length, String(design)).toBe(3);
      expect((await deckPics(r.bytes!)).filter((p) => p.name === 'img:site').length).toBe(5);
      // 순서 = P6 에 실린 위험요인 순서(R-02 → N-01 → N-10 → N-11), 같은 위험요인 안에서는 입력 순
      const order = (await deckPics(r.bytes!)).filter((p) => p.name === 'img:site').map((p) => p.descr.replace('현장 사진 — ', ''));
      const sit = (id: string) => meetingPre().hazards.find((h) => h.id === id)!.situation;
      expect(order).toEqual([sit('R-02'), sit('N-01'), sit('N-01'), sit('N-10'), sit('N-11')]);
    }
  });

  it('caption 이 칸보다 길면 넘침 후보', async () => {
    const r = await makeMeetingPptx({ ...meetingPre(), photos: [site('N-01', PNG_1PX, { caption: '가'.repeat(200) })] }, { kind: 'pre' });
    expect(r.overflowEstimates.some((o) => o.ref === 'N-01' && o.field === 'site.caption')).toBe(true);
  });
});

describe('회의 확정본·전파본 — 사진을 싣는다(G4 20)', () => {
  /** 확정본 견본(신규 N-01·변경 R-02, 완료된 전회 조치 R-01)에 사진 — 현장 둘(신규·변경)·없는 id 하나·R-01 조치 전·후 */
  const finalPhotos = (): MeetingPhoto[] => [
    site('N-01', PNG_1PX, { caption: '합성 현장 신규' }),
    site('R-02', PNG_1PX, { caption: '합성 현장 변경' }),
    site('Z-99', PNG_1PX, { caption: '합성 현장 없음' }),
    { itemId: 'R-01', side: 'before', data: PNG_1PX, caption: '합성 조치 전' },
    { itemId: 'R-01', side: 'after', data: PNG_1PX, caption: '합성 조치 후' },
  ];
  /** 장 번호 no 의 앞·자기·뒤 장 코드 */
  const around = (slides: { code: string }[], no: number) => [slides[no - 2]?.code, slides[no - 1]?.code, slides[no]?.code];

  for (const design of [undefined, 'quiet'] as const) {
    it(`확정본 ${design ?? '기본'} — F4 조치 계획 뒤 「현장 사진」(신규·변경 위험요인) · 「조치 전·후」(완료된 전회 조치) 장`, async () => {
      const base = await makeMeetingPptx(meetingFinal(), { kind: 'final', design });
      const r = await makeMeetingPptx({ ...meetingFinal(), photos: finalPhotos() }, { kind: 'final', design });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const pics = (await deckPics(r.bytes!)).filter((p) => p.name.startsWith('img:'));
      expect(pics.map((p) => [p.name, p.descr])).toEqual([
        ['img:site', '합성 현장 신규'],
        ['img:site', '합성 현장 변경'],
        ['img:before', '합성 조치 전'],
        ['img:after', '합성 조치 후'],
      ]);
      // F4 뒤, F5 앞 — 현장 사진 한 장 + 조치 전·후 한 장(전·후는 같은 장)
      const added = r.slides.length - base.slides.length;
      expect(added).toBe(2);
      const mid = r.slides.filter((s) => s.title.includes('현장 사진') || s.title.includes('조치 전·후')).map((s) => s.no);
      expect(mid).toEqual([...new Set(pics.map((p) => p.slide))]);
      // 조치 계획(F4) 바로 뒤 현장 사진, 그 뒤 조치 전·후, 그 뒤 F5
      expect(r.slides[pics[0].slide - 2].title).toContain('조치 계획');
      expect(pics[2].slide).toBe(pics[0].slide + 1);
      expect(around(r.slides, pics[2].slide)).toEqual(['F4', 'F4', 'F5']);
      expect(pics[2].slide).toBe(pics[3].slide);
      const w = r.warnings.join('\n');
      expect(w).toMatch(/photos\[2\]\(Z-99\): 이 id 의 위험요인이 없다/);
      expect(w).not.toMatch(/photos\[[0134]\]/);
      expect(w).not.toMatch(/확정본에는/);
    });

    it(`전파본 ${design ?? '기본'} — B2(새로 생기거나 바뀐 위험) 뒤 현장 사진, B5(지난번 대책) 뒤 조치 전·후`, async () => {
      const r = await makeBroadcastPptx({ ...meetingFinal(), photos: finalPhotos() }, { design });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const pics = (await deckPics(r.bytes!)).filter((p) => p.name.startsWith('img:'));
      expect(pics.map((p) => [p.name, p.descr])).toEqual([
        ['img:site', '합성 현장 신규'],
        ['img:site', '합성 현장 변경'],
        ['img:before', '합성 조치 전'],
        ['img:after', '합성 조치 후'],
      ]);
      // B2 바로 뒤(B3 앞) 현장 사진 한 장, B5 바로 뒤(B6 앞) 조치 전·후 한 장
      expect(pics[1].slide).toBe(pics[0].slide);
      expect(around(r.slides, pics[0].slide)).toEqual(['B2', 'B2', 'B3']);
      expect(r.slides[pics[0].slide - 1].title).toContain('현장 사진');
      expect(around(r.slides, pics[2].slide)).toEqual(['B5', 'B5', 'B6']);
      expect(r.slides[pics[2].slide - 1].title).toContain('조치 전·후');
      expect(pics[3].slide).toBe(pics[2].slide);
      const w = r.warnings.join('\n');
      expect(w).toMatch(/photos\[2\]\(Z-99\)/);
      expect(w).not.toMatch(/전파본에는/);
    });

    it(`사진 없음 · 빈 photos — 지금 출력 그대로(확정본·전파본 ${design ?? '기본'})`, async () => {
      const a = await makeMeetingPptx(meetingFinal(), { kind: 'final', design });
      const b = await makeMeetingPptx({ ...meetingFinal(), photos: [] }, { kind: 'final', design });
      expect(await deckHash(b.bytes!)).toBe(await deckHash(a.bytes!));
      const c = await makeBroadcastPptx(meetingFinal(), { design });
      const d = await makeBroadcastPptx({ ...meetingFinal(), photos: undefined } as never, { design });
      expect(d.ok, (d.errors ?? []).join()).toBe(true);
      expect(await deckHash(d.bytes!)).toBe(await deckHash(c.bytes!));
    });
  }

  it('전파본도 회의 덱과 같은 검사 — 깨진 사진·file 만 준 사진은 INVALID_ARGS', async () => {
    const gif = Buffer.from('GIF89a', 'latin1').toString('base64');
    for (const ph of [site('N-01', gif), { itemId: 'R-01', side: 'before', file: '합성/사진.png' }]) {
      const r = await makeBroadcastPptx({ ...meetingFinal(), photos: [ph as MeetingPhoto] });
      expect(r.ok).toBe(false);
      expect((r.errors ?? []).join(' ')).toMatch(/photos\[0\]/);
    }
  });
});

describe('회의 사진 — 모든 사진은 실리거나 경고에 나온다(G4 9·20)', () => {
  /** 사진마다 caption 「합성 사진 i」 — 대체 텍스트로 어느 사진이 실렸는지 안다 */
  const mixed = (): MeetingPhoto[] =>
    (
      [
        ['N-01', 'site'], // 신규 — 실림
        ['R-01', 'site'], // 사전 = 변동 없음, 확정 = 위험요인 목록에 없음 — 경고
        ['Z-99', 'site'], // 없는 위험요인 — 경고
        ['R-01', 'before'], // 완료 — 실림
        ['R-01', 'after'], // 완료 — 실림
        ['R-01', 'before'], // 같은 조치·같은 쪽 둘째 — 경고
        ['R-04', 'before'], // 사전 = 기한초과(완료 아님), 확정 = 없는 조치 — 경고
        ['Z-98', 'after'], // 없는 조치 — 경고
      ] as const
    ).map(([itemId, side], i) => ({ itemId, side, data: PNG_1PX, caption: `합성 사진 ${i}` }));

  const decks: [string, (d: 'quiet' | undefined) => Promise<{ ok: boolean; bytes?: Uint8Array; warnings: string[]; errors?: string[] }>][] = [
    ['사전', (design) => makeMeetingPptx({ ...meetingPre(), photos: mixed() }, { kind: 'pre', design })],
    ['확정', (design) => makeMeetingPptx({ ...meetingFinal(), photos: mixed() }, { kind: 'final', design })],
    ['전파', (design) => makeBroadcastPptx({ ...meetingFinal(), photos: mixed() }, { design })],
  ];
  for (const [name, make] of decks)
    for (const design of [undefined, 'quiet'] as const)
      it(`${name} ${design ?? '기본'} — 실린 사진 + 경고에 나온 사진 = 입력 8장, 겹치지 않음`, async () => {
        const r = await make(design);
        expect(r.ok, (r.errors ?? []).join()).toBe(true);
        const placed = (await deckPics(r.bytes!)).filter((p) => p.name.startsWith('img:')).map((p) => Number(p.descr.replace('합성 사진 ', '')));
        // 경고 머리의 photos[i] 만 센다(「앞에 있다(photos[j])」 같은 본문 참조는 빼고)
        const warned = [...new Set(r.warnings.map((w) => /^photos\[(\d+)\]/.exec(w)?.[1]).filter((x) => x !== undefined).map(Number))];
        expect([...placed].sort(), '실린 사진').toEqual([0, 3, 4]);
        expect([...warned].sort(), '경고').toEqual([1, 2, 5, 6, 7]);
      });

  it('경고 문구 — 없는 조치·완료 아님·같은 쪽 둘째(사전)', async () => {
    const r = await makeMeetingPptx({ ...meetingPre(), photos: mixed() }, { kind: 'pre' });
    const w = r.warnings.join('\n');
    expect(w).toMatch(/photos\[5\]\(R-01\): 같은 조치의 조치 전 사진이 앞에 있다\(photos\[3\]\) — 첫 사진만 실었다/);
    expect(w).toMatch(/photos\[6\]\(R-04\): 완료된 전회 조치가 아니다\(상태 기한초과\) — 조치 전·후 사진을 싣지 않았다/);
    expect(w).toMatch(/photos\[7\]\(Z-98\): 이 id 의 전회 조치가 없다 — 조치 전·후 사진을 싣지 않았다/);
  });
});

describe('TBM — 작업 장 뒤 「현장 사진」 장(카드 번호와 같은 번호)', () => {
  for (const design of [undefined, 'quiet'] as const)
    it(`${design ?? '기본'}`, async () => {
      const photos = [site('H-new'), site('H-bad', PNG_1PX, { caption: '합성 후진 경보기' }), site('H-ok'), site('H-s1'), site('H-zz')];
      const base = await makeTbmPptx(tbm(), { design });
      const r = await makeTbmPptx({ ...tbm(), photos }, { design });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      expect(r.picks).toEqual(base.picks);
      // 작업마다 마지막 장 뒤에 한 장, 코드·작업 id 는 그 작업
      const b = base.slides.map((s) => `${s.code}:${s.taskId}`);
      const lastT1 = b.lastIndexOf('T1:T-1');
      expect(r.slides.map((s) => `${s.code}:${s.taskId}`)).toEqual([...b.slice(0, lastT1 + 1), 'T1:T-1', ...b.slice(lastT1 + 1), 'T2:T-2']);
      expect(r.slides.map((s) => s.no)).toEqual(r.slides.map((_, i) => i + 1));
      const pics = (await deckPics(r.bytes!)).filter((p) => p.name === 'img:site');
      // 카드 순서(H-bad 1 → H-new 3), 작업 2 는 H-s1
      expect(pics.map((p) => [p.slide, p.descr])).toEqual([
        [lastT1 + 2, '합성 후진 경보기'],
        [lastT1 + 2, '현장 사진 — 새로 생긴 위험'],
        [r.slides.length, '현장 사진 — 사다리에서 떨어짐'],
      ]);
      const xml = (await deckSlides(r.bytes!))[lastT1 + 1];
      const t = slideText(xml);
      expect(t).toMatch(/1 {2}후진 중 보행자 접촉/);
      expect(t).toMatch(/3 {2}새로 생긴 위험/);
      // 꼬리 쪽 번호 = 장 번호 · 요점 줄은 현장 사진 장의 것(작업 장의 「조심할 것 N가지」가 아님)
      expect(t).toContain(`   ${lastT1 + 2}`);
      expect(t).toContain('카드 번호와 같은 위험의 현장 사진');
      expect(t).not.toContain('조심할 것');
      const w = r.warnings.join('\n');
      expect(w).toMatch(/photos\[2\][^\n]*H-ok/);
      expect(w).toMatch(/photos\[4\][^\n]*H-zz/);
      expect(w).not.toMatch(/photos\[[013]\]/);
    });

  it('사진 없음 · 빈 photos — 지금 출력 그대로', async () => {
    for (const design of [undefined, 'quiet'] as const) {
      const a = await makeTbmPptx(tbm(), { design });
      const b = await makeTbmPptx({ ...tbm(), photos: [] }, { design });
      expect(await deckHash(b.bytes!)).toBe(await deckHash(a.bytes!));
    }
  });

  it('EXIF 방향 6 사진 — 도형 90° 회전', async () => {
    const stored = jpegWith(await rgbJpeg(30, 10), [exifSeg(tiff({ orientation: 6 }))]).toString('base64');
    const r = await makeTbmPptx({ ...tbm(), photos: [site('H-s1', stored)] });
    const [p] = (await deckPics(r.bytes!)).filter((x) => x.name === 'img:site');
    expect(p.rot).toBe(90);
  });
});

describe('TBM — 같은 위험요인 id 가 여러 작업에 있을 때 사진은 한 번만(G4 2·10)', () => {
  /** 작업 3개가 모두 위험요인 id H-1 을 가진 TBM(위험 내용은 작업마다 다르다) */
  const shared = () => ({
    ...tbm(),
    tasks: ['T-1', 'T-2', 'T-3'].map((id, i) => ({ id, process: `합성 작업 ${i + 1}`, hazards: [{ id: 'H-1', situation: `작업 ${i + 1}의 위험`, measures: ['대책'], acceptability: 'conditional' as const }] })),
  });
  const media = async (bytes: Uint8Array) => (await deckEntries(bytes)).names.filter((n) => n.startsWith('ppt/media/')).length;

  for (const design of [undefined, 'quiet'] as const)
    it(`${design ?? '기본'} — taskId 없으면 그 위험을 처음 실은 작업 뒤에만, taskId 있으면 그 작업 뒤에만(미디어 수 = 실은 사진 수)`, async () => {
      const photos = [site('H-1', PNG_1PX, { caption: '합성 가' }), site('H-1', PNG_1PX, { caption: '합성 나', taskId: 'T-3' })];
      const base = await makeTbmPptx(shared(), { design });
      const r = await makeTbmPptx({ ...shared(), photos }, { design });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const pics = (await deckPics(r.bytes!)).filter((p) => p.name === 'img:site');
      expect(pics.map((p) => [r.slides[p.slide - 1].taskId, p.descr])).toEqual([
        ['T-1', '합성 가'],
        ['T-3', '합성 나'],
      ]);
      expect((await media(r.bytes!)) - (await media(base.bytes!))).toBe(2);
      // 현장 사진 장은 작업 1·3 뒤에만
      expect(r.slides.filter((s) => s.title.includes('현장 사진')).map((s) => s.taskId)).toEqual(['T-1', 'T-3']);
      const w = r.warnings.join('\n');
      expect(w).toMatch(/photos\[0\]\(H-1\): 이 위험요인 id 가 작업 3개\(T-1·T-2·T-3\)에 있다 — 첫 작업\(T-1\) 뒤에만 실었다/);
      expect(w).not.toMatch(/photos\[1\]/);
    });

  it('taskId 의 작업이 없거나 그 작업 카드에 안 실린 위험 — 싣지 않고 경고', async () => {
    const photos = [site('H-1', PNG_1PX, { taskId: 'T-9' }), site('H-ok', PNG_1PX, { taskId: 'T-2' }), site('H-1', PNG_1PX, { taskId: 'T-2' }), site('H-2', PNG_1PX, { taskId: 'T-2' })];
    const s = shared();
    // 작업 2 에 덜 급한 위험 H-2 를 더하고 카드에는 하나만(maxHazards 1) — H-2 는 카드에서 빠진다
    s.tasks[1].hazards.push({ id: 'H-2', situation: '덜 급한 위험', measures: ['대책'], acceptability: 'acceptable' as never });
    const r = await makeTbmPptx({ ...s, photos }, { maxHazards: 1 });
    expect(r.ok, (r.errors ?? []).join()).toBe(true);
    const w = r.warnings.join('\n');
    expect(w).toMatch(/photos\[0\]\(H-1\): taskId T-9 의 작업이 없다 — 현장 사진을 싣지 않았다/);
    expect(w).toMatch(/photos\[1\]\(H-ok\): 작업 T-2 카드에 이 위험요인이 없다 — 현장 사진을 싣지 않았다/);
    expect(w).toMatch(/photos\[3\]\(H-2\): 작업 T-2 카드에 이 위험요인이 실리지 않는다/);
    expect(w).not.toMatch(/photos\[2\]/);
    expect((await deckPics(r.bytes!)).filter((p) => p.name === 'img:site').length).toBe(1);
  });

  it('taskId 모양 — 글자가 아니거나 빈 글이면 INVALID_ARGS', async () => {
    for (const taskId of [3, '', '  ', null]) {
      const r = await makeTbmPptx({ ...tbm(), photos: [site('H-bad', PNG_1PX, { taskId: taskId as never })] });
      expect(r.ok, String(taskId)).toBe(false);
      expect((r.errors ?? []).join(' ')).toMatch(/photos\[0\]\.taskId: 글자/);
    }
  });

  it('한 작업 안 위험요인 id 가 겹치면 경고(10)', async () => {
    const s = tbm();
    s.tasks[1].hazards.push({ ...s.tasks[1].hazards[0], situation: '다른 위험' });
    const r = await makeTbmPptx(s);
    expect(r.ok).toBe(true);
    expect(r.warnings.join('\n')).toMatch(/T-2: 위험요인 id 가 겹친다\(H-s1\)/);
    expect((await makeTbmPptx(tbm())).warnings.join('\n')).not.toMatch(/겹친다/);
  });
});

describe('교안 — E3 뒤 「현장 사진」 장', () => {
  for (const design of [undefined, 'quiet'] as const)
    it(`${design ?? '기본'}`, async () => {
      const base = await makeEducationPptx(education(), { design });
      const r = await makeEducationPptx({ ...education(), photos: [site('H-2'), site('H-x4')] }, { design });
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const b = base.slides.map((s) => s.code);
      const lastE3 = b.lastIndexOf('E3');
      expect(codes(r)).toBe([...b.slice(0, lastE3 + 1), 'E3', ...b.slice(lastE3 + 1)].join(','));
      expect(r.slides[lastE3 + 1].title).toContain('현장 사진');
      const pics = (await deckPics(r.bytes!)).filter((p) => p.name === 'img:site');
      expect(pics.map((p) => [p.slide, p.descr])).toEqual([[lastE3 + 2, `현장 사진 — ${education().hazards.find((h) => h.id === 'H-2')!.situation}`]]);
      expect(r.warnings.join('\n')).toMatch(/photos\[1\][^\n]*H-x4/);
    });

  it('사진 없음 · 빈 photos — 지금 출력 그대로', async () => {
    for (const design of [undefined, 'quiet'] as const) {
      const a = await makeEducationPptx(education(), { design });
      const b = await makeEducationPptx({ ...education(), photos: [] }, { design });
      expect(await deckHash(b.bytes!)).toBe(await deckHash(a.bytes!));
    }
  });
});

describe('현장 사진 — 메타데이터가 덱에 남지 않는다', () => {
  it('TBM·교안·회의 사전 — 덱 안 모든 항목에 마커 글이 없다', async () => {
    const photos = [site('H-bad', await phoneJpeg(12, 8, 6)), site('H-new', await taggedPng(8, 6))];
    for (const design of [undefined, 'quiet'] as const) {
      const t = await makeTbmPptx({ ...tbm(), photos }, { design });
      expect(t.ok, (t.errors ?? []).join()).toBe(true);
      expect(await deckLeaks(t.bytes!)).toEqual([]);
      const e = await makeEducationPptx({ ...education(), photos: [site('H-2', await phoneJpeg(12, 8, 6))] }, { design });
      expect(await deckLeaks(e.bytes!)).toEqual([]);
      const m = await makeMeetingPptx({ ...meetingPre(), photos: [site('N-01', await phoneJpeg(12, 8, 3)), site('R-02', await taggedPng(8, 6))] }, { kind: 'pre', design });
      expect(await deckLeaks(m.bytes!)).toEqual([]);
    }
  });
});

describe('그리기에서 던지지 않는다 — 검사를 지난 입력', () => {
  /** IHDR 만 극단인 PNG(픽셀은 읽지 않으므로 IDAT 은 작게) */
  const pngOfSize = (w: number, h: number) => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(Buffer.alloc(16))), pngChunk('IEND', Buffer.alloc(0))]).toString('base64');
  };
  it('가로세로 비가 극단인 사진(1×5,000,000) — 입력 오류(INVALID_ARGS), 그리기 TypeError(INTERNAL) 아님', async () => {
    const thin = pngOfSize(1, 5_000_000);
    const wide = pngOfSize(5_000_000, 1);
    for (const design of [undefined, 'quiet'] as const) {
      for (const data of [thin, wide]) {
        const m = await makeMeetingPptx({ ...meetingPre(), photos: [{ itemId: 'R-01', side: 'before', data }] }, { kind: 'pre', design });
        expect(m.ok, `회의 ${design}`).toBe(false);
        expect((m.errors ?? []).join(' ')).toMatch(/photos\[0\][^ ]* .*가로세로/);
        const t = await makeTbmPptx({ ...tbm(), photos: [site('H-bad', data)] }, { design });
        expect(t.ok, `TBM ${design}`).toBe(false);
        const e = await makeEducationPptx({ ...education(), photos: [site('H-2', data)] }, { design });
        expect(e.ok, `교안 ${design}`).toBe(false);
      }
    }
    const lib = await libTbm({ ...tbm(), photos: [site('H-bad', thin)] }, { limits: DEFAULT_LIMITS });
    expect(lib.ok).toBe(false);
    if (!lib.ok) expect(lib.code).toBe('INVALID_ARGS');
    // 파노라마 정도(1:20)는 받는다 — G4 3: 디코더가 여는 진짜 그림으로(예전 견본은 머리만 맞고 그림 자료가 깨져 있었다)
    expect((await makeTbmPptx({ ...tbm(), photos: [site('H-bad', (await rgbPng(2000, 100)).toString('base64'))] })).ok).toBe(true);
  });

  it('TBM 프리셋 판 — 작업 이름·장소가 길어 머리가 본문을 먹어도 현장 사진 장은 만들고 경고', async () => {
    const long = { ...tbm(), tasks: [{ ...tbm().tasks[0], process: '긴 작업 이름 '.repeat(42).slice(0, 300), place: '긴 장소 '.repeat(60).slice(0, 300) }], photos: [site('H-bad')] };
    for (const design of ['quiet', 'field', 'app', 'report', 'story'] as const) {
      const r = await makeTbmPptx(long, { design });
      expect(r.ok, `${design} ${(r.errors ?? []).join()}`).toBe(true);
      expect((await deckPics(r.bytes!)).filter((p) => p.name === 'img:site').length, design).toBe(1);
      expect(r.warnings.some((w) => w.includes(`T1(${design})`) && w.includes('현장 사진 칸이 좁다')), design).toBe(true);
    }
  });

  it('caption 의 줄바꿈·제어 글자 — 빈칸·지움, 장 XML 에 제어 글자가 남지 않는다', async () => {
    const cap = '합성\n설명\u0001\u000b끝\t꼬리';
    const r = await makeTbmPptx({ ...tbm(), photos: [site('H-bad', PNG_1PX, { caption: cap })] });
    expect(r.ok, (r.errors ?? []).join()).toBe(true);
    const [p] = (await deckPics(r.bytes!)).filter((x) => x.name === 'img:site');
    expect(p.descr).toBe('합성 설명끝 꼬리');
    for (const xml of await deckSlides(r.bytes!)) expect(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(xml)).toBe(false);
    expect(slideText((await deckSlides(r.bytes!))[1])).toContain('합성 설명끝 꼬리');
  });
});

describe('현장 사진 장 배치 — 글은 그림 아래, 한 장이면 가운데, 근거 anchor', () => {
  it('사진 아래 굵은 줄의 위 끝 ≥ 그림 아래 끝(기본·quiet, TBM·교안·회의 사전)', async () => {
    const tall = (await rgbJpeg(10, 30)).toString('base64');
    for (const design of [undefined, 'quiet'] as const) {
      const decks = [
        await makeTbmPptx({ ...tbm(), photos: [site('H-bad', tall), site('H-new')] }, { design }),
        await makeEducationPptx({ ...education(), photos: [site('H-2', tall)] }, { design }),
        await makeMeetingPptx({ ...meetingPre(), photos: [site('N-01', tall), site('R-02')] }, { kind: 'pre', design }),
      ];
      for (const r of decks) {
        expect(r.ok, (r.errors ?? []).join()).toBe(true);
        for (const shapes of await deckShapes(r.bytes!)) {
          const pics = shapes.filter((s) => s.name === 'img:site');
          for (const p of pics) {
            // 같은 칸(가로가 겹치는) 글 상자 중 그림 칸 아래쪽 것 — 굵은 줄·둘째 줄
            const below = shapes.filter((s) => s.kind === 'sp' && s.text && !s.name.startsWith('foot') && s.x < p.x + p.w && s.x + s.w > p.x && s.y > p.y);
            expect(below.length, `${design} 그림 아래 글`).toBeGreaterThan(0);
            for (const t of below) expect(t.y, `${design} ${t.text}`).toBeGreaterThanOrEqual(p.y + p.h - 1e-6);
          }
        }
      }
    }
  });

  it('한 장짜리 장의 그림은 본문 가운데(기본 = 장 가운데, 프리셋 = 바닥줄 왼쪽·오른쪽 끝의 가운데)', async () => {
    for (const design of [undefined, 'quiet', 'report'] as const) {
      const r = await makeTbmPptx({ ...tbm(), photos: [site('H-s1')] }, { design });
      const { w } = await deckSize(r.bytes!);
      const shapes = (await deckShapes(r.bytes!)).find((s) => s.some((x) => x.name === 'img:site'))!;
      const p = shapes.find((s) => s.name === 'img:site')!;
      const fl = shapes.find((s) => s.name === 'foot:left');
      const fr = shapes.find((s) => s.name === 'foot:right');
      const mid = fl && fr ? (fl.x + fr.x + fr.w) / 2 : w / 2;
      expect(Math.abs(p.x + p.w / 2 - mid), String(design)).toBeLessThan(0.01);
    }
  });

  it('TBM 현장 사진 장의 근거 anchor = 그 장 사진의 위험요인 근거(장 목록·노트)', async () => {
    for (const design of [undefined, 'quiet'] as const) {
      const r = await makeTbmPptx({ ...tbm(), photos: [site('H-bad')] }, { design });
      const at = r.slides.findIndex((s) => s.title.includes('현장 사진'));
      expect(r.slides[at].anchors, String(design)).toEqual(['A-1']);
      expect((await deckNotes(r.bytes!))[at], String(design)).toContain('A-1');
    }
  });
});

describe('현장 사진 장 — 머리가 길어 본문이 좁아도 그림·글은 꼬리 위·장 안(G4 5)', () => {
  /** 작업 이름·장소가 n자인 TBM(사진 두 장) */
  const longTbm = (n: number) => ({ ...tbm(), tasks: [{ ...tbm().tasks[0], process: '긴 작업 이름 '.repeat(Math.ceil(n / 7)).slice(0, n), place: '긴 장소 '.repeat(Math.ceil(n / 5)).slice(0, n) }], photos: [site('H-bad'), site('H-new', PNG_1PX, { caption: '합성 설명 '.repeat(10) })] });
  /** 현장 사진 장마다 — 그림·사진 아래 글 상자가 꼬리(없으면 장 바닥) 위에 있는지 */
  async function siteBodyOverflow(bytes: Uint8Array, slides: { no: number; title: string }[]): Promise<string[]> {
    const { h: H } = await deckSize(bytes);
    const all = await deckShapes(bytes);
    const bad: string[] = [];
    for (const s of slides.filter((x) => x.title.includes('현장 사진'))) {
      const shapes = all[s.no - 1];
      const foot = shapes.filter((x) => x.name.startsWith('foot'));
      const floor = Math.min(H, ...foot.map((f) => f.y));
      const pics = shapes.filter((x) => x.name === 'img:site');
      if (!pics.length) continue;
      const top = Math.min(...pics.map((p) => p.y));
      // 사진 아래 글 = 그림 칸 위 끝 아래에 있는 글 상자(머리 제목·요점 줄은 그 위)
      const body = [...pics, ...shapes.filter((x) => x.kind === 'sp' && x.text && !x.name.startsWith('foot') && x.y >= top)];
      for (const b of body) if (b.y + b.h > floor + 1e-6) bad.push(`${s.no}장 ${b.name || b.text.slice(0, 12)} 바닥 ${(b.y + b.h).toFixed(2)} > ${floor.toFixed(2)}`);
    }
    return bad;
  }

  it('기본 2판 + 프리셋 5종 × 2판형 — 작업 이름·장소 40·300자', async () => {
    for (const layout of ['A4', '16:9'] as const)
      for (const design of [undefined, ...DESIGN_IDS])
        for (const n of [40, 300]) {
          const r = await makeTbmPptx(longTbm(n), { design, layout });
          const at = `${design ?? '기본'} ${layout} ${n}자`;
          expect(r.ok, `${at} ${(r.errors ?? []).join()}`).toBe(true);
          expect(await siteBodyOverflow(r.bytes!, r.slides), at).toEqual([]);
          // 사진은 싣는다(칸이 좁으면 사진 아래 글을 줄이고 알린다)
          expect((await deckPics(r.bytes!)).filter((p) => p.name === 'img:site').length, at).toBe(2);
        }
  });

  it('좁은 칸 — 둘째 줄부터 빼고 굵은 줄은 한 줄로 줄여 말줄임(글은 칸 안)', async () => {
    const r = await makeTbmPptx(longTbm(300), { design: 'report' });
    const w = r.warnings.find((x) => x.includes('현장 사진 칸이 좁다'));
    expect(w).toMatch(/사진 아래 글을 (줄였다|뺐다)/);
    const s = r.slides.find((x) => x.title.includes('현장 사진'))!;
    const text = slideText((await deckSlides(r.bytes!))[s.no - 1]);
    // caption(둘째 줄)은 빠지고 대체 텍스트에만 남는다
    expect(text).not.toContain('합성 설명');
  });

  it('엔진 직접 호출 — 제목이 아주 길어 본문 칸이 0 이하여도 던지지 않는다(사진을 싣지 못하면 알린다)', async () => {
    for (const design of DESIGN_IDS) {
      const r = await makeTbmPptx(longTbm(3000), { design });
      expect(r.ok, `${design} ${(r.errors ?? []).join()}`).toBe(true);
      expect(await siteBodyOverflow(r.bytes!, r.slides), design).toEqual([]);
      const n = (await deckPics(r.bytes!)).filter((p) => p.name === 'img:site').length;
      if (n < 2) expect(r.warnings.some((x) => x.includes('싣지 못했다')), design).toBe(true);
    }
  });
});

describe('현장 사진 입력 검사 — INVALID_ARGS', () => {
  const gif = Buffer.from('GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;', 'latin1').toString('base64');
  it('TBM·교안 — side 는 site 만, 깨진 사진·caption 200자 초과·201장', async () => {
    const bad: [string, unknown][] = [
      ['before', [{ itemId: 'H-bad', side: 'before', data: PNG_1PX }]],
      ['GIF', [site('H-bad', gif)]],
      ['caption', [site('H-bad', PNG_1PX, { caption: '가'.repeat(201) })]],
      ['201장', Array.from({ length: 201 }, () => site('H-bad'))],
      ['배열 아님', { itemId: 'H-bad' }],
    ];
    for (const [why, photos] of bad) {
      const t = await makeTbmPptx({ ...tbm(), photos } as never);
      expect(t.ok, `TBM ${why}`).toBe(false);
      expect((t.errors ?? []).join(' '), `TBM ${why}`).toMatch(/photos/);
      const e = await makeEducationPptx({ ...education(), photos } as never);
      expect(e.ok, `교안 ${why}`).toBe(false);
    }
  });
  it('회의 — side 는 before·after·site', async () => {
    const r = await makeMeetingPptx({ ...meetingPre(), photos: [{ itemId: 'N-01', side: 'other' as never, data: PNG_1PX }] }, { kind: 'pre' });
    expect(r.ok).toBe(false);
    expect((r.errors ?? []).join(' ')).toMatch(/before·after·site/);
  });
  it('라이브러리 입구 — TBM·교안 code INVALID_ARGS', async () => {
    expect((await libTbm(tbm(), { limits: DEFAULT_LIMITS })).ok).toBe(true);
    const t = await libTbm({ ...tbm(), photos: [site('H-bad', gif)] }, { limits: DEFAULT_LIMITS });
    expect(t.ok).toBe(false);
    if (!t.ok) expect([t.code, t.message.includes('photos[0]')]).toEqual(['INVALID_ARGS', true]);
    const e = await libEducation({ ...education(), photos: [site('H-2', gif)] }, { limits: DEFAULT_LIMITS });
    expect(e.ok).toBe(false);
    if (!e.ok) expect([e.code, e.message.includes('photos[0]')]).toEqual(['INVALID_ARGS', true]);
  });
});
