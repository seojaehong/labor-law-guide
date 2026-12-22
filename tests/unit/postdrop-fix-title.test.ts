import { expect, it } from 'vitest';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { meetingPreEmpty } from './office-pptx-decks.fixture';
import { deckShapes, deckSlides, slideText } from './office-pptx-photo.fixture';

async function card(situation: string) {
  const hazards = [{ id: 'H', kind: 'new' as const, situation, cause: '시야 가림', consequence: '부딪힘' }];
  const r = await makeMeetingPptx({ ...meetingPreEmpty(), hazards }, { kind: 'pre' });
  expect(r.ok, r.errors?.join()).toBe(true);
  const no = r.slides.find(s => s.code === 'P6')!.no;
  const xml = (await deckSlides(r.bytes!))[no - 1];
  const title = (xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? []).find(sp => slideText(sp).startsWith('가'))!;
  expect(slideText(title).replaceAll('|', '\n')).toBe(situation);
  const pt = Number(title.match(/ sz="(\d+)"/)?.[1]) / 100;
  const shapes = (await deckShapes(r.bytes!))[no - 1];
  const box = shapes.find(s => s.text.startsWith('가'))!;
  const details = shapes.find(s => s.text.startsWith('원인'))!;
  return { r, no, pt, box, details };
}

it('P1 공백으로 세 줄이 된 40자 제목도 원인보다 위에서 끝난다', async () => {
  const { pt, box, details } = await card(['가'.repeat(12), '나'.repeat(14), '다'.repeat(12)].join(' '));
  expect((details.y - box.y) * 72).toBeGreaterThanOrEqual(3 * pt * 1.2);
});

it('P1 한 장에 들어가는 다중행 제목은 줄여서 원인 위에 둔다', async () => {
  const { pt, box, details, r } = await card('가\n'.repeat(23) + '끝');
  expect(pt).toBeGreaterThanOrEqual(10);
  expect((details.y - box.y) * 72).toBeGreaterThanOrEqual(24 * pt * 1.2);
  expect(r.warnings.filter(w => w.includes('P6'))).toEqual([]);
});

it('P1 하한에서도 넘치는 70줄 제목은 원문을 남기고 넘침을 보고한다', async () => {
  const { r, no, pt } = await card('가\n'.repeat(69) + '가가');
  expect.soft(pt).toBe(10);
  expect.soft(r.warnings.some(w => w.includes('P6') && w.includes('H') && w.includes('높이'))).toBe(true);
  expect(r.overflowEstimates).toContainEqual(expect.objectContaining({ code: 'P6', slide: no, ref: 'H', field: 'situation' }));
});
