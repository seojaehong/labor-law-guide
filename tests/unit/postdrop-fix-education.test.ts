import { expect, it } from 'vitest';
import { makeEducationPptx, type EducationSnapshot } from '../../src/lib/office/pptx/education';
import { educationBare } from './office-pptx-decks.fixture';
import { deckPics, deckSlides, rgbPng, slideText } from './office-pptx-photo.fixture';

const hazard = (id: string, process: string, measures = ['통로 분리']) =>
  ({ id, process, situation: '운반차 접촉', cause: '시야 가림', measures });

async function lessons(hazards: EducationSnapshot['hazards']) {
  const r = await makeEducationPptx({ ...educationBare(), hazards }, { topN: 12 });
  expect(r.ok, r.errors?.join('\n')).toBe(true);
  const xml = await deckSlides(r.bytes!);
  return r.slides.filter(s => s.code === 'E3').flatMap(s =>
    [...xml[s.no - 1].matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].slice(1).map(row =>
      [...row[1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map(cell => slideText(cell[1]))));
}

it('P3 허용과 미평가는 입력 순서와 관계없이 각 작업에 표시한다', async () => {
  const rows = [{ ...hazard('A', '반입'), acceptability: 'acceptable' as const }, hazard('B', '출하')];
  for (const pair of [rows, [...rows].reverse()]) {
    const result = await lessons(pair);
    expect(result.map(([status, task]) => [status, task])).toEqual(expect.arrayContaining([
      ['허용', expect.stringContaining('반입')], ['-', expect.stringContaining('출하')],
    ]));
  }
});

it.each([undefined, 'editorial'] as const)('P3 %s 병합 전 topN 밖 사진은 제외하고 경고한다', async design => {
  const photos = [{ itemId: 'B', side: 'site' as const, data: (await rgbPng(4, 4)).toString('base64'), caption: '제외 사진' }];
  const hazards = [hazard('A', '반입'), hazard('B', '출하')];
  const r = await makeEducationPptx({ ...educationBare(), hazards, photos }, { topN: 1, design });
  expect(r.ok, r.errors?.join()).toBe(true);
  expect.soft(r.shown).toEqual(['A']);
  expect.soft(r.omitted).toEqual(['B']);
  expect.soft(r.warnings.join()).toContain('topN');
  expect.soft(await deckPics(r.bytes!)).toHaveLength(0);
  expect((await deckSlides(r.bytes!)).map(slideText).join()).not.toContain('제외 사진');
});

it('P3 서로 다른 대책은 병합 후에도 해당 작업명과 짝을 이룬다', async () => {
  const rows = await lessons([hazard('A', '반입', ['통로 분리', '유도자 배치']), hazard('B', '출하', ['통로 분리', '속도 제한'])]);
  expect(rows).toHaveLength(1);
  const cell = rows[0][3];
  expect(cell.split(' / ')).toEqual(['[반입] 통로 분리', '[반입] 유도자 배치', '[출하] 통로 분리', '[출하] 속도 제한']);
});

it('P3 중복을 뺀 작업명 세 개와 나머지 개수만 위험 칸에 표시한다', async () => {
  const tasks = Array.from({ length: 11 }, (_, i) => '공정' + i + '가'.repeat(70));
  const rows = await lessons([tasks[0], ...tasks].map((task, i) => hazard(String(i), task)));
  expect(rows).toHaveLength(1);
  const label = rows[0][1];
  for (const name of tasks.slice(0, 3)) expect(label).toContain(name);
  expect(label).toContain('외 8개');
  expect(label).not.toContain(tasks[3]);
});

it('P3 process가 null이면 작업명 누락과 동일하게 처리한다', async () => {
  const unnamed = { id: 'A', situation: '운반차 접촉', measures: ['통로 분리'] };
  expect(await lessons([{ ...unnamed, process: null }])).toEqual(await lessons([unnamed]));
});
