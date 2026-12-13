// 문서 작업대 엔진 — 형식 판정·본문 읽기·찾아 바꾸기·글자색 바꾸기·쪽 그림. 바이트를 받아 바이트를 돌려준다.
//   files 묶음(groups/files.mjs)이 경로·주소·base64 를 바이트로 바꿔 이 함수들을 부른다.
//   한글(hwp·hwpx)·워드(docx)·파워포인트(pptx)·엑셀(xlsx)·pdf 를 한 입구로 다룬다.
// ★ 고치기는 zip 안 XML 의 글자 마디만 건드린다(머리 header.xml·글자 모양·쪽 설정은 그대로).
//   hwp 는 형식 변환 없이 바로 고친다(lib/hwp-native.mjs — 글자 모양 색·문단 글자만). 바로 고칠 수 없는 hwp 와
//   saveAs:"hwpx" 는 kordoc 으로 서식 그대로 hwpx 로 옮겨 고치고, hwp 로 내야 하면 다시 HWP 5.x 로 쓰며 손실을 돌려준다.
// ★ 원칙: 덜 된 것을 ok 로 내지 않는다. 런 경계를 넘어 못 바꾼 글자·남은 글자·변환 손실은 전부 돌려준다.
import JSZip from 'jszip';
import { hasExpectedCounts, planReplacements } from './replace-counts.mjs';
import { DEFAULT_LIMITS, extractDocx, extractPptx, extractXlsxRows, inspectXlsx } from '@/lib/office';
import { loadKordoc, readHangul, sanitizeReason } from './hangul-kordoc.mjs';
import { NativeUnsupported, editHwpNative } from './hwp-native.mjs';

export const DOC_KINDS = ['hwp', 'hwpx', 'docx', 'pptx', 'xlsx', 'pdf'];
/** 옮긴 문서(hwp→hwpx)의 zip 항목 날짜 — 같은 입력이면 같은 바이트가 나오게 고정 */
export const FIXED_ZIP_DATE = new Date(Date.UTC(2000, 0, 1, 0, 0, 0));
export const EXT = { hwp: '.hwp', hwpx: '.hwpx', docx: '.docx', pptx: '.pptx', xlsx: '.xlsx', pdf: '.pdf' };
const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const startsWith = (b, m) => m.every((x, i) => b[i] === x);
const toAb = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
const LOCAL = { limits: { ...DEFAULT_LIMITS } };

/** 머리 바이트와 zip 안 목록으로 형식을 가린다. 확장자는 믿지 않는다. 모르면 null */
export async function sniffKind(bytes) {
  if (bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-') return 'pdf';
  if (startsWith(bytes, CFB)) {
    const k = await loadKordoc();
    return k.detectOle2Format(toAb(bytes)) === 'hwp' ? 'hwp' : null;
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let zip;
    try { zip = await JSZip.loadAsync(bytes); } catch { return null; }
    const has = (n) => !!zip.file(n);
    const mime = has('mimetype') ? (await zip.file('mimetype').async('string')).trim() : '';
    if (mime.startsWith('application/hwp') || has('Contents/header.xml')) return 'hwpx';
    if (has('word/document.xml')) return 'docx';
    if (has('ppt/presentation.xml')) return 'pptx';
    if (has('xl/workbook.xml')) return 'xlsx';
  }
  return null;
}

/** hwp 안에 ViewText(변경 내용 추적·배포용) 저장소가 있나 — 사이트 편집기(src/lib/hwp/hwp-doc.ts)와 같은 판정 */
export function hwpHasViewText(bytes) {
  if (!startsWith(bytes, CFB)) return false;
  const needle = [...'ViewText'].flatMap((c) => [c.charCodeAt(0), 0]);
  outer: for (let i = 0; i <= bytes.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

// ── 읽기: 형식마다 저장소 엔진을 골라 마크다운으로

const mdCell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
function mdTable(rows) {
  if (!rows.length) return '';
  const w = Math.max(...rows.map((r) => r.length));
  const pad = (r) => [...r, ...Array(w - r.length).fill('')];
  const [head, ...body] = rows.map(pad);
  return [`| ${head.map(mdCell).join(' | ')} |`, `|${' --- |'.repeat(w)}`, ...body.map((r) => `| ${r.map(mdCell).join(' | ')} |`)].join('\n');
}
const cellValue = (c) => {
  if (!c) return '';
  const v = c.cachedValue !== undefined && c.formula ? c.cachedValue : c.raw;
  return v === null || v === undefined ? '' : String(v);
};
const colIndex = (cell) => [...cell.replace(/\d+$/, '')].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);

/** 본문을 마크다운으로. { markdown, problems[], pages? } */
export async function readAsMarkdown(bytes, kind, { maxRows = 2000 } = {}) {
  if (kind === 'hwp' || kind === 'hwpx') {
    const r = await readHangul(bytes);
    return { markdown: r.markdown, problems: r.problems, warnings: r.warnings };
  }
  if (kind === 'pdf') {
    const k = await loadKordoc();
    const r = await k.parse(toAb(bytes), { ocr: false, images: false });
    if (!r.success) throw new Error(`pdf 를 읽지 못했습니다: ${sanitizeReason(r.error)}`);
    return { markdown: r.markdown, problems: r.markdown.trim() ? [] : ['글자층이 없는 pdf 입니다(스캔본). 문자 인식은 이 도구에서 하지 않습니다'], warnings: [] };
  }
  if (kind === 'docx') {
    const r = await extractDocx(bytes, LOCAL);
    if (!r.ok) throw new Error(r.message);
    const out = r.data.blocks.map((b) => {
      if (b.kind === 'table') return mdTable(b.rows);
      const h = /(?:heading|제목)\s*(\d)/i.exec(b.style ?? '');
      return h ? `${'#'.repeat(Math.min(6, Number(h[1])))} ${b.text}` : b.text;
    });
    const m = r.data.marks;
    const problems = [];
    if (m.insertions || m.deletions || m.moves) problems.push(`변경 내용 추적이 남아 있습니다(삽입 ${m.insertions}·삭제 ${m.deletions}·이동 ${m.moves})`);
    if (r.data.needsReview) problems.push('문서 구조 일부를 읽지 못했습니다');
    return { markdown: out.join('\n\n'), problems, warnings: r.warnings.map((w) => w.message ?? String(w)), marks: m };
  }
  if (kind === 'pptx') {
    const r = await extractPptx(bytes, LOCAL);
    if (!r.ok) throw new Error(r.message);
    const out = r.data.slides.map((s) => {
      const parts = [`## 슬라이드 ${s.no}`];
      for (const sh of s.shapes) {
        if (sh.table) parts.push(mdTable(sh.table));
        else if (sh.text?.trim()) parts.push(sh.text);
      }
      if (s.notes?.trim()) parts.push(`> 발표자 노트: ${s.notes.replace(/\n/g, ' ')}`);
      return parts.join('\n\n');
    });
    return { markdown: out.join('\n\n'), problems: [], warnings: [], pages: r.data.slides.length };
  }
  if (kind === 'xlsx') {
    const info = await inspectXlsx(bytes, LOCAL);
    if (!info.ok) throw new Error(info.message);
    const out = [];
    const problems = [];
    for (const sh of info.data.sheets) {
      const r = await extractXlsxRows(bytes, { ...LOCAL, sheet: sh.name, headerRow: 1, maxRows });
      if (!r.ok) { problems.push(`시트 「${sh.name}」를 읽지 못했습니다: ${r.message}`); continue; }
      const cols = new Set();
      for (const row of r.data.rows) for (const c of Object.values(row.cells)) cols.add(colIndex(c.cell));
      r.data.headers.forEach((_, i) => cols.add(i + 1));
      const order = [...cols].sort((a, b) => a - b);
      const byCol = (row) => { const m = new Map(Object.values(row.cells).map((c) => [colIndex(c.cell), c])); return order.map((i) => cellValue(m.get(i))); };
      const head = order.map((i) => r.data.headers[i - 1] ?? '');
      out.push(`## 시트: ${sh.name}`, mdTable([head, ...r.data.rows.map(byCol)]) || '(빈 시트)');
      if (r.data.rows.length >= maxRows) problems.push(`시트 「${sh.name}」는 앞 ${maxRows}행만 읽었습니다`);
    }
    return { markdown: out.join('\n\n'), problems, warnings: [], pages: info.data.sheets.length };
  }
  throw new Error('읽을 수 없는 형식입니다');
}

// ── 고치기: zip 안 XML 의 글자 마디

const unesc = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (m, e) =>
  e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'amp' ? '&' : e === 'quot' ? '"' : e === 'apos' ? "'" : String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 형식마다 글자 마디가 든 파일과 마디 태그 */
const TEXT_PARTS = {
  hwpx: { files: (n) => /^Contents\/section\d+\.xml$/.test(n), tag: 'hp:t' },
  docx: { files: (n) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n), tag: 'w:t' },
  pptx: { files: (n) => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(n), tag: 'a:t' },
  xlsx: { files: (n) => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n), tag: 't' },
};
const tagRe = (tag) => new RegExp(`(<${tag}(?:\\s[^>]*)?>)([\\s\\S]*?)(</${tag}>)`, 'g');
const countOf = (s, f) => { let n = 0; for (let i = s.indexOf(f); i >= 0; i = s.indexOf(f, i + f.length)) n++; return n; };

/** 마디 안의 글자 조각(마디 안 태그 — hp:tab·hp:lineBreak 등 — 사이)마다 fn 을 부른다 */
function mapTextNodes(xml, tag, fn) {
  return xml.replace(tagRe(tag), (all, open, inner, close) => {
    const parts = inner.split(/(<[^>]+>)/);
    let changed = false;
    const out = parts.map((p) => {
      if (!p || p.startsWith('<')) return p;
      const r = fn(unesc(p));
      if (r === null) return p;
      changed = true;
      return esc(r);
    });
    return changed ? open + out.join('') + close : all;
  });
}

/** 모든 마디의 글자(문서 순서) — 런 경계를 넘는 글자 찾기와 주민번호 대조에 쓴다 */
async function nodeTexts(zip, kind) {
  const { files, tag } = TEXT_PARTS[kind];
  const names = Object.keys(zip.files).filter(files).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const per = [];
  for (const n of names) {
    const xml = await zip.file(n).async('string');
    const segs = [];
    mapTextNodes(xml, tag, (t) => { segs.push(t); return null; });
    per.push(segs);
  }
  return { names, per };
}

const HEX = /^#?[0-9a-fA-F]{6}$/;
const normHex = (s) => s.replace(/^#/, '').toUpperCase();

/** 글자색 바꾸기 — 형식마다 글자 모양 정의 자리. 돌려주는 값 = 바꾼 정의 수(옛 색별) */
async function recolorZip(zip, kind, { from, to, allNonBlack }) {
  const want = new Set((from ?? []).map(normHex));
  const target = normHex(to ?? '#000000');
  const hit = (c) => {
    const h = normHex(c);
    if (h.length !== 6 && !(kind === 'xlsx' && h.length === 8)) return false;
    const rgb = h.length === 8 ? h.slice(2) : h;
    if (rgb === target) return false;
    return allNonBlack ? rgb !== '000000' && rgb !== 'FFFFFF' : want.has(rgb);
  };
  const changed = {};
  const note = (c) => { const k = `#${normHex(c).slice(-6)}`; changed[k] = (changed[k] ?? 0) + 1; };
  const edit = async (name, fn) => { const f = zip.file(name); if (!f) return; const x = await f.async('string'); const y = fn(x); if (y !== x) zip.file(name, y, { date: f.date, createFolders: false }); };
  if (kind === 'hwpx') {
    await edit('Contents/header.xml', (x) => x.replace(/<hh:charPr\b[^>]*>/g, (tag) => tag.replace(/\btextColor="(#[0-9A-Fa-f]{6})"/, (m, c) => (hit(c) ? (note(c), `textColor="#${target}"`) : m))));
  } else if (kind === 'docx') {
    for (const n of Object.keys(zip.files).filter((n) => /^word\/(document|styles|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(n))) {
      await edit(n, (x) => x.replace(/<w:color\b[^>]*\/>/g, (tag) => {
        const c = /w:val="([0-9A-Fa-f]{6})"/.exec(tag)?.[1];
        if (!c || !hit(c)) return tag;
        note(c);
        return `<w:color w:val="${target}"/>`;
      }));
    }
  } else if (kind === 'pptx') {
    for (const n of Object.keys(zip.files).filter((n) => /^ppt\/(slides\/slide|notesSlides\/notesSlide|slideLayouts\/slideLayout|slideMasters\/slideMaster)\d+\.xml$/.test(n))) {
      await edit(n, (x) => x.replace(/<a:(rPr|defRPr|endParaRPr)\b[^>]*(?:\/>|>[\s\S]*?<\/a:\1>)/g, (block) =>
        block.replace(/<a:srgbClr val="([0-9A-Fa-f]{6})"/g, (m, c) => (hit(c) ? (note(c), `<a:srgbClr val="${target}"`) : m))));
    }
  } else if (kind === 'xlsx') {
    await edit('xl/styles.xml', (x) => x.replace(/<font>[\s\S]*?<\/font>|<font\s[^>]*>[\s\S]*?<\/font>/g, (block) =>
      block.replace(/<color rgb="([0-9A-Fa-f]{8})"\s*\/>/g, (m, c) => (hit(c) ? (note(c), `<color rgb="FF${target}"/>`) : m))));
  }
  return changed;
}

// Keep exact XML ranges so that counting and writing use the same runs.
// Flush on both opening and closing boundaries, including nested tables.
const BREAKS = /^(?:w:(?:p|tc|tab|br|cr|drawing|txbxContent)|a:(?:p|tc|br)|p:(?:sp|graphicFrame)|hp:(?:p|tc|tab|lineBreak|tbl|subList)|si|c|is|rPh)$/;
function scanRuns(xml, tag, shared, refs) {
  const groups = [];
  let runs;
  let index = -1;
  let field;
  let sharedCell = false;
  let inline = false;
  let phonetic = false;
  for (const token of xml.matchAll(/<!--[\s\S]*?-->|<[^>]*>|[^<]+/g)) {
    const raw = token[0];
    if (raw.startsWith('<')) {
      const name = /^<\/?([^\s/>]+)/.exec(raw)?.[1];
      const open = !raw.startsWith('</') && !raw.endsWith('/>');
      if (BREAKS.test(name)) runs = undefined;
      if (name === 'si' && !raw.startsWith('</')) index++;
      if (name === 'c') sharedCell = open && /\st\s*=\s*["']s["']/.test(raw);
      if (name === 'is') inline = open;
      if (name === 'rPh') phonetic = open;
      if (name === tag || name === 'v') field = open ? name : undefined;
    } else if (field === 'v' && sharedCell && /^\s*\d+\s*$/.test(raw)) {
      const id = Number(raw);
      refs.set(id, (refs.get(id) ?? 0) + 1);
    } else if (field === tag && !phonetic && (tag !== 't' || shared || inline)) {
      if (!runs) {
        runs = [];
        groups.push({ runs, weight: shared ? refs.get(index) ?? 0 : 1 });
      }
      const text = unesc(raw);
      runs.push({ start: token.index, end: token.index + raw.length, original: text, text });
    }
  }
  return groups;
}

async function checkedZipReplacements(zip, names, tag, replacements) {
  const refs = new Map();
  const parts = [];
  // Scan sheets before shared strings; unused definitions have weight zero.
  const sharedName = 'xl/sharedStrings.xml';
  const ordered = names.filter(n => n !== sharedName);
  if (names.includes(sharedName)) ordered.push(sharedName);
  for (const name of ordered) {
    const xml = await zip.file(name).async('string');
    const groups = scanRuns(xml, tag, name === sharedName, refs);
    parts.push({ name, xml, groups });
  }
  const plan = planReplacements(parts.flatMap(p => p.groups), replacements);
  for (const { name, xml, groups } of parts) {
    let start = 0;
    const chunks = [];
    for (const { runs } of groups) for (const r of runs) {
      if (r.original === r.text) continue;
      chunks.push(xml.slice(start, r.start), esc(r.text));
      start = r.end;
    }
    if (start) zip.file(name, chunks.join('') + xml.slice(start), { date: zip.files[name].date, createFolders: false });
  }
  return plan;
}

async function uncheckedZipReplacements(zip, kind, before, tag, replacements) {
  const counts = replacements.map(() => 0);
  for (const n of before.names) {
    const x = await zip.file(n).async('string');
    const y = mapTextNodes(x, tag, (t) => {
      let s = t;
      replacements.forEach((r, i) => {
        const c = countOf(s, r.find);
        if (c) { counts[i] += c; s = s.split(r.find).join(r.replace ?? ''); }
      });
      return s === t ? null : s;
    });
    if (y !== x) zip.file(n, y, { date: zip.files[n].date, createFolders: false });
  }
  const after = await nodeTexts(zip, kind);
  // 런(글자 모양) 경계를 넘어 한 마디 안에서는 못 찾은 글자 — 문단 안에서 이어 붙인 글자로 센다
  const joinedAfter = after.per.map((segs) => segs.join('')).join('\n');
  const crossRun = replacements
    .map((r, i) => ({ find: r.find, left: r.replace?.includes(r.find) ? 0 : countOf(joinedAfter, r.find), i }))
    .filter((x) => x.left > 0)
    .map(({ find, left }) => ({ find, left }));
  return { counts: replacements.map((r, i) => ({ find: r.find, replaced: counts[i] })), crossRun, after };
}

/**
 * 찾아 바꾸기 + 글자색 바꾸기. 원본 형식 그대로의 바이트를 돌려준다(hwp 는 아래 editDocument 가 감싼다).
 * replacements: [{find, replace}] — 모든 자리. recolor: {from:[#RRGGBB], to?, allNonBlack?}
 * @param {Uint8Array} bytes
 * @param {string} kind
 * @param {import('./replace-counts.mjs').EditOptions & {fixedDate?: Date}} [options]
 */
export async function editZipDocument(bytes, kind, { replacements = [], recolor, fixedDate } = {}) {
  if (!TEXT_PARTS[kind]) throw new Error(`${kind} 는 고칠 수 없는 형식입니다`);
  for (const r of replacements) {
    if (!r.find) throw new Error('찾을 글자가 비었습니다');
    if (/[\r\n]/.test(r.find) || /[\r\n]/.test(r.replace ?? '')) throw new Error(`찾을·바꿀 글자에 줄바꿈을 넣을 수 없습니다: ${r.find}`);
  }
  if (recolor) for (const c of [...(recolor.from ?? []), ...(recolor.to ? [recolor.to] : [])]) if (!HEX.test(c)) throw new Error(`색은 #RRGGBB 꼴로 주세요: ${c}`);
  const zip = await JSZip.loadAsync(bytes);
  const { tag } = TEXT_PARTS[kind];
  const before = await nodeTexts(zip, kind);
  const result = hasExpectedCounts(replacements)
    ? await checkedZipReplacements(zip, before.names, tag, replacements)
    : await uncheckedZipReplacements(zip, kind, before, tag, replacements);
  const after = result.after ?? await nodeTexts(zip, kind);
  const recolored = recolor ? await recolorZip(zip, kind, recolor) : null;
  const out = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: kind === 'hwpx' ? 'application/hwp+zip' : undefined });
  // hwpx 는 mimetype 이 첫 항목·무압축이어야 한글이 연다 — JSZip 은 원래 순서를 지키고, 압축 방식은 아래에서 맞춘다
  const fixed = kind === 'hwpx' ? await storeMimetype(out, fixedDate) : out;
  return {
    bytes: fixed,
    counts: result.counts,
    crossRun: result.crossRun,
    recolored,
    textBefore: before.per.flat().join('\n'),
    textAfter: after.per.flat().join('\n'),
  };
}

// 같은 입력이면 같은 바이트 — 항목 날짜는 원본 것을 그대로 둔다(fixedDate 를 주면 모두 그 날짜).
// 로컬(PC)과 원격 작업자가 같은 결과를 내는지 sha256 으로 맞춰 보려면 결과가 실행 시각에 따라 달라지면 안 된다.
async function storeMimetype(u8, fixedDate) {
  const zip = await JSZip.loadAsync(u8);
  const m = zip.file('mimetype');
  if (!m) return u8;
  const names = Object.keys(zip.files);
  const fresh = new JSZip();
  const when = (f) => fixedDate ?? f.date;
  fresh.file('mimetype', await m.async('uint8array'), { compression: 'STORE', date: when(m), createFolders: false });
  for (const n of names) {
    if (n === 'mimetype') continue;
    const f = zip.files[n];
    if (f.dir) { fresh.file(n, null, { dir: true, date: when(f) }); continue; }
    fresh.file(n, await f.async('uint8array'), { compression: 'DEFLATE', date: when(f), createFolders: false });
  }
  return fresh.generateAsync({ type: 'uint8array' });
}

/**
 * 모든 형식의 고치기 입구. hwp 는 기본으로 hwp 그대로 바로 고친다(hwpMode 'native').
 * 바로 고칠 수 없으면(암호·배포용·읽을 수 없는 기록 등) hwpx 로 옮겨 고친 뒤 hwp 로 다시 쓰고 그 사실을 warnings 에 적는다.
 * saveAs:"hwpx" 면 hwpx 로 옮겨 고친다. hwpMode 'roundtrip' 은 시험용(늘 옮겨 고침).
 * 돌려줌 { bytes, outKind, counts, crossRun, recolored, losses[], warnings[], converted, native, changedStreams? }
 */
export async function editDocument(bytes, kind, { replacements, recolor, saveAs, hwpMode = 'native' } = {}) {
  if (kind === 'pdf') throw new Error('pdf 는 고치지 않습니다. 원본(hwp·docx 등)을 주세요');
  const warnings = [];
  let src = bytes;
  let zipKind = kind;
  let converted = false;
  const outKind = saveAs ?? kind;
  if (outKind !== kind && !(kind === 'hwp' && outKind === 'hwpx') && !(kind === 'hwpx' && outKind === 'hwp')) throw new Error(`${kind} 를 ${outKind} 로는 저장하지 않습니다`);
  if (kind === 'hwp' && outKind === 'hwp' && hwpMode === 'native') {
    try {
      const r = editHwpNative(bytes, { replacements, recolor });
      return { ...r, outKind: 'hwp', losses: [], warnings: r.warnings.map(sanitizeReason), converted: false, native: true };
    } catch (e) {
      if (!(e instanceof NativeUnsupported)) throw e;
      warnings.push(`hwp 를 바로 고치지 못해(${sanitizeReason(e.message)}) hwpx 로 옮겨 고친 뒤 hwp 로 다시 썼습니다. 쪽 수·문서 정보가 바뀔 수 있습니다.`);
    }
  }
  if (kind === 'hwp') {
    const k = await loadKordoc();
    let c;
    try {
      c = await k.convertToHwpx(bytes, { engine: 'kordoc' });
    } catch (e) {
      throw new Error(`hwp 를 서식 그대로 hwpx 로 옮기지 못해 고치지 않았습니다: ${sanitizeReason(e instanceof Error ? e.message : String(e))}. 한글에서 hwpx 로 저장해 다시 주세요`);
    }
    if (c.mode !== 'preserve') throw new Error('hwp 를 서식 그대로 옮기지 못했습니다(글·표만 옮겨짐). 고치면 모양이 바뀌므로 멈췄습니다. 한글에서 hwpx 로 저장해 다시 주세요');
    warnings.push(...(c.warnings ?? []).map(sanitizeReason));
    src = new Uint8Array(c.data);
    zipKind = 'hwpx';
    converted = true;
  }
  // hwp 를 옮긴 hwpx 는 항목 날짜가 옮긴 시각이라, 결과가 매번 달라지지 않게 날짜를 하나로 고정한다
  const r = await editZipDocument(src, zipKind, { replacements, recolor, fixedDate: converted ? FIXED_ZIP_DATE : undefined });
  let out = r.bytes;
  const losses = [];
  if (outKind === 'hwp') {
    const k = await loadKordoc();
    const w = [];
    out = await k.hwpxToHwp(out, { warnings: w });
    for (const x of w) losses.push(sanitizeReason(typeof x === 'string' ? x : x?.message ?? JSON.stringify(x)));
  }
  return { ...r, bytes: out, outKind, losses, warnings, converted, native: false };
}
