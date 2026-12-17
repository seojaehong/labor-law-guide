import { child, local, openTemplate, part, presentation, relationships, relType, resolve, TemplateError, type Element } from './package';
import { luminance } from './palette';
import { bounds, findDecor, type TemplateDecor } from './decor';

const keys = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const;
type Colors = Record<typeof keys[number], string>;
export interface TemplateTheme {
  colors: Colors;
  fonts: { majorLatin: string; minorLatin: string; majorEa?: string; minorEa?: string };
}
export interface TitleBox { x: number; y: number; cx: number; cy: number }
export interface TemplateLayout { name: string; type: string; titleBox?: TitleBox }
export interface TemplateInfo {
  ok: true;
  theme: TemplateTheme;
  size: { cx: number; cy: number };
  masterCount: number;
  layouts: TemplateLayout[];
  decor: TemplateDecor[];
  coverDecor: TemplateDecor[];
  closingDecor: TemplateDecor[];
  dark: boolean;
  background: string;
  safeTop: number;
  safeBottom: number;
  notes: string[];
}
export type TemplateRead = TemplateInfo | { ok: false; reason: string };

export function sizeOf(doc: Element) {
  const size = child(doc, 'sldSz')?.attrs;
  const cx = Number(size?.cx);
  const cy = Number(size?.cy);
  if (![cx, cy].every(n => Number.isSafeInteger(n) && n > 0)) throw new TemplateError('쪽 크기를 확인할 수 없습니다.');
  return { cx, cy };
}

function hex(node?: Element) {
  const value = child(node, 'srgbClr')?.attrs.val ?? child(node, 'sysClr')?.attrs.lastClr;
  return value && /^[\da-f]{6}$/i.test(value) ? value.toUpperCase() : undefined;
}

function themeOf(theme: Element): TemplateTheme {
  const elements = child(theme, 'themeElements');
  const scheme = child(elements, 'clrScheme');
  const colors = {} as Colors;
  for (const key of keys) {
    const color = hex(child(scheme, key));
    if (!color) throw new TemplateError('테마의 기본 색을 읽을 수 없습니다.');
    colors[key] = color;
  }
  const fonts = child(elements, 'fontScheme');
  const major = child(fonts, 'majorFont');
  const minor = child(fonts, 'minorFont');
  const face = (node: Element | undefined, name: string) => child(node, name)?.attrs.typeface?.trim() || '';
  return { colors, fonts: {
    majorLatin: face(major, 'latin'), minorLatin: face(minor, 'latin'),
    majorEa: face(major, 'ea') || undefined, minorEa: face(minor, 'ea') || undefined,
  } };
}

function backgroundOf(master: Element, colors: Colors, notes: string[], map = child(master, 'clrMap')) {
  const bg = child(child(master, 'cSld'), 'bg');
  const fill = child(child(bg, 'bgPr'), 'solidFill') ?? child(bg, 'bgRef');
  const scheme = child(fill, 'schemeClr');
  const key = scheme?.attrs.val ?? 'bg1';
  const mapped = map?.attrs[key] ?? (key === 'bg1' ? 'lt1' : key);
  const direct = hex(fill);
  const base = direct ?? (Object.hasOwn(colors, mapped) ? colors[mapped as keyof Colors] : colors.lt1);
  if (bg && !fill) notes.push('단색 배경을 찾지 못해 테마의 기본 배경색을 사용했습니다.');
  const transforms = (scheme ?? fill?.children[0])?.children ?? [];
  return base.match(/../g)!.map(pair => {
    let channel = parseInt(pair, 16);
    for (const op of transforms) {
      const n = Number(op.attrs.val) / 100000;
      if (!Number.isFinite(n)) continue;
      if (local(op) === 'shade' || local(op) === 'lumMod') channel *= n;
      if (local(op) === 'lumOff') channel += 255 * n;
      if (local(op) === 'tint') channel = channel * n + 255 * (1 - n);
    }
    return Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0');
  }).join('').toUpperCase();
}

function boxes(root: Element) {
  const tree = child(child(root, 'cSld'), 'spTree');
  return (tree?.children ?? []).flatMap(shape => {
    if (!['sp', 'pic', 'cxnSp', 'graphicFrame', 'grpSp'].includes(local(shape))) return [];
    const nv = shape.children.find(node => local(node).startsWith('nv'));
    const ph = child(child(nv, 'nvPr'), 'ph');
    const role = ph ? ph.attrs.type || 'obj' : '';
    if (ph && !['title', 'sldNum', 'dt', 'ftr', 'hdr'].includes(role)) return [];
    const xf = child(child(shape, 'spPr') ?? child(shape, 'grpSpPr') ?? shape, 'xfrm');
    const box = bounds(xf);
    if (!box) return [];
    return [{ role, box }];
  });
}

function requiredRel(rels: Element[], kind: string, id?: string) {
  const match = rels.find(r => relType(r) === kind && (!id || r.attrs.Id === id));
  if (!match) throw new TemplateError('마스터와 양식의 연결 정보를 확인할 수 없습니다.');
  return match;
}

export async function inspect(bytes: Uint8Array) {
  const parts = await openTemplate(bytes);
  const doc = part(parts, presentation, 'presentation');
  const size = sizeOf(doc);
  const masters = child(doc, 'sldMasterIdLst')?.children.filter(n => local(n) === 'sldMasterId') ?? [];
  if (!masters.length) throw new TemplateError('슬라이드 마스터가 없습니다.');
  const presentationRels = relationships(parts, presentation);
  const chains = (child(doc, 'sldIdLst')?.children ?? []).filter(n => local(n) === 'sldId').map(id => {
    const path = resolve(presentation, requiredRel(presentationRels, 'slide', id.attrs['r:id']));
    const layout = resolve(path, requiredRel(relationships(parts, path), 'slideLayout'));
    const master = resolve(layout, requiredRel(relationships(parts, layout), 'slideMaster'));
    return { path, layout, master };
  });
  // The fallback installs just one layout. Measure the same one it will display.
  const usage = new Map<string, number>();
  for (const { layout } of chains.length > 2 ? chains.slice(1, -1) : chains) {
    usage.set(layout, (usage.get(layout) ?? 0) + 1);
  }
  const primary = [...chains].sort((a, b) => (usage.get(b.layout) ?? 0) - (usage.get(a.layout) ?? 0))[0];
  const masterPath = primary?.master ?? resolve(presentation, requiredRel(presentationRels, 'slideMaster', masters[0].attrs['r:id']));
  const master = part(parts, masterPath, 'sldMaster');
  const rels = relationships(parts, masterPath);
  const themePath = resolve(masterPath, requiredRel(rels, 'theme'));
  const themeXml = part(parts, themePath, 'theme');
  const theme = themeOf(themeXml);
  const notes: string[] = [];
  let background = backgroundOf(master, theme.colors, notes);
  const shapes = boxes(master);
  const masterTitle = shapes.find(s => s.role === 'title')?.box;
  const ids = child(master, 'sldLayoutIdLst')?.children.filter(n => local(n) === 'sldLayoutId') ?? [];
  if (!ids.length || ids.length > parts.size) throw new TemplateError('사용할 수 있는 레이아웃이 없습니다.');
  const paths = new Set<string>();
  const layouts = ids.map(id => {
    const rel = requiredRel(rels, 'slideLayout', id.attrs['r:id']);
    const path = resolve(masterPath, rel);
    if (paths.has(path)) throw new TemplateError('같은 레이아웃이 중복되어 있습니다.');
    paths.add(path);
    const xml = part(parts, path, 'sldLayout');
    const name = child(xml, 'cSld')?.attrs.name || xml.attrs.matchingName || '';
    const type = xml.attrs.type || 'cust';
    const items = boxes(xml);
    const titleBox = items.find(s => s.role === 'title')?.box ??
      (child(child(xml, 'cSld'), 'spTree')?.children.some(s => child(child(child(s, 'nvSpPr'), 'nvPr'), 'ph')?.attrs.type === 'title')
        ? masterTitle : undefined);
    return { path, xml, rel, info: { name, type, titleBox } };
  });
  const slides = [...new Set(chains.map(s => s.path))];
  const { decor, coverDecor, closingDecor } = findDecor(parts, slides, size);
  const selected = layouts.find(l => l.path === primary?.layout) ?? layouts.find(l => l.info.type === 'blank') ??
    layouts.find(l => l.info.type === 'titleOnly') ?? layouts[0];
  if (['0', 'false'].includes(selected.xml.attrs.showMasterSp)) shapes.length = 0;
  shapes.push(...boxes(selected.xml));
  const solid = (node: Element) => {
    const bg = child(child(node, 'cSld'), 'bg');
    if (child(child(bg, 'bgPr'), 'solidFill') || child(bg, 'bgRef')) {
      return backgroundOf(node, theme.colors, notes, child(child(node, 'clrMapOvr'), 'overrideClrMapping') ?? child(master, 'clrMap'));
    }
  };
  background = solid(selected.xml) ?? background;
  const body = slides.slice(1, closingDecor.length ? -1 : undefined);
  const counts = new Map<string, number>();
  for (const path of body) {
    const color = solid(part(parts, path, 'sld'));
    if (color) counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  const winner = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (winner && winner[1] >= 2 && winner[1] * 2 >= body.length) background = winner[0];
  for (const { info } of decor) shapes.push({ role: '', box: info });
  // Ignore full-page art and central content.
  let safeTop = 0;
  let safeBottom = 0;
  for (const { role, box: { x, y, cx, cy } } of shapes) {
    // Empty placeholders (title, footer, slide number) never render on our slides.
    if (role) continue;
    if (x + cx < 0 || x >= size.cx || y + cy < 0 || y >= size.cy) continue;
    if (y <= size.cy / 4 && y + cy <= size.cy / 2) safeTop = Math.max(safeTop, y + cy);
    if (y >= size.cy * 0.75) safeBottom = Math.max(safeBottom, size.cy - y);
  }
  const info: TemplateInfo = {
    ok: true, size, masterCount: masters.length, theme, background, safeTop, safeBottom, notes,
    dark: luminance(background) < Math.sqrt(0.0525) - 0.05,
    layouts: layouts.map(item => item.info),
    decor: decor.map(c => c.info), coverDecor: coverDecor.map(c => c.info), closingDecor: closingDecor.map(c => c.info),
  };
  return { info, parts, chains, selected, masterPath, master, themePath, themeXml, layouts, decor, coverDecor, closingDecor };
}

export type Source = Awaited<ReturnType<typeof inspect>>;

// Resolve inherited fills and typography along the actual slide chain.
export function slideDesign(source: Source, slide: Source['chains'][number] & { xml: Element }) {
  const { parts } = source;
  const layout = source.layouts.find(l => l.path === slide.layout)?.xml ?? part(parts, slide.layout, 'sldLayout');
  const master = slide.master === source.masterPath ? source.master : part(parts, slide.master, 'sldMaster');
  const themePath = master === source.master ? source.themePath :
    resolve(slide.master, requiredRel(relationships(parts, slide.master), 'theme'));
  const themeXml = themePath === source.themePath ? source.themeXml : part(parts, themePath, 'theme');
  const theme = themeOf(themeXml);
  const notes: string[] = [];
  const chain = [slide.xml, layout, master];
  const owner = chain.find(node => child(child(node, 'cSld'), 'bg')) ?? master;
  const map = chain.map(node => child(child(node, 'clrMapOvr'), 'overrideClrMapping')).find(Boolean) ?? child(master, 'clrMap');
  const background = backgroundOf(owner, theme.colors, notes, map);
  const dark = luminance(background) < Math.sqrt(0.0525) - 0.05;
  const minor = child(child(child(themeXml, 'themeElements'), 'fontScheme'), 'minorFont');
  const font = minor?.children.find(n => n.attrs.script === 'Hang')?.attrs.typeface ||
    theme.fonts.minorEa || theme.fonts.minorLatin;
  return { info: { ...source.info, theme, notes, background, dark }, layout, font, themePath };
}

export async function readTemplate(bytes: Uint8Array): Promise<TemplateRead> {
  try {
    return (await inspect(bytes)).info;
  } catch (error) {
    return { ok: false, reason: error instanceof TemplateError ? error.message : '양식의 XML을 읽을 수 없습니다. 파일을 다시 저장해 주세요.' };
  }
}
