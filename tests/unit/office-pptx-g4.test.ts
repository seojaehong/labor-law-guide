// PR #357 G4 검수 반영 — 회의·TBM·전파본·교안 pptx 엔진. 합성 값만(실명·실제 회사명·실제 주민번호 없음).
// 판정표 번호를 describe 이름 앞에 적는다.
import { describe, expect, it } from 'vitest';
import { makeTbmPptx, type TbmSnapshot } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx, type EducationSnapshot } from '../../src/lib/office/pptx/education';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { education, meetingFinal, tbm } from './office-pptx-decks.fixture';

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
