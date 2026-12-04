// PR #357 G4 검수 반영 — 회의·TBM·전파본·교안 pptx 엔진. 합성 값만(실명·실제 회사명·실제 주민번호 없음).
// 판정표 번호를 describe 이름 앞에 적는다.
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { makeTbmPptx, type TbmSnapshot } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx, type EducationSnapshot } from '../../src/lib/office/pptx/education';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { DEFAULT_LIMITS, makeBroadcastPptx as libBroadcast, makeEducationPptx as libEducation, makeMeetingPptx as libMeeting, makeTbmPptx as libTbm } from '@/lib/office';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DESIGN_IDS, designsFor, getDeckDesign, visibleDesignIds } from '../../src/lib/office/pptx/design';
import { education, meetingFinal, meetingPre, PNG_1PX, tbm } from './office-pptx-decks.fixture';

const tbmOne = (h: Record<string, unknown>): TbmSnapshot => ({
  site: '합성 사업장',
  workDate: '2026-12-02',
  basisDate: '2026-12-01',
  tasks: [{ id: 'T-1', process: '합성 작업', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['합성 대책'], ...h } as never] }],
});
const eduOne = (h: Record<string, unknown>, extra: Partial<EducationSnapshot> = {}): EducationSnapshot => ({
  site: '합성 사업장',
  basisDate: '2026-12-01',
  educationDate: '2026-12-05',
  course: 'regular',
  hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['합성 대책'], ...h } as never],
  ...extra,
});

describe('4 — 열거값 검사가 프로토타입 속성 이름을 받지 않는다', () => {
  for (const v of ['constructor', 'toString', '__proto__', 'hasOwnProperty'])
    it(`acceptability·course = ${v}`, async () => {
      expect((await makeTbmPptx(tbmOne({ acceptability: v }))).ok, 'TBM 기본').toBe(false);
      expect((await makeTbmPptx(tbmOne({ acceptability: v }), { design: 'quiet' })).ok, 'TBM 프리셋').toBe(false);
      expect((await makeEducationPptx(eduOne({ acceptability: v }))).ok, '교안 위험요인').toBe(false);
      expect((await makeEducationPptx({ ...eduOne({}), course: v as never })).ok, '교안 course').toBe(false);
    });
  it('배열 값(["unacceptable"])도 받지 않는다', async () => {
    expect((await makeTbmPptx(tbmOne({ acceptability: ['unacceptable'] }))).ok).toBe(false);
    expect((await makeEducationPptx(eduOne({ acceptability: ['unacceptable'] }))).ok).toBe(false);
  });
});

describe('5 — 교안 위험요인 검사는 TBM 과 같다', () => {
  const bad: [string, Record<string, unknown>][] = [
    ['seriousConcern 문자열', { seriousConcern: 'false' }],
    ['frequency 무한대', { frequency: Infinity, severity: 0 }],
    ['severity 문자열', { frequency: 2, severity: '5' }],
    ['kind 모름', { kind: 'weird' }],
    ['anchors 글자 배열 아님', { anchors: [1] }],
  ];
  for (const [name, h] of bad)
    it(name, async () => {
      const t = await makeTbmPptx(tbmOne(h));
      const e = await makeEducationPptx(eduOne(h));
      expect(t.ok, 'TBM').toBe(false);
      expect(e.ok, '교안').toBe(false);
    });
  it('문자열 "false" 인 중대재해 우려 요인이 위험도 높은 요인을 밀어내지 않는다(거절)', async () => {
    const s = eduOne({});
    s.hazards = [
      { id: 'A', situation: '합성 위험 A', measures: ['x'], acceptability: 'acceptable', seriousConcern: 'false' as never },
      { id: 'B', situation: '합성 위험 B', measures: ['x'], acceptability: 'acceptable', frequency: 4, severity: 5 },
    ];
    const r = await makeEducationPptx(s, { topN: 1 });
    expect(r.ok).toBe(false);
    expect(r.errors!.join(' ')).toContain('seriousConcern');
  });
});

describe('6 — 전파본: 배열이 아닌 hazards·prior·opinions 를 빈 배열로 덮지 않는다', () => {
  for (const k of ['hazards', 'prior', 'opinions', 'questions', 'anchors'] as const)
    for (const v of ['합성 글', { id: 'X' }, 5])
      it(`${k} = ${JSON.stringify(v)}`, async () => {
        const r = await makeBroadcastPptx({ ...meetingFinal(), [k]: v } as never);
        expect(r.ok).toBe(false);
        expect(r.errors!.join(' ')).toContain(k);
      });
  it('주지 않은 칸(undefined·null)은 빈 목록으로 만든다', async () => {
    const s = { ...meetingFinal(), prior: undefined, opinions: null, questions: undefined } as never;
    expect((await makeBroadcastPptx(s)).ok).toBe(true);
  });
});

// PR #362 G4 20 으로 뒤집힘 — 전파본도 사진을 싣고 회의 덱과 같은 검사를 한다(예전: 사진을 안 쓰니 검사에서 뺐다)
describe('19 — 전파본도 회의 덱과 같은 사진 검사(PR #362 G4 20)', () => {
  it('사진 경로(file)만 있는 항목은 INVALID_ARGS — 경로는 로컬 도구가 data 로 바꿔 넘긴다', async () => {
    const s = { ...meetingFinal(), photos: [{ itemId: 'N-01', side: 'before', file: '합성/사진.png' }] } as never;
    for (const design of [undefined, 'field'] as const) {
      const r = await makeBroadcastPptx(s, { design });
      expect(r.ok, design).toBe(false);
      expect((r.errors ?? []).join(' '), design).toMatch(/photos\[0\]/);
    }
  });
});

describe('8 — 입력 한도: 스냅숏 크기(maxInputBytes)·개수 상한(zod 와 같은 값)', () => {
  const tight = { limits: { ...DEFAULT_LIMITS, maxInputBytes: 1 } };
  it('스냅숏 JSON 이 maxInputBytes 를 넘으면 INPUT_TOO_LARGE(그리기 전에)', async () => {
    for (const r of [await libTbm(tbm(), tight), await libBroadcast(meetingFinal(), tight), await libEducation(education(), tight)]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('INPUT_TOO_LARGE');
    }
  });
  // PR #362 G4 11·20 — 전파본도 사진을 싣으므로 사진까지 크기에 넣는다(예전: 쓰지 않는 사진이라 뺐다). 회의 덱도 같은 검사
  it('회의·전파본도 사진까지 스냅숏 크기에 넣는다(G4 11)', async () => {
    const photo = { itemId: 'N-01', side: 'site' as const, data: PNG_1PX };
    for (const [name, s, make] of [
      ['전파본', meetingFinal(), (x: never, limits: typeof DEFAULT_LIMITS) => libBroadcast(x, { limits })],
      ['회의 사전', meetingPre(), (x: never, limits: typeof DEFAULT_LIMITS) => libMeeting(x, { kind: 'pre', limits })],
      ['회의 확정', meetingFinal(), (x: never, limits: typeof DEFAULT_LIMITS) => libMeeting(x, { kind: 'final', limits })],
    ] as const) {
      const size = Buffer.byteLength(JSON.stringify({ ...s, photos: [] }), 'utf8');
      const limits = { ...DEFAULT_LIMITS, maxInputBytes: size + 10 };
      expect((await make({ ...s, photos: [] } as never, limits)).ok, `${name} 사진 없음`).toBe(true);
      const r = await make({ ...s, photos: [photo] } as never, limits);
      expect(r.ok, name).toBe(false);
      if (!r.ok) expect(r.code, name).toBe('INPUT_TOO_LARGE');
    }
  });
  it('개수 상한을 넘으면 INVALID_ARGS — TBM 작업 100·작업당 위험 200·질문 10·근거 5000', async () => {
    const h = { id: 'H', situation: '합성', measures: [] as string[] };
    const task = (i: number) => ({ id: `T-${i}`, process: '합성', hazards: [h] });
    const base = tbm();
    const bad: TbmSnapshot[] = [
      { ...base, tasks: Array.from({ length: 101 }, (_, i) => task(i)) },
      { ...base, tasks: [{ ...task(0), hazards: Array.from({ length: 201 }, (_, j) => ({ ...h, id: `H-${j}` })) }] },
      { ...base, tasks: [{ ...task(0), questions: Array.from({ length: 11 }, () => '합성 질문') }] },
      { ...base, anchors: Array.from({ length: 5001 }, (_, i) => ({ id: `A-${i}` })) },
    ];
    for (const s of bad) {
      const r = await libTbm(s, { limits: DEFAULT_LIMITS });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('INVALID_ARGS');
    }
    expect((await libTbm({ ...base, tasks: Array.from({ length: 100 }, (_, i) => task(i)) }, { limits: DEFAULT_LIMITS })).ok).toBe(true);
  });
  it('개수 상한을 넘으면 INVALID_ARGS — 교안 위험 1000·사례 20·문제 20', async () => {
    const base = education();
    const h = base.hazards[0];
    const bad: EducationSnapshot[] = [
      { ...base, hazards: Array.from({ length: 1001 }, (_, i) => ({ ...h, id: `H-${i}` })) },
      { ...base, cases: Array.from({ length: 21 }, (_, i) => ({ id: `C-${i}`, title: '합성', text: '합성' })) },
      { ...base, quiz: Array.from({ length: 21 }, () => ({ question: '합성 질문' })) },
    ];
    for (const s of bad) {
      const r = await libEducation(s, { limits: DEFAULT_LIMITS });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('INVALID_ARGS');
    }
  });
});

describe('3 — 긴 칸 행 나누기가 상한에 닿으면 일부만 싣지 않고 실패한다', () => {
  const longTbm = (words: number): TbmSnapshot => {
    const s = tbmOne({ cause: `${'abc '.repeat(words)}끝표시` });
    return s;
  };
  it('나눌 행이 200행을 넘으면 WORKLOAD_TOO_LARGE(파일 없음)', async () => {
    const r = await libTbm(longTbm(6000), { limits: DEFAULT_LIMITS, design: 'quiet' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe('WORKLOAD_TOO_LARGE');
    expect(r.message).toContain('H-1');
  }, 60_000);
  it('상한 안이면 나눠 싣고 끝 글까지 남는다', async () => {
    const r = await libTbm(longTbm(600), { limits: DEFAULT_LIMITS, design: 'quiet' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const zip = await JSZip.loadAsync(r.files![0].bytes);
    const xml = (await Promise.all(Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).map((n) => zip.file(n)!.async('string')))).join('');
    expect(xml).toContain('끝표시');
    expect(xml.match(/abc/g)!.length).toBe(600);
  }, 60_000);
});

describe('17 — 경고에 싣는 행 id 는 앞 20자까지(넘침 후보 ref 는 원문 그대로)', () => {
  it('교안 E2 재해 유형(입력 글이 id)이 길어도 경고는 입력만큼 길어지지 않는다', async () => {
    const long = `합성재해유형${'가나다라마바사 '.repeat(300)}끝`;
    const s = education();
    s.hazards = s.hazards.map((h) => ({ ...h, consequence: long }));
    const r = await makeEducationPptx(s, { design: 'quiet' });
    expect(r.ok).toBe(true);
    const e2 = r.warnings.filter((w) => w.startsWith('E2'));
    expect(e2.length).toBeGreaterThan(0);
    for (const w of r.warnings) expect(w.includes(long), w.slice(0, 80)).toBe(false);
    expect(e2.some((w) => w.includes(`${[...long].slice(0, 20).join('')}…`))).toBe(true);
  });
});

describe('7 — 중대재해 우려 요인이 TBM 카드에서 빠지면 알린다', () => {
  const snap = (): TbmSnapshot => ({
    site: '합성 사업장',
    workDate: '2026-12-02',
    basisDate: '2026-12-01',
    tasks: [{
      id: 'T-1',
      process: '합성 작업',
      hazards: [
        { id: 'H-a', situation: '합성 허용 불가 1', measures: ['x'], acceptability: 'unacceptable' },
        { id: 'H-b', situation: '합성 허용 불가 2', measures: ['x'], acceptability: 'unacceptable' },
        { id: 'H-s', situation: '합성 중대 우려', measures: ['x'], acceptability: 'acceptable', seriousConcern: true },
        { id: 'H-c', situation: '합성 일반', measures: ['x'], acceptability: 'acceptable' },
      ],
    }],
  });
  const text = async (bytes: Uint8Array) => {
    const zip = await JSZip.loadAsync(bytes);
    return (await Promise.all(Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).map((n) => zip.file(n)!.async('string')))).join('');
  };
  for (const design of [undefined, 'quiet', 'field'] as const)
    it(`${design ?? '기본'} — 경고(id)와 「외 N건」 줄의 「중대재해 우려 n건 포함」`, async () => {
      const r = await makeTbmPptx(snap(), { maxHazards: 2, ...(design ? { design } : {}) });
      expect(r.ok).toBe(true);
      expect(r.picks[0].omitted).toContain('H-s');
      expect(r.warnings.some((w) => w.includes('H-s') && w.includes('중대재해'))).toBe(true);
      expect(await text(r.bytes!)).toContain('중대재해 우려 1건 포함');
    });
  it('빠진 것 중에 중대재해 우려가 없으면 덧붙이지 않는다', async () => {
    const s = snap();
    s.tasks[0].hazards[2].seriousConcern = false;
    const r = await makeTbmPptx(s, { maxHazards: 2 });
    expect(r.warnings.some((w) => w.includes('중대재해'))).toBe(false);
    expect(await text(r.bytes!)).not.toContain('중대재해 우려');
  });
});

describe('13 — 교안 확인 문제는 5개까지 싣고, 넘으면 「N개 중 5개만」 경고', () => {
  const quiz = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `합성 질문 ${i + 1}`, answer: `합성 답 ${i + 1}` }));
  for (const design of [undefined, 'quiet'] as const)
    it(`${design ?? '기본'}`, async () => {
      const r = await makeEducationPptx({ ...education(), quiz: quiz(7) }, design ? { design } : {});
      expect(r.ok).toBe(true);
      expect(r.warnings.some((w) => w.includes('확인 문제') && w.includes('7개 중 5개'))).toBe(true);
      const five = await makeEducationPptx({ ...education(), quiz: quiz(5) }, design ? { design } : {});
      expect(five.warnings.some((w) => w.includes('개 중 5개'))).toBe(false);
    });
});

describe('18 — 최소 입력 교안은 프리셋 어디서도 넘침 경고가 없다(고정 라벨이 칸에 든다)', () => {
  for (const layout of ['16:9', 'A4'] as const)
    for (const id of DESIGN_IDS)
      it(`${layout} ${id}`, async () => {
        const s = eduOne({ acceptability: 'conditional', consequence: '넘어짐' }, { cases: [{ id: 'C-1', title: '합성 사례', text: '합성 사례 본문' }], quiz: [{ question: '합성 질문', answer: '합성 답' }] });
        s.hazards.push({ id: 'H-2', situation: '합성 위험 2', measures: ['합성 대책'], acceptability: 'unacceptable', consequence: '부딪힘' }, { id: 'H-3', situation: '합성 위험 3', measures: ['합성 대책'], consequence: '끼임' });
        const r = await makeEducationPptx(s, { design: id, layout });
        expect(r.ok).toBe(true);
        expect(r.overflowEstimates, JSON.stringify(r.overflowEstimates)).toEqual([]);
        expect(r.warnings, r.warnings.join('\n')).toEqual([]);
      });
});

describe('20 — 교안 기본판 E3 표가 행 수×줄 수로 본문 높이를 넘으면 넘침 후보로 알린다', () => {
  const many = (n: number, chars: number): EducationSnapshot => ({
    ...education(),
    hazards: Array.from({ length: n }, (_, i) => ({
      id: `H-${i + 1}`,
      situation: `합성 위험 상황 ${i + 1} ${'가나다라 '.repeat(Math.ceil(chars / 5))}`.slice(0, chars),
      measures: [`합성 대책 ${'마바사아 '.repeat(Math.ceil(chars / 5))}`.slice(0, chars)],
      acceptability: 'unacceptable' as const,
      consequence: '넘어짐',
    })),
  });
  for (const layout of ['A4', '16:9'] as const)
    it(`${layout} — 12행 × 긴 글은 표 넘침 후보·경고`, async () => {
      const r = await makeEducationPptx(many(12, 90), { topN: 12, layout });
      expect(r.ok).toBe(true);
      expect(r.overflowEstimates.some((o) => o.code === 'E3' && o.field === 'table')).toBe(true);
      expect(r.warnings.some((w) => w.startsWith('E3') && w.includes('본문 높이'))).toBe(true);
    });
  it('짧은 6행은 표 넘침 후보가 없다', async () => {
    const r = await makeEducationPptx(many(6, 12), { topN: 6 });
    expect(r.overflowEstimates.some((o) => o.field === 'table')).toBe(false);
    expect(r.warnings.some((w) => w.startsWith('E3'))).toBe(false);
  });
});

describe('12 — 전파본 B3 요점 줄은 담당·기한이 채워졌을 때만 「정했습니다」', () => {
  const b3Text = async (bytes: Uint8Array) => {
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    const xmls = await Promise.all(names.map((n) => zip.file(n)!.async('string')));
    return xmls.filter((x) => x.includes('이번에 정한 대책')).join('');
  };
  const FULL = '담당과 기한까지 정했습니다';
  const filled = () => ({ ...meetingFinal(), actions: [{ id: 'AC-1', targetId: 'N-01', measure: '합성 대책', owner: '합성 담당', due: '2027-01-01' }] });
  for (const design of [undefined, 'quiet', 'report'] as const) {
    const o = design ? { design } : {};
    it(`${design ?? '기본'} — 모두 채움 / 빈 칸 / 대책 없음`, async () => {
      expect(await b3Text((await makeBroadcastPptx(filled(), o)).bytes!)).toContain(FULL);
      const blank = await makeBroadcastPptx({ ...filled(), actions: [{ id: 'AC-1', targetId: 'N-01', measure: '합성 대책', owner: '합성 담당' }] }, o);
      const bt = await b3Text(blank.bytes!);
      expect(bt).not.toContain(FULL);
      expect(bt).toContain('비어 있는');
      const none = await makeBroadcastPptx({ ...filled(), actions: [] }, o);
      expect(await b3Text(none.bytes!)).not.toContain('정했습니다');
    });
  }
  it('프리셋으로 직접 만들 때 대책 장 배치에 필요한 값(measure·owner·due)이 비면 경고(대책 id)', async () => {
    const r = await makeBroadcastPptx({ ...filled(), actions: [{ id: 'AC-1', targetId: 'N-01', measure: '합성 대책', owner: '합성 담당' }] }, { design: 'quiet' });
    expect(r.warnings.some((w) => w.startsWith('B3') && w.includes('AC-1') && w.includes('due'))).toBe(true);
    const ok = await makeBroadcastPptx(filled(), { design: 'quiet' });
    expect(ok.warnings.some((w) => w.includes('빈 값'))).toBe(false);
  });
});

describe('9 — 기본 글꼴은 맑은 고딕(받는 PC 에 있는 글꼴, 이전 회의 덱과 같다)', () => {
  const typefaces = async (bytes: Uint8Array) => {
    const zip = await JSZip.loadAsync(bytes);
    const xml = (await Promise.all(Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).map((n) => zip.file(n)!.async('string')))).join('');
    return new Set([...xml.matchAll(/typeface="([^"]*)"/g)].map((m) => m[1]));
  };
  const decks = [
    ['회의 pre', (o: Record<string, unknown>) => makeMeetingPptx(meetingFinal(), { kind: 'pre', ...o })],
    ['회의 final', (o: Record<string, unknown>) => makeMeetingPptx(meetingFinal(), { kind: 'final', ...o })],
    ['TBM', (o: Record<string, unknown>) => makeTbmPptx(tbm(), o)],
    ['전파본', (o: Record<string, unknown>) => makeBroadcastPptx(meetingFinal(), o)],
    ['교안', (o: Record<string, unknown>) => makeEducationPptx(education(), o)],
  ] as const;
  for (const [name, make] of decks)
    for (const design of [undefined, 'quiet'] as const)
      it(`${name} ${design ?? '기본'}`, async () => {
        const r = await make(design ? { design } : {});
        expect(r.ok).toBe(true);
        const tf = await typefaces(r.bytes!);
        expect([...tf]).toContain('맑은 고딕');
        expect([...tf].some((t) => /Pretendard/i.test(t)), [...tf].join(',')).toBe(false);
        // 고른 글꼴은 그대로 쓴다
        expect([...(await typefaces((await make({ ...(design ? { design } : {}), fontFace: '합성 글꼴' })).bytes!))]).toContain('합성 글꼴');
      });
});

describe('10 — designsFor 는 이상한 원소·없는 디자인 이름에 던지지 않는다', () => {
  it('null·숫자 원소, 글이 아닌 칸', () => {
    const junk = [null, 5, '합성', { id: 7, process: 5, status: '완료', acceptability: 9 }];
    const b = designsFor({ ...meetingFinal(), actions: junk, hazards: junk, prior: junk, opinions: junk } as never);
    expect(b.map((x) => x.id)).toEqual(visibleDesignIds());
    for (const kind of ['meeting-pre', 'meeting-final', 'tbm', 'education'] as const) {
      const r = designsFor({ prior: junk, hazards: junk, questions: junk, tasks: junk } as never, kind, [...DESIGN_IDS]);
      expect(r.map((x) => x.id), kind).toEqual([...DESIGN_IDS]);
    }
    expect(designsFor(null as never, 'tbm').length).toBe(visibleDesignIds().length);
  });
  it('없는 디자인 이름은 ok:false 와 이유(덱 종류마다)', () => {
    for (const kind of ['broadcast', 'meeting-pre', 'tbm', 'education'] as const) {
      const r = designsFor(meetingFinal() as never, kind, ['quiet', 'neon' as never]);
      expect(r[0]).toMatchObject({ id: 'quiet' });
      expect(r[1], kind).toMatchObject({ id: 'neon', ok: false });
      expect(r[1].reason, kind).toContain('neon');
    }
  });
  it('이유 글은 입력을 다 되뇌지 않는다(긴 이름은 앞 20자) · 문자열이 아닌 이름에도 던지지 않는다', () => {
    const long = `neon${'가'.repeat(100)}`;
    const r = designsFor(meetingFinal() as never, 'tbm', [long as never, Object.create(null), 7 as never]);
    expect(r[0].ok).toBe(false);
    expect(r[0].reason).not.toContain(long);
    expect(r[1].ok).toBe(false);
    expect(r[2].ok).toBe(false);
  });
});

describe('11 — designsFor tbm 은 확인 질문이 길어 첫 장에 서명란이 들지 않으면 ok:false', () => {
  const withQ = (n: number): TbmSnapshot => {
    const s = tbm();
    s.tasks = s.tasks.map((t) => ({ ...t, questions: ['합성 확인 질문 '.repeat(Math.ceil(n / 9)).slice(0, n), '합성 확인 질문 '.repeat(Math.ceil(n / 9)).slice(0, n)] }));
    return s;
  };
  it('질문 2×280자 — 모든 프리셋이 이유와 함께 ok:false, 그리기도 서명란을 첫 장에 두지 않는다', async () => {
    const r = designsFor(withQ(280), 'tbm');
    for (const x of r) {
      expect(x.ok, x.id).toBe(false);
      expect(x.reason, x.id).toContain('서명');
      const deck = await makeTbmPptx(withQ(280), { design: x.id });
      expect(deck.warnings.some((w) => w.includes('서명란 자리가 없다')), x.id).toBe(true);
    }
  });
  it('이유 글의 작업 id 는 앞 20자 · 작업이 많으면 3개까지 적고 「외 N건」', () => {
    const s = withQ(280);
    const base = s.tasks[0];
    s.tasks = Array.from({ length: 5 }, (_, i) => ({ ...base, id: `T${i}-${'나'.repeat(60)}` }));
    const x = designsFor(s, 'tbm', ['quiet'])[0];
    expect(x.ok).toBe(false);
    expect(x.reason).not.toContain('나'.repeat(60));
    expect(x.reason).toContain('외 2건');
  });
  it('짧은 질문은 그대로 ok(판정이 그리기와 같다)', async () => {
    for (const x of designsFor(tbm(), 'tbm')) {
      expect(x.ok, `${x.id} ${x.reason}`).toBe(true);
      const deck = await makeTbmPptx(tbm(), { design: x.id });
      expect(deck.warnings.some((w) => w.includes('서명란 자리가 없다')), x.id).toBe(false);
    }
  });
});

describe('14 — 공개 프리셋·덱 파일에 내부 메모·만든 도구 이름이 나가지 않는다', () => {
  it('getDeckDesign 결과에 source·unverified 가 없다', () => {
    for (const id of DESIGN_IDS) {
      const d = getDeckDesign(id) as unknown as Record<string, unknown>;
      expect(Object.hasOwn(d, 'source'), id).toBe(false);
      expect(Object.hasOwn(d, 'unverified'), id).toBe(false);
    }
  });
  it('프리셋 JSON 원문에 시안 번호·「실측」 메모가 없다(번들에 그대로 실린다)', () => {
    for (const id of DESIGN_IDS) {
      const raw = readFileSync(path.join(process.cwd(), `src/lib/office/pptx/design/presets/${id}.json`), 'utf8');
      expect(raw, id).not.toMatch(/시안|실측|c[1-5]-/);
    }
  });
  const decks = [
    ['회의', (o: Record<string, unknown>) => makeMeetingPptx(meetingFinal(), { kind: 'final', ...o })],
    ['TBM', (o: Record<string, unknown>) => makeTbmPptx(tbm(), o)],
    ['전파본', (o: Record<string, unknown>) => makeBroadcastPptx(meetingFinal(), o)],
    ['교안', (o: Record<string, unknown>) => makeEducationPptx(education(), o)],
  ] as const;
  for (const [name, make] of decks)
    for (const design of [undefined, 'report'] as const)
      it(`문서 속성(docProps) 중립값 — ${name} ${design ?? '기본'}`, async () => {
        const r = await make(design ? { design } : {});
        const zip = await JSZip.loadAsync(r.bytes!);
        const core = await zip.file('docProps/core.xml')!.async('string');
        const app = await zip.file('docProps/app.xml')!.async('string');
        expect(core + app).not.toMatch(/PptxGenJS/i);
        expect(core).toMatch(/<dc:creator><\/dc:creator>/);
        expect(app).toMatch(/<Company><\/Company>/);
        // 제목은 덱 종류 고정 글(입력 글이 아니다 — 주민번호 검사 밖 표면을 만들지 않는다)
        expect(core).not.toContain('합성');
      });
});

describe('15 — layout·fontFace 를 엔진이 검사한다', () => {
  const decks = [
    ['회의', (o: Record<string, unknown>) => makeMeetingPptx(meetingFinal(), { kind: 'final', ...o })],
    ['TBM', (o: Record<string, unknown>) => makeTbmPptx(tbm(), o)],
    ['전파본', (o: Record<string, unknown>) => makeBroadcastPptx(meetingFinal(), o)],
    ['교안', (o: Record<string, unknown>) => makeEducationPptx(education(), o)],
  ] as const;
  for (const [name, make] of decks)
    it(name, async () => {
      for (const o of [{ layout: 'B5' }, { layout: 5 }, { fontFace: 5 }, { fontFace: '' }, { fontFace: '   ' }, { layout: 'B5', design: 'quiet' }, { fontFace: 5, design: 'field' }]) {
        const r = await make(o);
        expect(r.ok, `${name} ${JSON.stringify(o)}`).toBe(false);
        expect(r.errors!.join(' '), `${name} ${JSON.stringify(o)}`).toMatch(/layout|fontFace/);
      }
      for (const o of [{ layout: 'A4' }, { layout: '16:9' }, { fontFace: '합성 글꼴' }, {}]) expect((await make(o)).ok, `${name} ${JSON.stringify(o)}`).toBe(true);
    });
});
