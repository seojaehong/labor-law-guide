// 덱 디자인 프리셋 조각 2-나 — 회의(pre·final)·TBM·교안 덱은 프리셋을 고르지 않으면 지금 출력 그대로.
// 슬라이드 XML 과 노트 XML(근거 anchor·확인 문제 답이 노트에 있다)을 이름순으로 이어 붙인 해시로 고정한다.
// 해시는 조각 2-나 착수 전 HEAD(88d321de)에서 뽑았다.
// #428 5번 — 슬라이드 안 도형 id(p:cNvPr) 중복을 없애(writeDeck) 다시 고정했다. 새 XML 에서 cNvPr id 만 지우면 그 전 출력과 같음을 확인했다(id 말고는 바뀐 것 없음). 같은 이유로 design·display-id·photos 해시도 바꿨다.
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
    A4: '18f344d89b16ee2ae39d7e3699d35fc39f44bee45a039784b0930b26ac3a5974',
    wide: '45afde4cfe219e06ae9591b479a2dc277c865081fc673b55d9c41adb68f4addc',
    slides: 'P1,P2,P3,P4,P4,P5,P5,P5,P6,P6,P7,P7,P8,P9,P10,P10',
  },
  preEmpty: {
    make: (o) => makeMeetingPptx(meetingPreEmpty(), { ...o, kind: 'pre' }),
    A4: '84dbe2f5ce7cc95db46caed9b4e133d36e3d4f8c2cec2fdb2cf0e704cbd9f7f6',
    wide: '8396379e27e2244806200692f093ff1dc051d8cc716eaad5d55d6b97cc340a5a',
    slides: 'P1,P2,P3,P4,P5,P6,P7,P8,P9,P10',
  },
  final: {
    make: (o) => makeMeetingPptx(meetingFinal(), { ...o, kind: 'final' }),
    A4: '4d11ad77a8e6ecee1b6ae15046a18cf265ca82508e7ee1a5914ad0cc0b4b84b4',
    wide: 'e903a6be5c51fcbbfa4720442ad9dd1dfe6cc92d55e374390485d10eddb206c7',
    slides: 'F1,F2,F3,F3,F4,F4,F5,F6,F7,F8,F8',
  },
  finalEmpty: {
    make: (o) => makeMeetingPptx(meetingFinalEmpty(), { ...o, kind: 'final' }),
    A4: '3df45c04d168f5a4e36af4465f0b88d6da8abefcb32639ba06eb8385547570b0',
    wide: '412e1476673c0c32e26c3c5e88ce81b532cb9d205c328090f4067ced25114783',
    slides: 'F1,F2,F3,F4,F5,F7,F8',
  },
  tbm: {
    make: (o) => makeTbmPptx(tbm(), o),
    A4: '935955a48ab8188dc22766307a7e2cca81d43a5ee2dbfe707688034b15fd3b4a',
    wide: 'd28488ac731aa4c7d14b17fdfb52c8fcefec9a4ef3c9d53d7cdb75bcc49a799d',
    slides: 'T1,T2',
  },
  education: {
    make: (o) => makeEducationPptx(education(), o),
    A4: '2ff37e486e241a0055ad84da7b9dca584156431b32b241959c541eae93c379e9',
    wide: '9de5f8ff9b26734827d1a5d8fd6353e2930e0c34c9c54ef920468e0b2b5d82f2',
    slides: 'E1,E2,E3,E4,E4,E5,E6',
  },
  educationBare: {
    make: (o) => makeEducationPptx(educationBare(), o),
    A4: '62ef7969022a41bd026c901acbe72ac544e9bf57b056b67487b823109575c6ee',
    wide: '6e0c6680c2c3eac63c1356705d25c875ce9d8aeede53bee6bf61f0171d88667b',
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
