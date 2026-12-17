import { DECK_FONT, makeCompanyDeck, type NewYearDeckModel } from './newyear';
import { cloneAnnualDeck, type TemplateDeckOptions } from './newyear-clone';
import { applyTemplate, paletteFromTemplate } from './template';
import { walk } from './template/decor';
import { child, local, type Element } from './template/package';
import { inspect, slideDesign, type Source, type TitleBox } from './template/read';
import { shapeColor } from './template/palette';
import { BodyFrameError, inferFrames, retainedDecor, treeOf, visibleSlides, type FrameChoice, type PhraseChoices } from './template/roles';

export { inspect };

const portrait = '세로 양식은 아직 지원하지 않아요.';

function threeSlideChoice({ chains }: Source) {
  if (chains.length === 3) return { cover: chains[0].number, body: chains[1].number, closing: chains[2].number };
}

export async function previewTemplate(input: Uint8Array | Source) {
  const source = input instanceof Uint8Array ? await inspect(input) : input;
  const { size } = source.info;
  if (size.cx < size.cy) throw new Error(portrait);
  const height = 180, width = height * size.cx / size.cy;
  const slides = visibleSlides(source);
  if (slides.length < 3) throw new Error('표지와 본문틀, 끝장으로 쓸 세 장이 필요합니다.');
  let recommendation: ReturnType<typeof inferFrames> | undefined;
  try {
    recommendation = inferFrames(source);
  } catch (error) {
    console.warn('Automatic slide recommendation unavailable', error);
  }
  const choice = recommendation && {
    cover: recommendation.cover.slide.number,
    body: recommendation.body.slide.number,
    closing: recommendation.closing.slide.number,
  };
  function thumbnail(info: Source['info'], node: Element, box: TitleBox, text = false) {
    const image = local(node) === 'pic' || !!child(child(node, 'spPr'), 'blipFill');
    return {
      x: box.x / size.cx * width, y: box.y / size.cy * height,
      w: Math.max(1, box.cx / size.cx * width), h: Math.max(1, box.cy / size.cy * height),
      image,
      fill: shapeColor(node, info) ?? shapeColor(node, info, true) ??
        (image ? 'ABC4C8' : text ? 'BBC3CE' : 'E3E8EF'),
    };
  }
  const layouts = new Map<string, ReturnType<typeof thumbnail>[]>();
  return {
    source, choice, width, height,
    phrases: (selection: FrameChoice | undefined = choice ?? threeSlideChoice(source)) => {
      if (!selection) return recommendation?.phrases ?? [];
      if (new Set(Object.values(selection)).size !== 3) return [];
      try {
        return inferFrames(source, selection).phrases;
      } catch (error) {
        console.warn('Template selection unavailable', error);
        return [];
      }
    },
    slides: slides.map(slide => {
      const { info, layout } = slideDesign(source, slide);
      if (!layouts.has(slide.layout)) {
        const shapes: ReturnType<typeof thumbnail>[] = [];
        walk(treeOf(layout), (node, box) => shapes.push(thumbnail(info, node, box)));
        layouts.set(slide.layout, shapes);
      }
      return {
        number: slide.number, background: info.background,
        shapes: [...layouts.get(slide.layout)!, ...slide.shapes.map(s => thumbnail(info, s.node, s, !!s.text))],
      };
    }),
  };
}

export type TemplatePreview = Awaited<ReturnType<typeof previewTemplate>>;

export async function makeNewYearPptxWithTemplate(
  model: NewYearDeckModel,
  opts: TemplateDeckOptions & { decorOnly?: boolean; allowFallback?: boolean },
  input: Uint8Array | Source,
  choice?: FrameChoice,
  phrases?: PhraseChoices,
): Promise<{ bytes: Uint8Array; warnings: string[]; level: 0 | 1 | 2 | 3; fallbackReason?: string }> {
  let source: Source;
  try {
    source = input instanceof Uint8Array ? await inspect(input) : input;
  } catch (error) {
    const deck = await makeCompanyDeck(model, opts);
    return { bytes: deck.bytes, warnings: [error instanceof Error ? error.message : String(error), ...deck.warnings], level: 0 };
  }
  const info = { ...source.info, notes: [...source.info.notes] };
  let fallbackReason: string | undefined;
  if (info.size.cx < info.size.cy) {
    fallbackReason = portrait;
    info.notes.push(portrait);
  } else if (!opts.decorOnly) {
    try {
      // The sole three-slide arrangement may clone even without recurring titles.
      return await cloneAnnualDeck(source, model, opts, choice ?? threeSlideChoice(source), phrases);
    } catch (error) {
      if (choice && (!opts.allowFallback || error instanceof BodyFrameError)) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      fallbackReason = reason;
      info.notes.push('회사 장표 복제에 실패해 기존 방식으로 적용했습니다. ' + reason);
    }
  }
  // Only LAYOUT_WIDE can receive the original, unscaled master.
  const fits = info.size.cx === 12192000 && info.size.cy === 6858000;
  const fonts = opts.fonts ?? await opts.loadFonts?.();
  const palette = paletteFromTemplate(info, fits);
  if ((fits || opts.loadFonts) && !fonts) palette.font = '맑은 고딕';
  const safe = fits ? { top: info.safeTop, bottom: info.safeBottom } : undefined;
  const artwork = fits ? { cover: info.coverDecor, closing: info.closingDecor } : undefined;
  try {
    const deck = await makeCompanyDeck(model, { ...opts, fonts, palette, safe, artwork });
    const result = await applyTemplate(deck.bytes, { ...source, decor: retainedDecor(source, phrases) }, {
      linkColor: palette.accent, artwork: true, fontFace: fonts ? DECK_FONT : palette.font,
    });
    return { ...result, fallbackReason, warnings: [...result.warnings, ...info.notes, ...deck.warnings] };
  } catch (error) {
    const deck = await makeCompanyDeck(model, { ...opts, fonts, palette });
    const reason = error instanceof Error ? error.message : String(error);
    return { bytes: deck.bytes, level: 1, fallbackReason, warnings: ['회사 양식의 장식을 넣지 못해 색과 글꼴만 맞췄습니다.', reason, ...info.notes, ...deck.warnings] };
  }
}
