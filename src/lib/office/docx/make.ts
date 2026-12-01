// 마크다운 → 워드(docx). 한글 변환(md-hwpx)과 같은 파서(office/md/parse)를 쓰고 쓰는 쪽(writer)만 새로 짰다.
// 서식은 한글 프리셋과 같게 맞춘다 — 휴먼명조, 본문 12pt, 제목 16·14·12·12pt, 여백·쪽번호 「- N -」.
// 줄간격은 고정값(exact)이다. 한글의 비율 줄간격(160%·200%)을 글자 크기에 곱한 pt 로 바꿔 넣는다
//   (워드의 비율 줄간격은 글꼴 높이로 계산해 한글로 다시 열면 크게 벌어진다).
// 생성 규칙은 docs/office-generation-rules.md D1~D10(XSD 요소 순서·폴더 항목 없음·pgSz·dxa 표 폭·shd clear·numPr·br·keepNext).
// fs·네트워크 없음. jszip 만 쓴다.
import JSZip from 'jszip';
import { CASE_FULL, CASE_SPLIT, fitWidths, parseMarkdown, type CellAlign, type MdItem, type MdPreset } from '../md/parse';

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
  bytes: Uint8Array;
  headings: number;
  paragraphs: number;
  tables: number;
  listItems: number;
  warnings: string[];
}

const FONT = '휴먼명조';
const BODY_PT = 12;
const TABLE_PT = 10;
const TABLE_RATIO = 150;
const HEAD_PT: Record<'h1' | 'h2' | 'h3' | 'h4', number> = { h1: 16, h2: 14, h3: 12, h4: 12 };
/** 제목 앞·뒤 간격(pt) — md-hwpx HEAD_SPACE 와 같은 값 */
const HEAD_SPACE: Record<'h1' | 'h2' | 'h3' | 'h4', [number, number]> = { h1: [16, 6], h2: [12, 3], h3: [8, 0], h4: [6, 0] };
const PRESET: Record<MdPreset, { ratio: number; top: number; bottom: number; side: number }> = {
  // 한글 여백(HWPUNIT, 1/7200 인치) ÷ 5 = twip(1/1440 인치). 5670 → 1134(20mm), 12758 → 2552(45mm), 8505 → 1701(30mm)
  internal: { ratio: 160, top: 1134, bottom: 1134, side: 1134 },
  tribunal: { ratio: 200, top: 2552, bottom: 1701, side: 1134 },
};
const A4 = { w: 11906, h: 16838 };
const HEAD_FOOT = 850; // 머리말·꼬리말 거리 15mm(한글 4252)
const INDENT_PER_SPACE = 120; // 원고 앞 공백 1칸 = 12pt 글자 반 칸
const HEAD_FILL = 'D9D9D9';
const CELL_PAD = 108; // 워드 기본 칸 좌우 여백(twip)

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** 제어 문자 제거·줄바꿈은 빈칸으로(w:t 안에 줄바꿈을 넣지 않는다, D7)·XML 이스케이프 */
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
const lineOf = (pt: number, ratio: number) => Math.round(pt * ratio * 0.2); // pt × 비율% × 20twip/pt
const tw = (pt: number) => Math.round(pt * 20);

/** **굵게**·판례 번호를 굵은 런으로, <br> 은 w:br 로 */
function runsXml(text: string, bold = false): string {
  const out: string[] = [];
  const r = (inner: string, b: boolean) => `<w:r>${b ? '<w:rPr><w:b/></w:rPr>' : ''}${inner}</w:r>`;
  for (const seg of text.split(/(<br\s*\/?>)/i)) {
    if (!seg) continue;
    if (/^<br\s*\/?>$/i.test(seg)) {
      out.push(r('<w:br/>', bold));
      continue;
    }
    for (const part of seg.split(/(\*\*.+?\*\*)/)) {
      if (!part) continue;
      if (part.length >= 4 && part.startsWith('**') && part.endsWith('**')) {
        out.push(r(`<w:t xml:space="preserve">${esc(part.slice(2, -2))}</w:t>`, true));
        continue;
      }
      for (const sp of part.split(CASE_SPLIT)) if (sp) out.push(r(`<w:t xml:space="preserve">${esc(sp)}</w:t>`, bold || CASE_FULL.test(sp)));
    }
  }
  return out.join('');
}

function para(runs: string, ppr = ''): string {
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${runs}</w:p>`;
}

function tableXml(item: Extract<MdItem, { kind: 'table' }>, usable: number): string {
  const n = Math.max(...item.rows.map((r) => r.length));
  const rows = item.rows.map((r) => Array.from({ length: n }, (_, j) => r[j] ?? ''));
  const widths = fitWidths(rows, usable, tw(TABLE_PT) / 2, CELL_PAD * 2 + 40, item.dashes);
  widths[n - 1] += usable - widths.reduce((s, x) => s + x, 0);
  const head = item.headRows ?? 1;
  const jc: Record<CellAlign, string> = { LEFT: 'left', CENTER: 'center', RIGHT: 'right' };
  const border = (k: string) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  const tblPr =
    `<w:tblPr><w:tblW w:w="${usable}" w:type="dxa"/>` +
    `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/></w:tblPr>`;
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const trs = rows.map((cells, ri) => {
    const isHead = ri < head;
    const trPr = `<w:trPr><w:cantSplit/>${isHead ? '<w:tblHeader/>' : ''}</w:trPr>`;
    const tcs = cells.map((c, ci) => {
      const tcPr = `<w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/>${isHead ? `<w:shd w:val="clear" w:color="auto" w:fill="${HEAD_FILL}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>`;
      const align = isHead ? 'center' : jc[item.aligns[ci] ?? 'LEFT'];
      return `<w:tc>${tcPr}${para(runsXml(c, isHead), `<w:pStyle w:val="TableText"/><w:jc w:val="${align}"/>`)}</w:tc>`;
    });
    return `<w:tr>${trPr}${tcs.join('')}</w:tr>`;
  });
  return `<w:tbl>${tblPr}${grid}${trs.join('')}</w:tbl>`;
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
  return (
    XML +
    `<w:styles xmlns:w="${W_NS}">` +
    `<w:docDefaults><w:rPrDefault><w:rPr>${rFonts}<w:sz w:val="${BODY_PT * 2}"/><w:szCs w:val="${BODY_PT * 2}"/><w:lang w:val="ko-KR" w:eastAsia="ko-KR" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="${lineOf(BODY_PT, ratio)}" w:lineRule="exact"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="both"/></w:pPr></w:style>` +
    heading('h1', 1) +
    heading('h2', 2) +
    heading('h3', 3) +
    heading('h4', 4) +
    `<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="Table Text"/><w:basedOn w:val="Normal"/>` +
    `<w:pPr><w:spacing w:after="0" w:line="${lineOf(TABLE_PT, TABLE_RATIO)}" w:lineRule="exact"/></w:pPr><w:rPr><w:sz w:val="${TABLE_PT * 2}"/><w:szCs w:val="${TABLE_PT * 2}"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr></w:style>` +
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

export async function makeDocx(md: string, s: DocxMakeSettings = {}): Promise<DocxMakeResult> {
  const preset = s.preset ?? 'internal';
  const p = PRESET[preset];
  const land = s.orientation === 'landscape';
  const pageW = land ? A4.h : A4.w;
  const pageH = land ? A4.w : A4.h;
  const usable = pageW - p.side * 2;
  const footer = s.footer !== false;
  const items = parseMarkdown(md, { pageBreak: s.pageBreak, features: { image: true, table: { width: 'fit' } } });

  const warnings: string[] = [];
  const body: string[] = [];
  let headings = 0;
  let tables = 0;
  let listItems = 0;
  let images = 0;
  let merges = 0;
  for (const x of items) {
    const first = body.length === 0;
    switch (x.kind) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4': {
        headings++;
        const lvl = Number(x.kind.slice(1));
        body.push(para(runsXml(x.text), `<w:pStyle w:val="Heading${lvl}"/>${x.pageBreak && !first ? '<w:pageBreakBefore/>' : ''}`));
        break;
      }
      case 'table': {
        tables++;
        if (x.rows.some((r) => r.some((c) => c === '^' || c === '<'))) merges++;
        body.push(tableXml(x, usable));
        break;
      }
      case 'list':
      case 'body': {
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
      case 'quote':
        body.push(para(runsXml(x.text), `<w:ind w:left="${4 * INDENT_PER_SPACE}"/>`));
        break;
      case 'image':
        images++;
        body.push(para(runsXml(`[그림] ${x.text}`)));
        break;
      default:
        body.push('<w:p/>');
    }
  }
  if (images) warnings.push(`그림 ${images}개는 넣지 않고 캡션 글자만 남겼습니다(워드 그림은 아직 지원하지 않음).`);
  if (merges) warnings.push(`표 ${merges}개에 병합 표시(^ <)가 있습니다. 칸을 합치지 않고 글자 그대로 두었습니다.`);

  const sect =
    `<w:sectPr>${footer ? '<w:footerReference w:type="default" r:id="rId3"/>' : ''}` +
    `<w:pgSz w:w="${pageW}" w:h="${pageH}"${land ? ' w:orient="landscape"' : ''}/>` +
    `<w:pgMar w:top="${p.top}" w:right="${p.side}" w:bottom="${p.bottom}" w:left="${p.side}" w:header="${HEAD_FOOT}" w:footer="${HEAD_FOOT}" w:gutter="0"/></w:sectPr>`;
  const docXml = XML + `<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${body.join('')}${sect}</w:body></w:document>`;
  const leftover = [...docXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].some((m) => m[1].includes('**'));
  if (leftover) warnings.push('짝이 맞지 않는 ** 가 글자로 남았습니다.');

  const rels =
    XML +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${R_NS}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId2" Type="${R_NS}/numbering" Target="numbering.xml"/>` +
    (footer ? `<Relationship Id="rId3" Type="${R_NS}/footer" Target="footer1.xml"/>` : '') +
    `</Relationships>`;
  const ct =
    XML +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>` +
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
  if (footer) put('word/footer1.xml', FOOTER);
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const paragraphs = items.filter((x) => x.kind !== 'table').length;
  return { bytes, headings, paragraphs, tables, listItems, warnings };
}

