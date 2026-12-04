// 특수 구성 4종 — 보이는 기본 프리셋(editorial·consulting)만.
//   1A 큰 날짜·인용(전파 B0) · 2A 기한별 열(전파 B3) · 4B 단계 화살표 + 위험요인별 조치 계획 표(전파 B3 뒤)
//   3A 점 척도·판정 알약 표 — 4건 이하 / 3C 두 단 카드 — 5건부터(회의 전 P6 · 교안 E3)
// 날짜·수·판정 글은 입력에서만(빈 값·0·섞인 날짜 형식·척도 밖 값에서 지어내지 않음), 장 나눔에서 행 누락·중복 0, 글자 그대로 비교.
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeMeetingPptx, type MeetingSnapshot } from '../../src/lib/office/pptx/meeting';
import { makeEducationPptx, type EducationSnapshot } from '../../src/lib/office/pptx/education';
import { designScale, designsFor, getDeckDesign, type DesignId } from '../../src/lib/office/pptx/design';
import { education, meetingPre } from './office-pptx-decks.fixture';
import { finalSnapshotForDesign } from './office-pptx-design.fixture';

const NEW = ['editorial', 'consulting'] as const;
const FAM = { editorial: 'editorial', consulting: 'consult' } as const;
type R = { ok: boolean; bytes?: Uint8Array; slides: { no: number; code: string; title?: string }[]; warnings: string[]; errors?: string[] };

async function slideXmls(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const num = (n: string) => Number(n.match(/(\d+)\.xml$/)![1]);
  const files = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
  return Promise.all(files.map((n) => zip.file(n)!.async('string')));
}
const names = (xml: string) => [...xml.matchAll(/<p:cNvPr id="\d+" name="([^"]+)"/g)].map((m) => m[1]);
/** 그 이름의 도형마다 글(순서대로) */
function textsOf(xml: string, name: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) if (m[1].includes(`name="${name}"`)) out.push([...m[1].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((x) => x[1]).join(''));
  return out;
}
const count = (xml: string, name: string) => names(xml).filter((n) => n === name).length;
/** 이름 붙은 표의 행마다 칸 글 */
function tableRows(xml: string, name: string): string[][] {
  for (const g of xml.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g) ?? []) {
    if (!g.includes(`name="${name}"`)) continue;
    return (g.match(/<a:tr [\s\S]*?<\/a:tr>/g) ?? []).map((tr) => (tr.match(/<a:tc[ >][\s\S]*?<\/a:tc>/g) ?? []).map((tc) => [...tc.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((x) => x[1]).join('')));
  }
  return [];
}
const PT = 12700;
const numOf = (s: string, re: RegExp) => Number(s.match(re)?.[1] ?? NaN);
/** 모든 도형 상자가 장 안이고, part: 도형은 바닥줄 위 */
function expectInside(xml: string, at: string, id: DesignId, layout: '16:9' | 'A4') {
  const S = layout === '16:9' ? designScale(13.33, 7.5) : designScale(11.69, 8.27);
  const W = (layout === '16:9' ? 12192000 : 10689336) / PT;
  const H = (layout === '16:9' ? 6858000 : 7562088) / PT;
  const footTop = (S.H - S.y(1080 - getDeckDesign(id).foot.y)) * 72;
  for (const m of xml.matchAll(/<p:(sp|graphicFrame)>([\s\S]*?)<\/p:\1>/g)) {
    const sp = m[2];
    const name = sp.match(/name="([^"]*)"/)?.[1] ?? '';
    const x = numOf(sp, /<a:off x="(-?\d+)"/) / PT;
    const y = numOf(sp, /<a:off x="-?\d+" y="(-?\d+)"/) / PT;
    const w = numOf(sp, /<a:ext cx="(\d+)"/) / PT;
    const h = numOf(sp, /<a:ext cx="\d+" cy="(\d+)"/) / PT;
    expect(x, `${at} ${name} 왼쪽`).toBeGreaterThanOrEqual(-1);
    expect(y, `${at} ${name} 위`).toBeGreaterThanOrEqual(-1);
    expect(x + w, `${at} ${name} 오른쪽`).toBeLessThanOrEqual(W + 1);
    expect(y + h, `${at} ${name} 아래`).toBeLessThanOrEqual(H + 1);
    if (name.startsWith('part:') && m[1] === 'sp') expect(y + h, `${at} ${name} 바닥줄`).toBeLessThanOrEqual(footTop + 1);
  }
}
const words = (n: number, w = '낱말') => Array.from({ length: n }, (_, i) => `${w}${i + 1}`).join(' ');
/** 장 안 모든 글 조각(순서대로) */
const allTexts = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]);
/** 그 이름 도형마다 첫 글 조각의 글자색 */
function rgbOf(xml: string, name: string): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) if (m[1].includes(`name="${name}"`)) out.push(m[1].match(/<a:rPr[^>]*>\s*<a:solidFill>\s*<a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1]?.toUpperCase() ?? '');
  return out;
}
/** no 장 발표자 노트 글 — 노트 본문 자리(body)만, 줄바꿈은 \n 으로(쪽 번호 자리는 빼고) */
async function notesOf(bytes: Uint8Array, no: number): Promise<string> {
  const f = (await JSZip.loadAsync(bytes)).file(`ppt/notesSlides/notesSlide${no}.xml`);
  if (!f) return '';
  const xml = await f.async('string');
  const body = [...xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].map((m) => m[1]).find((sp) => sp.includes('type="body"')) ?? '';
  return allTexts(body).join('\n').replace(/\r\n/g, '\n');
}
const colorHex = (id: DesignId, k: 'ink' | 'accentText') => (getDeckDesign(id).tokens.colors as Record<string, string>)[k].replace('#', '').toUpperCase();
/** 전파 B3 중 위험요인별 조치 계획 장(단계 띠가 있는 장) */
async function planPages(r: R): Promise<string[]> {
  const xs = await slideXmls(r.bytes!);
  return r.slides.filter((sl) => sl.code === 'B3').map((sl) => xs[sl.no - 1]).filter((x) => names(x).includes('part:step'));
}

// ── 2A 기한별 열 ──
function withActions(actions: { measure: string; due: string; owner?: string; targetId?: string }[]): MeetingSnapshot {
  const s = finalSnapshotForDesign();
  s.actions = actions.map((a, i) => ({ id: `AC-${i + 1}`, targetId: a.targetId ?? 'N-01', measure: a.measure, owner: a.owner ?? `담당 ${i + 1}(역할)`, due: a.due }));
  return s;
}
const DEADLINE = (id: DesignId) => `part:deadline-${FAM[id as keyof typeof FAM]}`;
/** 2A 장(B3 중 기한 열이 있는 장) */
async function deadlinePages(r: R, id: DesignId): Promise<string[]> {
  const xs = await slideXmls(r.bytes!);
  return r.slides.filter((sl) => sl.code === 'B3').map((sl) => xs[sl.no - 1]).filter((x) => names(x).includes(DEADLINE(id)));
}

describe('2A 기한별 열 — 전파 B3(editorial·consulting)', () => {
  for (const id of NEW) {
    it(`${id} 섞인 날짜 형식은 같은 날이면 한 열 · 읽지 못한 기한은 「그 밖의 기한」 열에 글 그대로 · 빈 기한은 「기한 없음」 · 요일은 지어내지 않음`, async () => {
      const s = withActions([
        { measure: '대책가 고유', due: '2026-12-20' },
        { measure: '대책나 고유', due: '연말까지' },
        { measure: '대책다 고유', due: '2026.12.20' },
        { measure: '대책라 고유', due: '2027-02-30' },
        { measure: '대책마 고유', due: '2026/12/5' },
        { measure: '대책바 고유', due: '' },
        { measure: '대책사 고유', due: '2026-12-20(화)' },
        { measure: '대책아 고유', due: '2026-12-20(일)' },
      ]);
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const pages = await deadlinePages(r, id);
      expect(pages.length).toBe(1);
      expect(textsOf(pages[0], DEADLINE(id))).toEqual(['12.05', '12.20', '그 밖의 기한', '기한 없음']);
      expect(textsOf(pages[0], 'part:deadline-count')).toEqual(['1건', '3건', '3건', '1건']);
      // 읽지 못한 기한은 대책마다 글 그대로(입력 순)
      expect(textsOf(pages[0], 'part:deadline-due')).toEqual(['연말까지', '2027-02-30', '2026-12-20(화)']);
      const all = pages.join('\n');
      expect(all).toContain('2026년 · 토요일');
      expect(all).toContain('2026년 · 일요일');
      expect(all).not.toContain('화요일');
      // 대책은 정확히 한 번, 열 안은 입력 순
      const items = textsOf(pages[0], 'part:deadline-item');
      expect(items).toEqual(['대책마 고유', '대책가 고유', '대책다 고유', '대책아 고유', '대책나 고유', '대책라 고유', '대책사 고유', '대책바 고유']);
      expect(textsOf(pages[0], 'part:deadline-more')).toEqual([]);
      expect(r.warnings.join(' ')).toContain('연말까지');
      expect(all).not.toMatch(/…|\.\.\./);
    });

    it(`${id} 한 기한에 12건 — 열 건수는 열 전체(이어지는 장도 12건), 누락·중복 없음`, async () => {
      const s = withActions(Array.from({ length: 12 }, (_, i) => ({ measure: `한날 대책 ${i + 1}번 고유`, due: '2027-01-20' })));
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const pages = await deadlinePages(r, id);
      expect(pages.length).toBeGreaterThan(1);
      for (const x of pages) expect(textsOf(x, 'part:deadline-count')).toEqual(['12건']);
      expect(pages.slice(1).every((x) => x.includes('(이어서)'))).toBe(true);
      const items = pages.flatMap((x) => textsOf(x, 'part:deadline-item'));
      expect(items).toEqual(Array.from({ length: 12 }, (_, i) => `한날 대책 ${i + 1}번 고유`));
      // designsFor 는 그리기와 같은 장 나누기 — 한 장에 들지 않았으니 ok=false, 한 장이면 ok
      expect(designsFor(s, [id])[0].ok).toBe(pages.length === 1);
      const s3 = withActions(Array.from({ length: 3 }, (_, i) => ({ measure: `한날 대책 ${i + 1}번 고유`, due: '2027-01-20' })));
      const r3 = (await makeBroadcastPptx(s3, { design: id })) as unknown as R;
      expect((await deadlinePages(r3, id)).length).toBe(1);
      expect(designsFor(s3, [id])[0].ok, designsFor(s3, [id])[0].reason).toBe(true);
    });

    it(`${id} 기한 7개(입력 역순) — 날짜 순 5열 + 2열, 첫 장에 「외 2건」`, async () => {
      const dues = ['2027-03-07', '2027-03-06', '2027-03-05', '2027-03-04', '2027-03-03', '2027-03-02', '2027-03-01'];
      const r = (await makeBroadcastPptx(withActions(dues.map((d, i) => ({ measure: `칠 대책 ${i + 1}`, due: d }))), { design: id })) as unknown as R;
      const pages = await deadlinePages(r, id);
      expect(pages.map((x) => textsOf(x, DEADLINE(id)))).toEqual([['3.01', '3.02', '3.03', '3.04', '3.05'], ['3.06', '3.07']]);
      expect(pages.map((x) => textsOf(x, 'part:deadline-more'))).toEqual([['외 2건은 다음 장에 이어집니다'], []]);
      expect(r.warnings.join(' ')).toContain('「외 2건」');
    });

    it(`${id} 읽지 못한 기한 글이 서른 줄이어도 대책 칸 안에서 나눠 잇는다(머리는 늘지 않음)`, async () => {
      const longDue = Array.from({ length: 30 }, (_, i) => `합성 일정 ${i + 1}`).join('\n');
      const r = (await makeBroadcastPptx(withActions([{ measure: '긴 기한 대책', due: longDue }, { measure: '날짜 대책', due: '2027-01-05' }]), { design: id })) as unknown as R;
      const pages = await deadlinePages(r, id);
      expect(pages.length).toBeGreaterThan(1);
      // 줄바꿈은 글 상자 안에서 문단이 된다 — 띄어쓰기·줄바꿈을 걷고 글자만 비교
      expect(pages.flatMap((x) => textsOf(x, 'part:deadline-due')).join('').replace(/\s+/g, '')).toBe(longDue.replace(/\s+/g, ''));
      const xs = await slideXmls(r.bytes!);
      xs.forEach((x, i) => expectInside(x, `${i + 1}장`, id, '16:9'));
    });

    for (const layout of ['16:9', 'A4'] as const) {
      it(`${id} ${layout} 대책 글 300자 — 나눠 이어 싣고 이으면 원문, 장 안·바닥줄 위`, async () => {
        const long = words(60, '긴대책');
        const r = (await makeBroadcastPptx(withActions([{ measure: long, due: '2027-01-20' }, { measure: '짧은 대책 고유', due: '2027-01-21' }]), { design: id, layout })) as unknown as R;
        expect(r.ok).toBe(true);
        const pages = await deadlinePages(r, id);
        const items = pages.flatMap((x) => textsOf(x, 'part:deadline-item'));
        expect(items.filter((t) => t !== '짧은 대책 고유').join(' ')).toBe(long);
        const xs = await slideXmls(r.bytes!);
        xs.forEach((x, i) => expectInside(x, `${layout} ${i + 1}장`, id, layout));
      });
    }

    it(`${id} 대책 0건 — 기한 열 없이 빈 안내`, async () => {
      const r = (await makeBroadcastPptx(withActions([]), { design: id })) as unknown as R;
      const xs = await slideXmls(r.bytes!);
      const b3 = r.slides.filter((sl) => sl.code === 'B3');
      expect(b3.length).toBe(1);
      expect(names(xs[b3[0].no - 1])).not.toContain(DEADLINE(id));
      expect(names(xs[b3[0].no - 1]).some((n) => n.startsWith('part:empty-'))).toBe(true);
    });

    it(`${id} 요일 괄호가 틀린 기한 — 열과 같은 판정으로 제목에 「가장 이른 기한」을 붙이지 않고 첫 열 강조도 없다 · 조치 계획 장은 제 제목`, async () => {
      const bad = withActions([{ measure: '이십일 대책', due: '2026-12-20' }, { measure: '요일 틀린 대책', due: '2026-12-01(월)' }]);
      const r = (await makeBroadcastPptx(bad, { design: id })) as unknown as R;
      const xs = await slideXmls(r.bytes!);
      const b3 = r.slides.filter((sl) => sl.code === 'B3').map((sl) => xs[sl.no - 1]);
      expect(b3.map((x) => textsOf(x, 'title'))).toEqual([['대책 2건'], ['위험요인별 조치 계획']]);
      expect(textsOf(b3[0], DEADLINE(id))).toEqual(['12.20', '그 밖의 기한']);
      expect(rgbOf(b3[0], DEADLINE(id))).toEqual([colorHex(id, 'ink'), colorHex(id, 'ink')]);
      const f = (await makeMeetingPptx(bad, { kind: 'final', design: id })) as unknown as R;
      const fx = await slideXmls(f.bytes!);
      // 확정본 F4 는 이 변경에서 바꾸지 않는다(바이트 그대로 — 종전 판정은 괄호 요일의 형식만 본다)
      expect(textsOf(fx[f.slides.find((x) => x.code === 'F4')!.no - 1], 'title')).toEqual(['조치 2건 · 가장 이른 기한 2026-12-01(월)']);
      // 요일이 맞으면 가장 이른 기한(2A 장만) · 첫 열 강조
      const good = withActions([{ measure: '이십일 대책', due: '2026-12-20' }, { measure: '요일 맞는 대책', due: '2026-12-01(화)' }]);
      const g = (await makeBroadcastPptx(good, { design: id })) as unknown as R;
      const gx = await slideXmls(g.bytes!);
      const g3 = g.slides.filter((sl) => sl.code === 'B3').map((sl) => gx[sl.no - 1]);
      expect(g3.map((x) => textsOf(x, 'title'))).toEqual([['대책 2건 · 가장 이른 기한 2026-12-01(화)'], ['위험요인별 조치 계획']]);
      expect(rgbOf(g3[0], DEADLINE(id))).toEqual([colorHex(id, 'accentText'), colorHex(id, 'ink')]);
    });

    it(`${id} 공백뿐인 담당은 「-」 · 경고·요점 줄은 빈 칸 종류대로(담당 「-」, 기한 「기한 없음」 열)`, async () => {
      const r = (await makeBroadcastPptx(withActions([{ measure: '공백 담당 대책', due: '2027-01-05', owner: '  ' }]), { design: id })) as unknown as R;
      const [x] = await deadlinePages(r, id);
      expect(textsOf(x, 'part:deadline-owner')).toEqual(['-']);
      const w = r.warnings.filter((t) => t.startsWith(`B3(${id}): 대책 AC-1`));
      expect(w).toEqual([`B3(${id}): 대책 AC-1 은 담당이 비어 「-」로 실었다`]);
      expect(allTexts(x)).toContain('비어 있는 담당 칸은 「-」로 두었습니다. 기한 전이라도 위험하면 바로 알려 주세요.');
      const d = (await makeBroadcastPptx(withActions([{ measure: '빈 기한 대책', due: ' ' }]), { design: id })) as unknown as R;
      const [y] = await deadlinePages(d, id);
      expect(textsOf(y, DEADLINE(id))).toEqual(['기한 없음']);
      expect(d.warnings.filter((t) => t.startsWith(`B3(${id}): 대책 AC-1`))).toEqual([`B3(${id}): 대책 AC-1 은 기한이 비어 「기한 없음」 열에 실었다`]);
      expect(allTexts(y)).toContain('기한이 빈 대책은 「기한 없음」 열에 두었습니다. 기한 전이라도 위험하면 바로 알려 주세요.');
    });
  }

  it('designsFor(전파) — 던지지 않는다(아주 긴 대책은 ok=false 와 이유) · 조치 계획 표 장 나눔과 의견 장 생략도 본다 · 빈 기한만으로는 떨어뜨리지 않는다', () => {
    const huge = withActions([{ measure: words(40000), due: '2027-01-01' }, ...['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'].map((d) => ({ measure: '짧은 대책', due: d }))]);
    let fits: ReturnType<typeof designsFor> = [];
    expect(() => (fits = designsFor(huge, [...NEW]))).not.toThrow();
    for (const x of fits) {
      expect(x.ok).toBe(false);
      expect(x.reason).toContain('입력에서 줄여');
    }
    // 위험요인 9건(대책 한 줄씩, 기한 5개) — 기한별 열은 한 장, 조치 계획 표는 한 장 8행을 넘는다
    const nine = finalSnapshotForDesign();
    nine.hazards = Array.from({ length: 9 }, (_, i) => ({ id: `K-${i + 1}`, situation: `아홉 위험 ${i + 1}`, cause: '', consequence: '', kind: 'new' as const }));
    nine.actions = nine.hazards.map((h, i) => ({ id: `AC-${i + 1}`, targetId: h.id, measure: `아홉 대책 ${i + 1}`, owner: '담당(역할)', due: `2027-01-0${(i % 5) + 1}` }));
    for (const x of designsFor(nine, [...NEW])) {
      expect(x.ok).toBe(false);
      expect(x.reason).toContain('위험요인별 조치 계획');
      expect(x.reason).not.toContain('기한별 열');
    }
    // 의견 글이 너무 길어 맨 앞 의견 장을 싣지 못함
    const longOp = { ...finalSnapshotForDesign(), opinions: [{ id: 'O-1', from: '근로자(역할)', text: words(300, '긴의견'), relatedIds: ['N-01'] }] };
    for (const x of designsFor(longOp, [...NEW])) {
      expect(x.ok).toBe(false);
      expect(x.reason).toContain('근로자 의견');
    }
    // 빈 기한은 「기한 없음」 열로 담는다 — ok · 빈 담당은 「-」 자리 채움 — ok=false 와 이유
    for (const x of designsFor(withActions([{ measure: '가', due: '' }, { measure: '나', due: '2027-01-02' }]), [...NEW])) expect(x.ok, x.reason).toBe(true);
    for (const x of designsFor(withActions([{ measure: '가', due: '2027-01-01', owner: '' }]), [...NEW])) {
      expect(x.ok).toBe(false);
      expect(x.reason).toContain('담당이 비어');
    }
  });

  it('designsFor(전파) — editorial·consulting 은 기한 열 한 장에 들면 ok, 아니면 이유에 건수', () => {
    const few = withActions([{ measure: '가', due: '2027-01-01' }, { measure: '나', due: '2027-01-02' }]);
    for (const x of designsFor(few, ['editorial', 'consulting'])) expect(x.ok, x.reason).toBe(true);
    const many = withActions(Array.from({ length: 7 }, (_, i) => ({ measure: `대책 ${i}`, due: `2027-01-0${i + 1}` })));
    for (const x of designsFor(many, ['editorial', 'consulting'])) {
      expect(x.ok).toBe(false);
      expect(x.reason).toContain('대책 7건');
    }
  });
});

// ── 4B 단계 화살표 + 위험요인별 조치 계획 ──
describe('4B 위험요인별 조치 계획 — 전파 B3 뒤(editorial·consulting)', () => {
  function snap(): MeetingSnapshot {
    const s = finalSnapshotForDesign();
    s.prior = [...s.prior, { id: 'P-9', hazard: '전회에만 있는 위험 9', status: '미완료' }];
    // 등급 글의 수는 빈도×강도와 같게(다른 경우는 따로 본다)
    s.hazards = s.hazards.map((h) =>
      h.id === 'N-01'
        ? { ...h, frequency: 2, severity: 3, residualFrequency: 1, residualSeverity: 3, grade: '중간 (6)' }
        : h.id === 'R-02'
          ? { ...h, frequency: 2, severity: 2, residualFrequency: 2, residualSeverity: 3, grade: '낮음 (4)' }
          : h,
    );
    s.actions = [...s.actions!, { id: 'AC-4', targetId: 'P-9', measure: '전회 대상 대책', owner: '반장(역할)', due: '2027-03-01' }, { id: 'AC-5', targetId: 'N-01', measure: '조명 점검표 비치', owner: '시설 담당(역할)', due: '2027-01-10' }];
    return s;
  }
  for (const id of NEW) {
    it(`${id} 단계 4개 · 위험요인마다 한 행(대책 「 / 」) · 대책 전은 양의 정수 곱만 · 대책 뒤는 규칙을 넘을 때만(아니면 빈칸)`, async () => {
      const r = (await makeBroadcastPptx(snap(), { design: id })) as unknown as R;
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const xs = await slideXmls(r.bytes!);
      const pages = r.slides.filter((sl) => sl.code === 'B3').map((sl) => xs[sl.no - 1]).filter((x) => names(x).includes('part:step'));
      expect(pages.length).toBe(1);
      expect(textsOf(pages[0], 'part:step')).toEqual(['지적', '대책', '조치', '확인']);
      const rows = tableRows(pages[0], `part:list-${FAM[id]}`);
      expect(rows[0]).toEqual(['위험요인', '대책 (담당 · 기한)', '대책 전', '대책 뒤']);
      expect(rows.slice(1)).toEqual([
        ['야간 통로 어두움', '통로 조명 교체 (시설 담당(역할) · 2027-01-20) / 조명 점검표 비치 (시설 담당(역할) · 2027-01-10)', '6', '3'],
        ['사다리 작업', '사다리 상단 고정 장치 설치·2인 1조 작업 (작업반장(역할) · 2026-12-20)', '4', ''],
        ['그대로인 위험', '후방 경보기 월 1회 작동 점검 (안전 담당(역할) · 2027-02-28)', '', ''],
        ['전회에만 있는 위험 9', '전회 대상 대책 (반장(역할) · 2027-03-01)', '', ''],
      ]);
      expect(allTexts(pages[0])).toContain('위험요인마다 이번에 정한 대책입니다. 점수는 빈도×강도입니다.');
      // R-02(바뀐 위험)의 대책 뒤 경고는 B2 에서 한 번 — 조치 계획 장에서 되풀이하지 않는다
      expect(r.warnings.filter((w) => w.includes('R-02: 대책 뒤 빈도·강도'))).toHaveLength(1);
    });

    it(`${id} 대책마다 담당·기한을 대책 칸에 — 같은 이름 대책도 위험마다 누가 언제인지 남는다(맞바꾸면 표가 바뀐다)`, async () => {
      const s = finalSnapshotForDesign();
      const pair = (o1: string, d1: string, o2: string, d2: string) => [
        { id: 'AC-1', targetId: 'N-01', measure: '공통 점검', owner: o1, due: d1 },
        { id: 'AC-2', targetId: 'R-02', measure: '공통 점검', owner: o2, due: d2 },
      ];
      s.actions = pair('갑 담당(역할)', '2027-01-05', '을 담당(역할)', '2027-02-05');
      const [x] = await planPages((await makeBroadcastPptx(s, { design: id })) as unknown as R);
      expect(tableRows(x, `part:list-${FAM[id]}`).slice(1).map((row) => row.slice(0, 2))).toEqual([
        ['야간 통로 어두움', '공통 점검 (갑 담당(역할) · 2027-01-05)'],
        ['사다리 작업', '공통 점검 (을 담당(역할) · 2027-02-05)'],
      ]);
      s.actions = pair('을 담당(역할)', '2027-02-05', '갑 담당(역할)', '2027-01-05');
      const [y] = await planPages((await makeBroadcastPptx(s, { design: id })) as unknown as R);
      expect(tableRows(y, `part:list-${FAM[id]}`).slice(1).map((row) => row.slice(0, 2))).toEqual([
        ['야간 통로 어두움', '공통 점검 (을 담당(역할) · 2027-02-05)'],
        ['사다리 작업', '공통 점검 (갑 담당(역할) · 2027-01-05)'],
      ]);
    });

    it(`${id} 같은 대상이라도 대책마다 위험 글이 다르면 행을 나눠 각 위험 글을 한 번씩`, async () => {
      const s = finalSnapshotForDesign();
      s.actions = [
        { id: 'AC-1', targetId: 'N-01', hazard: '가상 위험 글 갑', measure: '갑 대책', owner: '담당(역할)', due: '2027-01-05' },
        { id: 'AC-2', targetId: 'N-01', hazard: '가상 위험 글 을', measure: '을 대책', owner: '담당(역할)', due: '2027-01-06' },
        { id: 'AC-3', targetId: 'N-01', hazard: '가상 위험 글 갑', measure: '갑 둘째 대책', owner: '담당(역할)', due: '2027-01-07' },
      ];
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const rows = (await planPages(r)).flatMap((x) => tableRows(x, `part:list-${FAM[id]}`).slice(1));
      expect(rows.map((row) => row.slice(0, 2))).toEqual([
        ['가상 위험 글 갑', '갑 대책 (담당(역할) · 2027-01-05) / 갑 둘째 대책 (담당(역할) · 2027-01-07)'],
        ['가상 위험 글 을', '을 대책 (담당(역할) · 2027-01-06)'],
      ]);
    });

    it(`${id} 대책 전 = 등급 글에 적힌 수(없으면 빈도×강도) · 둘이 다르면 대책 뒤는 싣지 않고 경고`, async () => {
      const s = finalSnapshotForDesign();
      s.hazards = [
        { id: 'K-1', situation: '등급 수 다른 위험', cause: '', consequence: '', kind: 'new' as const, frequency: 3, severity: 4, grade: '보통 (7)' },
        { id: 'K-2', situation: '등급 수 같은 위험', cause: '', consequence: '', kind: 'new' as const, frequency: 2, severity: 3, grade: '중간 (6)', residualFrequency: 1, residualSeverity: 3 },
        { id: 'K-3', situation: '대책 뒤 값 있는 다른 위험', cause: '', consequence: '', kind: 'unchanged' as const, frequency: 3, severity: 4, grade: '보통 (7)', residualFrequency: 1, residualSeverity: 2 },
      ];
      s.actions = s.hazards.map((h, i) => ({ id: `AC-${i + 1}`, targetId: h.id, measure: `점수 대책 ${i + 1}`, owner: '담당(역할)', due: '2027-01-05' }));
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const [x] = await planPages(r);
      expect(tableRows(x, `part:list-${FAM[id]}`).slice(1).map((row) => [row[0], ...row.slice(2)])).toEqual([
        ['등급 수 다른 위험', '7', ''],
        ['등급 수 같은 위험', '6', '3'],
        ['대책 뒤 값 있는 다른 위험', '7', ''],
      ]);
      expect(allTexts(x)).toContain('위험요인마다 이번에 정한 대책입니다. 대책 전은 위험성 등급에 적힌 수(없으면 빈도×강도), 대책 뒤는 빈도×강도입니다.');
      expect(r.warnings).toContain(`B3(${id}) 조치 계획: K-1 위험성 등급에 적힌 수(7)와 빈도×강도(12)가 달라 대책 전 칸에 등급의 수를 실었다`);
      expect(r.warnings).toContain(`B3(${id}) 조치 계획: K-3 위험성 등급에 적힌 수(7)와 빈도×강도(12)가 달라 대책 전 칸에 등급의 수를 실었다 · 대책 뒤 점수는 같은 척도로 볼 수 없어 싣지 않았다`);
    });

    it(`${id} 긴 대책이 다음 장으로 이어지면 이어지는 행에도 위험요인 + 「(이어서)」, 대책 글은 한 번`, async () => {
      const s = finalSnapshotForDesign();
      const long = words(120, '정기점검단계');
      s.actions = [{ id: 'AC-1', targetId: 'N-01', measure: long, owner: '담당(역할)', due: '2027-01-05' }];
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const rows = (await planPages(r)).flatMap((x) => tableRows(x, `part:list-${FAM[id]}`).slice(1));
      expect(rows.length).toBeGreaterThan(1);
      expect(rows.map((row) => row[0])).toEqual(['야간 통로 어두움', ...Array(rows.length - 1).fill('야간 통로 어두움 (이어서)')]);
      expect(rows.map((row) => row[1]).join(' ')).toBe(`${long} (담당(역할) · 2027-01-05)`);
    });

    it(`${id} 점수가 하나도 없으면 대책 전·뒤 칸을 뺀다`, async () => {
      const r = (await makeBroadcastPptx({ ...finalSnapshotForDesign(), hazards: finalSnapshotForDesign().hazards.map((h) => ({ ...h, grade: undefined })) }, { design: id })) as unknown as R;
      const xs = await slideXmls(r.bytes!);
      const page = r.slides.filter((sl) => sl.code === 'B3').map((sl) => xs[sl.no - 1]).find((x) => names(x).includes('part:step'))!;
      expect(tableRows(page, `part:list-${FAM[id]}`)[0]).toEqual(['위험요인', '대책 (담당 · 기한)']);
    });

    it(`${id} 위험요인 6건(대책 한 줄) — 조치 계획 표가 한 장에 든다`, async () => {
      const s = finalSnapshotForDesign();
      s.hazards = Array.from({ length: 6 }, (_, i) => ({ id: `K-${i + 1}`, situation: `여섯 위험 ${i + 1}`, cause: '원인', consequence: '결과', kind: 'new' as const, frequency: 2, severity: 3 }));
      s.actions = s.hazards.map((h, i) => ({ id: `AC-${i + 1}`, targetId: h.id, measure: `여섯 위험 ${i + 1} 대책 고유`, owner: '담당(역할)', due: '2027-01-05' }));
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const xs = await slideXmls(r.bytes!);
      const pages = r.slides.filter((sl) => sl.code === 'B3').map((sl) => xs[sl.no - 1]).filter((x) => names(x).includes('part:step'));
      expect(pages.length).toBe(1);
      expect(tableRows(pages[0], `part:list-${FAM[id]}`).slice(1).map((row) => row[0])).toEqual(s.hazards.map((h) => h.situation));
      expectInside(pages[0], '조치 계획', id, '16:9');
    });

    for (const layout of ['16:9', 'A4'] as const) {
      it(`${id} ${layout} 대책 10건 · 위험 글 300자 — 대책은 표 전체에서 한 번씩, 장 안`, async () => {
        const s = finalSnapshotForDesign();
        s.hazards = s.hazards.map((h) => (h.id === 'N-01' ? { ...h, situation: words(60, '긴위험') } : h));
        s.actions = Array.from({ length: 10 }, (_, i) => ({ id: `AC-${i + 1}`, targetId: ['N-01', 'R-02', 'R-01'][i % 3], measure: `표 대책 ${i + 1} 고유`, owner: '담당(역할)', due: `2027-01-${String(i + 1).padStart(2, '0')}` }));
        const r = (await makeBroadcastPptx(s, { design: id, layout })) as unknown as R;
        const xs = await slideXmls(r.bytes!);
        const pages = r.slides.filter((sl) => sl.code === 'B3').map((sl) => xs[sl.no - 1]).filter((x) => names(x).includes('part:step'));
        const cells = pages.flatMap((x) => tableRows(x, `part:list-${FAM[id]}`).slice(1)).map((row) => row[1]).join(' / ');
        for (let i = 1; i <= 10; i++) expect(cells.split(`표 대책 ${i} 고유`).length - 1, `대책 ${i}`).toBe(1);
        xs.forEach((x, i) => expectInside(x, `${layout} ${i + 1}장`, id, layout));
      });
    }
  }
});

// ── 3A·3C 점 척도·판정 알약 ──
function preWith(hs: Record<string, unknown>[]): MeetingSnapshot {
  const s = meetingPre();
  s.hazards = hs.map((h, i) => ({ id: `H-${i + 1}`, situation: `척도 위험 ${i + 1} 고유`, cause: '원인', consequence: '결과', kind: 'new', ...h })) as unknown as MeetingSnapshot['hazards'];
  s.photos = [];
  return s;
}
async function scalePages(r: R, code: string): Promise<string[]> {
  const xs = await slideXmls(r.bytes!);
  return r.slides.filter((sl) => sl.code === code).map((sl) => xs[sl.no - 1]).filter((x) => names(x).some((n) => n === 'part:risk-scale' || n === 'part:risk-cards'));
}

describe('3A·3C 점 척도 — 회의 전 P6(editorial·consulting)', () => {
  for (const id of NEW) {
    it(`${id} 4건 = 3A · 5건 = 3C(한 장) · 8건 한 장 · 9건 두 장, 위험 글은 전 장 합쳐 한 번`, async () => {
      for (const [n, mode, pages] of [[4, 'part:risk-scale', 1], [5, 'part:risk-cards', 1], [8, 'part:risk-cards', 1], [9, 'part:risk-cards', 2]] as const) {
        const r = (await makeMeetingPptx(preWith(Array.from({ length: n }, () => ({ frequency: 2, severity: 3, grade: '중간 (6)' }))), { kind: 'pre', design: id })) as unknown as R;
        expect(r.ok, (r.errors ?? []).join()).toBe(true);
        const ps = await scalePages(r, 'P6');
        expect(ps.length, `${n}건`).toBe(pages);
        for (const x of ps) expect(names(x), `${n}건`).toContain(mode);
        const all = ps.join('\n');
        for (let i = 1; i <= n; i++) expect(all.split(`척도 위험 ${i} 고유<`).length - 1, `${n}건 중 ${i}`).toBe(1);
      }
    });

    it(`${id} 점 수 = 입력 값 · 알약 = 등급 글 그대로(대책 전 행만) · 대책 뒤는 규칙을 넘을 때만`, async () => {
      const r = (await makeMeetingPptx(preWith([{ frequency: 2, severity: 3, residualFrequency: 1, residualSeverity: 3, grade: '중간 (6)' }]), { kind: 'pre', design: id })) as unknown as R;
      const [x] = await scalePages(r, 'P6');
      expect(count(x, 'part:dot')).toBe(2 + 3 + 1 + 3);
      expect(textsOf(x, 'part:dot-value')).toEqual(['2', '3', '1', '3']);
      expect(textsOf(x, 'part:pill')).toEqual(['중간 (6)']);
      expect(x).toContain('대책 뒤');
      // 한 축이 늘면 대책 뒤 행이 없다
      const r2 = (await makeMeetingPptx(preWith([{ frequency: 2, severity: 3, residualFrequency: 3, residualSeverity: 1, grade: '중간 (6)' }]), { kind: 'pre', design: id })) as unknown as R;
      const [y] = await scalePages(r2, 'P6');
      expect(textsOf(y, 'part:dot-value')).toEqual(['2', '3']);
      expect(y).not.toContain('대책 뒤');
    });

    it(`${id} 0·척도 밖·소수·빈 값 — 점 없이 입력 수만(빈 값은 비움), 등급이 없으면 알약 없음, 경고`, async () => {
      const r = (await makeMeetingPptx(preWith([{ frequency: 0, severity: 7 }, { frequency: 2.5 }]), { kind: 'pre', design: id })) as unknown as R;
      const [x] = await scalePages(r, 'P6');
      expect(count(x, 'part:dot')).toBe(0);
      expect(textsOf(x, 'part:dot-value')).toEqual(['0', '7', '2.5']);
      expect(textsOf(x, 'part:pill')).toEqual([]);
      expect(r.warnings.filter((w) => w.startsWith(`P6(${id}):`))).toEqual([
        `P6(${id}): H-1 대책 전 빈도 0 — 1~5 정수가 아니어서 점 없이 수만 실었다`,
        `P6(${id}): H-1 대책 전 강도 7 — 1~5 정수가 아니어서 점 없이 수만 실었다`,
        `P6(${id}): H-2 대책 전 빈도 2.5 — 1~5 정수가 아니어서 점 없이 수만 실었다`,
      ]);
    });

    it(`${id} 빈도 점은 빈도 칸에, 강도 점은 강도 칸에 — 축마다 점 수 = 입력 값(3A·3C)`, async () => {
      const d = getDeckDesign(id);
      const S = designScale(13.33, 7.5);
      const X = d.head.left;
      const W = d.head.right - d.head.left;
      const xIn = (sp: string) => numOf(sp, /<a:off x="(-?\d+)"/) / 914400;
      const dots = (xml: string) => [...xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].map((m) => m[1]).filter((sp) => sp.includes('name="part:dot"')).map(xIn);
      // 3A — 빈도 칸 | 강도 칸 경계 = 위험요인·시점·빈도 칸 폭 합(강도 첫 점이 경계에 붙어 있어 조금 앞에서 가른다)
      const a = (await scalePages((await makeMeetingPptx(preWith([{ frequency: 1, severity: 4 }]), { kind: 'pre', design: id })) as unknown as R, 'P6'))[0];
      const edgeA = S.x(X + (0.32 + 0.13 + 0.18) * W - 12);
      expect([dots(a).filter((x) => x < edgeA).length, dots(a).filter((x) => x >= edgeA).length]).toEqual([1, 4]);
      // 3C — 카드마다 「강도」 글 자리(카드 왼쪽 + 362px) 앞이 빈도
      const c = (await scalePages((await makeMeetingPptx(preWith(Array.from({ length: 5 }, () => ({ frequency: 1, severity: 4 }))), { kind: 'pre', design: id })) as unknown as R, 'P6'))[0];
      const cw = (W - 56) / 2;
      const side = (x: number) => {
        const card = x >= S.x(X + cw + 28) ? X + cw + 56 : X;
        return x < S.x(card + 362) ? 'f' : 's';
      };
      expect([dots(c).filter((x) => side(x) === 'f').length, dots(c).filter((x) => side(x) === 's').length]).toEqual([5, 20]);
    });

    for (const layout of ['16:9', 'A4'] as const) {
      it(`${id} ${layout} 위험 글은 짧고 등급 글 300자 — 알약을 나눠 이어 싣고 이으면 원문 · 장 안 · 경고`, async () => {
        const grade = words(60, '등급');
        for (const n of [1, 5]) {
          const r = (await makeMeetingPptx(preWith(Array.from({ length: n }, (_, i) => ({ frequency: 2, severity: 4, grade: i === 0 ? grade : '중간 (8)' }))), { kind: 'pre', design: id, layout })) as unknown as R;
          const ps = await scalePages(r, 'P6');
          ps.forEach((x, i) => expectInside(x, `${n}건 ${layout} ${i + 1}장`, id, layout));
          expect(ps.flatMap((x) => textsOf(x, 'part:pill')).filter((t) => t !== '중간 (8)').join(' '), `${n}건`).toBe(grade);
          expect(r.warnings.some((w) => w.startsWith(`P6(${id}): H-1 위험성 글이 알약`)), `${n}건 ${r.warnings.join(' | ')}`).toBe(true);
        }
      });
    }

    it(`${id} 값이 하나도 없으면 척도 장이 없다`, async () => {
      const r = (await makeMeetingPptx(preWith([{}, {}]), { kind: 'pre', design: id })) as unknown as R;
      expect(await scalePages(r, 'P6')).toEqual([]);
    });

    for (const layout of ['16:9', 'A4'] as const) {
      it(`${id} ${layout} 위험 글 300자 · 등급 글 긴 것 — 3A·3C 장 안·바닥줄 위`, async () => {
        for (const n of [2, 6]) {
          const r = (await makeMeetingPptx(preWith(Array.from({ length: n }, (_, i) => ({ situation: `${words(60, `위험${i}글`)}`, frequency: 5, severity: 5, residualFrequency: 1, residualSeverity: 1, grade: words(8, '등급') }))), { kind: 'pre', design: id, layout })) as unknown as R;
          const ps = await scalePages(r, 'P6');
          expect(ps.length).toBeGreaterThan(0);
          ps.forEach((x, i) => expectInside(x, `${n}건 ${layout} ${i + 1}장`, id, layout));
        }
      });
    }
  }
});

describe('3A·3C 점 척도 — 교안 E3(editorial·consulting)', () => {
  function edu(hs: Record<string, unknown>[]): EducationSnapshot {
    const s = education();
    s.hazards = hs.map((h, i) => ({ id: `E-${i + 1}`, situation: `교안 위험 ${i + 1} 고유`, measures: ['대책'], consequence: '넘어짐', ...h })) as unknown as EducationSnapshot['hazards'];
    s.photos = [];
    return s;
  }
  for (const id of NEW) {
    it(`${id} 알약 = 허용 여부 라벨 · 대책 뒤는 싣지 않음`, async () => {
      const r = (await makeEducationPptx(edu([{ frequency: 3, severity: 4, residualFrequency: 1, residualSeverity: 1, acceptability: 'unacceptable' }, { acceptability: 'conditional' }]), { design: id })) as unknown as R;
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
      const ps = await scalePages(r, 'E3');
      expect(ps.length).toBe(1);
      expect(names(ps[0])).toContain('part:risk-scale');
      expect([...textsOf(ps[0], 'part:pill')].sort()).toEqual(['조건부', '허용 불가']);
      expect(textsOf(ps[0], 'part:dot-value')).toEqual(['3', '4']);
      expect(ps[0]).not.toContain('대책 뒤');
    });
    it(`${id} 위험 5건이면 두 단 카드 — 알약 = 허용 여부 라벨(값이 있는 위험만) · 점 수 = 입력 값`, async () => {
      const acc = ['unacceptable', undefined, 'conditional', 'acceptable', undefined];
      const r = (await makeEducationPptx(edu(acc.map((a, i) => ({ frequency: (i % 5) + 1, severity: 2, ...(a ? { acceptability: a } : {}) }))), { design: id })) as unknown as R;
      const ps = await scalePages(r, 'E3');
      expect(ps.length).toBe(1);
      expect(names(ps[0])).toContain('part:risk-cards');
      expect(textsOf(ps[0], 'part:pill')).toEqual(['허용 불가', '조건부', '허용']);
      expect(count(ps[0], 'part:dot')).toBe(1 + 2 + 3 + 4 + 5 + 2 * 5);
    });

    it(`${id} 빈도·강도·허용 여부가 없으면 척도 장이 없다`, async () => {
      const r = (await makeEducationPptx(edu([{}, {}]), { design: id })) as unknown as R;
      expect(await scalePages(r, 'E3')).toEqual([]);
    });
  }
});

// ── 1A 큰 날짜·인용 ──
describe('1A 회의일·근로자 의견 — 전파 맨 앞 B0(editorial·consulting)', () => {
  for (const id of NEW) {
    it(`${id} 회의일 크게(달력으로 읽힐 때만 요일) · 대책에 걸린 의견을 원문 인용 · 걸린 대책`, async () => {
      const s = finalSnapshotForDesign();
      s.nextPeriod = '2026-12-01 ~ 2027-05-31';
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      expect(r.slides[0].code).toBe('B0');
      const [x] = await slideXmls(r.bytes!);
      expect(textsOf(x, 'part:date-quote')).toEqual(['12.01']);
      expect(x).toContain('2026년  /  화요일');
      expect(textsOf(x, 'part:quote')).toEqual(['“통로 조명이 어둡다”']);
      expect(textsOf(x, 'part:quote-measure')).toEqual(['통로 조명 교체']);
      expect(textsOf(x, 'part:period')).toEqual(['2026-12-01 ~ 2027-05-31']);
      expect(names(x)).not.toContain('head:kicker');
    });

    it(`${id} 의견 0건이면 장이 없다`, async () => {
      const r = (await makeBroadcastPptx({ ...finalSnapshotForDesign(), opinions: [] }, { design: id })) as unknown as R;
      expect(r.slides[0].code).toBe('B1');
    });

    it(`${id} 회의일이 날짜로 읽히지 않거나 요일이 맞지 않으면 글 그대로(요일 없음) · 회의일이 없으면 「회의일 미입력」(기준일을 쓰지 않음)`, async () => {
      for (const [actual, want] of [['TBD', 'TBD'], ['2026-12-01(수)', '2026-12-01(수)']] as const) {
        const r = (await makeBroadcastPptx({ ...finalSnapshotForDesign(), actualMeetingDate: actual }, { design: id })) as unknown as R;
        const [x] = await slideXmls(r.bytes!);
        expect(textsOf(x, 'part:date-quote')).toEqual([want]);
        expect(x).not.toMatch(/[월화수목금토일]요일/);
      }
      const r = (await makeBroadcastPptx({ ...finalSnapshotForDesign(), actualMeetingDate: undefined, meetingDate: undefined }, { design: id })) as unknown as R;
      const [x] = await slideXmls(r.bytes!);
      expect(textsOf(x, 'part:date-quote')).toEqual(['회의일 미입력']);
      expect(textsOf(x, 'part:date-quote').join('')).not.toContain('2026-11-20');
    });

    it(`${id} 걸린 대책이 없으면 첫 의견과 「연결된 대책 없음」 · 3건이면 이른 기한 2건과 「외 1건」`, async () => {
      const a = { ...finalSnapshotForDesign(), opinions: [{ id: 'O-9', from: '근로자(역할)', text: '휴게실이 좁다', relatedIds: ['X-9'] }] };
      const [x] = await slideXmls((await makeBroadcastPptx(a, { design: id })).bytes!);
      expect(textsOf(x, 'part:quote')).toEqual(['“휴게실이 좁다”']);
      expect(textsOf(x, 'part:quote-measure')).toEqual(['연결된 대책 없음']);
      const b = finalSnapshotForDesign();
      b.actions = [...b.actions!, { id: 'AC-8', targetId: 'N-01', measure: '조명 둘째', owner: '시설(역할)', due: '2027-01-02' }, { id: 'AC-9', targetId: 'N-01', measure: '조명 셋째', owner: '시설(역할)', due: '2027-01-03' }];
      const [y] = await slideXmls((await makeBroadcastPptx(b, { design: id })).bytes!);
      // 기한 2027-01-02 · 01-03 · 01-20(통로 조명 교체) — 이른 것부터
      expect(textsOf(y, 'part:quote-measure')).toEqual(['조명 둘째', '조명 셋째']);
      expect(textsOf(y, 'part:quote-more')).toEqual(['외 1건']);
    });

    for (const layout of ['16:9', 'A4'] as const) {
      it(`${id} ${layout} 의견·대책·적용 기간 글 300자 — 장을 싣고 장 안·바닥줄 위 · 의견 300낱말이면 장을 빼고 경고`, async () => {
        const s = finalSnapshotForDesign();
        s.nextPeriod = words(60, '기간');
        s.opinions = [{ id: 'O-1', from: '근로자(역할)', text: words(60, '의견'), relatedIds: ['N-01'] }];
        s.actions = s.actions!.map((a) => ({ ...a, measure: words(60, `${a.id}대책`) }));
        const r = (await makeBroadcastPptx(s, { design: id, layout })) as unknown as R;
        const xs = await slideXmls(r.bytes!);
        expect(r.slides[0].code).toBe('B0');
        expect(textsOf(xs[0], 'part:quote')).toEqual([`“${words(60, '의견')}”`]);
        expectInside(xs[0], `${layout} B0`, id, layout);
        s.opinions = [{ id: 'O-1', from: '근로자(역할)', text: words(300, '긴의견'), relatedIds: ['N-01'] }];
        const r2 = (await makeBroadcastPptx(s, { design: id, layout })) as unknown as R;
        expect(r2.slides[0].code).toBe('B1');
        expect(r2.warnings).toContain(`B0(${id}): 회의일·의견·적용 기간·대책 글이 길어 회의일·의견 장 한 장에 들지 않아 이 장을 싣지 않았다 — 의견 원문은 B4 에 있다`);
      });
    }

    it(`${id} 의견이 위험 둘에 걸리면 대책이 걸린 위험 하나를 골라 그 위험 이름과 그 위험의 대책만`, async () => {
      const s = finalSnapshotForDesign();
      s.hazards = [
        ...s.hazards,
        { id: 'H-A', situation: '위험 가 상황', cause: '', consequence: '', kind: 'new' as const },
        { id: 'H-B', situation: '위험 나 상황', cause: '', consequence: '', kind: 'new' as const },
      ];
      s.opinions = [{ id: 'O-1', from: '작업자(역할)', text: '가 나 의견', relatedIds: ['H-A', 'H-B'] }];
      s.actions = [...s.actions!, { id: 'AC-7', targetId: 'H-B', measure: '나 위험에만 걸린 대책', owner: '담당(역할)', due: '2027-01-05' }];
      const [x] = await slideXmls((await makeBroadcastPptx(s, { design: id })).bytes!);
      expect(textsOf(x, 'part:quote-by')).toEqual(['작업자(역할)  /  위험 나 상황']);
      expect(textsOf(x, 'part:quote-measure')).toEqual(['나 위험에만 걸린 대책']);
      // 두 위험 모두 대책이 있으면 앞 위험 하나 — 다른 위험의 대책을 섞지 않는다
      const b = finalSnapshotForDesign();
      b.opinions = [{ id: 'O-1', from: '작업자(역할)', text: '조명과 사다리', relatedIds: ['N-01', 'R-02'] }];
      const [y] = await slideXmls((await makeBroadcastPptx(b, { design: id })).bytes!);
      expect(textsOf(y, 'part:quote-by')).toEqual(['작업자(역할)  /  야간 통로 어두움']);
      expect(textsOf(y, 'part:quote-measure')).toEqual(['통로 조명 교체']);
      expect(textsOf(y, 'part:quote-more')).toEqual([]);
    });

    it(`${id} 대책에 걸린 의견을 앞의 의견보다 먼저 고른다`, async () => {
      const s = { ...finalSnapshotForDesign(), opinions: [{ id: 'O-2', from: '근로자(역할)', text: '휴게실이 좁다', relatedIds: ['X-9'] }, { id: 'O-1', from: '근로자(역할)', text: '통로 조명이 어둡다', relatedIds: ['N-01'] }] };
      const [x] = await slideXmls((await makeBroadcastPptx(s, { design: id })).bytes!);
      expect(textsOf(x, 'part:quote')).toEqual(['“통로 조명이 어둡다”']);
    });

    it(`${id} 머리줄 회의일도 본문과 같은 판정 — 없으면 「회의일 미입력」, 예정만 있으면 「회의 예정일」(기준일을 쓰지 않음)`, async () => {
      const metaOf = (x: string) => allTexts(x).filter((t) => t.startsWith('위험성평가 회의 결과 안내'));
      const none = (await makeBroadcastPptx({ ...finalSnapshotForDesign(), actualMeetingDate: undefined, meetingDate: undefined }, { design: id })) as unknown as R;
      const nx = await slideXmls(none.bytes!);
      for (const x of nx) expect(metaOf(x)).toEqual(['위험성평가 회의 결과 안내  ·  2026년 2회차  ·  회의일 미입력']);
      expect(textsOf(nx[0], 'part:date-quote')).toEqual(['회의일 미입력']);
      const planned = (await makeBroadcastPptx({ ...finalSnapshotForDesign(), actualMeetingDate: '', meetingDate: ' 2026-12-03 ' }, { design: id })) as unknown as R;
      const px = await slideXmls(planned.bytes!);
      for (const x of px) expect(metaOf(x)).toEqual(['위험성평가 회의 결과 안내  ·  2026년 2회차  ·  회의 예정일 2026-12-03']);
      expect(allTexts(px[0])).toContain('회의 예정일');
      expect(textsOf(px[0], 'part:date-quote')).toEqual(['12.03']);
    });

    it(`${id} 대책은 이른 기한부터 2건 · 싣지 못한 대책은 그 장 노트에 원문`, async () => {
      const s = finalSnapshotForDesign();
      s.actions = [
        { id: 'AC-1', targetId: 'N-01', measure: '이월 대책', owner: '갑(역할)', due: '2027-02-01' },
        { id: 'AC-2', targetId: 'N-01', measure: '일월 첫째', owner: '을(역할)', due: '2027-01-01' },
        { id: 'AC-3', targetId: 'N-01', measure: '일월 둘째', owner: '병(역할)', due: '2027-01-01' },
        { id: 'AC-4', targetId: 'N-01', measure: '일월 셋째', owner: '정(역할)', due: '2027.1.1' },
      ];
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const [x] = await slideXmls(r.bytes!);
      expect(textsOf(x, 'part:quote-measure')).toEqual(['일월 첫째', '일월 둘째']);
      expect(textsOf(x, 'part:quote-more')).toEqual(['외 2건']);
      expect(await notesOf(r.bytes!, 1)).toBe(['이 장에 싣지 못한 대책(기한 순)', '일월 셋째 (정(역할) · 2027.1.1)', '이월 대책 (갑(역할) · 2027-02-01)'].join('\n'));
    });

    it(`${id} 의견·적용 기간 앞뒤 공백을 걷고 따옴표를 겹치지 않는다 · 작은 머리는 「근로자 의견」`, async () => {
      const s = { ...finalSnapshotForDesign(), nextPeriod: '  2026-12-01 ~ 2027-05-31  ', opinions: [{ id: 'O-1', from: ' 근로자(역할) ', text: '\n\n  가상 의견  \n', relatedIds: ['N-01'] }] };
      const [x] = await slideXmls((await makeBroadcastPptx(s, { design: id })).bytes!);
      expect(textsOf(x, 'part:quote')).toEqual(['“가상 의견”']);
      expect(textsOf(x, 'part:period')).toEqual(['2026-12-01 ~ 2027-05-31']);
      expect(textsOf(x, 'part:quote-by')).toEqual(['근로자(역할)  /  야간 통로 어두움']);
      expect(allTexts(x)).toContain('근로자 의견');
      expect(allTexts(x)).not.toContain('현장에서 들은 말');
      const q = { ...finalSnapshotForDesign(), opinions: [{ id: 'O-1', from: '근로자(역할)', text: '“이미 따옴표가 있는 의견”', relatedIds: ['N-01'] }] };
      const [y] = await slideXmls((await makeBroadcastPptx(q, { design: id })).bytes!);
      expect(textsOf(y, 'part:quote')).toEqual(['“이미 따옴표가 있는 의견”']);
    });
  }
});

describe('숨김 프리셋·미지정 — 특수 구성 없음', () => {
  it('B0 장·기한 열·단계·척도 부품이 없다', async () => {
    for (const id of [undefined, 'quiet', 'story'] as const) {
      const r = (await makeBroadcastPptx(finalSnapshotForDesign(), { design: id })) as unknown as R;
      expect(r.slides[0].code).toBe('B1');
      const all = (await slideXmls(r.bytes!)).flatMap(names);
      const mine = ['part:deadline-editorial', 'part:deadline-consult', 'part:deadline-item', 'part:deadline-count', 'part:deadline-more', 'part:step', 'part:date-quote', 'part:quote', 'part:risk-scale', 'part:risk-cards', 'part:dot', 'part:pill'];
      for (const n of mine) expect(all, `${String(id)} ${n}`).not.toContain(n);
    }
  });
});
