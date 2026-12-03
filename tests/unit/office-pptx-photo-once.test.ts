// 사진은 한 번만 읽는다(G4 8) — 입력 검사에서 정리한 그림을 그리기가 그대로 쓴다. 그리기(placeImage)가 readPhoto 를 다시 부르면 실패.
// photo 모듈의 readPhoto 를 세는 함수로 바꿔 끼운다 — photo 모듈 안(입력 검사)의 호출은 세지 않고, 다른 모듈(그리기)의 호출만 센다.
import { describe, expect, it, vi } from 'vitest';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { education, meetingFinal, meetingPre, PNG_1PX, tbm } from './office-pptx-decks.fixture';
import { deckPics } from './office-pptx-photo.fixture';

const calls = vi.hoisted(() => ({ n: 0 }));
vi.mock('../../src/lib/office/pptx/photo', async (orig) => {
  const m = await orig<typeof import('../../src/lib/office/pptx/photo')>();
  return {
    ...m,
    readPhoto: (...a: Parameters<typeof m.readPhoto>) => {
      calls.n++;
      return m.readPhoto(...a);
    },
  };
});

describe('사진은 한 번만 읽는다 — 그리기가 다시 읽지 않는다', () => {
  for (const design of [undefined, 'quiet'] as const)
    it(`${design ?? '기본'} — 회의 사전·확정·전파본·TBM·교안`, async () => {
      const site = (itemId: string) => ({ itemId, side: 'site' as const, data: PNG_1PX });
      const decks = [
        () => makeMeetingPptx({ ...meetingPre(), photos: [...meetingPre().photos, site('N-01')] }, { kind: 'pre', design }),
        () => makeMeetingPptx({ ...meetingFinal(), photos: [site('N-01'), { itemId: 'R-01', side: 'before', data: PNG_1PX }] }, { kind: 'final', design }),
        () => makeBroadcastPptx({ ...meetingFinal(), photos: [site('N-01'), { itemId: 'R-01', side: 'after', data: PNG_1PX }] }, { design }),
        () => makeTbmPptx({ ...tbm(), photos: [site('H-bad')] }, { design }),
        () => makeEducationPptx({ ...education(), photos: [site('H-2')] }, { design }),
      ];
      for (const make of decks) {
        calls.n = 0;
        const r = await make();
        expect(r.ok, (r.errors ?? []).join()).toBe(true);
        // 그림이 실제로 실린 덱에서 센다(확정본·전파본도 G4 20 부터 사진을 싣는다)
        expect((await deckPics(r.bytes!)).filter((p) => p.name.startsWith('img:')).length).toBeGreaterThan(0);
        expect(calls.n).toBe(0);
      }
    });
});
