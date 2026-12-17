import JSZip from 'jszip';
import { SaxesParser } from 'saxes';

const mb = 1024 ** 2;
const expanded = 200 * mb;
const tooLarge = '압축을 풀면 200MB를 넘습니다. 파일을 줄여 주세요.';
const encrypted = '암호가 걸린 파일입니다. 암호를 해제하고 다시 저장해 주세요.';
const invalid = 'PPTX 파일을 읽을 수 없습니다. PowerPoint에서 다시 저장해 주세요.';
const unsafeXml = '안전하지 않은 XML 선언이 있는 파일입니다.';
export class TemplateError extends Error {}
export const presentation = 'ppt/presentation.xml';

// Check the directory before JSZip allocates entries or collapses duplicate paths.
function preflight(bytes: Uint8Array) {
  if (bytes.length > 30 * mb) throw new TemplateError('30MB 이하의 PPTX 파일을 올려 주세요.');
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new TemplateError(encrypted);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (i: number) => v.getUint32(i, true);
  const u16 = (i: number) => v.getUint16(i, true);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--;
  if (end < Math.max(0, bytes.length - 65557)) throw new TemplateError(invalid);
  const count = u16(end + 10);
  let offset = u32(end + 16);
  if (count > 2000) throw new TemplateError('파일 안의 항목이 2,000개를 넘습니다.');
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || u32(offset) !== 0x02014b50) throw new TemplateError(invalid);
    if (u16(offset + 8) & 1) throw new TemplateError(encrypted);
    total += u32(offset + 24);
    if (total > expanded) throw new TemplateError(tooLarge);
    offset += 46 + u16(offset + 28) + u16(offset + 30) + u16(offset + 32);
  }
  if (offset !== end) throw new TemplateError(invalid);
  return count;
}

// JSZip exposes internalStream on ZipObject at runtime but omits it from its typings.
function inflate(entry: JSZip.JSZipObject, remaining: number): Promise<Uint8Array> {
  const file = entry as JSZip.JSZipObject & { internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array> };
  return new Promise((resolve, reject) => {
    const stream = file.internalStream('uint8array');
    const chunks: Uint8Array[] = [];
    let size = 0;
    stream.on('data', chunk => {
      size += chunk.length;
      if (size > remaining) {
        stream.pause();
        reject(new TemplateError(tooLarge));
      } else chunks.push(chunk);
    }).on('error', reject).on('end', () => {
      if (size > remaining) return;
      const data = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.length;
      }
      resolve(data);
    }).resume();
  });
}

function decode(data: Uint8Array) {
  const encoding = data[0] === 0xfe && data[1] === 0xff ? 'utf-16be'
    : data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : 'utf-8';
  return new TextDecoder(encoding, { fatal: true }).decode(data);
}

export async function openTemplate(bytes: Uint8Array) {
  try {
    const count = preflight(bytes);
    const zip = await JSZip.loadAsync(bytes);
    const entries = Object.values(zip.files);
    if (entries.length !== count) throw new TemplateError(invalid);
    const parts = new Map<string, Uint8Array>();
    let remaining = expanded;
    for (const entry of entries) {
      const path = entry.name;
      if (/(^|\/)vbaProject\.bin$/i.test(path)) throw new TemplateError('매크로를 제거하고 PPTX로 저장해 주세요.');
      if (/(^|\/)EncryptedPackage$/i.test(path)) throw new TemplateError(encrypted);
      if (entry.dir) continue;
      if (entry.unsafeOriginalName !== path || path.includes('\\')) throw new TemplateError(invalid);
      const data = await inflate(entry, remaining);
      remaining -= data.length;
      parts.set(path, data);
    }
    const types = part(parts, '[Content_Types].xml', 'Types');
    const names = new Set<string>();
    const extensions = new Set(['xml', 'rels', 'vml', 'svg', 'xsd', 'xsl', 'xhtml']);
    for (const { attrs } of types.children) {
      if (/macroEnabled|vbaProject/i.test(attrs.ContentType)) throw new TemplateError('매크로가 없는 PPTX로 저장해 주세요.');
      if (!/[+/]xml$/i.test(attrs.ContentType)) continue;
      if (attrs.PartName) names.add(attrs.PartName.slice(1));
      if (attrs.Extension) extensions.add(attrs.Extension.toLowerCase());
    }
    for (const [path, data] of parts) {
      if (!names.has(path) && !extensions.has(path.split('.').pop()!.toLowerCase())) continue;
      const text = decode(data);
      if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text) || text.includes('\0')) throw new TemplateError(unsafeXml);
    }
    return parts;
  } catch (error) {
    if (error instanceof TemplateError) throw error;
    throw new TemplateError(invalid, { cause: error });
  }
}

export interface Element {
  name: string;
  attrs: Record<string, string>;
  children: Element[];
  text: string;
}

export function element(name: string, attrs: Record<string, string> = {}): Element {
  return { name, attrs, children: [], text: '' };
}
export const local = (node: Element) => node.name.split(':').pop()!;
export const child = (node: Element | undefined, name: string) => node?.children.find(c => local(c) === name);

export function parse(text: string, rootName: string) {
  const doc = element('');
  const stack = [doc];
  const parser = new SaxesParser();
  parser.on('doctype', () => { throw new TemplateError(unsafeXml); });
  parser.on('opentag', tag => {
    if (stack.length > 128) throw new TemplateError(invalid);
    const next = element(tag.name, tag.attributes);
    stack[stack.length - 1].children.push(next);
    stack.push(next);
  });
  parser.on('closetag', () => { stack.pop(); });
  const addText = (s: string) => { stack[stack.length - 1].text += s; };
  parser.on('text', addText);
  parser.on('cdata', addText);
  parser.write(text).close();
  const root = child(doc, rootName);
  if (!root) throw new TemplateError(invalid);
  return root;
}

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export function serialize(node: Element): string {
  const attrs = Object.entries(node.attrs).map(([key, value]) => ' ' + key + '="' + escape(value) + '"').join('');
  const start = '<' + node.name + attrs;
  const body = escape(node.text) + node.children.map(serialize).join('');
  return body ? start + '>' + body + '</' + node.name + '>' : start + '/>';
}

export type Parts = Map<string, Uint8Array>;
export function part(parts: Parts, path: string, root: string) {
  const data = parts.get(path);
  if (!data) throw new TemplateError('양식에 필요한 구성 파일이 빠졌습니다.');
  return parse(decode(data), root);
}

export const relPath = (path: string) => path.replace(/[^/]+$/, '_rels/$&.rels');
export const relType = (rel: Element) => rel.attrs.Type.split('/').pop()!;
export function relationships(parts: Parts, path: string) {
  const file = relPath(path);
  return parts.has(file) ? part(parts, file, 'Relationships').children
    .filter(r => local(r) === 'Relationship' && (!r.attrs.TargetMode || r.attrs.TargetMode === 'Internal')) : [];
}

export function resolve(path: string, rel: Element) {
  const target = rel.attrs.Target;
  const segments = target.startsWith('/') ? [] : path.split('/').slice(0, -1);
  for (const name of target.split('/')) {
    if (name === '..') {
      if (!segments.pop()) throw new TemplateError(invalid);
    } else if (name && name !== '.') segments.push(name);
  }
  return segments.join('/');
}
