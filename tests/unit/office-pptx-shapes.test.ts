// 덱 도형 허용 목록 — 부품이 쓸 수 있는 도형 이름은 목록에 있는 것만(오타가 조용히 다른 도형이 되지 않게).
// 시안이 쓴 셰브런·홈플레이트(첫 단계)·호(도넛 조각)·평행사변형(경고띠)·금지 기호·마름모·오른쪽 화살표·말풍선을 더했다.
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { DECK_SHAPES } from '../../src/lib/office/pptx/design/slide-types';

describe('덱 도형 허용 목록', () => {
  it('목록 = 기존 5종 + 시안이 쓴 8종', () => {
    expect([...DECK_SHAPES]).toEqual(['rect', 'roundRect', 'ellipse', 'line', 'triangle', 'chevron', 'homePlate', 'blockArc', 'parallelogram', 'noSmoking', 'diamond', 'rightArrow', 'wedgeRoundRectCallout']);
  });

  it('이름마다 pptxgenjs ShapeType 이 있고 같은 이름의 기본 도형(prstGeom)으로 나간다', async () => {
    const pptx = new PptxGenJS();
    const slide = pptx.addSlide();
    const T = pptx.ShapeType as unknown as Record<string, string>;
    for (const n of DECK_SHAPES) {
      expect(Object.hasOwn(T, n), n).toBe(true);
      expect(T[n], n).toBe(n);
      slide.addShape(T[n] as PptxGenJS.ShapeType, { x: 1, y: 1, w: 1, h: 1, fill: { color: '1A1A1A' } });
    }
    const zip = await JSZip.loadAsync((await pptx.write({ outputType: 'uint8array' })) as Uint8Array);
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    const prst = [...xml.matchAll(/<a:prstGeom prst="([^"]+)"/g)].map((m) => m[1]);
    expect(prst).toEqual([...DECK_SHAPES]);
  });

  it('호(blockArc)는 시작·끝 각도와 두께를 조정값으로 싣는다 — 도넛 조각', async () => {
    const pptx = new PptxGenJS();
    pptx.addSlide().addShape('blockArc' as PptxGenJS.ShapeType, { x: 1, y: 1, w: 2, h: 2, fill: { color: 'C0392B' }, angleRange: [270, 90], arcThicknessRatio: 0.3 });
    const zip = await JSZip.loadAsync((await pptx.write({ outputType: 'uint8array' })) as Uint8Array);
    const xml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(xml).toContain('<a:gd name="adj1" fmla="val 16200000" />');
    expect(xml).toContain('<a:gd name="adj2" fmla="val 5400000" />');
    expect(xml).toContain('<a:gd name="adj3" fmla="val 15000" />');
  });
});
