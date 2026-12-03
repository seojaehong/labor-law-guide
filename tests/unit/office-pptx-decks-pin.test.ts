// 덱 디자인 프리셋 조각 2-나 — 회의(pre·final)·TBM·교안 덱은 프리셋을 고르지 않으면 지금 출력 그대로.
// 슬라이드 XML 과 노트 XML(근거 anchor·확인 문제 답이 노트에 있다)을 이름순으로 이어 붙인 해시로 고정한다.
// 해시는 조각 2-나 착수 전 HEAD(88d321de)에서 뽑았다.
// G4 9 — 기본 글꼴을 맑은 고딕(이전 회의 덱 기본값)으로 되돌려 다시 고정했다. 새 XML 의 typeface 를 Pretendard 로 바꾸면 그 전 해시와 같음을 확인했다(글꼴 말고는 바뀐 것 없음).
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { education, educationBare, meetingFinal, meetingFinalEmpty, meetingPre, meetingPreEmpty, tbm } from './office-pptx-decks.fixture';

export async function deckHash(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter((n) => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(n)).sort();
  const h = createHash('sha256');
  for (const n of names) h.update(await zip.file(n)!.async('string'));
  return h.digest('hex');
}

type Make = (o: Record<string, unknown>) => Promise<{ ok: boolean; bytes?: Uint8Array; slides: { code: string }[]; errors?: string[] }>;
const CASES: Record<string, { make: Make; A4: string; wide: string; slides: string }> = {
  pre: {
    make: (o) => makeMeetingPptx(meetingPre(), { ...o, kind: 'pre' }),
    // 사진 조각 — 견본의 P5 사진 3장이 placeImage 로 바뀌어 그림 블록(<p:pic>)만 달라졌다:
    //   대체 텍스트 preencoded.png → 「조치 전·후 사진 — 〈위험요인〉」, 도형 이름 img:before·img:after,
    //   크기 칸 전체(늘어남) → 1×1 원본 비율대로 칸 가운데 정사각. 블록 밖 장·노트 XML 은 base 와 같다(office-pptx-photos-deck 시험)
    //   옛 값 A4 6d3d1a9d…ae69 · wide 55bc9ca4…f1d9
    A4: 'bc14e6d0e164a78e03bff61cb21e437cd6f52cc207048648c610a89222947678',
    wide: '3415594e8427651883a9fbb2512ae9d270b454e0c58f5842c10d9ab0ef237c22',
    slides: 'P1,P2,P3,P4,P4,P5,P5,P5,P6,P6,P7,P7,P8,P9,P10,P10',
  },
  preEmpty: {
    make: (o) => makeMeetingPptx(meetingPreEmpty(), { ...o, kind: 'pre' }),
    A4: '396a4b780d5a7c8f51412b68ab818064e253ffd54b3c0c2d8fbcba38eeae5070',
    wide: 'dea087a17e2612e6abc5688fd40c8b4a4c0106fa7bb78156a80d101cd4c46089',
    slides: 'P1,P2,P3,P4,P5,P6,P7,P8,P9,P10',
  },
  final: {
    make: (o) => makeMeetingPptx(meetingFinal(), { ...o, kind: 'final' }),
    A4: 'a5983706af71b1cafae280a213181d6a7d2499971763a2d0b1a94a949f0ae11c',
    wide: '104080c6e25264dd88413e7502326156973d2db470b949d8332145b8ea40de95',
    slides: 'F1,F2,F3,F3,F4,F4,F5,F6,F7,F8,F8',
  },
  finalEmpty: {
    make: (o) => makeMeetingPptx(meetingFinalEmpty(), { ...o, kind: 'final' }),
    A4: '3c7b317bed3297abb9cea309796da58a70a9cd6dc382657aff21c8ef7aade503',
    wide: '15b6310d62274e167a50555eae2f5d8eb0e2e5b56b9c598ce3fc40daaf607d53',
    slides: 'F1,F2,F3,F4,F5,F7,F8',
  },
  tbm: {
    make: (o) => makeTbmPptx(tbm(), o),
    A4: '3f4a9cd1fc87824846c120003dc6d7e10ae2d0c677121c5ddd4c94628e44fa12',
    wide: '94e02c56a8e3a51899338fafd565ce49d94c1314d65e53bde440476e0f5b67a7',
    slides: 'T1,T2',
  },
  education: {
    make: (o) => makeEducationPptx(education(), o),
    A4: '62eca65cd2ba4a7138be1dc403040a309dea9c36107bf19c33d483fc451fee96',
    wide: '6517c224ee21027121f3e11e6308c8c179b980160bfd755982d56c3a623c2d7f',
    slides: 'E1,E2,E3,E4,E4,E5,E6',
  },
  educationBare: {
    make: (o) => makeEducationPptx(educationBare(), o),
    A4: 'f21bcc9d89810b291d6f869a0435643891037c4cbbfd4f177c5ede620d8fb67e',
    wide: '5c8cb71cc074893329c3fa243841bce9e0514b615ab7c586a635c787e208ca36',
    slides: 'E1,E2,E3,E5,E6',
  },
};

describe('프리셋 미지정 = 지금 출력 그대로(슬라이드 + 노트 XML 해시)', () => {
  for (const [k, c] of Object.entries(CASES)) {
    it(`${k} — A4·16:9·design: undefined`, async () => {
      const a = await c.make({});
      expect(a.ok, (a.errors ?? []).join()).toBe(true);
      expect(a.slides.map((s) => s.code).join(',')).toBe(c.slides);
      expect(await deckHash(a.bytes!)).toBe(c.A4);
      expect(await deckHash((await c.make({ design: undefined })).bytes!)).toBe(c.A4);
      expect(await deckHash((await c.make({ layout: '16:9' })).bytes!)).toBe(c.wide);
    });
  }
});
