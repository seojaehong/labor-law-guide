import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { child, element, local, relation, relationships, relType, resolve, serialize, type Element, type Parts } from './package';
import type { TitleBox } from './read';

export interface TemplateDecor extends TitleBox {
  /** DrawingML preset name, or "pic". Coordinates are EMU. */
  kind: string;
  count: number;
  stroke?: string;
}

type Size = Pick<TitleBox, 'cx' | 'cy'>;
interface Candidate {
  info: TemplateDecor;
  signature: string;
  shape: Element;
  media?: string;
}

export const imageTypes = new Map(Object.entries({
  png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', bmp: 'bmp', tif: 'tiff', tiff: 'tiff',
  emf: 'x-emf', wmf: 'x-wmf', svg: 'svg+xml', webp: 'webp',
}));

export function bounds(xf?: Element) {
  const off = child(xf, 'off')?.attrs;
  const ext = child(xf, 'ext')?.attrs;
  const box = { x: Number(off?.x), y: Number(off?.y), cx: Number(ext?.cx), cy: Number(ext?.cy) };
  if (Object.values(box).every(Number.isSafeInteger) && box.cx >= 0 && box.cy >= 0) return box;
}

function atEdge({ x, y, cx, cy }: TitleBox, size: Size) {
  return y + cy <= size.cy * 0.25 || y >= size.cy * 0.8 ||
    (cx <= size.cx * 0.03 && (x <= 0 || x + cx >= size.cx)) ||
    (cy <= size.cy * 0.03 && (y <= 0 || y + cy >= size.cy));
}

function matches(a: Candidate, b: Candidate, size: Size) {
  const p = a.info, q = b.info;
  return a.signature === b.signature &&
    Math.abs(p.x - q.x) <= size.cx / 100 && Math.abs(p.cx - q.cx) <= size.cx / 100 &&
    Math.abs(p.y - q.y) <= size.cy / 100 && Math.abs(p.cy - q.cy) <= size.cy / 100;
}

function hasText(node: Element): boolean {
  return local(node) === 'fld' || !!node.text.trim() || node.children.some(hasText);
}

// A section number can be inside a recurring marker. Only its geometry travels.
function numberedMarker(shape: Element, box: TitleBox, size: Size) {
  const preset = child(child(shape, 'spPr'), 'prstGeom')?.attrs.prst;
  if (!preset || !['diamond', 'ellipse', 'hexagon', 'pentagon', 'triangle', 'rect', 'roundRect'].includes(preset) ||
      box.cx > size.cx * 0.05 || box.cy > size.cy * 0.08 || !atEdge(box, size)) return false;
  const content = (n: Element): string => n.text + n.children.map(content).join('');
  return /^(?:\d{1,3}|[Ⅰ-Ⅻⅰ-ⅻ①-⑳]|[IVX]{1,5})$/.test(content(shape).trim());
}

function paint(node: Element | undefined, ref: Element | undefined) {
  if (child(node, 'noFill')) return;
  const fill = node?.children.find(n => ['solidFill', 'gradFill', 'pattFill'].includes(local(n)));
  if (fill && child(fill.children[0], 'alpha')?.attrs.val === '0') return;
  return fill ?? (Number(ref?.attrs.idx) > 0 ? ref : undefined);
}

function appearance(shape: Element) {
  const props = child(shape, 'spPr');
  const style = child(shape, 'style');
  const line = paint(child(props, 'ln'), child(style, 'lnRef'));
  if (local(shape) === 'cxnSp' || child(props, 'prstGeom')?.attrs.prst === 'line') return line;
  return paint(props, child(style, 'fillRef')) ?? line;
}

export function emptyTextBox(shape: Element) {
  const body = child(shape, 'txBody');
  return local(shape) === 'sp' && !!body && !hasText(body) &&
    !appearance(shape) && !child(child(shape, 'spPr'), 'blipFill');
}

// An inset solid sheet on the inherited design supplies the body background.
export function layoutPaper(node: Element, box: TitleBox, size: Size) {
  const props = child(node, 'spPr');
  return box.cx >= size.cx * 0.9 && box.cy >= size.cy * 0.75 && box.x <= size.cx * 0.1 &&
    box.y <= size.cy * 0.25 && !hasText(node) && child(props, 'solidFill') &&
    child(props, 'prstGeom')?.attrs.prst === 'rect' && !Number(child(props, 'xfrm')?.attrs.rot);
}

function visible(shape: Element) {
  const nv = shape.children.find(n => local(n).startsWith('nv'));
  return !child(child(nv, 'nvPr'), 'ph') && !['1', 'true'].includes(child(nv, 'cNvPr')?.attrs.hidden ?? '');
}

export function hasDesign(root: Element): boolean {
  const slide = child(root, 'cSld');
  function decorated(shape: Element): boolean {
    if (!visible(shape)) return false;
    if (local(shape) === 'grpSp') return shape.children.some(decorated);
    if (local(shape) === 'pic') return !!relation(child(child(shape, 'blipFill'), 'blip'), 'embed');
    return ['sp', 'cxnSp'].includes(local(shape)) && !!appearance(shape) && !hasText(shape);
  }
  return !!child(child(child(slide, 'bg'), 'bgPr'), 'blipFill') || !!child(slide, 'spTree')?.children.some(decorated);
}

// Flatten ordinary groups so that their text and non-visual metadata never travel with a logo.
export function walk(tree: Element, visit: (shape: Element, box: TitleBox) => void, project = (b: TitleBox) => b,
  includePlaceholders = false) {
  for (const shape of tree.children) {
    if (!visible(shape) && (!includePlaceholders ||
      ['1', 'true'].includes(child(shape.children[0], 'cNvPr')?.attrs.hidden ?? ''))) continue;
    const group = local(shape) === 'grpSp';
    const xf = child(child(shape, group ? 'grpSpPr' : 'spPr'), 'xfrm');
    const box = bounds(xf);
    if (!box) continue;
    if (!group) {
      if (!['sp', 'cxnSp', 'pic'].includes(local(shape))) continue;
      const quarterTurn = Math.abs(Number(xf?.attrs.rot)) % 10800000 === 5400000;
      const delta = Math.round((box.cx - box.cy) / 2);
      visit(shape, project(quarterTurn ? { x: box.x + delta, y: box.y - delta, cx: box.cy, cy: box.cx } : box));
      continue;
    }
    const off = child(xf, 'chOff')?.attrs, ext = child(xf, 'chExt')?.attrs;
    if (!off || !ext || !(+ext.cx > 0 && +ext.cy > 0) || Number(xf?.attrs.rot) ||
        [xf?.attrs.flipH, xf?.attrs.flipV].some(v => v === '1' || v === 'true')) continue;
    const sx = box.cx / +ext.cx, sy = box.cy / +ext.cy;
    walk(shape, visit, b => project({
      x: box.x + Math.round((b.x - +off.x) * sx), y: box.y + Math.round((b.y - +off.y) * sy),
      cx: Math.round(b.cx * sx), cy: Math.round(b.cy * sy),
    }), includePlaceholders);
  }
}

const fingerprints = new WeakMap<Uint8Array, string>();
export function fingerprint(data: Uint8Array) {
  const value = fingerprints.get(data) ?? bytesToHex(sha256(data));
  fingerprints.set(data, value);
  return value;
}

export function findDecor(parts: Parts, slides: { path: string; xml: Element }[], size: Size) {
  const first: Candidate[] = [];
  const last: Candidate[] = [];
  const groups = new Map<string, Candidate[]>();
  const body: Candidate[] = [];
  function add(candidate: Candidate, seen: Set<Candidate>) {
    const key = candidate.signature;
    const bucket = groups.get(key) ?? [];
    const match = bucket.find(c => matches(c, candidate, size));
    if (!match) {
      bucket.push(candidate);
      groups.set(key, bucket);
      body.push(candidate);
    } else if (!seen.has(match)) match.info.count++;
    seen.add(match ?? candidate);
  }
  if (slides.length < 2) return { decor: [], coverDecor: [], closingDecor: [] };
  slides.forEach(({ path, xml }, index) => {
    const tree = child(child(xml, 'cSld'), 'spTree');
    if (!tree) return;
    const links = new Map(relationships(parts, path).filter(r => relType(r) === 'image').map(r => [r.attrs.Id, r]));
    const seen = new Set<Candidate>();
    walk(tree, (shape, box) => {
      const { x, y, cx, cy } = box;
      if (!Object.values(box).every(Number.isSafeInteger) || (!cx && !cy) ||
          x + cx < 0 || x >= size.cx || y + cy < 0 || y >= size.cy ||
          (index && index !== slides.length - 1 && !atEdge(box, size))) return;
      if (hasText(shape) && !numberedMarker(shape, box, size)) return;
      const props = child(shape, 'spPr');
      const pic = local(shape) === 'pic';
      const kind = pic ? 'pic' : child(props, 'prstGeom')?.attrs.prst;
      if (!kind || child(props, 'blipFill')) return;
      let media: string | undefined;
      let signature: string;
      if (pic) {
        const id = relation(child(child(shape, 'blipFill'), 'blip'), 'embed');
        const rel = id && links.get(id);
        if (!rel || !cx || !cy) return;
        media = resolve(path, rel);
        const data = parts.get(media);
        if (!data?.length || data.length > 2 * 1024 ** 2 || !/^ppt\/media\/[^/]+$/i.test(media) ||
            !imageTypes.has(media.split('.').pop()!.toLowerCase())) return;
        signature = fingerprint(data);
      } else {
        const fill = appearance(shape);
        if (!fill) return;
        signature = kind + ':' + serialize(fill).replace(/\s+([<>])/g, '$1').toLowerCase();
      }
      const info: TemplateDecor = { ...box, kind, count: 1 };
      if (kind === 'line') {
        const rgb = child(appearance(shape), 'srgbClr')?.attrs.val;
        if (rgb && /^[\da-f]{6}$/i.test(rgb)) info.stroke = rgb.toUpperCase();
      }
      const candidate = { info, signature, shape, media };
      if (index === 0) first.push(candidate);
      else {
        if (index === slides.length - 1) last.push(candidate);
        if (atEdge(box, size)) add(candidate, seen);
      }
    });
  });

  // Decide on the cover before including slide 1 in the frequency denominator.
  const recurring = body.filter(c => c.info.count >= 2 && c.info.count * 2 >= slides.length - 1);
  const shared = recurring.filter(c => first.some(f => matches(c, f, size)));
  const cover = shared.length * 2 < recurring.length ||
    (slides.length > 2 && first.some(c => !atEdge(c.info, size)));
  if (!cover) {
    const seen = new Set<Candidate>();
    for (const c of first) if (atEdge(c.info, size)) add(c, seen);
  }
  const total = slides.length - Number(cover);
  const decor = body.filter(c => c.info.count >= 2 && c.info.count * 2 >= total).slice(0, 12);
  const coverDecor = cover ? first.slice(0, 12) : [];
  // A logo repeated throughout the body does not identify a matching closing photo.
  const closingDecor = last.filter(c => c.media && coverDecor.some(f => f.signature === c.signature) &&
    !decor.some(d => d.signature === c.signature)).slice(0, 12);
  return { decor, coverDecor, closingDecor };
}

// Build new non-visual properties and image references. Never reuse a slide relationship ID.
export function layoutShape({ shape, info, media }: Candidate, id: number, imageId?: string) {
  const type = media ? 'Pic' : 'Sp';
  const result = element(media ? 'p:pic' : 'p:sp');
  const nv = element('p:nv' + type + 'Pr');
  nv.children.push(element('p:cNvPr', { id: String(id), name: 'Decoration ' + id }), element('p:cNv' + type + 'Pr'), element('p:nvPr'));
  result.children.push(nv);
  if (imageId) {
    const fill = element('p:blipFill');
    fill.children.push(element('a:blip', { 'r:embed': imageId }));
    const crop = child(child(shape, 'blipFill'), 'srcRect');
    if (crop) fill.children.push(element('a:srcRect', crop.attrs));
    const stretch = element('a:stretch');
    stretch.children.push(element('a:fillRect'));
    fill.children.push(stretch);
    result.children.push(fill);
  }
  const props = child(shape, 'spPr')!;
  const xf = element('a:xfrm', child(props, 'xfrm')!.attrs);
  xf.children.push(element('a:off', { x: String(info.x), y: String(info.y) }), element('a:ext', { cx: String(info.cx), cy: String(info.cy) }));
  const design = element('p:spPr');
  design.children.push(xf, ...props.children.filter(n => ['prstGeom', 'noFill', 'solidFill', 'gradFill', 'pattFill', 'ln'].includes(local(n))));
  result.children.push(design);
  const style = child(shape, 'style');
  if (style) result.children.push(style);
  return result;
}
