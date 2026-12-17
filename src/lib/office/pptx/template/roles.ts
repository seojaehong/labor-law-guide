import { bounds, emptyTextBox, fingerprint, walk } from './decor';
import { child, local, part, relation, relationships, relType, resolve, TemplateError, type Element } from './package';
import type { Source, TitleBox } from './read';

type Size = Pick<TitleBox, 'cx' | 'cy'>;
export type Shape = TitleBox & {
  node: Element; name: string; text: string; pt: number; image?: string; signature: string;
};
export type Slide = Source['chains'][number] & { shapes: Shape[] };
export type FrameChoice = Record<'cover' | 'body' | 'closing', number>;

export function treeOf(xml: Element) {
  const tree = child(child(xml, 'cSld'), 'spTree');
  if (!tree) throw new TemplateError('장표의 도형 목록이 없습니다.');
  return tree;
}

// Keep the XML node as identity. Names and even child IDs can repeat across groups.
const slideCache = new WeakMap<Source, Slide[]>();

export function visibleSlides(source: Source) {
  let slides = slideCache.get(source);
  if (!slides) {
    slides = analyzeSlides(source);
    slideCache.set(source, slides);
  }
  return slides;
}

export function analyzeSlides({ chains, parts, info: { size } }: Source): Slide[] {
  return chains.map(chain => {
    const { xml } = chain;
    const shapes: Shape[] = [];
    const images = new Map(relationships(parts, chain.path).filter(r => relType(r) === 'image')
      .map(r => [r.attrs.Id, resolve(chain.path, r)]));
    walk(treeOf(xml), (node, box) => {
      if (box.x >= size.cx || box.y >= size.cy || box.x + box.cx < 0 || box.y + box.cy < 0) return;
      const tx = child(node, 'txBody');
      const paragraphs = tx?.children.filter(c => local(c) === 'p') ?? [];
      const runs = paragraphs.flatMap(p => p.children);
      const text = runs.map(r => child(r, 't')?.text).join('').trim();
      const def = child(child(child(tx, 'lstStyle'), 'lvl1pPr'), 'defRPr');
      const pt = Math.max(0, ...runs.map(r => Number(child(r, 'rPr')?.attrs.sz) || 0)) / 100 ||
        Number(child(child(child(tx, 'p'), 'pPr'), 'defRPr')?.attrs.sz || def?.attrs.sz) / 100 || 0;
      const props = child(node, 'spPr');
      const image = images.get(relation(child(child(node, 'blipFill') ?? child(props, 'blipFill'), 'blip'), 'embed') ?? '');
      const data = image && parts.get(image);
      // An unloaded, unique picture must never match another shape.
      const identity = data ? fingerprint(data) : image ? 'unique-' + chain.number + '-' + shapes.length : '';
      const name = child(node.children[0], 'cNvPr')?.attrs.name ?? '';
      const signature = [local(node), child(props, 'prstGeom')?.attrs.prst, identity, text ? pt : '',
        ...[box.x / size.cx, box.y / size.cy, box.cx / size.cx, box.cy / size.cy].map(x => Math.round(100 * x))].join(':');
      shapes.push({ node, name, ...box, pt, text, image, signature });
    }, undefined, true);
    return { ...chain, shapes };
  });
}

type Slot = 'title' | 'subtitle' | 'band' | 'header' | 'page' | 'marker';
export type Frame = { slide: Slide; keep: Set<Element>; slots: Map<Element, Slot>; layoutTitle?: Element };
const biggest = (a: Shape, b: Shape) => b.pt - a.pt || b.cx - a.cx;

function bookend(slide: Slide, fixed: Set<string>, cover: boolean) {
  const keep = new Set<Element>();
  const slots = new Map<Element, Slot>();
  const texts = slide.shapes.filter(s => {
    if (!s.text || fixed.has(s.signature + s.text)) {
      keep.add(s.node);
      return false;
    }
    return true;
  }).sort(biggest);
  const title = texts.find(s => !/^\d{4}년?$/.test(s.text));
  if (title) slots.set(title.node, 'title');
  if (cover && !title) throw new TemplateError('표지 제목을 찾지 못했습니다.');
  if (cover && title) {
    // The background and its editable caption may be separate shapes in a group.
    const subtitle = texts.find(s => s.y >= title.y + title.cy && s.cx >= title.cx * 0.5 &&
      slide.shapes.some(bg => !bg.text && child(child(bg.node, 'spPr'), 'prstGeom')?.attrs.prst === 'roundRect' &&
        bg.x <= s.x && bg.y <= s.y && bg.x + bg.cx >= s.x + s.cx && bg.y + bg.cy >= s.y + s.cy));
    if (subtitle) slots.set(subtitle.node, 'subtitle');
  }
  return { slide, keep, slots };
}

export function frameObstacles(source: Source, frame: Frame) {
  const obstacles: TitleBox[] = frame.slide.shapes.filter(s =>
    frame.slots.has(s.node) || (frame.keep.has(s.node) && !emptyTextBox(s.node)));
  const layout = part(source.parts, frame.slide.layout, 'sldLayout');
  const master = part(source.parts, frame.slide.master, 'sldMaster');
  const visible = (xml: Element) => !['false', '0'].includes(xml.attrs.showMasterSp);
  for (const doc of [layout, ...(visible(layout) && visible(frame.slide.xml) ? [master] : [])]) {
    walk(treeOf(doc), (node, box) => {
      if (!emptyTextBox(node)) obstacles.push(box);
    });
  }
  return obstacles;
}

// Trim each intersecting obstacle on the side which leaves the largest usable rectangle.
function safeBox(source: Source, frame: Frame, title: Shape): TitleBox {
  const { cx, cy } = source.info.size;
  const obstacles = frameObstacles(source, frame);
  const rule = obstacles.find(b => b.cx >= cx * 0.9 && b.cy < cy * 0.01 && b.x > 0);
  const left = rule?.x ?? Math.max(frame.layoutTitle ? Math.min(title.x, cx * 0.05) : title.x, cx * 0.02);
  const right = rule ? rule.x + rule.cx : cx - left;
  const pad = Math.round(cy * 0.016);
  let box = { x: left, y: title.y + title.cy + pad, right: Math.min(cx, right), bottom: cy - pad };
  for (const b of obstacles.sort((a, b) => b.cx - a.cx)) {
    if (b.cx >= cx * 0.95 && b.cy >= cy * 0.95) continue;
    const { x, y, right, bottom } = box;
    if (b.x >= right || b.x + b.cx <= x || b.y >= bottom || b.y + b.cy <= y) continue;
    const choices = [{ ...box, y: b.y + b.cy + pad }, { ...box, bottom: b.y - pad },
      { ...box, x: b.x + b.cx + pad }, { ...box, right: b.x - pad }];
    const area = (r: typeof box) => Math.max(0, r.right - r.x) * Math.max(0, r.bottom - r.y);
    box = choices.sort((a, b) => area(b) - area(a))[0];
  }
  const safe = { x: box.x, y: box.y, cx: box.right - box.x, cy: box.bottom - box.y };
  if (safe.cx < cx * 0.55 || safe.cy < cy * 0.4) throw new TemplateError('반복 장식을 제외한 본문 안전 영역이 부족합니다.');
  return safe;
}

function recurring(slides: Slide[]) {
  const groups = new Map<string, Set<string>>();
  const counts = new Map<string, number>();
  for (const slide of slides) {
    const seen = new Set<string>();
    for (const { signature, text } of slide.shapes) {
      if (seen.has(signature)) continue;
      seen.add(signature);
      const values = groups.get(signature) ?? new Set<string>();
      groups.set(signature, values.add(text));
      counts.set(signature, (counts.get(signature) ?? 0) + 1);
    }
  }
  return new Map([...groups].filter(([key]) => counts.get(key)! >= Math.max(2, slides.length * 0.6)));
}

type Retention = { text: string; keep: boolean; key?: string };
export type PhraseChoices = Record<string, boolean>;

function pageNumber({ node, text }: Shape) {
  const ph = child(child(child(node, 'nvSpPr'), 'nvPr'), 'ph');
  if (ph?.attrs.type === 'sldNum') return true;
  if (child(node, 'txBody')?.children.some(p => p.children.some(run =>
    local(run) === 'fld' && run.attrs.type?.toLowerCase() === 'slidenum'))) return true;
  return /^(?:page\s*|p\.\s*)?[-–—]?\s*\d+(?:\s*(?:\/|of)\s*\d+)?\s*(?:쪽|페이지)?\s*[-–—]?$/i.test(text);
}

function edgeItem(s: Shape, { cx, cy }: Size) {
  if (s.cy > cy * 0.15 || (s.y + s.cy > cy * 0.18 && s.y < cy * 0.82)) return false;
  return s.text ? !pageNumber(s) : !!s.image && s.cx <= cx * 0.3;
}

const logoKey = (slide: Slide, index: number) => 'logo:' + slide.number + ':' + index;

// The fallback uses the original slide nodes to build the shared layout.
export function retainedDecor(source: Source, overrides: PhraseChoices = {}) {
  if (!Object.keys(overrides).some(key => key.startsWith('logo:') && !overrides[key])) return source.decor;
  const excluded = new Set<Element>();
  for (const slide of visibleSlides(source)) {
    const logos = slide.shapes.filter(s => !s.text && edgeItem(s, source.info.size));
    logos.forEach((s, i) => {
      if (overrides[logoKey(slide, i)] === false) excluded.add(s.node);
    });
  }
  return source.decor.filter(item => !excluded.has(item.shape));
}

// Static labels on the inherited design recur even on a single body slide.
// Placeholder prompts are editing aids, not visible labels.
export function designText(node: Element): string {
  if (local(node) !== 'sp') return '';
  const ph = child(child(child(node, 'nvSpPr'), 'nvPr'), 'ph');
  if (ph && !['ftr', 'hdr', 'sldNum'].includes(ph.attrs.type)) return '';
  return child(node, 'txBody')?.children.filter(p => local(p) === 'p')
    .flatMap(p => p.children.map(run => child(run, 't')?.text)).join('').trim() ?? '';
}

function keepByDefault(text: string) {
  if (/©|copyright|all rights reserved|저작권|^(?:page\s*)?[-– ]*\d+(?:\s*\/\s*\d+)?\s*[-–쪽]?$/i.test(text)) return true;
  if (/draft|secret|confidential|검토|초안|대외비|프로젝트/i.test(text)) return false;
  return /주식회사|㈜|\(주\)|법인|\b(ltd|inc|corp|llc|logo)\b|로고/i.test(text) || text.length <= 10;
}

// Reports may define the title only in the layout, without a slide-level transform.
function layoutHeading(source: Source, path: string): Shape | undefined {
  const layout = source.layouts.find(l => l.path === path)?.xml ?? part(source.parts, path, 'sldLayout');
  const node = treeOf(layout).children.find(n => child(child(child(n, 'nvSpPr'), 'nvPr'), 'ph')?.attrs.type === 'title');
  if (!node) return;
  const box = bounds(child(child(node, 'spPr'), 'xfrm'));
  const tx = child(node, 'txBody');
  if (!box || !tx || !child(child(child(tx, 'p'), 'r'), 't')) return;
  const style = child(child(child(tx, 'lstStyle'), 'lvl1pPr'), 'defRPr');
  const pt = Number(style?.attrs.sz || child(child(child(tx, 'p'), 'r'), 'rPr')?.attrs.sz) / 100 || 18;
  return { ...box, node, name: '', text: '', pt, signature: 'layout-title' };
}

export function inferFrames(source: Source, choice?: FrameChoice, overrides: PhraseChoices = {}) {
  const slides = visibleSlides(source);
  const first = choice ? slides.find(s => s.number === choice.cover) : slides[0];
  const last = choice ? slides.find(s => s.number === choice.closing) : slides.at(-1);
  const requested = choice && slides.find(s => s.number === choice.body);
  if (!first || !last || (choice && (!requested || new Set(Object.values(choice)).size !== 3))) {
    throw new TemplateError('표지와 본문틀, 끝장은 서로 다른 장으로 골라 주세요.');
  }
  const middle = slides.slice(1, -1).filter(s => s.layout === (requested?.layout ?? source.selected.path));
  const { cx, cy }: Size = source.info.size;
  const groups = recurring(middle);
  const variable = (s: Shape) => s.text && (groups.get(s.signature)?.size ?? 0) > 1;
  const inherited = layoutHeading(source, requested?.layout ?? source.selected.path);
  const candidates = (requested ? [requested] : middle).map(slide => {
    const top = slide.shapes.filter(s => variable(s) && s.y < cy * 0.33).sort(biggest);
    const title = top.find(s => s.cx >= cx * 0.25 && s.pt >= 14 && s.cy < cy / 5) ??
      inherited ?? (requested && slide.shapes.filter(s => s.text && s.y < cy * 0.33 && s.cx >= cx * 0.25).sort(biggest)[0]);
    const repeated = slide.shapes.filter(s => {
      if (middle.length !== 1) return groups.has(s.signature);
      return s !== title && edgeItem(s, source.info.size);
    });
    return { slide, top, title, repeated };
  }).sort((a, b) => b.repeated.length - a.repeated.length || a.slide.shapes.length - b.slide.shapes.length);
  const chosen = candidates.find(c => c.title);
  if (!chosen?.title) throw new TemplateError('글자가 바뀌는 반복 제목이 없어 본문틀을 찾지 못했습니다.');
  const { slide, top, repeated, title } = chosen;
  const slots = new Map<Element, Slot>([[title.node, 'title']]);
  const keep = new Set<Element>();
  const band = top.filter(s => s.y >= title.y + title.cy * 0.8 && s.cx >= cx * 0.45)
    .sort((a, b) => a.y - b.y)[0];
  if (band) slots.set(band.node, 'band');
  const header = top.find(s => s.y < title.y && s.cx >= cx * 0.12);
  if (header) slots.set(header.node, 'header');
  for (const s of repeated) {
    if (!variable(s)) keep.add(s.node);
    else if (s.y > cy * 0.8 && /^\d+$/.test(s.text)) slots.set(s.node, 'page');
    else if (s.y < title.y && s.cx < cx * 0.1 && /^[Ⅰ-Ⅻ\d]+$/.test(s.text)) slots.set(s.node, 'marker');
  }
  const body = { slide, keep, slots, layoutTitle: title === inherited ? title.node : undefined };
  const hasBodyTitle = (s: Slide) => s.shapes.some(shape => shape.signature === title.signature);
  // A report may start or end directly with data. Do not treat its example
  // charts and pictures as cover art solely because of presentation order.
  const photo = first.shapes.some(s => s.image && s.cx * s.cy > cx * cy * 0.3);
  if (!choice && hasBodyTitle(first) && !photo && !first.shapes.some(s => s.pt > title.pt)) {
    throw new TemplateError('첫 장에서 본문과 구분되는 표지를 찾지 못했습니다.');
  }
  if (!choice && hasBodyTitle(last) && !last.shapes.some(s => /감사|고맙|thank|Q\s*&\s*A/i.test(s.text))) {
    throw new TemplateError('마지막 장을 본문과 구분할 수 없습니다.');
  }
  const fixed = new Set(repeated.filter(s => keep.has(s.node)).map(s => s.signature + s.text));
  for (const s of first.shapes) {
    if (last.shapes.some(t => t.signature === s.signature && t.text === s.text)) fixed.add(s.signature + s.text);
  }
  const cover = bookend(first, fixed, true);
  const closing = bookend(last, fixed, false);
  const phrases = new Map<string, boolean>();
  function remember(text: string, key = text) {
    const keep = Object.hasOwn(overrides, key) ? overrides[key] : keepByDefault(text);
    phrases.set(key, keep);
    return keep;
  }
  const logos = new Map<string, string>();
  if (middle.length === 1) {
    for (const shape of repeated) {
      if (!shape.image || shape.text) continue;
      const label = '본문 로고 ' + (logos.size + 1);
      const key = logoKey(slide, logos.size);
      logos.set(key, label);
      if (!remember(label, key)) keep.delete(shape.node);
    }
  }
  function collect(node: Element) {
    const label = designText(node);
    if (label) remember(label);
    node.children.forEach(collect);
  }
  const seen = new Set<string>();
  for (const frame of [cover, body, closing]) {
    for (const path of [frame.slide.master, frame.slide.layout]) {
      if (seen.has(path)) continue;
      seen.add(path);
      collect(treeOf(part(source.parts, path, path === frame.slide.master ? 'sldMaster' : 'sldLayout')));
    }
    for (const { node, text } of frame.slide.shapes) {
      if (!text || !frame.keep.has(node) || frame.slots.has(node)) continue;
      if (!remember(text)) frame.keep.delete(node);
    }
  }
  const options: Retention[] = [...phrases].map(([key, keep]) =>
    logos.has(key) ? { key, text: logos.get(key)!, keep } : { text: key, keep });
  return { cover, body, closing, phrases: options, safe: safeBox(source, body, title), title, band, slides, repeated };
}

export type SlotText = Partial<Record<Slot, string>>;
