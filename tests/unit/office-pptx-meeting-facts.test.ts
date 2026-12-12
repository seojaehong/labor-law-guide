import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { makeBroadcastPptx } from '@/lib/office/pptx/broadcast';
import { DESIGN_IDS, type DesignId } from '@/lib/office/pptx/design';
import { makeMeetingPptx, meetingSnapshotErrors, type MeetingSnapshot } from '@/lib/office/pptx/meeting';
import { meetingFinal, meetingPre } from './office-pptx-decks.fixture';

type Deck = 'pre' | 'final' | 'broadcast';
const presets = [undefined, ...DESIGN_IDS];

async function render(s: MeetingSnapshot, kind: Deck, design?: DesignId) {
  const r = kind === 'broadcast' ? await makeBroadcastPptx(s, { design }) : await makeMeetingPptx(s, { kind, design });
  expect(r.ok, r.errors?.join('\n')).toBe(true);
  const zip = await JSZip.loadAsync(r.bytes!);
  return Promise.all(r.slides.map(async ({ code, no }) => {
    const xml = await zip.file(`ppt/slides/slide${no}.xml`)!.async('string');
    const runs = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]);
    return { code, runs };
  }));
}

async function section(s: MeetingSnapshot, deck: Deck, design: DesignId | undefined, code: string) {
  return (await render(s, deck, design)).filter(page => page.code === code).flatMap(page => page.runs).join('\n');
}

describe.each(presets)('meeting facts, design %s', design => {
  it('F2 prints the actual role and count once in its row, including zero', async () => {
    const s = meetingFinal();
    s.attendees = { actual: [{ role: '운전원', name: '4명', participantCount: 4 }, { role: '정비원', participantCount: 0 }] };
    const f2 = await section(s, 'final', design, 'F2');
    // The title can also contain the total, so inspect the two consecutive attendee rows.
    expect(f2).toMatch(/운전원\s+(?:실제 참석\s+)?4명\s+(?:역할\s+)?정비원\s+(?:실제 참석\s+)?0명/);
    expect(f2.match(/운전원/g)).toHaveLength(1);
    if (design === 'editorial' || design === 'consulting') expect(f2).toContain('실제 참석 4명');
  });

  it('F2 keeps a matching count prefix and appends the count to other names', async () => {
    const s = meetingFinal();
    s.attendees = { actual: [
      { role: '운전원', name: '4명 · 대표 참여 미확인', participantCount: 4 },
      { role: '정비원', name: '설비팀', participantCount: 2 },
      { role: '반장', name: '14명 예정', participantCount: 4 },
    ] };
    const runs = (await render(s, 'final', design)).filter(p => p.code === 'F2').flatMap(p => p.runs);
    for (const label of ['4명 · 대표 참여 미확인', '설비팀 · 2명', '4명']) expect(runs).toContain(label);
    expect(runs.join(' ')).not.toContain('14명');
  });

  it('F2 uses the corrected count once; legacy rows without a count still count as one', async () => {
    const s = meetingFinal();
    s.attendees = { actual: [
      { role: '운전원', name: '4명 · 교대조' }, { role: '정비원', participantCount: 2 },
      { role: '반장', name: '4명', participantCount: 3 }, { role: '안전 담당', name: '김 담당' },
    ] };
    const f2 = await section(s, 'final', design, 'F2');
    expect(f2).toMatch(/반장\s+(?:실제 참석\s+)?3명/);
    if (design === 'editorial' || design === 'consulting') expect(f2).toContain('실제 참석 7명');
  });

  it('F2 excludes an explicitly empty role from representative participation', async () => {
    const s = meetingFinal();
    s.attendees = { actual: [{ role: '근로자대표', participantCount: 0 }] };
    expect(await section(s, 'final', design, 'F2')).toContain('근로자대표 참여: 아니오');
  });

  it.each([
    [true, '운전원', '예'], [false, '근로자대표', '아니오'],
    [null, '근로자대표', '미확인'], [undefined, '', '미확인'],
  ] as const)('F2 reports participation %s with role "%s"', async (value, role, expected) => {
    const s = meetingFinal();
    s.attendees = { actual: role ? [{ role }] : [], workerRepresentativeParticipated: value };
    const f2 = await section(s, 'final', design, 'F2');
    expect(new Set(f2.match(/근로자대표 참여: (예|아니오|미확인)/g))).toEqual(new Set([`근로자대표 참여: ${expected}`]));
  });

  it('P9 keeps unclassified measure, owner and due on the unchanged hazard row', async () => {
    const s = meetingPre();
    s.questions = [];
    s.hazards = [{ ...s.hazards[0], measures: { unclassified: '검토할 덮개' }, owner: '정비 담당', due: '2026-12-11' }];
    const p9 = await section(s, 'pre', design, 'P9');
    expect(p9).toMatch(/상황1[\s\S]*검토할 덮개[\s\S]*정비 담당[\s\S]*2026-12-11/);
    expect(p9).not.toMatch(/(?:기술|교육|관리)\s*[:：]\s*검토할 덮개/);
  });

  it('P9 repeats the hazard identity, owner and due on every fragment', async () => {
    const s = meetingPre();
    s.questions = [];
    const sentence = '고정식 덮개 설치 후 점검한다.';
    s.hazards = [{ ...s.hazards[0], displayId: '위험-51', situation: '협착 위험',
      measures: { unclassified: Array(37).fill(sentence).join(' ') }, owner: '설비반', due: '2026-12-11' }];
    const pages = (await render(s, 'pre', design)).filter(p => p.code === 'P9' && p.runs.join('').includes('이번 회차 위험과 대책'));
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      for (const label of ['위험-51', '협착 위험', '설비반', '2026-12-11']) expect(page.runs.join(' ')).toContain(label);
    }
    expect(pages.flatMap(p => p.runs).join(' ').match(/점검한다\./g)).toHaveLength(37);
  });

  it.each([['final', 'F1'], ['broadcast', 'B1']] as const)('%s preserves an explicit date and 미기재', async (deck, code) => {
    const s = { ...meetingFinal(), meetingDate: '2026-11-18', actualMeetingDate: '2026-11-19' };
    const dated = await section(s, deck, design, code);
    expect(dated).toContain('2026-11-19');
    const undated = await section({ ...s, actualMeetingDate: '미기재' }, deck, design, code);
    expect(undated).toContain('미기재');
    expect(undated).toContain('2026-11-20');
    if (deck === 'broadcast') expect(undated).toContain('궁금한 점은 관리감독자에게 물어 주세요');
  });
});

// Generated from ca1c0791. Hash ordered slide codes and all XML text runs without normalizing whitespace.
it.each(presets)('matches ca1c0791 for omitted, blank and padded meeting dates, design %s', async design => {
  const output: Record<string, string> = {};
  for (const kind of ['final', 'broadcast'] as const) {
    for (const actualMeetingDate of [undefined, '', '  ', '  2026-11-19  ']) {
      const snapshot = { ...meetingFinal(), meetingDate: '2026-11-18', actualMeetingDate };
      const slides = await render(snapshot, kind, design);
      output[`${kind} ${JSON.stringify(actualMeetingDate)}`] = createHash('sha256').update(JSON.stringify(slides)).digest('hex');
    }
  }
  expect(output).toMatchSnapshot();
});

it('rejects invalid counts and participation before rendering', () => {
  const s = meetingFinal();
  for (const participantCount of [-1, 1.5, '4', null]) {
    expect(meetingSnapshotErrors({ ...s, attendees: { actual: [{ role: '운전원', participantCount }] } }, 'final').join()).toContain('participantCount');
  }
  expect(meetingSnapshotErrors({ ...s, attendees: { workerRepresentativeParticipated: 'false' } }, 'final').join()).toContain('workerRepresentativeParticipated');
});

// 루프 정지(5차 비평) — 이름 칸 「N명」 해석은 0명·대표 추정과 다시 충돌해 되돌렸다.
// 수치 칸이 없는 행은 기준 커밋처럼 1명으로 센다(기존 출력 보존). 섞어 쓰는 입력은 수치 칸을 모두 채워야 한다.
it.each(['editorial', 'consulting'] as const)('F2 counts a legacy row without participantCount as one, like the base commit, in %s', async design => {
  const s = meetingFinal();
  s.attendees = { actual: [{ role: '운전원', name: '4명' }, { role: '정비원', participantCount: 2 }] };
  expect(await section(s, 'final', design, 'F2')).toContain('실제 참석 3명');
  s.attendees = { actual: [{ role: '운전원', name: '4명' }] };
  expect(await section(s, 'final', design, 'F2')).toContain('실제 참석 1명');
});

it('rejects contradictory explicit participation when every actual row records zero people', () => {
  const s = meetingFinal();
  s.attendees = { workerRepresentativeParticipated: true, actual: [{ role: '근로자대표', participantCount: 0 }] };
  expect(meetingSnapshotErrors(s, 'final').join()).toContain('workerRepresentativeParticipated');
});

it('rejects malformed measure stages before layout', async () => {
  const s = meetingPre();
  const h = { ...s.hazards[0], owner: ' ', due: '\t', measures: { unclassified: ' ' } };
  for (const stage of ['technical', 'education', 'management', 'unclassified']) {
    for (const value of [4, ['wrong shape']]) {
      const invalid = { ...s, hazards: [{ ...h, measures: { [stage]: value } }] };
      expect(meetingSnapshotErrors(invalid, 'pre').join()).toContain(`measures.${stage}`);
      expect((await makeMeetingPptx(invalid)).ok).toBe(false);
    }
  }
});

it('treats whitespace-only and null review fields as omitted', async () => {
  const s = meetingPre();
  const unchanged = { ...s, hazards: [s.hazards[0]] };
  const expected = (await render(unchanged, 'pre')).filter(p => p.code === 'P9');
  for (const absent of ['  ', null]) {
    const h = { ...unchanged.hazards[0], owner: absent, due: absent, measures: { unclassified: absent } };
    const input = { ...s, hazards: [h] };
    expect(meetingSnapshotErrors(input, 'pre')).toEqual([]);
    expect((await render(input, 'pre')).filter(p => p.code === 'P9')).toEqual(expected);
  }
});

it.each(['editorial', 'consulting'] as const)('P9 labels the risk list separately from the question count in %s', async design => {
  const s = meetingPre();
  s.questions = s.questions.slice(0, 1);
  s.hazards = s.hazards.slice(0, 4).map((h, i) => ({ ...h, kind: 'unchanged', owner: i ? undefined : '담당자' }));
  const pages = (await render(s, 'pre', design)).filter(p => p.code === 'P9');
  expect(pages[0].runs).toContain('회의에서 정할 것 1건');
  expect(pages.slice(1).length).toBeGreaterThan(0);
  for (const p of pages.slice(1)) {
    expect(p.runs.join(' ')).toContain('이번 회차 위험과 대책');
    expect(p.runs).not.toContain('회의에서 정할 것 1건');
  }
});

it('preserves every slide text run in legacy pre, final and broadcast decks across all designs', async () => {
  const hashes: string[] = [];
  for (const design of presets) {
    for (const kind of ['pre', 'final', 'broadcast'] as const) {
      const s = kind === 'pre' ? meetingPre() : meetingFinal();
      if (kind === 'broadcast') {
        s.opinions = Array.from({ length: 6 }, (_, i) => ({ ...s.opinions[0], id: `O-${i + 1}`, text: `의견 ${i + 1}` }));
        s.decisions = [{ id: 'D1', questionId: 'Q-1', decision: '조명 교체' }];
      }
      const slides = (await render(s, kind, design)).map(p => [p.code, p.runs]);
      hashes.push(createHash('sha256').update(JSON.stringify(slides)).digest('hex'));
    }
  }
  expect(hashes).toMatchInlineSnapshot(`
    [
      "9b6c28c36a56eb8795b636b3551974e005f178bf3605b13dcbab31c7e2b08a0d",
      "75a18910843b27a3b604d8a71412dc8d0817d54fe293c0c927e0d9b50e5cb600",
      "d9913cf20d88012def2d60c2b60dc55e9fd057f8fe46c200b7b3f8a3d9b3de08",
      "c45951106c261807225c519563a3aeb3e238a32ca7f63baa73f766650009eacb",
      "4cc45bfdc1078909fcf7200b1fe35bfd7720165e724c140e4a54e63fae59f76f",
      "4c7b533110653da7ac216f51b46bad8eb39ea48e0958136b40244e64cd3fad79",
      "12f9b2c08d1cdc4fe3af72eb82bba08e2b1faa3c8e52d4acb219a91b9d54dffc",
      "00c331f3b4cc9d57e606040805de48481b7192b47253cea654d17c60abd8b92f",
      "962f1340aff9be3158ac15f85c0520ad60efe1e2fa645d31a318c60f32a2f770",
      "d45dd96182a35a93cb6964a07947321806844a56cb4c837753fd513ef8a54ecb",
      "982d274464996fd875de091437cf57e1931af17789ee11bcb0dbb15589e7d500",
      "f8c0fba504ca8802b5baee17700c65210f5e9b954acac715761025d3d2898f34",
      "f8d7c725071e1406dedabb6357b2d4b245cbc346d02bd088b30d99a0c5bcabc7",
      "e1e3340f27617f7e55e0da7ed59da5e499591997dc5a0a717194544a9b39516b",
      "784811f7fb0d108a904ab73f4451bb5611bfe45e49661ca24259c1e15ed3bcf2",
      "6ed9fb7496ce2547ef9bba98ca20c3b700890d0e2dc83e7370b43e909c82158b",
      "b5ac3aefce5148cf687886eefdd676fad03419138fc094848cff7804586c92f7",
      "0bb8f9a69b5f408fe434db21cea0a6e2a0ab886e3e2e3fc38def753e0f65ad1f",
      "40d790b6dd7d407013333df9bd582286b88ed7d7b99b94e11520301564c86aa1",
      "894f1b960a023eab2dbcbc35295a3436525b46e760b157f41cf8392096da97e2",
      "f9dd6f195921e3e48149a8a4c46b3848a1f83ce295be039dd182539165ca102e",
      "7a399e8c31a51f521a7a0816e95b9aa9262739b41b9c3703f17f852980059836",
      "34ddd872e3bb26f746d964763b9f3bedbb19e06d4606eee79c273f4c5c190ca0",
      "00390545300aec020fd78701a76e3eb7d66f460394d5465c5551a178c252949d",
    ]
  `);
});

// Expected values come from the ca1c0791 renderer. Each digest includes every slide
// in order, its code and the complete ordered list of XML text runs (including spaces).
it.each(presets)('matches ca1c0791 on legacy review cases, design %s', async design => {
  const linked = meetingFinal();
  linked.opinions = Array.from({ length: 6 }, (_, i) => ({ ...linked.opinions[0], id: `O-${i + 1}` }));
  const decision = { id: 'D1', decision: '조명 교체', reason: '저장한 근거' };
  linked.decisions = [{ ...decision, questionId: 'Q-1' }];

  const scoped = meetingFinal();
  scoped.opinions = [];
  scoped.questions[0].targetIds = ['N-01', 'R-02'];
  scoped.decisions = [{ ...decision, targetIds: ['N-01'], questionId: 'Q-1' }];
  const blanks = meetingFinal();
  blanks.decisions = Array.from({ length: 9 }, (_, i) => ({
    id: `BLANK-${i + 1}`, questionId: 'Q-1', decision: ' ', reason: `사유 ${i + 1}`,
  }));
  const singleBlank = { ...linked, decisions: [blanks.decisions[0]] };
  const unrelated = { ...decision, id: 'D2', targetIds: ['R-02'] };

  const spaced = meetingPre();
  const changed = spaced.hazards.find(h => h.kind === 'changed')!;
  changed.measures = { technical: '  덮개 설치  ', management: ' ' };
  const unchanged = meetingPre();
  unchanged.questions = [];
  unchanged.hazards = Array.from({ length: 9 }, (_, i) => ({ ...unchanged.hazards[0], id: `U-${i + 1}`, kind: 'unchanged' }));

  const cases: [string, Deck, MeetingSnapshot, string][] = [
    ['six linked opinions', 'broadcast', linked, 'B4'],
    ['six unrelated opinions', 'broadcast', { ...linked, decisions: [unrelated] }, 'B4'],
    ['no opinions, narrower decision', 'broadcast', scoped, 'B4'],
    ['no opinions, narrower decision', 'final', scoped, 'F3'],
    ['no opinions, inherited target', 'broadcast', { ...scoped, decisions: [{ ...decision, questionId: 'Q-1' }] }, 'B4'],
    ['no opinions, cycle decision', 'broadcast', { ...scoped, decisions: [decision] }, 'B4'],
    ['one blank decision', 'broadcast', singleBlank, 'B4'],
    ['blank and unrelated decision', 'broadcast', { ...singleBlank, decisions: [...singleBlank.decisions, unrelated] }, 'B4'],
    ['nine blank decisions with reasons', 'final', blanks, 'F3'],
    ['padded measure and blank management', 'pre', spaced, 'P6'],
    ['nine unchanged hazards', 'pre', unchanged, 'P9'],
  ];
  const output: Record<string, string> = {};
  for (const [label, kind, snapshot, code] of cases) {
    const pages = await render(snapshot, kind, design);
    const digest = createHash('sha256').update(JSON.stringify(pages.map(p => [p.code, p.runs]))).digest('hex');
    output[`${kind}: ${label}`] = `${pages.length} slides, ${pages.filter(p => p.code === code).length} ${code}, ${digest}`;
  }
  expect(output).toMatchSnapshot();

  for (const decisions of [singleBlank.decisions, [...singleBlank.decisions, unrelated]]) {
    const result = await makeBroadcastPptx({ ...singleBlank, decisions }, { design });
    expect(result.ok).toBe(true);
    expect(result.opinionResults.map(o => o.decisionIds)).toEqual(linked.opinions.map(() => ['BLANK-1']));
  }
});
