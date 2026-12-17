import type { TemplateInfo } from './read';
import { child, type Element } from './package';
import type { Shape } from './roles';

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

export function contrast(a: string, b: string) {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function shapeColor(node: Element, info: TemplateInfo, stroke = false) {
  const props = child(node, 'spPr');
  const brush = stroke ? child(props, 'ln') : props;
  // Gradient ribbons carry the brand at the first stop and fade into the paper.
  const paint = child(brush, 'solidFill') ?? child(child(child(brush, 'gradFill'), 'gsLst'), 'gs');
  if (child(paint?.children[0], 'alpha')?.attrs.val === '0') return;
  const direct = child(paint, 'srgbClr')?.attrs.val;
  if (direct && /^[a-f\d]{6}$/i.test(direct)) return direct.toUpperCase();
  const key = child(paint, 'schemeClr')?.attrs.val;
  const { colors } = info.theme;
  if (key && Object.hasOwn(colors, key)) return colors[key as keyof typeof colors];
}

export function framePalette(info: TemplateInfo, repeated: Shape[]) {
  function dominant(stroke: boolean) {
    const counts = new Map<string, number>();
    for (const { node, image } of repeated) {
      const color = !image && shapeColor(node, info, stroke);
      if (!color || Math.max(...rgb(color)) - Math.min(...rgb(color)) < 24) continue;
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  }
  const base = dominant(false) ?? dominant(true) ?? info.theme.colors.accent1;
  const soft = mix(base, info.dark ? '000000' : 'FFFFFF', 0.86);
  const line = mix(base, info.dark ? '000000' : 'FFFFFF', 0.53);
  const pole = info.dark ? 'FFFFFF' : '000000';
  const readable = (color: string) =>
    [info.background, soft].every(bg => contrast(color, bg) >= 4.5) ? color : pole;
  const shade = mix(base, '000000', 0.46);
  const dark = contrast(shade, 'FFFFFF') >= 4.5 ? shade : mix(shade, '000000', 0.2);
  const accent = readable(info.dark ? mix(base, 'FFFFFF', 0.58) : dark);
  return { base, dark, accent, soft, line, ink: readable(info.dark ? 'FFFFFF' : '202226') };
}

export function paletteFromTemplate(read: TemplateInfo, preferHeader = false): DeckPalette {
  const { theme: { colors: c, fonts }, dark, notes, background: bg } = read;
  const pole = dark ? 'FFFFFF' : '000000';
  // Stock Office themes often coexist with a custom, directly painted masthead.
  const stock = (c.accent1 === '4F81BD' && c.dk2 === '1F497D') || (c.accent1 === '4472C4' && c.dk2 === '44546A');
  const header = preferHeader && stock && read.decor.find(d =>
    d.stroke && d.cx >= read.size.cx / 2 && d.y < read.size.cy / 4 && d.cy === 0 &&
    Math.max(...rgb(d.stroke)) - Math.min(...rgb(d.stroke)) >= 24)?.stroke;
  const tint = mix(bg, header || c.accent1, 0.07);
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
  const sub = text('보조', header ? mix(bg, ink, 0.65) : dark ? c.lt2 : c.dk2);
  const accent = header ? text('강조', header) : text('강조', c.accent1, dark ? c.lt2 : c.dk2);
  return { ink, sub, accent, bg, soft, line: mix(bg, ink, 0.24), font: fonts.minorEa || fonts.minorLatin || '맑은 고딕' };
}
