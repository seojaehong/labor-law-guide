import { describe, expect, it } from 'vitest';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { educationBare } from './office-pptx-decks.fixture';
import { deckSlides } from './office-pptx-photo.fixture';

const situation = '운반차와 보행자 접촉';
const cause = '후방 시야 가림';

// Education uses TBM hazards but does not yet declare a task name on them.
// Use the public TBM task label (process) as extra input on the synthetic row.
function hazard(id: string, process: string, risk = situation, reason = cause) {
  return { id, process, situation: risk, cause: reason, measures: ['통로 분리'], consequence: '부딪힘' };
}

const normalize = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ');
const visible = (xml: string) => normalize([...xml.matchAll(/<a:t\b[^>]*>([^<]*)<\/a:t>/g)].map(m => m[1]).join(''));

async function lessons(hazards: ReturnType<typeof hazard>[]) {
  const r = await makeEducationPptx({ ...educationBare(), hazards }, { topN: 12 });
  expect(r.ok, r.errors?.join('\n')).toBe(true);
  const slides = await deckSlides(r.bytes!);
  const pages = r.slides.filter(s => s.code === 'E3').map(s => slides[s.no - 1]);
  expect(pages.length).toBeGreaterThan(0);
  return pages;
}

describe('P3 교육 교안의 주요 위험', () => {
  it.each([
    ['일치', situation, cause],
    ['앞뒤·연속 공백 차이', '  운반차와   보행자 접촉 ', ' 후방 시야   가림  '],
  ])('위험과 원인이 같은 두 작업(%s)은 위험을 한 번만 적고 같은 장에 두 작업명을 싣는다', async (_, risk, reason) => {
    const pages = (await lessons([
      hazard('H-1', '자재 반입'),
      hazard('H-2', '제품 출하', risk, reason),
    ])).map(visible);
    const matching = pages.filter(page => page.includes(situation));
    expect.soft(matching, '위험을 담은 장').toHaveLength(1);
    expect.soft(matching.reduce((n, page) => n + page.split(situation).length - 1, 0), '같은 장 안의 중복도 금지').toBe(1);
    for (const task of ['자재 반입', '제품 출하']) {
      expect.soft(matching[0], task + ' 작업명이 위험과 같은 장에 있어야 함').toContain(task);
    }
  });

  it('6행 중 떨어져 있는 두 쌍만 합치고, 원인만 다르거나 위험만 다른 행은 각각 남긴다', async () => {
    const otherRisk = '적재물과 보행자 접촉';
    const otherCause = '통로 구분 누락';
    const pages = await lessons([
      hazard('H-1', '원재료 입고'),
      hazard('H-2', '부품 이송', situation, otherCause),
      hazard('H-3', '완제품 적재', otherRisk),
      hazard('H-4', '빈 상자 회수', otherRisk, otherCause),
      hazard('H-5', '반품 입고', situation, cause),
      hazard('H-6', '용기 회수', otherRisk, otherCause),
    ]);
    // The default lesson is a table. A card-style lesson can use one page per risk.
    const records = pages.flatMap(xml => (xml.match(/<a:tr\b[^>]*>[\s\S]*?<\/a:tr>/g) ?? [xml]).map(visible));
    const expected = [
      [situation, ['원재료 입고', '반품 입고']],
      [situation, ['부품 이송']],
      [otherRisk, ['완제품 적재']],
      [otherRisk, ['빈 상자 회수', '용기 회수']],
    ] as const;
    const tasks = expected.flatMap(([, names]) => [...names]);
    const actual = records.filter(s => s.includes(situation) || s.includes(otherRisk))
      .map(s => [s.includes(situation) ? situation : otherRisk, tasks.filter(task => s.includes(task))]);
    expect.soft(actual, '서로 다른 위험·원인 조합 수').toHaveLength(4);
    expect(actual).toEqual(expect.arrayContaining(expected.map(([risk, names]) => [risk, [...names]])));
  });
});
