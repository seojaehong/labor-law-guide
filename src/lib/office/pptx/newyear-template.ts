import { DECK_FONT, makeCompanyDeck, type NewYearDeckModel, type NewYearOptions } from './newyear';
import { applyTemplate, paletteFromTemplate, readTemplate } from './template';

export async function makeNewYearPptxWithTemplate(
  model: NewYearDeckModel,
  opts: Omit<NewYearOptions, 'palette' | 'safe' | 'artwork' | 'style'>,
  templateBytes: Uint8Array,
): Promise<{ bytes: Uint8Array; warnings: string[]; level: 0 | 1 | 2 }> {
  const info = await readTemplate(templateBytes);
  if (!info.ok) {
    const deck = await makeCompanyDeck(model, opts);
    return { bytes: deck.bytes, warnings: [info.reason, ...deck.warnings], level: 0 };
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
