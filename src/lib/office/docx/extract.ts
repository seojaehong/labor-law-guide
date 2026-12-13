// DOCX 읽기(D7) — 본문 문단·표 글자를 문서 순서대로, 그리고 글자로 바꾸면 사라지는 표시를 센다.
// 사라지는 표시 = 변경 추적(삽입·삭제·이동)·취소선·글자색·형광펜/음영·메모·각주. 하나라도 있으면 경고 문구를 붙인다
//   (취소선이 지워진 채 「남은 글」로 읽혀 결론이 뒤집힌 사고가 계기다).
// 글자 규칙: 삽입·이동 뒤 글은 넣고, 삭제·이동 앞 글(w:delText·w:moveFrom)은 뺀다. mc:Fallback 은 Choice 와 같은 글이라 건너뛴다.
// 정규식은 태그 하나씩 끊어 읽는 선형 스캐너만 쓴다(중첩 짝 맞추기 정규식은 역추적이 터진다 — #334 G4).
// fs·네트워크 없음(바이트 입력). 주민번호 가림은 이 층이 아니라 MCP 층에서 한다(pptx.extract 와 같다).
import { DEFAULT_LIMITS, readZipGuarded, type Limits } from '../limits';

export type DocxBlock = { kind: 'p'; style?: string; text: string } | { kind: 'table'; rows: string[][] };

export interface DocxMarks {
  insertions: number;
  deletions: number;
  moves: number;
  /** 취소선(직접 서식 + 런·문단 스타일)이 걸린 글자 런 수 */
  strike: number;
  /** 검정·자동이 아닌 글자색 런 수(하이퍼링크 안 런 제외) */
  colored: number;
  /** 형광펜·글자 음영 런 수 */
  highlighted: number;
  comments: number;
  footnotes: number;
}

export interface DocxExtractResult {
  ok: boolean;
  needsReview?: boolean;
  code?: 'UNSUPPORTED_INPUT' | 'INPUT_TOO_LARGE' | 'ZIP_TOO_LARGE' | 'WORKLOAD_TOO_LARGE';
  reason?: string;
  blocks: DocxBlock[];
  marks: DocxMarks;
  warnings: string[];
}

const noMarks = (): DocxMarks => ({ insertions: 0, deletions: 0, moves: 0, strike: 0, colored: 0, highlighted: 0, comments: 0, footnotes: 0 });
const fail = (code: NonNullable<DocxExtractResult['code']>, reason: string): DocxExtractResult => ({
  ok: false,
  ...(code === 'UNSUPPORTED_INPUT' ? { needsReview: true } : {}),
  code,
  reason,
  blocks: [],
  marks: noMarks(),
  warnings: [],
});

function decodeXml(s: string): string {
  if (!s.includes('&')) return s;
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

type Tok = { text: string } | { name: string; attrs: string; close: boolean; self: boolean };

/** 태그·글 조각을 차례로 낸다. 정규식은 「<」부터 「>」까지 한 번에 끝나는 꼴뿐이라 선형이다 */
function* tokens(xml: string): Generator<Tok> {
  const re = /<([^>]*)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    if (m[2] !== undefined) {
      yield { text: m[2] };
      continue;
    }
    const raw = m[1];
    if (!raw || raw[0] === '?' || raw[0] === '!') continue;
    const close = raw[0] === '/';
    const self = !close && raw.endsWith('/');
    const body = close ? raw.slice(1) : self ? raw.slice(0, -1) : raw;
    // Plain runs account for most tokens in long documents.
    if (body === 'w:r' || body === 'w:t' || body === 'w:p') {
      yield { name: body, attrs: '', close, self };
      continue;
    }
    const sp = body.search(/[\s/]/);
    const name = sp < 0 ? body.trim() : body.slice(0, sp);
    yield { name, attrs: sp < 0 ? '' : body.slice(sp), close, self };
  }
}

function attr(attrs: string, name: string): string | undefined {
  const i = attrs.indexOf(` ${name}="`);
  const j = i < 0 ? attrs.indexOf(`\t${name}="`) : i;
  const k = j < 0 ? attrs.indexOf(`\n${name}="`) : j;
  if (k < 0) return undefined;
  const start = k + name.length + 3;
  const end = attrs.indexOf('"', start);
  return end < 0 ? undefined : decodeXml(attrs.slice(start, end));
}

/** on/off 속성 — 값이 없거나 true·1·on 이면 켜짐 */
const isOn = (attrs: string) => {
  const v = attr(attrs, 'w:val');
  return v === undefined || !/^(false|0|off)$/i.test(v);
};

interface StyleInfo {
  names: Map<string, string>;
  /** 스타일 id → 취소선 값(basedOn 사슬에서 처음 만난 값). 사슬 어디에도 값이 없으면 없음 */
  strike: Map<string, boolean>;
  defaultPara?: string;
  /** docDefaults 의 rPrDefault 취소선 */
  docStrike: boolean;
}

/** styles.xml — 스타일 이름표, 스타일별 취소선 값(basedOn 상속 포함), 기본 문단 스타일, 문서 기본 취소선 */
function readStyles(xml: string | null): StyleInfo {
  const names = new Map<string, string>();
  const based = new Map<string, string>();
  const direct = new Map<string, boolean>();
  let defaultPara: string | undefined;
  let docStrike = false;
  if (xml) {
    let cur: string | null = null;
    let inChange = 0;
    let inRPr = false;
    let inRPrDefault = false;
    for (const t of tokens(xml)) {
      if ('text' in t) continue;
      if (t.name === 'w:rPrDefault') {
        if (!t.self) inRPrDefault = !t.close;
        continue;
      }
      if (inRPrDefault && !cur) {
        if (t.name === 'w:rPrChange') {
          if (!t.self) inChange += t.close ? -1 : 1;
        } else if (!inChange && (t.name === 'w:strike' || t.name === 'w:dstrike') && !t.close) docStrike = isOn(t.attrs) || docStrike;
        continue;
      }
      if (t.name === 'w:style') {
        if (t.close) cur = null;
        else {
          cur = attr(t.attrs, 'w:styleId') ?? null;
          if (cur && attr(t.attrs, 'w:type') === 'paragraph' && /^(1|true|on)$/i.test(attr(t.attrs, 'w:default') ?? '')) defaultPara = cur;
          if (t.self) cur = null;
        }
        continue;
      }
      if (!cur) continue;
      if (t.name === 'w:rPrChange' || t.name === 'w:pPrChange') {
        if (!t.self) inChange += t.close ? -1 : 1;
        continue;
      }
      if (inChange) continue;
      if (t.name === 'w:rPr' && !t.self) inRPr = !t.close;
      else if (t.name === 'w:name' && !t.close) names.set(cur, attr(t.attrs, 'w:val') ?? cur);
      else if (t.name === 'w:basedOn' && !t.close) {
        const b = attr(t.attrs, 'w:val');
        if (b) based.set(cur, b);
      } else if (inRPr && (t.name === 'w:strike' || t.name === 'w:dstrike') && !t.close) direct.set(cur, isOn(t.attrs) || direct.get(cur) === true);
    }
  }
  const strike = new Map<string, boolean>();
  for (const id of names.keys()) {
    const seen = new Set<string>();
    for (let s: string | undefined = id; s && !seen.has(s); s = based.get(s)) {
      seen.add(s);
      if (direct.has(s)) {
        strike.set(id, direct.get(s) === true);
        break;
      }
    }
  }
  return { names, strike, defaultPara, docStrike };
}

const countMatches = (xml: string | null, re: RegExp) => (xml ? (xml.match(re) ?? []).length : 0);

export async function extractDocx(bytes: Uint8Array, limits: Limits = DEFAULT_LIMITS): Promise<DocxExtractResult> {
  if (!bytes || bytes.length === 0) return fail('UNSUPPORTED_INPUT', '빈 바이트');
  if (bytes.length > limits.maxInputBytes) return fail('INPUT_TOO_LARGE', `입력이 ${limits.maxInputBytes} 바이트를 넘습니다.`);
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return fail('UNSUPPORTED_INPUT', 'zip(docx) 형식이 아님');
  const z = readZipGuarded(bytes, limits);
  if (!z.ok) return z.code === 'ZIP_TOO_LARGE' ? fail('ZIP_TOO_LARGE', z.message) : fail('UNSUPPORTED_INPUT', `zip 을 열지 못함: ${z.message}`);
  const utf8 = new TextDecoder('utf-8');
  const part = (p: string) => {
    const f = z.parts.get(p);
    return f ? utf8.decode(f) : null;
  };
  const doc = part('word/document.xml');
  if (doc === null) return fail('UNSUPPORTED_INPUT', 'word/document.xml 이 없음(docx 가 아님)');
  const st = readStyles(part('word/styles.xml'));
  const marks = noMarks();
  marks.comments = countMatches(part('word/comments.xml'), /<w:comment[\s>]/g);
  for (const t of tokens(part('word/footnotes.xml') ?? '')) {
    if ('text' in t || t.close || t.name !== 'w:footnote') continue;
    if (Number(attr(t.attrs, 'w:id') ?? '0') > 0) marks.footnotes++;
  }

  const blocks: DocxBlock[] = [];
  type Para = { text: string; style?: string; on: { strike: boolean; color: boolean; highlight: boolean } };
  type Table = { rows: string[][]; row: string[] | null; cell: string[] | null };
  const paras: Para[] = [];
  const tables: Table[] = [];
  let cells = 0;
  let fallback = 0;
  let change = 0;
  let removed = 0; // w:del·w:moveFrom 깊이
  let link = 0;
  let inT = false;
  let run: { strike?: boolean; rStyle?: string; color: boolean; highlight: boolean; text: boolean } | null = null;
  let inRPr = false;
  let inPPr = false;

  const emit = (text: string, style?: string) => {
    const tb = tables[tables.length - 1];
    if (tb?.cell) tb.cell.push(text);
    else blocks.push(style ? { kind: 'p', style, text } : { kind: 'p', text });
  };
  const closeRun = () => {
    if (!run) return;
    if (run.text) {
      // 워드 우선순위 = 런 직접 서식 → 글자 스타일 → 문단 스타일(없으면 기본 문단 스타일) → docDefaults (PR #350 리뷰)
      const pStyle = paras[paras.length - 1]?.style ?? st.defaultPara;
      const strike =
        run.strike ?? (run.rStyle !== undefined ? st.strike.get(run.rStyle) : undefined) ?? (pStyle !== undefined ? st.strike.get(pStyle) : undefined) ?? st.docStrike;
      const now = { strike, color: run.color && !link, highlight: run.highlight };
      // 같은 문단에서 이어진 런은 한 곳으로 센다(워드는 글 한 덩이를 런 여러 개로 쪼개 저장한다)
      const on = paras[paras.length - 1]?.on;
      if (now.strike && !on?.strike) marks.strike++;
      if (now.color && !on?.color) marks.colored++;
      if (now.highlight && !on?.highlight) marks.highlighted++;
      if (on) Object.assign(on, now);
    }
    run = null;
  };

  for (const t of tokens(doc)) {
    if ('text' in t) {
      if (inT && !removed && !fallback && run && paras.length) {
        paras[paras.length - 1].text += decodeXml(t.text);
        run.text = true;
      }
      continue;
    }
    const { name } = t;
    if (name === 'mc:Fallback') {
      if (!t.self) fallback += t.close ? -1 : 1;
      continue;
    }
    if (fallback) continue;
    if (name === 'w:rPrChange' || name === 'w:pPrChange') {
      if (!t.self) change += t.close ? -1 : 1;
      continue;
    }
    if (change) continue;
    switch (name) {
      case 'w:ins':
      case 'w:moveTo':
        if (!t.close) {
          if (name === 'w:ins') marks.insertions++;
          else marks.moves++;
        }
        break;
      case 'w:del':
      case 'w:moveFrom':
        if (!t.close && name === 'w:del') marks.deletions++;
        if (!t.self && !inRPr) removed += t.close ? -1 : 1;
        break;
      case 'w:hyperlink':
        if (!t.self) link += t.close ? -1 : 1;
        break;
      case 'w:p':
        if (t.self) emit('');
        else if (!t.close) paras.push({ text: '', on: { strike: false, color: false, highlight: false } });
        else {
          closeRun();
          const pp = paras.pop();
          if (pp) emit(pp.text, pp.style ? (st.names.get(pp.style) ?? pp.style) : st.defaultPara ? (st.names.get(st.defaultPara) ?? st.defaultPara) : undefined);
        }
        break;
      case 'w:pPr':
        if (!t.self) inPPr = !t.close;
        break;
      case 'w:pStyle':
        if (inPPr && !t.close && paras.length) paras[paras.length - 1].style = attr(t.attrs, 'w:val');
        break;
      case 'w:r':
        if (t.close) closeRun();
        else if (!t.self) run = { color: false, highlight: false, text: false };
        break;
      case 'w:rPr':
        if (run && !t.self) inRPr = !t.close;
        break;
      case 'w:t':
        if (!t.self) inT = !t.close;
        break;
      case 'w:tab':
      case 'w:br':
      case 'w:cr':
        if (run && !inRPr && !removed && !t.close && paras.length) {
          paras[paras.length - 1].text += name === 'w:tab' ? '\t' : '\n';
          run.text = true;
        }
        break;
      case 'w:noBreakHyphen':
        if (run && !removed && !t.close && paras.length) paras[paras.length - 1].text += '-';
        break;
      case 'w:strike':
      case 'w:dstrike':
        if (run && inRPr && !t.close) run.strike = isOn(t.attrs) || run.strike === true;
        break;
      case 'w:rStyle':
        if (run && inRPr && !t.close) run.rStyle = attr(t.attrs, 'w:val');
        break;
      case 'w:color':
        if (run && inRPr && !t.close) {
          const v = (attr(t.attrs, 'w:val') ?? '').toUpperCase();
          const theme = attr(t.attrs, 'w:themeColor');
          if (v && v !== 'AUTO' && v !== '000000' && theme !== 'text1') run.color = true;
        }
        break;
      case 'w:highlight':
        if (run && inRPr && !t.close && (attr(t.attrs, 'w:val') ?? 'none') !== 'none') run.highlight = true;
        break;
      case 'w:shd':
        if (run && inRPr && !t.close) {
          const fill = (attr(t.attrs, 'w:fill') ?? 'auto').toUpperCase();
          if (fill !== 'AUTO' && fill !== 'FFFFFF') run.highlight = true;
        }
        break;
      case 'w:tbl':
        if (t.self) break;
        if (!t.close) tables.push({ rows: [], row: null, cell: null });
        else {
          const tb = tables.pop();
          if (!tb) break;
          const parent = tables[tables.length - 1];
          if (parent?.cell) for (const row of tb.rows) parent.cell.push(row.join(' | '));
          else blocks.push({ kind: 'table', rows: tb.rows });
        }
        break;
      case 'w:tr': {
        const tb = tables[tables.length - 1];
        if (!tb || t.self) break;
        if (!t.close) tb.row = [];
        else if (tb.row) {
          tb.rows.push(tb.row);
          tb.row = null;
        }
        break;
      }
      case 'w:tc': {
        const tb = tables[tables.length - 1];
        if (!tb || t.self) break;
        if (!t.close) {
          tb.cell = [];
          if (++cells > limits.maxCells) return fail('WORKLOAD_TOO_LARGE', `표 칸이 한도 ${limits.maxCells} 개를 넘습니다.`);
        } else if (tb.cell) {
          (tb.row ??= []).push(tb.cell.join('\n'));
          tb.cell = null;
        }
        break;
      }
    }
  }
  // 닫히지 않은 문단·표(깨진 문서)도 읽은 만큼은 낸다 — 대신 검토 필요로 표시한다(PR #350 리뷰: 깨진 문서를 성공처럼만 내면 안 된다)
  closeRun();
  const broken = paras.length > 0 || tables.length > 0 || removed !== 0 || change !== 0 || fallback !== 0 || link !== 0 || !doc.includes('</w:document>');
  const openParas = paras.splice(0);
  const openTables = tables.splice(0);
  for (const pp of openParas) if (pp.text) blocks.push({ kind: 'p', text: pp.text });
  for (const tb of openTables) {
    if (tb.cell) (tb.row ??= []).push(tb.cell.join('\n'));
    if (tb.row) tb.rows.push(tb.row);
    blocks.push({ kind: 'table', rows: tb.rows });
  }

  const warnings: string[] = [];
  if (broken) warnings.push('문서 구조가 온전하지 않습니다(닫히지 않은 문단·표 또는 잘린 파일). 읽은 만큼만 냈으니 원본을 열어 확인하세요.');
  if (marks.insertions || marks.deletions || marks.moves) {
    const parts = [`삽입 ${marks.insertions}`, `삭제 ${marks.deletions}`, ...(marks.moves ? [`이동 ${marks.moves}`] : [])];
    warnings.push(`변경 추적이 남아 있습니다(${parts.join('·')}). 읽은 글은 삽입·이동 뒤 글을 넣고 삭제된 글을 뺀 상태입니다.`);
  }
  if (marks.strike) warnings.push(`취소선 ${marks.strike}곳은 글자로는 표시되지 않습니다(취소선 글도 그대로 들어 있습니다).`);
  if (marks.colored) warnings.push(`글자색 ${marks.colored}곳은 글자로는 표시되지 않습니다.`);
  if (marks.highlighted) warnings.push(`형광펜·음영 ${marks.highlighted}곳은 글자로는 표시되지 않습니다.`);
  if (marks.comments) warnings.push(`메모 ${marks.comments}개는 읽지 않았습니다.`);
  if (marks.footnotes) warnings.push(`각주 ${marks.footnotes}개는 읽지 않았습니다.`);
  return { ok: true, ...(broken ? { needsReview: true } : {}), blocks, marks, warnings };
}
