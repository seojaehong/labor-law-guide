import { expect, it } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { meetingFinalEmpty } from './office-pptx-decks.fixture';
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
