// TypeScript port of hrms-esign-envelope/frontend/src/data/koreaSeal.js.
import { SEAL_ERRORS } from '../../app/tools/mandate-forms/copy';

export type SealInput =
  | { kind: 'person'; shape: 'circle' | 'square'; name: string }
  | { kind: 'company'; shape: 'circle'; company: string; title?: string };

type ParsedSeal = { problem: string } | { name: string; shape: 'circle' | 'square' }
  | { company: string; title: string; shape: 'circle' };

type Pixels = Uint8ClampedArray | Uint8Array;

// Same white-paper contrast threshold as koreaEsignEnvelopeSign.js.
export function isInkPixel(rgba: Pixels, i: number) {
  const contrast = 255 - Math.min(rgba[i], rgba[i + 1], rgba[i + 2]);
  return contrast * rgba[i + 3] >= 16 * 255;
}

// Printed at about half an inch. Two uncompressed 240px stamps still keep a PDF under 1 MB.
export const STAMP_EDGE = 240;

export function checkPngHeader(header: Uint8Array, size: number): void {
  if (size > 5 * 1024 * 1024) throw new Error('seal_size');
  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  if (header.length < 24 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) throw new Error('seal_png');
  const width = view.getUint32(16), height = view.getUint32(20);
  if (!width || !height) throw new Error('seal_png');
  if (width > 6000 || height > 6000 || width * height > 24_000_000) throw new Error('seal_size');
}

// Scanned paper is rarely pure white: take the median of the bright pixels, per channel.
function paperColor(rgba: Pixels): number[] | undefined {
  const counts = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let bright = 0, opaque = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] !== 255) continue;
    opaque++;
    if (Math.min(rgba[i], rgba[i + 1], rgba[i + 2]) < 180) continue;
    bright++;
    counts.forEach((count, c) => { count[rgba[i + c]]++; });
  }
  if (bright * 20 < opaque || !bright) return undefined;
  return counts.map(count => {
    let seen = 0, level = 0;
    while ((seen += count[level]) * 2 < bright) level++;
    return level;
  });
}

// Recover opacity from the darkest channel and undo compositing over the paper.
export function removePaper(rgba: Pixels): Uint8Array {
  const result = Uint8Array.from(rgba);
  let clear = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 16) clear++;
  // Artwork that is already cut out keeps its ink; a cut-out that still has paper inside does not.
  const paper = paperColor(rgba) ?? (clear * 80 >= rgba.length ? undefined : [255, 255, 255]);
  for (let i = 0; i < rgba.length; i += 4) {
    if (paper && rgba[i + 3] === 255) {
      const color = paper.map((level, c) => Math.min(255, rgba[i + c] * 255 / level));
      const alpha = 255 - Math.min(...color);
      result[i + 3] = alpha < 16 ? 0 : Math.round(alpha);
      if (alpha >= 16) color.forEach((value, c) => { result[i + c] = Math.round(255 - (255 - value) * 255 / alpha); });
    }
    // Invisible colour noise would still take space in the PDF.
    if (!result[i + 3]) result.fill(0, i, i + 3);
  }
  return result;
}

export function hasVisibleInk(rgba: Pixels, width: number, height: number): boolean {
  const area = width * height;
  if (!area || rgba.length !== area * 4) return false;
  const minimum = Math.max(4, Math.ceil(area / 1000));
  let visible = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (isInkPixel(rgba, i) && ++visible >= minimum) return true;
  }
  return false;
}

function clean(value: unknown) {
  // Keep control characters visible to validation, even at the ends.
  if (typeof value !== "string") return ""
  return value.normalize("NFC").replace(/\p{Zs}+/gu, " ").replace(/^ | $/g, "")
}

function unsupported(ch: string) {
  const label = /\p{C}/u.test(ch) ? "U+" + ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0") : ch
  return SEAL_ERRORS.unsupported.replace('{char}', () => label)
}

function parseSeal(input: SealInput): ParsedSeal {
  if (!input) return { problem: SEAL_ERRORS.shape }
  const { kind, shape } = input
  if (shape !== "circle" && shape !== "square") return { problem: SEAL_ERRORS.shape }
  if (kind === "person") {
    const name = clean(input.name).replaceAll(" ", "")
    const invalid = name.match(/[^가-힣A-Za-z]/u)
    if (invalid) return { problem: unsupported(invalid[0]) }
    if (name.length < 2) return { problem: SEAL_ERRORS.short }
    if (name.length > 4) return { problem: SEAL_ERRORS.long }
    return { name, shape }
  }
  if (kind !== "company") return { problem: SEAL_ERRORS.kind }
  if (shape !== "circle") return { problem: SEAL_ERRORS.round }
  const expand = (value?: string) => clean(value).replaceAll("㈜", "(주)")
  const company = expand(input.company)
  const title = expand(input.title) || "대표이사"
  const invalid = (company + title).match(/[^가-힣A-Za-z0-9 ()&.,-]/u)
  if (invalid) return { problem: unsupported(invalid[0]) }
  if (company.length < 2 || company.length > 20) return { problem: SEAL_ERRORS.company }
  if (title.length > 5) return { problem: SEAL_ERRORS.title }
  return { company, title, shape }
}

export function sealProblem(input: SealInput) {
  const parsed = parseSeal(input)
  return 'problem' in parsed ? parsed.problem : ''
}

export function sealLayout(input: SealInput) {
  const parsed = parseSeal(input)
  if ('problem' in parsed) throw new Error(parsed.problem)
  const { shape } = parsed
  const width = 480
  const center = width / 2
  const line = 6
  const radius = center - width * 0.085 - line / 2
  const inner = 2 * radius - line
  const rings = [{
    shape, x: center, y: center, width: 2 * radius, height: 2 * radius,
    radius: shape === "circle" ? radius : width * 0.035, line,
  }]
  const glyphs: { text: string; x: number; y: number; size: number; rotation: number }[] = []
  function column(word: string, pitch: number, size: number) {
    for (let i = 0; i < word.length; i++) {
      if (word[i] === " ") continue
      const y = center + (i - (word.length - 1) / 2) * pitch
      glyphs.push({ text: word[i], x: center, y, size, rotation: 0 })
    }
  }

  if ('name' in parsed) {
    const { name } = parsed
    const pitch = inner * 0.8 / name.length
    column(name, pitch, pitch * [0.9, 0.94, 0.96][name.length - 2])
  } else {
    const { company, title } = parsed
    const n = company.length
    const spread = Math.min(265, Math.max(90, 36 * n)) * Math.PI / 180
    const step = spread / (n - 1)
    // Cap long names by the chord between adjacent slots.
    const size = inner * Math.min(n <= 6 ? 0.17 : n <= 9 ? 0.15 : 0.128, 0.74 * Math.sin(step / 2))
    const orbit = inner / 2 - size * 0.62
    for (let i = 0; i < n; i++) {
      if (company[i] === " ") continue
      const rotation = (i - (n - 1) / 2) * step
      const x = center + orbit * Math.sin(rotation)
      const y = center - orbit * Math.cos(rotation)
      glyphs.push({ text: company[i], x, y, size, rotation })
    }
    const count = title.length
    const core = orbit - size * 0.75
    rings.push({ shape, x: center, y: center, width: 2 * core, height: 2 * core, radius: core, line: 3 })
    const height = Math.min(inner * (count <= 2 ? 0.4 : 0.58), 1.7 * core)
    const pitch = height / count
    const titleSize = inner * (count <= 2 ? 0.22 : count === 3 ? 0.18 : 0.15)
    column(title, pitch, Math.min(titleSize, pitch * 0.94))
  }
  return { width, height: width, rings, glyphs }
}

export function inkBounds(rgba: Pixels, width: number, height: number, padding = 0) {
  if (rgba.length !== width * height * 4) return null
  let left = width, right = -1, top = height, bottom = -1
  for (let i = 0; i < rgba.length; i += 4) {
    if (!isInkPixel(rgba, i)) continue
    const x = (i / 4) % width
    const y = Math.floor(i / 4 / width)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (right < 0) return null
  const x = Math.max(0, left - padding)
  const y = Math.max(0, top - padding)
  return {
    x, y,
    width: Math.min(width, right + 1 + padding) - x,
    height: Math.min(height, bottom + 1 + padding) - y,
  }
}

const family = "SealSerifKR"
let loadedFont: { url: string; face: FontFace } | undefined

export async function drawSeal(canvas: HTMLCanvasElement, input: SealInput, deps: {
  document?: Document; FontFace?: typeof globalThis.FontFace; fontUrl?: string;
} = {}) {
  const { width, height, rings, glyphs } = sealLayout(input)
  const {
    document = globalThis.document,
    FontFace = globalThis.FontFace,
    fontUrl = '/fonts/seal/SealSerifKR.woff2',
  } = deps
  try {
    if (loadedFont?.url !== fontUrl || !document.fonts.has?.(loadedFont.face)) {
      const response = await fetch(fontUrl, { mode: 'same-origin', signal: AbortSignal.timeout(30_000) })
      if (!response.ok) throw new Error("seal_font")
      const face = new FontFace(family, await response.arrayBuffer())
      await face.load()
      if (face.status !== "loaded") throw new Error("seal_font")
      document.fonts.add(face)
      loadedFont = { url: fontUrl, face }
    }
  } catch {
    throw new Error("seal_font")
  }

  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("seal_canvas")
  ctx.fillStyle = ctx.strokeStyle = "#e60012"
  for (const ring of rings) {
    ctx.beginPath()
    ctx.lineWidth = ring.line
    if (ring.shape === "circle") {
      ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2)
    } else {
      const x = ring.x - ring.width / 2
      const y = ring.y - ring.height / 2
      if (ctx.roundRect) ctx.roundRect(x, y, ring.width, ring.height, ring.radius)
      else ctx.rect(x, y, ring.width, ring.height)
    }
    ctx.stroke()
  }
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  for (const glyph of glyphs) {
    ctx.save()
    ctx.translate(glyph.x, glyph.y)
    ctx.rotate(glyph.rotation)
    ctx.font = glyph.size + "px " + family
    // Center the visible outline, since Hangul and Latin baselines differ.
    const box = ctx.measureText(glyph.text)
    const x = (box.actualBoundingBoxLeft - box.actualBoundingBoxRight) / 2 || 0
    const y = (box.actualBoundingBoxAscent - box.actualBoundingBoxDescent) / 2 || 0
    ctx.fillText(glyph.text, x, y)
    ctx.restore()
  }
}
