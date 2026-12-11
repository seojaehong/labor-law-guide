import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { expect, it, vi } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { DESIGN_IDS, designsFor, type DesignId } from '../../src/lib/office/pptx/design';
import { makeMeetingPptx, meetingSnapshotErrors } from '../../src/lib/office/pptx/meeting';
import { meetingPre, meetingPreEmpty, PNG_1PX } from './office-pptx-decks.fixture';

const confirmed = () => ({ ...meetingPreEmpty(), status: { label: '확정' as const, version: 1 } });
const hazard = (id: string, displayId?: string, situation = '') => ({
  id, displayId, situation, cause: '', consequence: '', kind: 'new',
});

async function slideXml(deck: { bytes?: Uint8Array; slides: { code: string }[] }, code: string) {
  if (!deck.bytes) throw new Error('Missing generated deck');
  const zip = await JSZip.loadAsync(deck.bytes);
  return Promise.all(deck.slides.flatMap((slide, i) =>
    slide.code === code ? [zip.file(`ppt/slides/slide${i + 1}.xml`)!.async('string')] : []));
}

const runs = (xml: string) => [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(match => match[1]);
const rows = (xml: string) => [...xml.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map(row =>
  [...row[1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)].map(cell => runs(cell[1]).join('')));

// Complete ZIP hashes from ea4c1cc2 at the fixed generation time.
it.each([
  [undefined, '90f17e3659a60800685f0ee5261e67a8bbc12685fa885b562f4156612a1e02c5'],
  ['quiet', '4e6e96bc482f8378a653bd1cf07ae8326e915d4c2cc5fc59f7f4e6579e0460f5'],
] as const)('null or omitted targets match master bytes (%s)', async (design, hash) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2025-02-03T04:05:06Z'));
    for (const target of [null, undefined]) {
      const snap = { ...confirmed(), decisions: [{ id: 'D', decision: '결정', targetIds: target }],
        actions: [{ id: 'A', measure: '점검', targetId: target }] };
      expect(meetingSnapshotErrors(snap, 'final')).toEqual([]);
      const deck = await makeMeetingPptx(snap, { kind: 'final', design });
      expect(deck.ok).toBe(true);
      expect(createHash('sha256').update(deck.bytes!).digest('hex')).toBe(hash);
    }
  } finally {
    vi.useRealTimers();
  }
});

it('treats null displayId as an absent optional string on both kinds of item', () => {
  const snap = { ...meetingPreEmpty(), hazards: [{ ...hazard('H-1'), displayId: null }],
    prior: [{ id: 'P-1', displayId: null, hazard: 'h', status: '완료' }] };
  expect(meetingSnapshotErrors(snap, 'pre')).toEqual([]);
  for (const displayId of [5, false, {}, []]) {
    expect(meetingSnapshotErrors({ ...snap, hazards: [{ ...snap.hazards[0], displayId }] }, 'pre'))
      .toContain('hazards[0].displayId: string 이어야 한다');
  }
});

it('merges only identical keys and preserves unrelated row IDs and unknown targets', async () => {
  const snap = { ...confirmed(), hazards: [hazard('A', '1'), hazard('B', '2')],
    decisions: [
      { id: 'A', targetIds: ['B', 'MISSING'], decision: '다른 위험' },
      { id: '1', targetIds: ['A', 'B'], decision: '같은 글자' },
      { id: 'B', targetIds: ['A', 'B'], decision: '같은 키' },
    ], actions: [
      { id: 'A', targetId: 'B', measure: '다른 위험' },
      { id: '1', targetId: 'A', measure: '같은 글자' },
      { id: 'B', targetId: 'B', measure: '같은 키' },
    ] };
  const deck = await makeMeetingPptx(snap, { kind: 'final' });
  const decisions = (await slideXml(deck, 'F3')).flatMap(rows).slice(1);
  expect(decisions.map(r => [r[0], r[2]])).toEqual([['A', '2, MISSING'], ['1', '1, 2'], ['', '1, 2']]);
  const actions = (await slideXml(deck, 'F4')).flatMap(rows).slice(1);
  expect(actions.map(r => r.slice(0, 2))).toEqual([['A', '2'], ['1', '1'], ['', '2']]);
});

it.each([undefined, ...DESIGN_IDS])('distinguishes prior targets and current targets with the same number (%s)', async design => {
  const old = 'uuid-prior-only-9999';
  const cur = 'uuid-current';
  const targets = [old, cur];
  const snap = { ...confirmed(), hazards: [hazard(cur, '42')],
    prior: [{ id: old, displayId: '42', hazard: '전회 미완료 위험', status: '미완료' },
      { id: cur, displayId: '99', hazard: '지난 기록', status: '미완료' }],
    opinions: [{ id: 'O', from: '근로자', text: '점검', relatedIds: targets }],
    questions: [{ id: 'Q', question: '확인', targetIds: targets }],
    decisions: [{ id: old, targetIds: [old], decision: '재조치' }],
    actions: [{ id: old, targetId: old, measure: '확인' }],
    deferred: [{ id: old, reason: '보류' }] };
  const pre = await makeMeetingPptx(snap, { kind: 'pre', design });
  for (const code of ['P7', 'P9']) {
    expect((await slideXml(pre, code)).flatMap(runs)).toContain('전회 42, 42');
  }
  const final = await makeMeetingPptx(snap, { kind: 'final', design });
  for (const code of ['F3', 'F4', 'F5']) {
    const text = (await slideXml(final, code)).flatMap(runs);
    expect(text.filter(t => t === '전회 42')).toHaveLength(1);
    expect(text).not.toContain(old);
  }
});

it('preserves caller-written question text and source IDs', async () => {
  const snap = meetingPre();
  snap.hazards.forEach((h, i) => { h.displayId = String(i + 1); });
  const pre = await makeMeetingPptx(snap, { kind: 'pre' });
  expect((await slideXml(pre, 'P9')).flatMap(runs)).toContain('N-01 을 이번 회차에 반영할지');
  expect((await slideXml(pre, 'P10')).flatMap(runs)).toContain('A-N-01');
  const final = await makeMeetingPptx({ ...snap, status: confirmed().status, anchors: [{ id: 'N-01' }] }, { kind: 'final' });
  expect((await slideXml(final, 'F8')).flatMap(runs)).toContain('N-01');
});

it.each([undefined, 'editorial', 'consulting', 'field'] as const)('keeps P6 and total page counts from master (%s)', async design => {
  for (const n of [9, 40]) {
    const hazards = [hazard('h0', '1', '위험'), ...Array.from({ length: n }, (_, i) => ({
      ...hazard(`h-u${i}`, String(i + 2), '가'.repeat(135)), kind: 'unchanged',
    }))];
    const deck = await makeMeetingPptx({ ...meetingPreEmpty(), hazards }, { kind: 'pre', design });
    expect(deck.slides).toHaveLength(10);
    const pages = await slideXml(deck, 'P6');
    expect(pages).toHaveLength(1);
    expect(pages.flatMap(runs)).not.toContain('가'.repeat(135));
    expect(deck.overflowEstimates.filter(e => e.code === 'P6' && e.ref.startsWith('h-u'))).toEqual([]);
  }
});

const wrappingCases: [DesignId, number, number][] = [
  ['story', 4, 49], ['quiet', 4, 49], ['editorial', 5, 13], ['editorial', 6, 22],
  ['field', 3, 8], ['report', 3, 10], ['story', 3, 15], ['app', 3, 26],
];
it.each(wrappingCases)('preserves broadcast text, pagination and design fit (%s, %i rows, %i characters)', async (design, count, length) => {
  const hazards = Array.from({ length: count }, (_, i) => hazard(`h${i}`, undefined, '가'.repeat(length)));
  const snap = { ...confirmed(), hazards,
    actions: hazards.map(h => ({ id: h.id, measure: '점검', owner: '담당', due: '2026-12-20' })),
    deferred: hazards.map(h => ({ id: h.id, reason: '검토' })) };
  const numbered = { ...snap, hazards: hazards.map((h, i) => ({ ...h, displayId: String(i + (length === 49 ? 101 : 10)) })) };
  expect(designsFor(numbered, 'broadcast', [design])).toEqual(designsFor(snap, 'broadcast', [design]));
  const before = await makeBroadcastPptx(snap, { design });
  const after = await makeBroadcastPptx(numbered, { design });
  expect(after.slides).toEqual(before.slides);
  expect(after.warnings).toEqual(before.warnings);
  for (const code of ['B3', 'B6']) {
    const original = (await slideXml(before, code)).map(runs);
    expect(original.flat().join('')).toContain('가'.repeat(length));
    expect((await slideXml(after, code)).map(runs)).toEqual(original);
  }
});

it('checks rendered fallback numbers in B2, B3, B5 and B6 using original row keys', async () => {
  const displayId = 'X'.repeat(1200);
  const snap = { ...confirmed(), hazards: [hazard('H', displayId, ' ')],
    prior: [{ id: 'P', displayId, hazard: '', status: '미완료' }],
    actions: [{ id: 'A', targetId: 'H', measure: '확인' }], deferred: [{ id: 'H', reason: '검토' }] };
  const deck = await makeBroadcastPptx(snap);
  for (const [code, ref] of [['B2', 'H'], ['B3', 'A'], ['B5', 'P'], ['B6', 'H']]) {
    expect((await slideXml(deck, code)).flatMap(runs)).toContain(displayId);
    expect(deck.overflowEstimates).toContainEqual(expect.objectContaining({ code, ref, chars: 1200 }));
  }
});

it('shows broadcast numbers in site photo captions and empty risk cells', async () => {
  const snap = { ...confirmed(), hazards: [hazard('photo-key', '51', '현장 위험'), hazard('blank-key', '52')],
    photos: [{ itemId: 'photo-key', side: 'site' as const, data: PNG_1PX }],
    actions: [{ id: 'a', targetId: 'photo-key', measure: '점검' }],
    deferred: [{ id: 'blank-key', reason: '재검토' }] };
  const deck = await makeBroadcastPptx(snap);
  const [list, photo] = (await slideXml(deck, 'B2')).map(runs);
  expect(list).toContain('52');
  expect(photo).toEqual(expect.arrayContaining(['현장 위험', '51']));
  expect((await slideXml(deck, 'B3')).flatMap(runs)).toContain('현장 위험');
  expect((await slideXml(deck, 'B6')).flatMap(runs)).toContain('52');
});

it('keeps the P8 hazard column capacity when a number is present', async () => {
  const snap = { ...meetingPreEmpty(), prior: [{ id: 'P', hazard: '가'.repeat(45), status: '완료' }] };
  for (const id of ['P', 'unrelated']) {
    const deck = await makeMeetingPptx({ ...snap, hazards: [hazard(id, '41')] }, { kind: 'pre' });
    expect(deck.ok).toBe(true);
    expect(deck.overflowEstimates.filter(e => e.code === 'P8' && e.field === 'hazard')).toEqual([]);
  }
});
