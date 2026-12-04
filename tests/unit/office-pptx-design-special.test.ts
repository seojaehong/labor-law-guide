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
  }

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
    s.hazards = s.hazards.map((h) =>
      h.id === 'N-01' ? { ...h, frequency: 2, severity: 3, residualFrequency: 1, residualSeverity: 3 } : h.id === 'R-02' ? { ...h, frequency: 2, severity: 2, residualFrequency: 2, residualSeverity: 3 } : h,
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
      expect(rows[0]).toEqual(['위험요인', '대책', '대책 전', '대책 뒤']);
      expect(rows.slice(1)).toEqual([
        ['야간 통로 어두움', '통로 조명 교체 / 조명 점검표 비치', '6', '3'],
        ['사다리 작업', '사다리 상단 고정 장치 설치·2인 1조 작업', '4', ''],
        ['그대로인 위험', '후방 경보기 월 1회 작동 점검', '', ''],
        ['전회에만 있는 위험 9', '전회 대상 대책', '', ''],
      ]);
      expect(r.warnings.join(' ')).toContain('R-02');
    });

    it(`${id} 점수가 하나도 없으면 대책 전·뒤 칸을 뺀다`, async () => {
      const r = (await makeBroadcastPptx(finalSnapshotForDesign(), { design: id })) as unknown as R;
      const xs = await slideXmls(r.bytes!);
      const page = r.slides.filter((sl) => sl.code === 'B3').map((sl) => xs[sl.no - 1]).find((x) => names(x).includes('part:step'))!;
      expect(tableRows(page, `part:list-${FAM[id]}`)[0]).toEqual(['위험요인', '대책']);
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
      expect(r.warnings.join(' ')).toMatch(/H-1.*빈도 0/);
    });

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

    it(`${id} 걸린 대책이 없으면 첫 의견과 「연결된 대책 없음」 · 3건이면 2건과 「외 1건」`, async () => {
      const a = { ...finalSnapshotForDesign(), opinions: [{ id: 'O-9', from: '근로자(역할)', text: '휴게실이 좁다', relatedIds: ['X-9'] }] };
      const [x] = await slideXmls((await makeBroadcastPptx(a, { design: id })).bytes!);
      expect(textsOf(x, 'part:quote')).toEqual(['“휴게실이 좁다”']);
      expect(textsOf(x, 'part:quote-measure')).toEqual(['연결된 대책 없음']);
      const b = finalSnapshotForDesign();
      b.actions = [...b.actions!, { id: 'AC-8', targetId: 'N-01', measure: '조명 둘째', owner: '시설(역할)', due: '2027-01-02' }, { id: 'AC-9', targetId: 'N-01', measure: '조명 셋째', owner: '시설(역할)', due: '2027-01-03' }];
      const [y] = await slideXmls((await makeBroadcastPptx(b, { design: id })).bytes!);
      expect(textsOf(y, 'part:quote-measure')).toEqual(['통로 조명 교체', '조명 둘째']);
      expect(textsOf(y, 'part:quote-more')).toEqual(['외 1건']);
    });

    for (const layout of ['16:9', 'A4'] as const) {
      it(`${id} ${layout} 의견·대책·적용 기간 글 300자 — 장 안·바닥줄 위`, async () => {
        const s = finalSnapshotForDesign();
        s.nextPeriod = words(60, '기간');
        s.opinions = [{ id: 'O-1', from: '근로자(역할)', text: words(60, '의견'), relatedIds: ['N-01'] }];
        s.actions = s.actions!.map((a) => ({ ...a, measure: words(60, `${a.id}대책`) }));
        const r = (await makeBroadcastPptx(s, { design: id, layout })) as unknown as R;
        const xs = await slideXmls(r.bytes!);
        if (r.slides[0].code === 'B0') expectInside(xs[0], `${layout} B0`, id, layout);
        else expect(r.warnings.join(' ')).toContain('B0');
      });
    }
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
