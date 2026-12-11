import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { DESIGN_IDS } from '../../src/lib/office/pptx/design';
import { makeMeetingPptx, type MeetingSnapshot } from '../../src/lib/office/pptx/meeting';
import { meetingPreEmpty, PNG_1PX } from './office-pptx-decks.fixture';

const current = 'raw-hazard-key';
const previous = 'raw-prior-key';
const snapshot: MeetingSnapshot = {
  ...meetingPreEmpty(),
  prior: [{ id: previous, hazardId: current, displayId: 'P-07', hazard: '', status: '완료' }],
  hazards: [{ id: current, displayId: 'H-12', kind: 'changed', situation: '', cause: '', consequence: '' }],
  photos: [
    { itemId: previous, side: 'before', data: PNG_1PX },
    { itemId: current, side: 'site', data: PNG_1PX },
  ],
  decisions: [{ id: current, targetIds: [current], decision: '보강' }],
  actions: [{ id: current, targetId: current, measure: '보강' }, { id: 'A-2', targetId: current, measure: '점검' }],
  deferred: [{ id: current, reason: '후속 검토' }],
};

async function slideTexts(deck: { bytes?: Uint8Array; slides: { code: string }[] }, code: string) {
  const zip = await JSZip.loadAsync(deck.bytes!);
  const pages = await Promise.all(deck.slides.map(async (s, i) => {
    if (s.code !== code) return '';
    const xml = await zip.file(`ppt/slides/slide${i + 1}.xml`)!.async('string');
    const text = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]).join('\n');
    expect(text).not.toContain(current);
    expect(text).not.toContain(previous);
    return text;
  }));
  return pages.join('\n');
}

it.each(DESIGN_IDS)('%s renders display numbers while preserving reference keys', async design => {
  const pre = await makeMeetingPptx(snapshot, { kind: 'pre', design });
  expect(await slideTexts(pre, 'P4')).toContain('전회 P-07');
  expect(await slideTexts(pre, 'P5')).toContain('전회 P-07');
  expect(await slideTexts(pre, 'P6')).toContain('H-12');
  expect(await slideTexts(pre, 'P8')).toContain('전회 P-07 → H-12');
  expect(pre.changes?.map(c => c.id)).toEqual([previous]);

  const confirmed = { ...snapshot, status: { label: '확정', version: 1 } } as const;
  const final = await makeMeetingPptx(confirmed, { kind: 'final', design });
  expect((await slideTexts(final, 'F3')).match(/H-12/g)).toHaveLength(1);
  for (const code of ['F4', 'F5', 'F7']) expect(await slideTexts(final, code)).toContain('H-12');
  expect(final.carryOver?.map(p => p.id)).toEqual([current, `${current}#2`, `${current}#3`]);

  const broadcast = await makeBroadcastPptx(confirmed, { design });
  for (const code of ['B2', 'B3', 'B6']) expect(await slideTexts(broadcast, code)).toContain('H-12');
  expect(await slideTexts(broadcast, 'B5')).toContain('P-07');
});
