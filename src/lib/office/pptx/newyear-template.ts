import { DECK_FONT, makeCompanyDeck, type NewYearDeckModel, type NewYearOptions } from './newyear';
import { cloneAnnualDeck } from './newyear-clone';
import { applyTemplate, paletteFromTemplate } from './template';
import { inspect, type Source } from './template/read';

export async function makeNewYearPptxWithTemplate(
  model: NewYearDeckModel,
  opts: Omit<NewYearOptions, 'palette' | 'safe' | 'artwork' | 'style'>,
  templateBytes: Uint8Array,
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
      return await cloneAnnualDeck(source, model, opts);
    } catch (error) {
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
