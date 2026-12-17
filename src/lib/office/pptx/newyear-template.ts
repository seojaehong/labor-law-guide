import { DECK_FONT, makeCompanyDeck, type NewYearDeckModel, type NewYearOptions } from './newyear';
import { cloneAnnualDeck } from './newyear-clone';
import { applyTemplate, paletteFromTemplate } from './template';
import { walk } from './template/decor';
import { child, local, part, type Element } from './template/package';
import { inspect, type Source, type TitleBox } from './template/read';
import { shapeColor } from './template/palette';
import { inferFrames, treeOf, type FrameChoice } from './template/roles';

export async function previewTemplate(bytes: Uint8Array) {
  const source = await inspect(bytes);
  const { size, background } = source.info;
  if (Math.abs(size.cx / size.cy - 16 / 9) >= 0.001) throw new Error('와이드 화면 양식만 장을 고를 수 있습니다.');
  const { slides, cover, body, closing } = inferFrames(source);
  function thumbnail(node: Element, box: TitleBox, text = false) {
    const image = local(node) === 'pic' || !!child(child(node, 'spPr'), 'blipFill');
    return {
      x: box.x / size.cx * 320, y: box.y / size.cy * 180,
      w: Math.max(1, box.cx / size.cx * 320), h: Math.max(1, box.cy / size.cy * 180),
      image,
      fill: shapeColor(node, source.info) ?? shapeColor(node, source.info, true) ??
        (image ? 'ABC4C8' : text ? 'BBC3CE' : 'E3E8EF'),
    };
  }
  const layouts = new Map<string, ReturnType<typeof thumbnail>[]>();
  for (const { layout } of slides) {
    if (layouts.has(layout)) continue;
    const shapes: ReturnType<typeof thumbnail>[] = [];
    walk(treeOf(part(source.parts, layout, 'sldLayout')), (node, box) => shapes.push(thumbnail(node, box)));
    layouts.set(layout, shapes);
  }
  return {
    choice: { cover: cover.slide.number, body: body.slide.number, closing: closing.slide.number },
    slides: slides.map(slide => ({
      number: slide.number,
      background,
      shapes: [...layouts.get(slide.layout)!, ...slide.shapes.map(s => thumbnail(s.node, s, !!s.text))],
    })),
  };
}

export type TemplatePreview = Awaited<ReturnType<typeof previewTemplate>>;

export async function makeNewYearPptxWithTemplate(
  model: NewYearDeckModel,
  opts: Omit<NewYearOptions, 'palette' | 'safe' | 'artwork' | 'style'>,
  templateBytes: Uint8Array,
  choice?: FrameChoice,
): Promise<{ bytes: Uint8Array; warnings: string[]; level: 0 | 1 | 2 | 3 }> {
  let source: Source;
  try {
    source = await inspect(templateBytes);
  } catch (error) {
    const deck = await makeCompanyDeck(model, opts);
    return { bytes: deck.bytes, warnings: [error instanceof Error ? error.message : String(error), ...deck.warnings], level: 0 };
  }
  const { info } = source;
  if (Math.abs(info.size.cx / info.size.cy - 16 / 9) < 0.001) {
    try {
      return await cloneAnnualDeck(source, model, opts, choice);
    } catch (error) {
      if (choice) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      info.notes.push('회사 장표 복제에 실패해 기존 방식으로 적용했습니다. ' + reason);
    }
  }
  // Only LAYOUT_WIDE can receive the original, unscaled master.
  const fits = info.size.cx === 12192000 && info.size.cy === 6858000;
  const palette = paletteFromTemplate(info, fits);
  if (fits && !opts.fonts) palette.font = '맑은 고딕';
  const safe = fits ? { top: info.safeTop, bottom: info.safeBottom } : undefined;
  const artwork = fits ? { cover: info.coverDecor, closing: info.closingDecor } : undefined;
  try {
    const deck = await makeCompanyDeck(model, { ...opts, palette, safe, artwork });
    const result = await applyTemplate(deck.bytes, templateBytes, {
      linkColor: palette.accent, artwork: true, fontFace: opts.fonts ? DECK_FONT : palette.font,
    });
    return { ...result, warnings: [...result.warnings, ...info.notes, ...deck.warnings] };
  } catch (error) {
    const deck = await makeCompanyDeck(model, { ...opts, palette });
    const reason = error instanceof Error ? error.message : String(error);
    return { bytes: deck.bytes, level: 1, warnings: ['회사 양식의 장식을 넣지 못해 색과 글꼴만 맞췄습니다.', reason, ...info.notes, ...deck.warnings] };
  }
}
