// 결론 제목·대책 뒤 점수 — 보이는 기본 프리셋(editorial·consulting). 기대 제목은 입력 칸에서 시험이 직접 세어 글자 그대로 비교한다.
// 수가 서로 다르게(완료 ≠ 미완료 · 예정 ≠ 실제 · 두 자리 수 섞임) 입력을 고쳐, 다른 칸의 수를 쓰거나 뒤바꾸면 걸리게 한다.
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeMeetingPptx, type MeetingSnapshot } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx, type TbmSnapshot } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx, type EducationSnapshot } from '../../src/lib/office/pptx/education';
import { earliestDue, residualOf } from '../../src/lib/office/pptx/design/conclusion';
import { education, meetingFinal, meetingPre, tbm } from './office-pptx-decks.fixture';
import { finalSnapshotForDesign } from './office-pptx-design.fixture';

const NEW = ['editorial', 'consulting'] as const;
type Slide = { no: number; code: string; title?: string };
type R = { ok: boolean; bytes?: Uint8Array; slides: Slide[]; warnings: string[]; errors?: string[]; carryOver?: unknown[]; shown?: string[] };

async function slideXmls(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const num = (n: string) => Number(n.match(/(\d+)\.xml$/)![1]);
  const files = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
  return Promise.all(files.map((n) => zip.file(n)!.async('string')));
}
const names = (xml: string) => [...xml.matchAll(/<p:cNvPr id="\d+" name="([^"]+)"/g)].map((m) => m[1]);
function textOf(xml: string, name: string): string | undefined {
  for (const m of xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)) {
    if (m[1].includes(`name="${name}"`)) return [...m[1].matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((x) => x[1]).join('');
  }
  return undefined;
}
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const done = (xs: { status?: string }[]) => xs.filter((p) => p.status === '완료').length;
/** 사진 장 — 결론 없이 그 장 제목 */
const isPhoto = (sl: Slide) => /현장 사진|조치 전·후/.test(sl.title ?? '');

/**
 * 장마다 — 그 장 코드의 기대 결론이 있으면 제목 = 기대 글자 그대로(원래 제목은 작은 줄로), 없으면 작은 줄 없이 평제목.
 * expectAt 이 false 를 돌려주는 장(TBM 서명 이어짐 등)은 평제목이어야 한다.
 */
async function checkTitles(label: string, r: R, want: Record<string, string | undefined>, expectAt: (sl: Slide) => boolean = () => true) {
  expect(r.ok, `${label} ${(r.errors ?? []).join()}`).toBe(true);
  const xs = await slideXmls(r.bytes!);
  const seen = new Set<string>();
  r.slides.forEach((sl, i) => {
    const w = !isPhoto(sl) && expectAt(sl) ? want[sl.code] : undefined;
    const x = xs[i];
    if (w === undefined) {
      expect(names(x), `${label} ${sl.no}장 ${sl.code} 평제목`).not.toContain('head:kicker');
      return;
    }
    expect(textOf(x, 'title'), `${label} ${sl.no}장 ${sl.code}`).toBe(w);
    expect(names(x), `${label} ${sl.no}장 ${sl.code} 작은 줄`).toContain('head:kicker');
    seen.add(sl.code);
  });
  for (const [code, w] of Object.entries(want)) if (w !== undefined) expect(seen.has(code), `${label} ${code} 「${w}」 가 실린 장`).toBe(true);
  return xs;
}

/** 회의 전 — 질문 2 · 전회 8(완료 3 · 나머지 5) · 신규 5 · 변경 1 · 의견 9 · 근거 15 */
function preSnap(): MeetingSnapshot {
  return meetingPre();
}
/** 확정 — 예정 2 · 실제 3 · 결정 11(빈 결정 1 → 10) · 대책 8 · 보류 2 · 우수 1 · 근거 13 · 전회 3(완료 1) · 의견 3(결정 2) · 신규 2 · 변경 1 */
function finalSnap(): MeetingSnapshot {
  const s = meetingFinal();
  s.decisions = [
    ...s.decisions!,
    { id: 'D-10', questionId: 'Q-1', targetIds: ['N-01'], decision: '결정 10 반영', reason: '합성' },
    { id: 'D-11', questionId: 'Q-1', targetIds: ['X-8'], decision: '   ', reason: '빈 결정' },
  ];
  s.deferred = [...s.deferred!, { id: 'R-09', hazard: '합성 보류', reason: '합성 사유', reevaluateBy: '2027-04-30' }];
  s.opinions = [
    ...s.opinions,
    { id: 'O-2', from: '근로자(역할)', text: '휴게실이 좁다', relatedIds: ['X-9'] },
    { id: 'O-3', from: '근로자(역할)', text: '빈 결정만 이어진 의견', relatedIds: ['X-8'] },
    { id: 'O-4', from: '근로자(역할)', text: '조명 교체 요청', relatedIds: ['N-01'] },
  ];
  s.hazards = [...s.hazards, { id: 'N-02', situation: '합성 신규 위험', cause: '', consequence: '부딪힘', kind: 'new', grade: '낮음 (2)' }];
  return s;
}
const contentDecisions = (s: MeetingSnapshot) => (s.decisions ?? []).filter((d) => d.decision.trim());
/** 결정이 난 의견 — 의견의 relatedIds 가 내용 있는 결정의 대상과 겹치는 것(질문 대상 포함) */
function decidedOpinions(s: MeetingSnapshot): number {
  const qt = new Map(s.questions.map((q) => [q.id, q.targetIds ?? []]));
  const targets = new Set(contentDecisions(s).flatMap((d) => [...(d.targetIds ?? []), ...(d.questionId ? (qt.get(d.questionId) ?? []) : [])]));
  return s.opinions.filter((o) => (o.relatedIds ?? []).some((t) => targets.has(t))).length;
}
const kinds = (s: MeetingSnapshot, a: string, b: string) => {
  const nw = s.hazards.filter((h) => h.kind === 'new').length;
  const ch = s.hazards.filter((h) => h.kind === 'changed').length;
  return [nw ? `${a} ${nw}건` : '', ch ? `${b} ${ch}건` : ''].filter(Boolean).join(' · ') || undefined;
};

describe('결론 제목 — 장 코드별 기대 제목을 입력 칸에서 세어 글자 그대로', () => {
  for (const id of NEW) {
    it(`${id} 회의 전`, async () => {
      const s = preSnap();
      const q = s.questions.length;
      const want = {
        P3: `이번 회의에서 정할 것 ${q}건`,
        P4: `전회 조치 ${s.prior.length}건 중 ${done(s.prior)}건 완료`,
        P6: kinds(s, '신규', '변경'),
        P7: `근로자 의견 ${s.opinions.length}건`,
        P9: `회의에서 정할 것 ${q}건`,
        P10: `근거 ${s.anchors.length}건`,
      };
      // 수가 서로 달라야 뒤바꿈이 걸린다
      expect(new Set([s.prior.length, done(s.prior), s.prior.length - done(s.prior)]).size).toBe(3);
      await checkTitles(`${id} pre`, (await makeMeetingPptx(s, { kind: 'pre', design: id })) as unknown as R, want);
    });

    it(`${id} 확정`, async () => {
      const s = finalSnap();
      const r = (await makeMeetingPptx(s, { kind: 'final', design: id })) as unknown as R;
      const carry = (r as unknown as { carryOver?: unknown[] }).carryOver ?? [];
      const want = {
        F2: `실제 참석 ${s.attendees!.actual!.length}명`,
        F3: `확정 결정 ${contentDecisions(s).length}건`,
        F4: `조치 ${s.actions!.length}건 · 가장 이른 기한 2027-01-15`,
        F5: `보류·재평가 ${s.deferred!.length}건`,
        F6: `우수 사례 ${s.bestPractices!.length}건`,
        F7: carry.length ? `다음 회차로 넘길 것 ${carry.length}건` : undefined,
        F8: `근거 ${s.anchors.length}건`,
      };
      expect(contentDecisions(s).length).toBe(10);
      expect(s.attendees!.planned!.length).not.toBe(s.attendees!.actual!.length);
      await checkTitles(`${id} final`, r, want);
    });

    it(`${id} 전파본`, async () => {
      const s = finalSnap();
      const want = {
        B1: `대책 ${s.actions!.length}건을 정했습니다`,
        B2: kinds(s, '새로 생긴 위험', '바뀐 위험'),
        B3: `대책 ${s.actions!.length}건 · 가장 이른 기한 2027-01-15`,
        B4: `의견 ${s.opinions.length}건 중 ${decidedOpinions(s)}건에 결정이 났습니다`,
        B5: `지난 대책 ${s.prior.length}건 중 ${done(s.prior)}건 완료`,
        B6: `다음으로 미룬 것 ${s.deferred!.length}건`,
      };
      // 빈 결정만 이어진 의견(O-3)은 결정이 난 수에 넣지 않는다
      expect(decidedOpinions(s)).toBe(2);
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      // 위험요인별 조치 계획 장은 B3 이지만 결론 제목(기한)이 맞지 않아 평제목
      const xs = await checkTitles(`${id} broadcast`, r, want, (sl) => !(sl.code === 'B3' && (sl.title ?? '').startsWith('위험요인별 조치 계획')));
      // 나눠 실은 대책 장 — 기한별 열 장에서 대책 글마다 정확히 한 번, 위험요인별 조치 계획 표에서도 한 번(대상마다 「 / 」로 이음, 대책마다 담당·기한)
      const b3 = r.slides.filter((x) => x.code === 'B3').map((x) => xs[x.no - 1]);
      const isPlan = (x: string) => x.includes('name="part:step"');
      const cols = b3.filter((x) => !isPlan(x)).join('');
      for (const a of s.actions!) expect(count(cols, `>${a.measure}<`), a.id).toBe(1);
      const plan = b3.filter(isPlan).flatMap((x) => [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1])).flatMap((t) => t.split(' / '));
      // 기한이 없는 대책(AC-7)은 「기한 없음」
      for (const a of s.actions!) expect(plan.filter((t) => t === `${a.measure} (${a.owner} · ${a.due ?? '기한 없음'})`).length, `${a.id} 조치 계획`).toBe(1);
    });

    it(`${id} TBM — 작업 장마다 실을 위험 수 · 못 실은 수`, async () => {
      const s: TbmSnapshot = tbm();
      const want: Record<string, string> = {};
      s.tasks.forEach((t, i) => {
        const shown = Math.min(t.hazards.length, 3);
        const rest = t.hazards.length - shown;
        want[`T${i + 1}`] = `오늘 확인할 위험 ${shown}건${rest ? ` · 외 ${rest}건` : ''}`;
      });
      const r = (await makeTbmPptx(s, { design: id })) as unknown as R;
      // 작업 장(서명 이어짐 아님)에만 결론
      await checkTitles(`${id} tbm`, r, want, (sl) => !/확인 서명/.test(sl.title ?? ''));
    });

    it(`${id} 교안`, async () => {
      const s: EducationSnapshot = education();
      s.hazards = [...s.hazards, { id: 'H-c2', situation: '조건부 위험 2', measures: ['대책'], acceptability: 'conditional', consequence: '베임' }];
      const by = (a: string) => s.hazards.filter((h) => h.acceptability === a).length;
      const r = (await makeEducationPptx(s, { design: id })) as unknown as R;
      const want = {
        E2: `허용 불가 ${by('unacceptable')}건 · 조건부 ${by('conditional')}건`,
        E3: `꼭 알아야 할 위험 ${Math.min(s.hazards.length, 6)}건`,
        E5: `확인 문제 ${s.quiz!.length}개`,
      };
      expect(by('unacceptable')).not.toBe(by('conditional'));
      expect(r.shown?.length).toBe(Math.min(s.hazards.length, 6));
      // E2 는 요약 장에만(많이 나온 재해 유형 장은 평제목)
      await checkTitles(`${id} education`, r, want, (sl) => sl.code !== 'E2' || !/재해 유형/.test(sl.title ?? ''));
    });
  }
});

describe('결론 제목 — 셀 것(분자)이 0 이면 평제목', () => {
  for (const id of NEW)
    it(id, async () => {
      const s = finalSnapshotForDesign();
      s.opinions = [{ id: 'O-1', from: '근로자(역할)', text: '합성 의견', relatedIds: ['X-1'] }];
      s.prior = s.prior.map((p) => ({ ...p, status: '미완료' }));
      const b = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const bx = await slideXmls(b.bytes!);
      for (const code of ['B4', 'B5']) {
        const x = bx[b.slides.find((sl) => sl.code === code)!.no - 1];
        expect(names(x), `${id} ${code}`).not.toContain('head:kicker');
        expect(textOf(x, 'title'), `${id} ${code}`).not.toMatch(/0건/);
      }
      const pre = meetingPre();
      pre.prior = pre.prior.map((p) => ({ ...p, status: '미완료' }));
      const m = (await makeMeetingPptx(pre, { kind: 'pre', design: id })) as unknown as R;
      const mx = await slideXmls(m.bytes!);
      for (const sl of m.slides.filter((x) => x.code === 'P4')) expect(names(mx[sl.no - 1]), `${id} P4`).not.toContain('head:kicker');
    });
});

describe('결론 제목 — 빈 결정 글(공백)은 결정으로 세지 않는다', () => {
  for (const id of NEW)
    it(id, async () => {
      const s = finalSnapshotForDesign();
      s.opinions = [
        { id: 'O-1', from: '근로자(역할)', text: '통로 조명이 어둡다', relatedIds: ['N-01'] },
        { id: 'O-2', from: '근로자(역할)', text: '휴게실이 좁다', relatedIds: ['R-02'] },
      ];
      s.decisions = [...s.decisions!, { id: 'D-2', targetIds: ['R-02'], decision: '   ', reason: '' }];
      const b = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const bx = await slideXmls(b.bytes!);
      expect(textOf(bx[b.slides.find((x) => x.code === 'B4')!.no - 1], 'title'), id).toBe('의견 2건 중 1건에 결정이 났습니다');
      expect(b.warnings.join('\n'), id).toContain('결정 글이 비어 있는 1건');
      const f = (await makeMeetingPptx(s, { kind: 'final', design: id })) as unknown as R;
      const fx = await slideXmls(f.bytes!);
      expect(textOf(fx[f.slides.find((x) => x.code === 'F3')!.no - 1], 'title'), id).toBe('확정 결정 1건');
      // 결정이 모두 빈 글이면 F3 은 평제목
      s.decisions = [{ id: 'D-9', targetIds: ['N-01'], decision: ' ', reason: '' }];
      const g = (await makeMeetingPptx(s, { kind: 'final', design: id })) as unknown as R;
      const gx = await slideXmls(g.bytes!);
      expect(names(gx[g.slides.find((x) => x.code === 'F3')!.no - 1]), id).not.toContain('head:kicker');
    });
});

describe('가장 이른 기한 — 지원 형식을 달력 날짜로 풀어 비교, 못 푸는 기한이 하나라도 있으면 붙이지 않는다', () => {
  const cases: [(string | undefined)[], string | undefined][] = [
    [['즉시', '2026.12.05', '2026-12-20', '12/08'], undefined],
    [['2026-13-45', '2026-12-05', '0000-00-00'], undefined],
    [['2026/01/02', '2026-12-31'], '2026/01/02'],
    [['2026.11.01', '2026-12-20', '2026-12-31'], '2026.11.01'],
    [['2026-02-31', '2026-03-01'], undefined],
    [['2027-02-29'], undefined],
    [['2028-03-01', '2028-02-29'], '2028-02-29'],
    [[' 2026-12-01(화) ', '2026-12-05'], '2026-12-01(화)'],
    [['2026-12-05', '2026-12-02 (수)'], '2026-12-02 (수)'],
    // 기본(확정본 F4) — 괄호 요일은 형식만 본다(종전 판정 그대로)
    [['2026-12-20', '2026-12-01(월)'], '2026-12-01(월)'],
    [['', undefined, '  ', '2026-12-20'], '2026-12-20'],
    [['2026-12-05', '2026.12.05'], '2026-12-05'],
    [['2026-1-5', '2026-12-05'], '2026-1-5'],
    [['2026-12-05(월요일)'], undefined],
    [['2026.12-05'], undefined],
    [[], undefined],
    [[undefined], undefined],
  ];
  for (const [dues, want] of cases) it(`${JSON.stringify(dues)} → ${want}`, () => expect(earliestDue(dues)).toBe(want));
  // weekday = true(전파본 대책 장) — 괄호 요일이 그 날짜 요일과 다르면 날짜로 읽지 못한 기한(기한별 열과 같은 판정)
  const strict: [(string | undefined)[], string | undefined][] = [
    [['2026-12-20', '2026-12-01(월)'], undefined],
    [['2026-12-05(토)', '2026-12-20(월)'], undefined],
    [['2026-12-20', '2026-12-01(화)'], '2026-12-01(화)'],
    [[' 2026-12-01(화) ', '2026-12-05'], '2026-12-01(화)'],
    [['', '  ', '2026-12-20'], '2026-12-20'],
  ];
  for (const [dues, want] of strict) it(`요일까지 보는 판정 ${JSON.stringify(dues)} → ${want}`, () => expect(earliestDue(dues, true)).toBe(want));

  for (const id of NEW)
    it(`${id} — 전파 B3·확정 F4 제목`, async () => {
      const s = finalSnapshotForDesign();
      s.actions = s.actions!.map((a, i) => ({ ...a, due: ['2026.11.01', '2026-12-20', '즉시'][i] }));
      const title = async (kind: 'broadcast' | 'final', code: string) => {
        const r = (kind === 'broadcast' ? await makeBroadcastPptx(s, { design: id }) : await makeMeetingPptx(s, { kind: 'final', design: id })) as unknown as R;
        const xs = await slideXmls(r.bytes!);
        return textOf(xs[r.slides.find((x) => x.code === code)!.no - 1], 'title');
      };
      expect(await title('broadcast', 'B3')).toBe('대책 3건');
      expect(await title('final', 'F4')).toBe('조치 3건');
      s.actions = s.actions!.map((a, i) => ({ ...a, due: ['2026.11.01', '2026-12-20', '2026/12/05'][i] }));
      expect(await title('broadcast', 'B3')).toBe('대책 3건 · 가장 이른 기한 2026.11.01');
      expect(await title('final', 'F4')).toBe('조치 3건 · 가장 이른 기한 2026.11.01');
    });
});

describe('대책 뒤 점수 — 대책 전 빈도·강도가 양의 정수이고 축마다 줄었거나 같을 때만', () => {
  const h = (f: number | undefined, s: number | undefined, rf: number, rs: number) => ({ id: 'H', frequency: f, severity: s, residualFrequency: rf, residualSeverity: rs });
  it('표시 조건', () => {
    expect(residualOf(h(2, 2, 1, 2)).show).toEqual({ r: 4, rr: 2 });
    expect(residualOf(h(2, 3, 2, 3)).show).toEqual({ r: 6, rr: 6 });
    // 곱은 줄었지만 빈도 축이 늘었다(3×3 → 4×2)
    expect(residualOf(h(3, 3, 4, 2)).show).toBeNull();
    expect(residualOf(h(3, 3, 4, 2)).reason).toMatch(/H:.*큰 축/);
    expect(residualOf(h(5, 4, 2, 5)).show).toBeNull();
    // 대책 전 값이 양의 정수가 아니다
    for (const [f, s] of [[-2, -3], [1e308, 1e308], [1.1, 3], [0.7, 3], [0, 4], [Infinity, 2], [Number.NaN, 2]] as const) {
      const v = residualOf(h(f, s, 1, 1));
      expect(v.show, `${f}×${s}`).toBeNull();
      expect(v.reason, `${f}×${s}`).toMatch(/양의 정수/);
    }
    expect(residualOf(h(undefined, undefined, 1, 1)).reason).toMatch(/대책 전 빈도·강도가 없어/);
    expect(residualOf({ id: 'H', frequency: 2, severity: 2 }).show).toBeNull();
    expect(residualOf({ id: 'H', frequency: 2, severity: 2 }).reason).toBeUndefined();
  });

  const snap = (): MeetingSnapshot => {
    const s = finalSnapshotForDesign();
    s.hazards = [
      { id: 'R-01', situation: '그대로인 위험', cause: '', consequence: '', kind: 'unchanged', frequency: 3, severity: 3, residualFrequency: 4, residualSeverity: 2 },
      { id: 'N-01', situation: '야간 통로 어두움', cause: '조명 부족', consequence: '넘어짐', kind: 'new', grade: '중간 (4)', frequency: 2, severity: 2, residualFrequency: 1, residualSeverity: 2 },
      { id: 'R-02', situation: '사다리 작업', cause: '', consequence: '떨어짐', kind: 'changed', grade: '높음 (6)', frequency: 3, severity: 2, residualFrequency: 1, residualSeverity: 2 },
    ];
    return s;
  };

  for (const id of NEW) {
    it(`${id} — B2 경고는 B2 에 실린 위험만, 합계가 빠지면 B1 경고`, async () => {
      const r = (await makeBroadcastPptx(snap(), { design: id })) as unknown as R;
      const xs = await slideXmls(r.bytes!);
      const b2 = r.slides.filter((x) => x.code === 'B2').map((x) => xs[x.no - 1]).join('');
      expect(b2).toContain('대책 전 4 → 대책 뒤 2');
      expect(b2).toContain('대책 전 6 → 대책 뒤 2');
      const w = r.warnings.join('\n');
      // R-01(변동 없음)은 B2 에 없다 — B2 경고에 넣지 않고, 합계를 뺀 이유(B1)로 알린다
      expect(w).not.toMatch(/B2\([a-z]+\): R-01/);
      expect(w).toMatch(new RegExp(`B1\\(${id}\\):.*위험도 합계.*R-01`));
      expect(xs.join('')).not.toContain('위험도 합계');
    });

    it(`${id} — 대책 뒤 값이 일부 위험에만 있으면 합계를 빼고 B1 경고`, async () => {
      const s = snap();
      delete s.hazards[0].residualFrequency;
      delete s.hazards[0].residualSeverity;
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const xs = await slideXmls(r.bytes!);
      expect(xs.join('')).not.toContain('위험도 합계');
      expect(r.warnings.join('\n')).toMatch(new RegExp(`B1\\(${id}\\):.*위험도 합계.*3건 중 2건`));
    });

    it(`${id} — 전부 조건을 넘으면 B1 합계 = 대책 전 합 → 대책 뒤 합(글자 그대로)`, async () => {
      const s = snap();
      s.hazards[0].residualFrequency = 2;
      s.hazards[0].residualSeverity = 3;
      const r = (await makeBroadcastPptx(s, { design: id })) as unknown as R;
      const xs = await slideXmls(r.bytes!);
      const b1 = xs[r.slides.find((x) => x.code === 'B1')!.no - 1];
      // 대책 전 9+4+6 = 19 · 대책 뒤 6+2+2 = 10
      expect(textOf(b1, 'part:risk-total')).toMatch(/(^|\s)19 → 10(\s|$)/);
      expect(r.warnings.join('\n')).not.toMatch(/B1\([a-z]+\):.*위험도 합계/);
    });

    it(`${id} — 값이 아무 데도 없으면 합계 경고도 없다`, async () => {
      const r = (await makeBroadcastPptx(finalSnapshotForDesign(), { design: id })) as unknown as R;
      expect(r.warnings.join('\n')).not.toMatch(/위험도 합계|대책 뒤/);
    });
  }
});
