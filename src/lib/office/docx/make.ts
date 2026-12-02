// 마크다운 → 워드(docx). 한글 변환(md-hwpx)과 같은 파서(office/md/parse)를 쓰고 쓰는 쪽(writer)만 새로 짰다.
// 서식은 한글 프리셋과 같게 맞춘다 — 휴먼명조, 본문 12pt, 제목 16·14·12·12pt, 여백·쪽번호 「- N -」.
// 줄간격은 고정값(exact)이다. 한글의 비율 줄간격(160%·200%)을 글자 크기에 곱한 pt 로 바꿔 넣는다
//   (워드의 비율 줄간격은 글꼴 높이로 계산해 한글로 다시 열면 크게 벌어진다).
// 생성 규칙은 docs/office-generation-rules.md D1~D10(XSD 요소 순서·폴더 항목 없음·pgSz·dxa 표 폭·shd clear·numPr·br·keepNext).
// fs·네트워크 없음. jszip 만 쓴다.
import JSZip from 'jszip';
import { CASE_FULL, CASE_SPLIT, fitWidths, LITERAL_MARK, maxOf, parseMarkdown, type CellAlign, type MdItem, type MdPreset } from '../md/parse';

export type DocxOrientation = 'portrait' | 'landscape';

export interface DocxMakeSettings {
  /** internal = 내부 문서(줄간격 160%·여백 20mm) / tribunal = 법원·위원회 제출(줄간격 200%·위 45·아래 30mm). 기본 internal */
  preset?: MdPreset;
  /** 용지 방향. 기본 portrait(A4 세로) */
  orientation?: DocxOrientation;
  /** 로마숫자(Ⅰ~Ⅹ)로 시작하는 ## 앞에서 쪽을 나눈다. 기본 true */
  pageBreak?: boolean;
  /** 아래 가운데 「- N -」 쪽번호. 기본 true */
  footer?: boolean;
}

export interface DocxMakeResult {
  ok: true;
  bytes: Uint8Array;
  headings: number;
  /** 본문·목록 문단 수(한글 요약 mdHwpxSummary 의 paragraphs 와 같은 기준) */
  paragraphs: number;
  tables: number;
  listItems: number;
  warnings: string[];
}
export interface DocxMakeFailure {
  ok: false;
  code: 'INVALID_ARGS' | 'UNSUPPORTED_INPUT' | 'WORKLOAD_TOO_LARGE';
  message: string;
  details?: unknown;
}

const FONT = '휴먼명조';
const BODY_PT = 12;
const TABLE_PT = 10;
/** 7열 이상 표는 한글 경로처럼 8pt(md-hwpx 글자 모양 15/16) */
const WIDE_TABLE_PT = 8;
const WIDE_TABLE_COLS = 7;
const TABLE_RATIO = 150;
/** 워드 표 열 상한(Word 는 63열까지) */
export const MAX_TABLE_COLS = 63;
const HEAD_PT: Record<'h1' | 'h2' | 'h3' | 'h4', number> = { h1: 16, h2: 14, h3: 12, h4: 12 };
/** 제목 앞·뒤 간격(pt) — md-hwpx HEAD_SPACE 와 같은 값 */
const HEAD_SPACE: Record<'h1' | 'h2' | 'h3' | 'h4', [number, number]> = { h1: [16, 6], h2: [12, 3], h3: [8, 0], h4: [6, 0] };
/** 본문 문단 앞 간격 — 한글 문단 모양 20 의 prev 85(HWPUNIT 1/100pt) = 0.85pt ≈ 17twip */
const BODY_BEFORE = 17;
// 한글 쪽 모델: 본문은 「위쪽 여백 + 머리말 띠(4252)」 아래에서 시작하고 「아래쪽 여백 + 꼬리말 띠(4252)」 위에서 끝난다.
// 워드는 pgMar top/bottom 이 본문까지, header/footer 가 쪽 끝에서 머리말·꼬리말까지라 → 본문 = 여백+띠, 꼬리말 거리 = 여백.
// HWPUNIT(1/7200 인치) ÷ 5 = twip(1/1440 인치). 5670+4252 → 1984, 12758+4252 → 3402, 8505+4252 → 2551
const BAND = 4252;
const hw = (u: number) => Math.round(u / 5);
const PRESET: Record<MdPreset, { ratio: number; top: number; bottom: number; side: number; header: number; footer: number }> = {
  internal: { ratio: 160, top: hw(5670 + BAND), bottom: hw(5670 + BAND), side: hw(5670), header: hw(5670), footer: hw(5670) },
  tribunal: { ratio: 200, top: hw(12758 + BAND), bottom: hw(8505 + BAND), side: hw(5670), header: hw(12758), footer: hw(8505) },
};
const A4 = { w: 11906, h: 16838 };
const INDENT_PER_SPACE = 120; // 원고 앞 공백 1칸 = 12pt 글자 반 칸
const HEAD_FILL = 'D9D9D9';
const CELL_PAD = 108; // 워드 기본 칸 좌우 여백(twip)

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** 결과물에 글자로 남으면 옮기지 못한 표시다(한글 요약 leftovers 와 같은 취지) */
const LEFTOVER_MARKS = ['**', '](', '<u>', '~~', '`', '<table', '<tr', '<td', '<th', '<img'];

/** XML 1.0 에 못 넣는 글자(제어 문자·U+FFFE/FFFF·짝 없는 서로게이트) 제거, 줄바꿈은 빈칸으로(D7), 이스케이프 */
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
const lineOf = (pt: number, ratio: number) => Math.round(pt * ratio * 0.2); // pt × 비율% × 20twip/pt
const tw = (pt: number) => Math.round(pt * 20);
const BR = /(<br\s*\/?>)/i;

/** **굵게**·판례 번호를 굵은 런으로, <br> 은 w:br 로. 굵게가 <br> 을 넘어도 짝을 먼저 찾는다 */
function runsXml(text: string, bold = false): string {
  const out: string[] = [];
  const r = (inner: string, b: boolean) => `<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}${inner}</w:r>`;
  const plain = (seg: string, b: boolean) => {
    for (const piece of seg.split(BR)) {
      if (!piece) continue;
      if (BR.test(piece) && /^<br\s*\/?>$/i.test(piece)) {
        out.push(r('<w:br/>', b));
        continue;
      }
      if (b) out.push(r(`<w:t xml:space="preserve">${esc(piece)}</w:t>`, true));
      else for (const sp of piece.split(CASE_SPLIT)) if (sp) out.push(r(`<w:t xml:space="preserve">${esc(sp)}</w:t>`, CASE_FULL.test(sp)));
    }
  };
  for (const part of text.split(/(\*\*[\s\S]+?\*\*)/)) {
    if (!part) continue;
    if (part.length >= 4 && part.startsWith('**') && part.endsWith('**')) plain(part.slice(2, -2), true);
    else plain(part, bold);
  }
  return out.join('');
}

function para(runs: string, ppr = ''): string {
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${runs}</w:p>`;
}

/** 칸 글자 — 파서가 원고 「<」「^」 앞에 붙인 보이지 않는 표지를 떼고, HTML 병합 표시(표지 없는 「<」「^」)는 빈 칸으로 */
function cellText(c: string, html: boolean): { text: string; merged: boolean } {
  if (c.startsWith(LITERAL_MARK)) return { text: c.slice(LITERAL_MARK.length), merged: false };
  if (html && (c === '<' || c === '^')) return { text: '', merged: true };
  return { text: c, merged: false };
}

function tableXml(item: Extract<MdItem, { kind: 'table' }>, n: number, usable: number): { xml: string; merged: number } {
  const wide = n >= WIDE_TABLE_COLS;
  const pt = wide ? WIDE_TABLE_PT : TABLE_PT;
  const rows = item.rows.map((r) => Array.from({ length: n }, (_, j) => r[j] ?? ''));
  const widths = fitWidths(rows, usable, tw(pt) / 2, CELL_PAD * 2 + 40, item.dashes);
  widths[n - 1] += usable - widths.reduce((s, x) => s + x, 0);
  const head = item.headRows ?? 1;
  const jc: Record<CellAlign, string> = { LEFT: 'left', CENTER: 'center', RIGHT: 'right' };
  const border = (k: string) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  const tblPr =
    `<w:tblPr><w:tblW w:w="${usable}" w:type="dxa"/>` +
    `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/></w:tblPr>`;
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  let merged = 0;
  const style = wide ? 'TableTextSmall' : 'TableText';
  const trs = rows.map((cells, ri) => {
    const isHead = ri < head;
    // 행 나누기는 막지 않는다 — 쪽보다 긴 행이 잘리지 않게(한글 경로 기본 CELL 과 같다). 머리행만 쪽마다 반복
    const trPr = isHead ? '<w:trPr><w:tblHeader/></w:trPr>' : '';
    const tcs = cells.map((c, ci) => {
      const t = cellText(c, item.html === true);
      if (t.merged) merged++;
      const tcPr = `<w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>${isHead ? `<w:shd w:val="clear" w:color="auto" w:fill="${HEAD_FILL}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>`;
      const align = isHead ? 'center' : jc[item.aligns[ci] ?? 'LEFT'];
      return `<w:tc>${tcPr}${para(runsXml(t.text, isHead), `<w:pStyle w:val="${style}"/><w:jc w:val="${align}"/>`)}</w:tc>`;
    });
    return `<w:tr>${trPr}${tcs.join('')}</w:tr>`;
  });
  return { xml: `<w:tbl>${tblPr}${grid}${trs.join('')}</w:tbl>`, merged };
}

function stylesXml(preset: MdPreset): string {
  const { ratio } = PRESET[preset];
  const rFonts = `<w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/>`;
  const heading = (k: 'h1' | 'h2' | 'h3' | 'h4', lvl: number) => {
    const [before, after] = HEAD_SPACE[k];
    return (
      `<w:style w:type="paragraph" w:styleId="Heading${lvl}"><w:name w:val="heading ${lvl}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>` +
      `<w:pPr><w:keepNext/><w:spacing w:before="${tw(before)}" w:after="${tw(after)}" w:line="${lineOf(HEAD_PT[k], ratio)}" w:lineRule="exact"/><w:jc w:val="${lvl === 1 ? 'center' : 'left'}"/><w:outlineLvl w:val="${lvl - 1}"/></w:pPr>` +
      `<w:rPr><w:b/><w:bCs/><w:sz w:val="${HEAD_PT[k] * 2}"/><w:szCs w:val="${HEAD_PT[k] * 2}"/></w:rPr></w:style>`
    );
  };
  const tableStyle = (id: string, name: string, pt: number) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>` +
    `<w:pPr><w:spacing w:before="0" w:after="0" w:line="${lineOf(pt, TABLE_RATIO)}" w:lineRule="exact"/></w:pPr><w:rPr><w:sz w:val="${pt * 2}"/><w:szCs w:val="${pt * 2}"/></w:rPr></w:style>`;
  return (
    XML +
    `<w:styles xmlns:w="${W_NS}">` +
    `<w:docDefaults><w:rPrDefault><w:rPr>${rFonts}<w:sz w:val="${BODY_PT * 2}"/><w:szCs w:val="${BODY_PT * 2}"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="${lineOf(BODY_PT, ratio)}" w:lineRule="exact"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="${BODY_BEFORE}"/><w:jc w:val="both"/></w:pPr></w:style>` +
    heading('h1', 1) +
    heading('h2', 2) +
    heading('h3', 3) +
    heading('h4', 4) +
    tableStyle('TableText', 'Table Text', TABLE_PT) +
    tableStyle('TableTextSmall', 'Table Text Small', WIDE_TABLE_PT) +
    `<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="0"/><w:jc w:val="center"/></w:pPr></w:style>` +
    `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/>` +
    `<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="${CELL_PAD}" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="${CELL_PAD}" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
    `</w:styles>`
  );
}

const NUMBERING =
  XML +
  `<w:numbering xmlns:w="${W_NS}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>` +
  `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="-"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="480" w:hanging="240"/></w:pPr></w:lvl>` +
  `</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

const FOOTER =
  XML +
  `<w:ftr xmlns:w="${W_NS}"><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr>` +
  `<w:r><w:t xml:space="preserve">- </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t xml:space="preserve"> -</w:t></w:r></w:p></w:ftr>`;

/** 호환 모드(Word 2007 동작)로 열리지 않게 — 15 = Word 2013 이후 */
const SETTINGS =
  XML +
  `<w:settings xmlns:w="${W_NS}"><w:defaultTabStop w:val="800"/><w:characterSpacingControl w:val="doNotCompress"/>` +
  `<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

/** 휴먼명조가 없는 PC 에서 워드가 고를 대체 글꼴(바탕) */
const FONT_TABLE =
  XML +
  `<w:fonts xmlns:w="${W_NS}"><w:font w:name="${FONT}"><w:altName w:val="바탕"/><w:charset w:val="81"/><w:family w:val="roman"/><w:pitch w:val="variable"/></w:font></w:fonts>`;

export async function makeDocx(md: string, s: DocxMakeSettings = {}, maxCells = Infinity): Promise<DocxMakeResult | DocxMakeFailure> {
  const preset = s.preset ?? 'internal';
  const p = PRESET[preset];
  const land = s.orientation === 'landscape';
  const pageW = land ? A4.h : A4.w;
  const pageH = land ? A4.w : A4.h;
  const usable = pageW - p.side * 2;
  const footer = s.footer !== false;
  const items = parseMarkdown(md.replace(/^﻿/, ''), { pageBreak: s.pageBreak, features: { image: true, table: { width: 'fit' } } });

  // 작업량 — 격자를 채우기 전에 열 수·칸 수를 센다
  let cells = 0;
  const cols = new Map<MdItem, number>();
  for (const x of items) {
    if (x.kind !== 'table') continue;
    const n = maxOf(
      x.rows.map((r) => r.length),
      0,
    );
    if (n > MAX_TABLE_COLS) return { ok: false, code: 'UNSUPPORTED_INPUT', message: `워드 표는 ${MAX_TABLE_COLS}열까지입니다(${n}열 표가 있습니다).`, details: { columns: n } };
    cols.set(x, n);
    cells += n * x.rows.length;
    if (cells > maxCells) return { ok: false, code: 'WORKLOAD_TOO_LARGE', message: `표 칸이 한도 ${maxCells} 개를 넘습니다.`, details: { cells } };
  }
  if (!items.some((x) => x.kind !== 'empty')) return { ok: false, code: 'INVALID_ARGS', message: '문서로 옮길 내용이 없습니다.' };

  const warnings: string[] = [];
  const body: string[] = [];
  let headings = 0;
  let tables = 0;
  let listItems = 0;
  let paragraphs = 0;
  let images = 0;
  let merged = 0;
  let prevTable = false;
  for (const x of items) {
    const first = body.length === 0;
    // 표 두 개가 문단 없이 붙으면 워드가 한 표로 합쳐 연다 — 사이에 빈 문단
    if (x.kind === 'table' && prevTable) body.push('<w:p><w:pPr><w:spacing w:before="0"/></w:pPr></w:p>');
    prevTable = x.kind === 'table';
    switch (x.kind) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4': {
        headings++;
        const lvl = Number(x.kind.slice(1));
        const brk = x.pageBreak && !first;
        // 문서 첫 줄·새 쪽 첫 제목은 앞 간격 0(한글 경로와 같다)
        body.push(para(runsXml(x.text), `<w:pStyle w:val="Heading${lvl}"/>${brk ? '<w:pageBreakBefore/>' : ''}${first || brk ? '<w:spacing w:before="0"/>' : ''}`));
        break;
      }
      case 'table': {
        tables++;
        const t = tableXml(x, cols.get(x)!, usable);
        merged += t.merged;
        body.push(t.xml);
        break;
      }
      case 'list':
      case 'body':
      case 'quote': {
        // quote 는 parseMarkdown 에 features.quote 를 주지 않아 지금은 나오지 않는다(한글 기본 출력과 같게 > 를 글자로 둔다)
        paragraphs++;
        const lead = x.text.length - x.text.trimStart().length;
        const t = x.text.trimStart();
        const bullet = x.kind === 'list' && /^-\s+/.test(t);
        if (x.kind === 'list') listItems++;
        if (bullet) body.push(para(runsXml(t.replace(/^-\s+/, '')), '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'));
        else if (x.kind === 'list') body.push(para(runsXml(t), `<w:ind w:left="${lead * INDENT_PER_SPACE}"/>`));
        else body.push(para(runsXml(t), lead ? `<w:ind w:firstLine="${lead * INDENT_PER_SPACE}"/>` : ''));
        break;
      }
      case 'sig':
        body.push(para(runsXml(x.text), '<w:jc w:val="right"/>'));
        break;
      case 'image':
        images++;
        body.push(para(runsXml(x.text ? `[그림] ${x.text}` : '[그림]')));
        break;
      default:
        body.push('<w:p/>');
    }
  }
  if (images) warnings.push(`그림 ${images}개는 넣지 않고 캡션 글자만 남겼습니다(워드 그림은 아직 지원하지 않음).`);
  if (merged) warnings.push(`HTML 표의 병합 칸 ${merged}개를 합치지 않고 빈 칸으로 두었습니다(워드 병합은 아직 지원하지 않음).`);

  const sect =
    `<w:sectPr>${footer ? '<w:footerReference w:type="default" r:id="rId3"/>' : ''}` +
    `<w:pgSz w:w="${pageW}" w:h="${pageH}"${land ? ' w:orient="landscape"' : ''}/>` +
    `<w:pgMar w:top="${p.top}" w:right="${p.side}" w:bottom="${p.bottom}" w:left="${p.side}" w:header="${p.header}" w:footer="${p.footer}" w:gutter="0"/></w:sectPr>`;
  const docXml = XML + `<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${body.join('')}${sect}</w:body></w:document>`;
  const texts = [...docXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).join('\n');
  const left = LEFTOVER_MARKS.filter((m) => texts.includes(m));
  if (left.length) warnings.push(`옮기지 못한 마크다운·HTML 표시가 글자로 남았습니다: ${left.join(' ')}`);

  const rels =
    XML +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${R_NS}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId2" Type="${R_NS}/numbering" Target="numbering.xml"/>` +
    (footer ? `<Relationship Id="rId3" Type="${R_NS}/footer" Target="footer1.xml"/>` : '') +
    `<Relationship Id="rId4" Type="${R_NS}/settings" Target="settings.xml"/>` +
    `<Relationship Id="rId5" Type="${R_NS}/fontTable" Target="fontTable.xml"/>` +
    `</Relationships>`;
  const ct =
    XML +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>` +
    `<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>` +
    `<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>` +
    (footer ? `<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>` : '') +
    `</Types>`;

  const zip = new JSZip();
  const put = (n: string, d: string) => zip.file(n, d, { createFolders: false });
  put('[Content_Types].xml', ct);
  put('_rels/.rels', XML + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R_NS}/officeDocument" Target="word/document.xml"/></Relationships>`);
  put('word/document.xml', docXml);
  put('word/_rels/document.xml.rels', rels);
  put('word/styles.xml', stylesXml(preset));
  put('word/numbering.xml', NUMBERING);
  put('word/settings.xml', SETTINGS);
  put('word/fontTable.xml', FONT_TABLE);
  if (footer) put('word/footer1.xml', FOOTER);
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { ok: true, bytes, headings, paragraphs, tables, listItems, warnings };
}
