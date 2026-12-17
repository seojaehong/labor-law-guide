import JSZip from 'jszip';
import { child, element, local, parse, part, presentation, relation, relationships, relPath, relType, resolve,
  serialize, serializeOffice, shapeIdAllocator, TemplateError, type Element } from './package';
import { contrast } from './palette';
import { bounds, imageTypes } from './decor';
import { designText, frameObstacles, treeOf, type Frame, type Shape, type SlotText } from './roles';
import type { Source } from './read';
import { textUnits } from '../text-units';

type Bookend = { year?: string; subtitle: string };
export interface ClonePage { frame: Frame; text: SlotText; bookend?: Bookend; titlePt?: number; singleLine?: boolean; titleWidth?: number }
const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const mime = 'application/vnd.openxmlformats-officedocument.';
const rels = () => element('Relationships', { xmlns: 'http://schemas.openxmlformats.org/package/2006/relationships' });
function connect(links: Element, kind: string, Target: string) {
  const Id = 'rId' + (links.children.length + 1);
  const link = element('Relationship', { Id, Type: ns + '/' + kind, Target });
  if (kind === 'hyperlink') link.attrs.TargetMode = 'External';
  links.children.push(link);
  return Id;
}

function replaceText(shape: Element, text: string, pt?: number) {
  const body = child(shape, 'txBody')!;
  const paragraphs = body.children.filter(n => local(n) === 'p' && n.children.some(r => child(r, 't')));
  if (!paragraphs.length) throw new TemplateError('제목의 원래 글자 서식을 찾지 못했습니다.');
  // A line break marks a preferred split, never a limit on the replacement text.
  const lines = text.split('\n');
  if (lines.length === 1 && paragraphs.length > 1) {
    const words = text.split(' ');
    lines.length = 0;
    for (let n = paragraphs.length; n && words.length; n--) {
      lines.push(words.splice(0, Math.ceil(words.length / n)).join(' '));
    }
  }
  const used = paragraphs.slice(0, lines.length);
  body.children = body.children.filter(n => local(n) !== 'p' || used.includes(n));
  used.forEach((p, i) => {
    const runs = p.children.filter(r => child(r, 't'));
    const run = runs.find(r => child(r, 't')!.text.trim()) ?? runs[0];
    p.children = p.children.filter(n => ['pPr', 'endParaRPr'].includes(local(n)) || n === run);
    child(run, 't')!.text = i === used.length - 1 ? lines.slice(i).join(' ') : lines[i];
    if (pt) {
      const props = child(run, 'rPr') ?? element('a:rPr');
      if (!child(run, 'rPr')) run.children.unshift(props);
      props.attrs.sz = String(Math.round(pt * 100));
    }
  });
}

function setBookend(source: Source, frame: Frame, box: Shape, shape: Element, title: string, { year, subtitle }: Bookend) {
  const body = child(shape, 'txBody')!;
  const props = child(body, 'bodyPr')!;
  const ext = child(child(child(shape, 'spPr'), 'xfrm'), 'ext')!;
  const paragraphs = body.children.filter(n => local(n) === 'p');
  const runs = paragraphs.flatMap(p => p.children.filter(r => child(r, 't')?.text.trim()).map(r => ({ p, r })));
  const original = runs.find(({ r }) => Number(child(r, 'rPr')?.attrs.sz) === Math.round(box.pt * 100)) ?? runs[0];
  if (!original) throw new TemplateError('제목의 원래 글자 서식을 찾지 못했습니다.');

  // Work in slide coordinates, then convert the new height back to the group's local units.
  const emu = 12700;
  const obstacles = frameObstacles(source, frame).filter(other => other !== box &&
    other.x < box.x + box.cx && other.x + other.cx > box.x);
  const below = (y: number) => obstacles.reduce((edge, other) => other.y >= y ? Math.min(edge, other.y) : edge,
    source.info.size.cy);
  let bottom = below(box.y + box.cy);
  // A narrow banner between rules can fit the old label but not the new hierarchy.
  // Move only an unpainted top-level cover title, and only into a clear gap.
  const need = Math.round((box.pt * 2.65 + 10) * emu);
  if (year && bottom - box.y < need && !child(child(shape, 'spPr'), 'solidFill') &&
      treeOf(frame.slide.xml).children.includes(box.node)) {
    const above = obstacles.reduce((edge, b) => b.y + b.cy <= box.y ? Math.max(edge, b.y + b.cy) : edge, 0);
    const rule = obstacles.find(b => b.y === bottom && b.cy < source.info.size.cy * 0.05);
    const next = rule && rule.y + rule.cy + 10 * emu;
    const start = bottom - need > above ? bottom - need :
      next && below(next) - next >= need ? next : undefined;
    if (start !== undefined && rule) {
      child(child(child(shape, 'spPr'), 'xfrm'), 'off')!.attrs.y = String(start);
      box = { ...box, y: start };
      bottom = below(start + box.cy);
    }
  }
  const width = (box.cx - Number(props.attrs.lIns ?? 91440) - Number(props.attrs.rIns ?? 91440)) / emu;
  const padding = (Number(props.attrs.tIns ?? 45720) + Number(props.attrs.bIns ?? 45720)) / emu;
  const originalPt = box.pt || 32;
  const single = title.replaceAll('\n', ' ');
  const lines = textUnits(single) * originalPt * 1.04 <= width ? [single] : title.split('\n');
  const available = (bottom - box.y) / emu;
  const leading = 1.2;
  // Preserve the title size whenever a smaller year and subtitle still fit.
  const lineWidth = Math.max(...lines.map(textUnits)) * 1.04;
  const room = (available - padding) / leading;
  const pt = Math.min(originalPt, width / lineWidth,
    room > lines.length * originalPt + (year ? 6 : 3) ? originalPt : room / (lines.length + (year ? 0.75 : 0.4)));
  const remaining = available - padding - lines.length * pt * leading;
  const gaps = year && subtitle ? 2 : 1;
  const gap = Math.max(0, Math.min(pt * 0.16, remaining / (3 * gaps)));
  const yearPt = year ? pt * 0.4 : 0;
  // Allow for wide Latin glyphs in the URL, even when the original font is a bold face.
  const subtitlePt = subtitle ? Math.min(pt * (year ? 0.35 : 0.4), width / (textUnits(subtitle) * 1.12)) : 0;
  const scale = Math.min(1, (remaining - gaps * gap) / ((yearPt + subtitlePt) * leading));
  if (!((subtitlePt || yearPt) * scale >= 1)) throw new TemplateError('제목과 부제를 배치할 공간이 부족합니다.');
  // Leave room for descenders when the source has zero bottom inset.
  const content = (lines.length * pt + (yearPt + subtitlePt) * scale) * leading + gaps * gap;
  const height = Math.min(available, padding + content + (props.attrs.bIns === '0' ? 2 : 0));
  if (height * emu > box.cy && box.cy > 0) ext.attrs.cy = String(Math.floor(+ext.attrs.cy * height * emu / box.cy));

  props.attrs.wrap = 'none';
  props.children = props.children.filter(n => !['noAutofit', 'normAutofit', 'spAutoFit'].includes(local(n)));
  props.children.splice(child(props, 'prstTxWarp') ? 1 : 0, 0, element('a:noAutofit'));
  body.children = body.children.filter(n => local(n) !== 'p');
  function spacing(name: string, value: number) {
    const node = element('a:' + name);
    node.children.push(element('a:spcPts', { val: String(Math.round(value * 100)) }));
    return node;
  }
  function paragraph(values: string[], size: number, bold: boolean, before: number) {
    const p = element('a:p');
    const style = structuredClone(child(original.p, 'pPr') ?? element('a:pPr'));
    style.children = [spacing('lnSpc', size * leading), spacing('spcBef', before), spacing('spcAft', 0),
      ...style.children.filter(n => !['lnSpc', 'spcBef', 'spcAft'].includes(local(n)))];
    p.children.push(style);
    for (const value of values) {
      if (p.children.length > 1) p.children.push(element('a:br'));
      const run = element('a:r');
      const font = structuredClone(child(original.r, 'rPr') ?? element('a:rPr'));
      font.attrs.sz = String(Math.round(size * 100));
      font.attrs.b = bold ? '1' : '0';
      run.children.push(font, { ...element('a:t'), text: value });
      p.children.push(run);
    }
    body.children.push(p);
  }
  if (year) paragraph([year], yearPt * scale, false, 0);
  paragraph(lines, pt, true, year ? gap : 0);
  if (subtitle) paragraph([subtitle], subtitlePt * scale, false, gap);
}

function copySlide(source: Source, { frame, text, bookend, titlePt, singleLine, titleWidth }: ClonePage) {
  function copy(node: Element): Element | undefined {
    const kind = local(node);
    if (['sp', 'pic', 'cxnSp'].includes(kind)) {
      const slot = frame.slots.get(node);
      if (!slot && !frame.keep.has(node)) return;
      const clone = structuredClone(node);
      if (slot) {
        if (!text[slot]) return;
        if (slot === 'title' && bookend) {
          setBookend(source, frame, frame.slide.shapes.find(s => s.node === node)!, clone, text[slot], bookend);
        } else {
          replaceText(clone, text[slot], slot === 'title' ? titlePt : undefined);
          const props = child(child(clone, 'txBody'), 'bodyPr');
          if (slot === 'title' && props && singleLine) {
            props.attrs.wrap = 'none';
            // Some readers still break auto-sized boxes at their old width.
            const ext = child(child(child(clone, 'spPr'), 'xfrm'), 'ext');
            if (ext && titleWidth && treeOf(frame.slide.xml).children.includes(node)) {
              ext.attrs.cx = String(Math.round(titleWidth));
              props.children = props.children.filter(n => local(n) !== 'spAutoFit');
            }
          }
        }
      }
      return clone;
    }
    if (!['spTree', 'grpSp', 'nvGrpSpPr', 'grpSpPr'].includes(kind)) return;
    if (kind === 'nvGrpSpPr' || kind === 'grpSpPr') return structuredClone(node);
    const children = node.children.map(copy).filter((n): n is Element => !!n);
    if (kind === 'grpSp' && children.length <= 2) return;
    return { ...node, children };
  }
  const original = frame.slide.xml;
  const slide = element(original.name, { ...original.attrs });
  delete slide.attrs.show;
  const common = element('p:cSld', Object.fromEntries(Object.entries(child(original, 'cSld')!.attrs)
    .filter(([key]) => key.startsWith('xmlns:'))));
  const bg = child(child(original, 'cSld'), 'bg');
  if (bg) common.children.push(structuredClone(bg));
  const tree = copy(treeOf(original))!;
  if (frame.layoutTitle) {
    const title = copy(frame.layoutTitle)!;
    child(child(title, 'nvSpPr'), 'cNvPr')!.attrs.id = String(shapeIdAllocator(tree)());
    tree.children.push(title);
  }
  common.children.push(tree);
  slide.children.push(common);
  const map = child(original, 'clrMapOvr');
  if (map) slide.children.push(structuredClone(map));
  return slide;
}

function visit(node: Element, fn: (n: Element) => void) {
  fn(node);
  node.children.forEach(c => visit(c, fn));
}

// Build a new package from the displayed parts only. IDs belong to their owning part.
export async function assemble(source: Source, pages: ClonePage[], content: JSZip, design: {
  excluded: Set<string>; themePath: string; background: string; linkColor: string;
}) {
  const zip = new JSZip();
  const types = element('Types', { xmlns: 'http://schemas.openxmlformats.org/package/2006/content-types' });
  types.children.push(element('Default', { Extension: 'rels', ContentType: 'application/vnd.openxmlformats-package.relationships+xml' }),
    element('Default', { Extension: 'xml', ContentType: 'application/xml' }));
  const root = rels();
  connect(root, 'officeDocument', presentation);
  zip.file('_rels/.rels', serialize(root));
  const doc = part(source.parts, presentation, 'presentation');
  const links = rels();
  const masters = element('p:sldMasterIdLst'), slides = element('p:sldIdLst');
  doc.children = [masters, slides, ...doc.children.filter(n => ['sldSz', 'notesSz', 'defaultTextStyle'].includes(local(n)))];
  delete doc.attrs.embedTrueTypeFonts;
  delete doc.attrs.firstSlideNum;
  function override(path: string, ContentType: string) {
    types.children.push(element('Override', { PartName: '/' + path, ContentType }));
  }
  function write(path: string, node: Element, kind: string, links: Element) {
    zip.file(path, serializeOffice(node));
    if (links.children.length) zip.file(relPath(path), serialize(links));
    override(path, mime + (kind === 'theme' ? kind : 'presentationml.' + kind) + '+xml');
  }

  // Some inherited edges bleed just past the page. Work only on the copied
  // top-level transforms, never on coordinates in a group's local space.
  function fitArtwork(xml: Element) {
    const { cx, cy } = source.info.size;
    for (const shape of treeOf(xml).children) {
      const xf = child(child(shape, local(shape) === 'grpSp' ? 'grpSpPr' : 'spPr'), 'xfrm');
      const box = bounds(xf);
      if (!box || Number(xf?.attrs.rot)) continue;
      const off = child(xf, 'off')!.attrs, ext = child(xf, 'ext')!.attrs;
      const pageNumber = child(shape, 'txBody')?.children.some(p => p.children.some(r =>
        local(r) === 'fld' && r.attrs.type?.toLowerCase() === 'slidenum'));
      const bottom = cy - (pageNumber ? 5 * 12700 : 0);
      if (box.x < 0 || box.x + box.cx > cx) {
        ext.cx = String(Math.min(cx, box.cx));
        off.x = String(Math.max(0, Math.min(cx - box.cx, box.x)));
      }
      if (box.y < 0 || box.y + box.cy > bottom) {
        ext.cy = String(Math.min(bottom, box.cy));
        off.y = String(Math.max(0, Math.min(bottom - box.cy, box.y)));
      }
    }
  }

  const loaded = new Set<string>();
  async function artwork(path: string, node: Element, links: Element) {
    if (!loaded.has(path)) {
      await source.loadImages(path, node);
      loaded.add(path);
    }
    const images = new Map(relationships(source.parts, path).filter(r => relType(r) === 'image')
      .map(r => [r.attrs.Id, resolve(path, r)]));
    const ids = new Map<string, string>();
    const inherited = ['sldLayout', 'sldMaster'].includes(local(node));
    if (inherited || local(node) === 'sld') fitArtwork(node);
    visit(node, n => {
      if (inherited && ['spTree', 'grpSp'].includes(local(n))) {
        n.children = n.children.filter(shape => !design.excluded.has(designText(shape)));
      }
      // An alpha-zero outline can hide the entire glyph in Impress. Preserve the
      // visible run fill, font and size, spelling the invisible line as noFill.
      if (local(n) === 'rPr') {
        const line = child(n, 'ln');
        if (line && child(child(line, 'solidFill')?.children[0], 'alpha')?.attrs.val === '0') {
          line.children = [element('a:noFill')];
        }
      }
      n.children = n.children.filter(c => !['hlinkClick', 'hlinkHover', 'hlinkMouseOver', 'custDataLst',
        'timing', 'transition', 'control', 'oleObj', 'graphicFrame', 'stCxn', 'endCxn'].includes(local(c)) &&
        // imgProps references the original editing layer, not the rendered picture.
        !(local(c) === 'ext' && (child(c, 'creationId') || child(c, 'imgProps'))));
      if (local(n) === 'cNvPr') {
        n.attrs.name = 'Shape ' + n.attrs.id;
        delete n.attrs.descr;
        delete n.attrs.title;
      }
      for (const key of Object.keys(n.relations ?? {})) {
        if (local(n) === 'sldLayoutId') continue;
        const target = images.get(n.attrs[key]);
        const data = target && source.parts.get(target);
        const type = target && imageTypes.get(target.split('.').pop()!.toLowerCase());
        if (!target || !data?.length || !type || !/^ppt\/media\/[^/]+$/.test(target)) {
          throw new TemplateError('회사 장표의 그림 연결을 복원할 수 없습니다.');
        }
        if (!zip.file(target)) {
          zip.file(target, data, { compression: 'STORE' });
          override(target, 'image/' + type);
        }
        if (!ids.has(target)) ids.set(target, connect(links, 'image', target.replace('ppt/', '../')));
        n.attrs[key] = ids.get(target)!;
      }
    });
  }

  let nextId = 2147483648;
  for (const master of new Set(pages.map(p => p.frame.slide.master))) {
    const masterXml = part(source.parts, master, 'sldMaster');
    const masterLinks = rels();
    masters.children.push(element('p:sldMasterId', { id: String(nextId++),
      'r:id': connect(links, 'slideMaster', master.slice(4)) }));
    const list = child(masterXml, 'sldLayoutIdLst')!;
    list.children = [];
    const layouts = pages.map(p => p.frame.slide).filter(s => s.master === master).map(s => s.layout);
    for (const layout of new Set(layouts)) {
      const xml = part(source.parts, layout, 'sldLayout');
      const layoutLinks = rels();
      connect(layoutLinks, 'slideMaster', '../' + master.slice(4));
      await artwork(layout, xml, layoutLinks);
      write(layout, xml, 'slideLayout', layoutLinks);
      list.children.push(element('p:sldLayoutId', { id: String(nextId++),
        'r:id': connect(masterLinks, 'slideLayout', '../' + layout.slice(4)) }));
    }
    const theme = resolve(master, relationships(source.parts, master).find(r => relType(r) === 'theme')!);
    connect(masterLinks, 'theme', '../' + theme.slice(4));
    if (!zip.file(theme)) {
      const xml = part(source.parts, theme, 'theme');
      // PowerPoint may override the run fill after a hyperlink has been visited.
      if (theme === design.themePath) {
        const scheme = child(child(xml, 'themeElements'), 'clrScheme');
        for (const key of ['hlink', 'folHlink']) {
          const role = child(scheme, key);
          const color = child(role, 'srgbClr')?.attrs.val;
          if (role && (!color || contrast(color, design.background) < 4.5)) {
            role.children = [element('a:srgbClr', { val: design.linkColor })];
          }
        }
      }
      const themeLinks = rels();
      await artwork(theme, xml, themeLinks);
      write(theme, xml, 'theme', themeLinks);
    }
    await artwork(master, masterXml, masterLinks);
    write(master, masterXml, 'slideMaster', masterLinks);
  }
  for (const [i, page] of pages.entries()) {
    const path = 'ppt/slides/slide' + (i + 1) + '.xml';
    const xml = copySlide(source, page);
    const slideLinks = rels();
    connect(slideLinks, 'slideLayout', '../' + page.frame.slide.layout.slice(4));
    await artwork(page.frame.slide.path, xml, slideLinks);
    const tree = treeOf(xml);
    const allocateId = shapeIdAllocator(tree);
    const body = parse(await content.file(path)!.async('string'), 'sld');
    const urls = parse(await content.file(relPath(path))!.async('string'), 'Relationships').children
      .filter(r => relType(r) === 'hyperlink' && r.attrs.TargetMode === 'External');
    for (const shape of treeOf(body).children.filter(n => ['sp', 'cxnSp', 'graphicFrame'].includes(local(n)))) {
      visit(shape, n => {
        if (local(n) === 'cNvPr') {
          n.attrs.id = String(allocateId());
          // PptxGenJS emits both a shape and a run link. Keep the editable run link.
          n.children = n.children.filter(c => local(c) !== 'hlinkClick');
        }
        if (local(n) === 'hlinkClick') {
          const link = urls.find(r => r.attrs.Id === relation(n, 'id'));
          if (!link) throw new TemplateError('본문 링크를 연결할 수 없습니다.');
          n.attrs['r:id'] = connect(slideLinks, 'hyperlink', link.attrs.Target);
        }
      });
      tree.children.push(shape);
    }
    write(path, xml, 'slide', slideLinks);
    slides.children.push(element('p:sldId', { id: String(256 + i), 'r:id': connect(links, 'slide', path.slice(4)) }));
  }
  write(presentation, doc, 'presentation.main', links);
  zip.file('[Content_Types].xml', serialize(types));
  return zip;
}
