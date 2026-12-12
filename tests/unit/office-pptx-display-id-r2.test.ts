import type { MeetingSnapshot } from '../../src/lib/office/pptx/meeting';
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

// Fixed-time ZIP hashes include the explicit unknown meeting date and attendance on F1 and F2.
it.each([
  [undefined, 'c38a79d1b4dd458085f1bb71c34ba211c681a5977fdff58575113e72156b3456'],
  ['quiet', '5193a3e0582c3657c77cad9a2b65af1adb42493c434e50971885c81346f53cb2'],
] as const)('null or omitted targets match fixed deck bytes (%s)', async (design, hash) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2025-02-03T04:05:06Z'));
    for (const target of [null, undefined]) {
      const snap = { ...confirmed(), actualMeetingDate: '미기재', decisions: [{ id: 'D', decision: '결정', targetIds: target }],
        actions: [{ id: 'A', measure: '점검', targetId: target }] } as unknown as MeetingSnapshot;
      expect(meetingSnapshotErrors(snap, 'final')).toEqual([]);
      const deck = await makeMeetingPptx(snap, { kind: 'final', design });
      expect(deck.ok).toBe(true);
      expect(createHash('sha256').update(deck.bytes!).digest('hex')).toBe(hash);
    }
  } finally {
    vi.useRealTimers();
  }
});

it('rejects a display number longer than 12 characters before drawing', () => {
  const snap = { ...meetingPreEmpty(), hazards: [{ ...hazard('H-1'), displayId: '1'.repeat(13) }],
    prior: [{ id: 'P-1', displayId: ' 123456789012 ', hazard: 'h', status: '완료' }] };
  const errors = meetingSnapshotErrors(snap, 'pre');
  expect(errors).toContain('hazards H-1 displayId 는 12자 이하');
  expect(errors.some(e => e.startsWith('prior P-1'))).toBe(false);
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

// 전파본 B2·B3·B5·B6 번호 대체는 비평 2바퀴 연속 회귀로 이 PR 에서 뗐다(261211, 다음 판)

it('keeps the P8 hazard column capacity when a number is present', async () => {
  const snap = { ...meetingPreEmpty(), prior: [{ id: 'P', hazard: '가'.repeat(45), status: '완료' }] };
  for (const id of ['P', 'unrelated']) {
    const deck = await makeMeetingPptx({ ...snap, hazards: [hazard(id, '41')] }, { kind: 'pre' });
    expect(deck.ok).toBe(true);
    expect(deck.overflowEstimates.filter(e => e.code === 'P8' && e.field === 'hazard')).toEqual([]);
  }
});
