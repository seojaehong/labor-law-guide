import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { makeBroadcastPptx } from '@/lib/office/pptx/broadcast';
import { DESIGN_IDS, type DesignId } from '@/lib/office/pptx/design';
import { makeMeetingPptx, meetingSnapshotErrors, type MeetingSnapshot } from '@/lib/office/pptx/meeting';
import { meetingFinal, meetingPre } from './office-pptx-decks.fixture';

type Deck = 'pre' | 'final' | 'broadcast';
const presets = [undefined, ...DESIGN_IDS];

async function render(s: MeetingSnapshot, kind: Deck, design?: DesignId) {
  const r = kind === 'broadcast' ? await makeBroadcastPptx(s, { design }) : await makeMeetingPptx(s, { kind, design });
  expect(r.ok, r.errors?.join('\n')).toBe(true);
  const zip = await JSZip.loadAsync(r.bytes!);
  return Promise.all(r.slides.map(async ({ code, no }) => {
    const xml = await zip.file(`ppt/slides/slide${no}.xml`)!.async('string');
    const runs = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]);
    return { code, runs };
  }));
}

async function section(s: MeetingSnapshot, deck: Deck, design: DesignId | undefined, code: string) {
  return (await render(s, deck, design)).filter(page => page.code === code).flatMap(page => page.runs).join('\n');
}

describe.each(presets)('meeting facts, design %s', design => {
  it('F2 prints the actual role and count once in its row, including zero', async () => {
    const s = meetingFinal();
    s.attendees = { actual: [{ role: '운전원', participantCount: 4 }, { role: '정비원', participantCount: 0 }] };
    const f2 = await section(s, 'final', design, 'F2');
    // The title can also contain the total, so inspect the two consecutive attendee rows.
    expect(f2).toMatch(/운전원\s+(?:실제 참석\s+)?4명\s+(?:역할\s+)?정비원\s+(?:실제 참석\s+)?0명/);
    expect(f2.match(/운전원/g)).toHaveLength(1);
    expect(f2).not.toContain('실제 참석 2명');
  });

  it.each([
    [true, '운전원', '예'], [false, '근로자대표', '아니오'],
    [null, '근로자대표', '미확인'], [undefined, '', '미확인'],
  ] as const)('F2 reports participation %s with role "%s"', async (value, role, expected) => {
    const s = meetingFinal();
    s.attendees = { actual: role ? [{ role }] : [], workerRepresentativeParticipated: value };
    const f2 = await section(s, 'final', design, 'F2');
    expect(new Set(f2.match(/근로자대표 참여: (예|아니오|미확인)/g))).toEqual(new Set([`근로자대표 참여: ${expected}`]));
  });

  it('B4 shows a cycle decision and reason once without opinions and B3 retains the separate action', async () => {
    const s = meetingFinal();
    s.opinions = [];
    s.decisions = [{ id: 'D1', decision: '회의에서 정한 문장', reason: '저장한 근거' },
      { id: 'D2', decision: '행 결정', targetIds: ['N-01'] }];
    s.actions = [{ id: 'A1', targetId: 'N-01', measure: '고정식 덮개 설치', owner: '설비 담당', due: '2026-12-21' }];
    const pages = await render(s, 'broadcast', design);
    const b4 = pages.filter(p => p.code === 'B4').flatMap(p => p.runs).join('\n');
    for (const value of ['회의에서 정한 문장', '저장한 근거', '행 결정', 'N-01']) expect(b4.split(value)).toHaveLength(2);
    const b3 = pages.filter(p => p.code === 'B3').flatMap(p => p.runs).join('\n');
    for (const value of ['고정식 덮개 설치', '설비 담당', '2026-12-21']) expect(b3).toContain(value);
  });

  it('P9 keeps unclassified measure, owner and due on the unchanged hazard row', async () => {
    const s = meetingPre();
    s.questions = [];
    s.hazards = [{ ...s.hazards[0], measures: { unclassified: '검토할 덮개' }, owner: '정비 담당', due: '2026-12-11' }];
    const p9 = await section(s, 'pre', design, 'P9');
    expect(p9).toMatch(/상황1[\s\S]*검토할 덮개[\s\S]*정비 담당[\s\S]*2026-12-11/);
    expect(p9).not.toMatch(/(?:기술|교육|관리)\s*[:：]\s*검토할 덮개/);
  });

  it.each([['final', 'F1'], ['broadcast', 'B1']] as const)('%s shows the actual date or 미기재 and preserves basis date', async (deck, code) => {
    const s = { ...meetingFinal(), meetingDate: '2026-11-18', actualMeetingDate: '2026-11-19' };
    const dated = await section(s, deck, design, code);
    expect(dated).toContain('2026-11-19');
    for (const actualMeetingDate of [undefined, '  ']) {
      const undated = await section({ ...s, actualMeetingDate }, deck, design, code);
      expect(undated).toContain('미기재');
      expect(undated).toContain('2026-11-20');
      expect(undated).not.toContain('회의 2026-11-20');
    }
  });
});

it('rejects invalid counts and participation before rendering', () => {
  const s = meetingFinal();
  for (const participantCount of [-1, 1.5, '4', null]) {
    expect(meetingSnapshotErrors({ ...s, attendees: { actual: [{ role: '운전원', participantCount }] } }, 'final').join()).toContain('participantCount');
  }
  expect(meetingSnapshotErrors({ ...s, attendees: { workerRepresentativeParticipated: 'false' } }, 'final').join()).toContain('workerRepresentativeParticipated');
});

it('preserves every slide text run in legacy pre, final and broadcast decks across all designs', async () => {
  const hashes: string[] = [];
  for (const design of presets) {
    for (const kind of ['pre', 'final', 'broadcast'] as const) {
      const s = kind === 'pre' ? meetingPre() : meetingFinal();
      if (kind === 'broadcast') s.decisions = [];
      const slides = (await render(s, kind, design)).map(p => [p.code, p.runs]);
      hashes.push(createHash('sha256').update(JSON.stringify(slides)).digest('hex'));
    }
  }
  expect(hashes).toMatchInlineSnapshot(`
    [
      "9b6c28c36a56eb8795b636b3551974e005f178bf3605b13dcbab31c7e2b08a0d",
      "75a18910843b27a3b604d8a71412dc8d0817d54fe293c0c927e0d9b50e5cb600",
      "a2758bfefd1a0107d02c5760751e49b1f81d0d86a84837968a08c46ef4fafbe0",
      "c45951106c261807225c519563a3aeb3e238a32ca7f63baa73f766650009eacb",
      "4cc45bfdc1078909fcf7200b1fe35bfd7720165e724c140e4a54e63fae59f76f",
      "a2051d0ad9c2ee85a692c3ea977c805f569873bc8494d7f7345ad42e8b630ed2",
      "12f9b2c08d1cdc4fe3af72eb82bba08e2b1faa3c8e52d4acb219a91b9d54dffc",
      "00c331f3b4cc9d57e606040805de48481b7192b47253cea654d17c60abd8b92f",
      "0787c58a8bcbf6d9dfcf1bc6ab91d87a7668bd1f2895001e619bba71fc1af909",
      "d45dd96182a35a93cb6964a07947321806844a56cb4c837753fd513ef8a54ecb",
      "982d274464996fd875de091437cf57e1931af17789ee11bcb0dbb15589e7d500",
      "8f97e6dd02b82a989918c9886b271c1a541326d676248079638a45f9d2de5464",
      "f8d7c725071e1406dedabb6357b2d4b245cbc346d02bd088b30d99a0c5bcabc7",
      "e1e3340f27617f7e55e0da7ed59da5e499591997dc5a0a717194544a9b39516b",
      "59212853ecbd9412338b25d18f78e2a3aa28476119143da6e930318cb2fb295b",
      "6ed9fb7496ce2547ef9bba98ca20c3b700890d0e2dc83e7370b43e909c82158b",
      "b5ac3aefce5148cf687886eefdd676fad03419138fc094848cff7804586c92f7",
      "8852bcc3aad8b4f591319dc8235f44ffbc40a6293ee087163bc0602b133179a3",
      "40d790b6dd7d407013333df9bd582286b88ed7d7b99b94e11520301564c86aa1",
      "894f1b960a023eab2dbcbc35295a3436525b46e760b157f41cf8392096da97e2",
      "ce2c8151eb1ad5f3162f033941ea78c621ab5d531739194a63d97b02d39c6084",
      "7a399e8c31a51f521a7a0816e95b9aa9262739b41b9c3703f17f852980059836",
      "34ddd872e3bb26f746d964763b9f3bedbb19e06d4606eee79c273f4c5c190ca0",
      "736301497030d766ee5dcc8af31559e63bfe4ec6767c45f5c7fa48d623db79c9",
    ]
  `);
});
