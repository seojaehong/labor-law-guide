import JSZip from 'jszip';
import { neutralDocProps } from '../deck-common';
import { child, element, local, parse, presentation, relation, relationships, relPath, relType, resolve, serialize, serializeOffice, shapeIdAllocator, validateXml, TemplateError, type Element } from './package';
import { inspect, sizeOf } from './read';
import { hasDesign, imageTypes, layoutShape } from './decor';

export interface TemplateOptions { layout?: 'auto' | string; linkColor?: string; artwork?: boolean; fontFace?: string }
export interface TemplateResult { bytes: Uint8Array; warnings: string[]; level: 1 | 2 }

const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const master = 'ppt/slideMasters/slideMaster1.xml';
const theme = 'ppt/theme/theme1.xml';
const layoutPath = (i: number) => 'ppt/slideLayouts/slideLayout' + (i + 1) + '.xml';
const typesPath = '[Content_Types].xml';
const mime = 'application/vnd.openxmlformats-officedocument.';
const stamp = '2000-01-01T00:00:00Z';
type Source = Awaited<ReturnType<typeof inspect>>;

async function xml(zip: JSZip, path: string, root: string) {
  const file = zip.file(path);
  if (!file) throw new TemplateError('원본 덱에 필요한 파일이 빠졌습니다.');
  return parse(await file.async('string'), root);
}

function addRel(rels: Element, kind: string, target: string) {
  let n = rels.children.length + 1;
  while (rels.children.some(r => r.attrs.Id === 'rId' + n)) n++;
  const Id = 'rId' + n;
  rels.children.push(element('Relationship', { Id, Type: ns + '/' + kind, Target: target }));
  return Id;
}

// Only follow image references from the imported design. Never copy a donor .rels file.
function installDesign(zip: JSZip, types: Element, source: Source, warnings: string[], selected: number, anonymous = false) {
  const media = new Map<string, string>();
  let nextImage = 1;
  function override(path: string, contentType: string) {
    types.children.push(element('Override', { PartName: '/' + path, ContentType: contentType }));
  }
  function imageWriter(rels: Element) {
    const ids = new Map<string, string>();
    return function imageId(path: string) {
      if (ids.has(path)) return ids.get(path);
      const ext = path.split('.').pop()!.toLowerCase();
      const type = imageTypes.get(ext);
      const data = source.parts.get(path);
      if (!type || !data?.length || !/^ppt\/media\/[^/]+$/i.test(path)) return;
      let dest = media.get(path);
      if (!dest) {
        do { dest = 'ppt/media/template' + nextImage++ + '.' + ext; } while (zip.file(dest));
        media.set(path, dest);
        zip.file(dest, data);
        override(dest, 'image/' + type);
      }
      const next = addRel(rels, 'image', dest.replace('ppt/', '../'));
      ids.set(path, next);
      return next;
    };
  }
  function install(from: string, to: string, doc: Element, kind: string) {
    const rels = element('Relationships', { xmlns: 'http://schemas.openxmlformats.org/package/2006/relationships' });
    const links = new Map(relationships(source.parts, from).filter(r => relType(r) === 'image').map(r => [r.attrs.Id, r]));
    const imageId = imageWriter(rels);
    function clean(node: Element) {
      node.children = node.children.filter(c => !['hlinkClick', 'hlinkHover', 'hlinkMouseOver', 'oleObj', 'control', 'custDataLst', 'txBody'].includes(local(c)));
      if (local(node) === 'cNvPr') {
        node.attrs.name = 'Shape ' + node.attrs.id;
        delete node.attrs.descr;
        delete node.attrs.title;
      }
      if (anonymous) {
        delete node.attrs.matchingName;
        if (local(node) === 'cSld') delete node.attrs.name;
        if (kind === 'theme' && node.attrs.name) node.attrs.name = 'Office';
      }
      for (const key of Object.keys(node.relations ?? {})) {
        const rel = links.get(node.attrs[key]);
        const next = rel && imageId(resolve(from, rel));
        if (next) node.attrs[key] = next;
        else {
          if (node.relations?.[key] === 'embed' && !warnings.includes('일부 그림을 가져오지 못했습니다.')) warnings.push('일부 그림을 가져오지 못했습니다.');
          delete node.attrs[key];
        }
      }
      node.children.forEach(clean);
    }
    clean(doc);
    if (to === layoutPath(selected) && source.decor.length) {
      const tree = child(child(doc, 'cSld'), 'spTree');
      if (!tree) throw new TemplateError('회사 레이아웃에 장식을 넣을 수 없습니다.');
      const allocateId = shapeIdAllocator(tree);
      const insert = tree.children.findIndex(n => local(n) === 'extLst');
      const shapes = source.decor.map(item => {
        const link = item.media ? imageId(item.media) : undefined;
        if (item.media && !link) throw new TemplateError('장식 그림을 연결할 수 없습니다.');
        return layoutShape(item, allocateId(), link);
      });
      tree.children.splice(insert < 0 ? tree.children.length : insert, 0, ...shapes);
    }
    if (kind === 'slideMaster') {
      const list = child(doc, 'sldLayoutIdLst')!;
      list.children = source.layouts.map((_, i) => element('p:sldLayoutId', {
        id: String(2147483649 + i), 'r:id': addRel(rels, 'slideLayout', layoutPath(i).replace('ppt/', '../')),
      }));
      addRel(rels, 'theme', '../theme/theme1.xml');
    } else if (kind === 'slideLayout') addRel(rels, 'slideMaster', '../slideMasters/slideMaster1.xml');
    zip.file(to, serializeOffice(doc));
    if (rels.children.length) zip.file(relPath(to), serialize(rels));
    override(to, mime + (kind === 'theme' ? 'theme' : 'presentationml.' + kind) + '+xml');
  }
  install(source.masterPath, master, source.master, 'slideMaster');
  source.layouts.forEach((item, i) => install(item.path, layoutPath(i), item.xml, 'slideLayout'));
  install(source.themePath, theme, source.themeXml, 'theme');
  return imageWriter;
}

// The notes master needs a theme part of its own: PowerPoint rejects the package as damaged when
// it shares the slide master's theme (pptxgenjs shares one, and this graft writes notesMasterIdLst
// in its schema position, where PowerPoint does load it).
const notesTheme = 'ppt/theme/theme2.xml';

async function connectSlides(zip: JSZip, doc: Element, layout: string, types: Element,
  imageWriter: ReturnType<typeof installDesign>, artwork?: Source) {
  const rels = await xml(zip, relPath(presentation), 'Relationships');
  rels.children = rels.children.filter(r => !['slideMaster', 'theme'].includes(relType(r)));
  const masterId = addRel(rels, 'slideMaster', 'slideMasters/slideMaster1.xml');
  addRel(rels, 'theme', 'theme/theme1.xml');
  const masters = element('p:sldMasterIdLst');
  masters.children.push(element('p:sldMasterId', { id: '2147483648', 'r:id': masterId }));
  const slides = element('p:sldIdLst');
  const order = child(doc, 'sldIdLst')?.children ?? [];
  for (const id of order) {
    const r = rels.children.find(r => relType(r) === 'slide' && r.attrs.Id === relation(id, 'id'));
    if (!r) throw new TemplateError('원본 슬라이드 연결을 확인할 수 없습니다.');
    const path = resolve(presentation, r);
    const file = relPath(path);
    const links = await xml(zip, file, 'Relationships');
    const art = id === order[0] ? artwork?.coverDecor : id === order.at(-1) ? artwork?.closingDecor : undefined;
    if (art?.length) {
      const slide = await xml(zip, path, 'sld');
      const tree = child(child(slide, 'cSld'), 'spTree')!;
      const imageId = imageWriter(links);
      slide.attrs.showMasterSp = '0';
      const allocateId = shapeIdAllocator(tree);
      const shapes = art.map(item => {
        const link = item.media ? imageId(item.media) : undefined;
        if (item.media && !link) throw new TemplateError('표지 그림을 연결할 수 없습니다.');
        return layoutShape(item, allocateId(), link);
      });
      tree.children.splice(2, 0, ...shapes);
      zip.file(path, serialize(slide));
    }
    links.children = links.children.filter(r => relType(r) !== 'slideLayout');
    addRel(links, 'slideLayout', layout.replace('ppt/', '../'));
    zip.file(file, serialize(links));
    slides.children.push(element('p:sldId', { id: id.attrs.id, 'r:id': r.attrs.Id }));
  }
  const notes = element('p:notesMasterIdLst');
  for (const r of rels.children.filter(r => relType(r) === 'notesMaster')) {
    notes.children.push(element('p:notesMasterId', { 'r:id': r.attrs.Id }));
    const file = relPath(resolve(presentation, r));
    if (!zip.file(file)) continue;
    const links = await xml(zip, file, 'Relationships');
    for (const link of links.children) if (relType(link) === 'theme') link.attrs.Target = notesTheme.replace('ppt/', '../');
    zip.file(file, serialize(links));
  }
  if (notes.children.length) {
    zip.file(notesTheme, await zip.file(theme)!.async('uint8array'));
    types.children.push(element('Override', { PartName: '/' + notesTheme, ContentType: mime + 'theme+xml' }));
  }
  const handouts = child(doc, 'handoutMasterIdLst');
  doc.children = [masters, ...(notes.children.length ? [notes] : []), ...(handouts ? [handouts] : []), slides,
    ...doc.children.filter(c => !['sldMasterIdLst', 'notesMasterIdLst', 'handoutMasterIdLst', 'sldIdLst'].includes(local(c)))];
  zip.file(presentation, serialize(doc));
  zip.file(relPath(presentation), serialize(rels));
}

async function neutralize(zip: JSZip) {
  const props = { title: '', subject: '', author: '', company: '' };
  for (const [path, root] of [['docProps/core.xml', 'coreProperties'], ['docProps/app.xml', 'Properties']]) {
    if (!zip.file(path)) continue;
    const doc = await xml(zip, path, root);
    neutralDocProps(props, child(doc, 'title')?.text ?? '');
    const fields = new Map(Object.entries({
      creator: props.author, lastModifiedBy: props.author, subject: props.subject,
      Company: props.company, Manager: '', created: stamp, modified: stamp,
    }));
    for (const field of doc.children) field.text = fields.get(local(field)) ?? field.text;
    zip.file(path, serialize(doc));
  }
}

export async function applyTemplate(deckBytes: Uint8Array, input: Uint8Array | Source, opts: TemplateOptions = {}): Promise<TemplateResult> {
  const original = input instanceof Uint8Array ? await inspect(input) : input;
  // Installation rewrites these trees. Keep shared preview parts and media immutable.
  const source = {
    ...original,
    ...structuredClone({ master: original.master, layouts: original.layouts, selected: original.selected, themeXml: original.themeXml }),
  };
  const zip = await JSZip.loadAsync(deckBytes);
  const doc = await xml(zip, presentation, 'presentation');
  const size = sizeOf(doc);
  const { layouts, size: target } = source.info;
  if (size.cx !== target.cx || size.cy !== target.cy) {
    return { bytes: deckBytes, level: 1, warnings: ['회사 양식의 쪽 비율이나 크기가 달라 색·글꼴만 맞출 수 있습니다.'] };
  }
  const warnings: string[] = [];
  const named = opts.layout && opts.layout !== 'auto';
  let index = named ? layouts.findIndex(l => l.name === opts.layout) : source.layouts.indexOf(source.selected);
  if (named && index < 0) warnings.push('지정한 레이아웃이 없어 자동으로 선택했습니다.');
  if (index < 0) index = layouts.findIndex(l => l.type === 'blank');
  if (index < 0) index = layouts.findIndex(l => l.type === 'titleOnly');
  if (index < 0) index = 0;
  const layout = source.layouts[index].xml;
  const decorated = (opts.artwork && source.coverDecor.length > 0) || source.decor.length > 0 || hasDesign(layout) ||
    (!['0', 'false'].includes(layout.attrs.showMasterSp) && hasDesign(source.master));
  if (!decorated) warnings.push('회사 양식에서 로고·머리띠를 찾지 못해 색·글꼴만 맞췄습니다.');
  const types = await xml(zip, typesPath, 'Types');
  for (const path of ['ppt/slideMasters/', 'ppt/slideLayouts/', 'ppt/theme/']) zip.remove(path);
  types.children = types.children.filter(c => !c.attrs.PartName || zip.file(c.attrs.PartName.slice(1)));
  if (opts.linkColor) {
    const scheme = child(child(source.themeXml, 'themeElements'), 'clrScheme');
    for (const name of ['hlink', 'folHlink']) {
      const link = child(scheme, name);
      if (link) link.children = [element('a:srgbClr', { val: opts.linkColor })];
    }
  }
  const family = opts.fontFace ?? child(child(child(doc, 'embeddedFontLst'), 'embeddedFont'), 'font')?.attrs.typeface;
  if (family) {
    const scheme = child(child(source.themeXml, 'themeElements'), 'fontScheme');
    for (const group of ['majorFont', 'minorFont']) {
      for (const face of child(scheme, group)?.children ?? []) {
        if (['latin', 'ea'].includes(local(face)) || face.attrs.script === 'Hang') {
          face.attrs.typeface = family;
          delete face.attrs.panose;
        }
      }
    }
  }
  await source.loadImages(source.masterPath, source.master);
  await source.loadImages(source.themePath, source.themeXml);
  for (const item of source.layouts) await source.loadImages(item.path, item.xml);
  const imageWriter = installDesign(zip, types, source, warnings, index, opts.artwork);
  await connectSlides(zip, doc, layoutPath(index), types, imageWriter, opts.artwork ? source : undefined);
  zip.file(typesPath, serialize(types));
  await neutralize(zip);
  await validateXml(zip);
  zip.forEach((_, file) => { file.date = new Date(stamp); });
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { bytes, warnings, level: decorated ? 2 : 1 };
}
