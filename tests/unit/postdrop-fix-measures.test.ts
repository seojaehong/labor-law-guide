import { expect, it } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { designsFor } from '../../src/lib/office/pptx/design';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { educationBare, meetingFinalEmpty, tbm } from './office-pptx-decks.fixture';
import { deckSlides, slideText } from './office-pptx-photo.fixture';

function meeting(measures: string[]) {
  return {
    ...meetingFinalEmpty(), prior: [],
    hazards: [{ id: 'H', situation: '운반차 접촉', cause: '시야 가림', consequence: '부딪힘', kind: 'new' as const }],
    actions: measures.map((measure, i) => ({
      id: 'A' + i, targetId: 'H', measure, owner: '담당' + i, due: '2027-01-10',
    })),
  };
}

it('P2 editorial 조치 계획은 대책과 담당·기한을 같은 칸에 한 번씩 싣는다', async () => {
  const measures = Array.from({ length: 12 }, (_, i) => String(i).padStart(2, '0') + ' ' + '바닥 확인 '.repeat(12).trim());
  const snapshot = meeting(measures);
  const r = await makeBroadcastPptx(snapshot, { design: 'editorial' });
  expect(r.ok, r.errors?.join()).toBe(true);
  const xml = await deckSlides(r.bytes!);
  const plans = r.slides.filter(s => s.title.startsWith('위험요인별 조치 계획')).map(s => xml[s.no - 1]);
  expect(plans.length).toBeGreaterThan(1);
  for (const page of plans) expect(slideText(page)).toContain('대책 (담당 · 기한)');
  const cells = plans.flatMap(page => [...page.matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map(m => slideText(m[1])));
  for (const { measure, owner, due } of snapshot.actions) {
    expect(cells.filter(cell => cell.includes(`${measure} (${owner} · ${due})`)), measure).toHaveLength(1);
  }
});

function deck(code: string, text: string) {
  const hazards = [{ id: 'H', situation: '운반차 접촉', measures: [text] }];
  if (code === 'E3') return makeEducationPptx({ ...educationBare(), hazards });
  if (code === 'T1') return makeTbmPptx({ ...tbm(), tasks: [{ id: 'T', process: '운반', hazards }] });
  if (code === 'B3') return makeBroadcastPptx(meeting([text]));
  return makeMeetingPptx(meeting([text]), { kind: 'final' });
}

it('P2 여러 기한 중 한 대책이 작업량 한도를 넘으면 프리셋 검사에서 이유를 돌려준다', () => {
  const text = Array.from({ length: 50_000 }, (_, i) => '낱말' + i).join(' ');
  const s = meeting([text, '점검', '분리', '교체', '확인']);
  s.actions.forEach((a, i) => { a.due = '2027-01-0' + (i + 1); });
  const results = designsFor(s, ['editorial', 'consulting']);
  expect(results).toHaveLength(2);
  for (const result of results) {
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('입력에서 줄여');
  }
});

it.each(['E3', 'T1', 'B3', 'F4', 'F7'])('P2 %s 하한을 넘는 한 행도 자르지 않고 실제 장과 칸을 경고한다', async code => {
  const measure = '조\n'.repeat(50) + '치끝';
  const r = await deck(code, measure);
  expect(r.ok, r.errors?.join()).toBe(true);
  const xml = await deckSlides(r.bytes!);
  const cells = r.slides.filter(s => s.code === code).flatMap(s =>
    [...xml[s.no - 1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map(m => ({ slide: s.no, xml: m[1] })));
  const matching = cells.filter(cell => slideText(cell.xml).replaceAll('|', '\n') === measure);
  expect(matching).toHaveLength(1);
  expect.soft(matching[0].xml.match(/ sz="(\d+)"/)?.[1]).toBe('1000');
  const field = code === 'E3' || code === 'T1' ? 'measures' : 'measure';
  expect.soft(r.overflowEstimates).toContainEqual(expect.objectContaining({ code, slide: matching[0].slide, field, chars: measure.length }));
  expect(r.warnings.some(w => w.includes(code) && w.includes('높이'))).toBe(true);
});

it('P2 줄이면 들어가는 교육 대책만 축소하고 다른 칸과 머리행은 유지한다', async () => {
  const r = await deck('E3', '조\n'.repeat(28) + '치끝');
  const xml = (await deckSlides(r.bytes!))[r.slides.find(s => s.code === 'E3')!.no - 1];
  const cells = xml.match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>/g) ?? [];
  const size = (s: string) => Number(cells.find(c => slideText(c).includes(s))?.match(/ sz="(\d+)"/)?.[1]) / 100;
  expect(size('치끝')).toBeGreaterThanOrEqual(10);
  expect(size('치끝')).toBeLessThan(size('대책'));
  expect(size('운반차 접촉')).toBe(size('대책'));
  expect(r.warnings.filter(w => w.includes('E3'))).toEqual([]);
});

it.each(['E3', 'T1', 'B3', 'F4', 'F7'])('P2 프리셋 %s 명시적 줄바꿈은 한 칸에 보존하고 하한 초과를 경고한다', async code => {
  const text = '조\n'.repeat(49) + '치끝';
  const hazards = [{ id: 'H', situation: '운반차 접촉', measures: [text] }];
  const r = await (code === 'E3' ? makeEducationPptx({ ...educationBare(), hazards }, { design: 'editorial' })
    : code === 'T1' ? makeTbmPptx({ ...tbm(), tasks: [{ id: 'T', process: '운반', hazards }] }, { design: 'quiet' })
    : code === 'B3' ? makeBroadcastPptx(meeting([text]), { design: 'editorial' })
    : makeMeetingPptx(meeting([text]), { kind: 'final', design: 'editorial' }));
  expect(r.ok, r.errors?.join()).toBe(true);
  const xml = await deckSlides(r.bytes!);
  const pages = r.slides.filter(s => s.code === code);
  const cells = pages.flatMap(s => [...xml[s.no - 1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map(m => m[1]));
  const matching = cells.filter(cell => slideText(cell).replaceAll('|', '\n').includes(text));
  expect.soft(matching).toHaveLength(1);
  expect.soft(matching[0]?.match(/ sz="(\d+)"/)?.[1]).toBe('1000');
  expect.soft(r.overflowEstimates.some(o => o.code === code && o.field.startsWith('measure'))).toBe(true);
  expect(r.warnings.some(w => w.includes(code) && w.includes('높이를 넘는다'))).toBe(true);
});
