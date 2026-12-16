import type { TemplateInfo } from './read';

export interface DeckPalette {
  ink: string;
  sub: string;
  accent: string;
  line: string;
  soft: string;
  bg: string;
  font: string;
}

const rgb = (color: string) => [0, 2, 4].map(i => parseInt(color.slice(i, i + 2), 16));
export function luminance(color: string) {
  const [r, g, b] = rgb(color).map(c => c / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function mix(from: string, to: string, weight: number) {
  const target = rgb(to);
  return rgb(from).map((c, i) => Math.round(c + (target[i] - c) * weight).toString(16).padStart(2, '0')).join('').toUpperCase();
}

function contrast(a: string, b: string) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function paletteFromTemplate(read: TemplateInfo): DeckPalette {
  const { theme: { colors: c, fonts }, dark, notes, background: bg } = read;
  const pole = dark ? 'FFFFFF' : '000000';
  const tint = mix(bg, c.accent1, 0.07);
  const soft = contrast(pole, tint) >= 4.5 ? tint : mix(bg, dark ? '000000' : 'FFFFFF', 0.07);
  const fits = (color: string) => [bg, soft].every(surface => contrast(color, surface) >= 4.5);
  function text(role: string, color: string, fallback?: string) {
    if (fits(color)) return color;
    const message = role + ' 색을 배경에서 잘 보이도록 보정했습니다.';
    if (!notes.includes(message)) notes.push(message);
    if (fallback && fits(fallback)) return fallback;
    for (let i = 1; i < 100; i++) {
      const adjusted = mix(color, pole, i / 100);
      if (fits(adjusted)) return adjusted;
    }
    return pole;
  }
  const ink = text('본문', dark ? c.lt1 : c.dk1);
  const sub = text('보조', dark ? c.lt2 : c.dk2);
  const accent = text('강조', c.accent1, dark ? c.lt2 : c.dk2);
  return { ink, sub, accent, bg, soft, line: mix(bg, ink, 0.24), font: fonts.minorEa || fonts.minorLatin || '맑은 고딕' };
}
