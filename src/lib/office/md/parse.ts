// 마크다운 → 줄 단위 항목(MdItem). 한글(md-hwpx)·워드(office/docx)가 함께 쓰는 중간 표현이다.
// md-hwpx/index.ts 에서 옮겼다(261201). 파서 동작과 md-hwpx 의 공개 이름은 그대로다. 바뀐 것 — 내부 선언을 내보냄,
// parseMarkdown 옵션 타입을 인라인으로, 그리고 G4 에서 나온 지수·제곱 시간 경로를 같은 결과의 선형 처리로 바꿈(표시 폭 상한 30자 법원명 포함).
// ★ MdItem.text 에는 한글 관행이 남아 있다(본문 앞 공백 2칸, 목록 「  - 」, h2 「□ 」 접두, **굵게** 표시). 워드는 office/docx 가 따로 정리한다.
// fs·네트워크 없음.

export type MdPreset = 'internal' | 'tribunal';
export type CellAlign = 'LEFT' | 'CENTER' | 'RIGHT';

export type MdItem =
  | { kind: 'h1' | 'h2' | 'h3' | 'h4'; text: string; pageBreak: boolean }
  | { kind: 'body' | 'list' | 'sig' | 'empty'; text: string }
  | { kind: 'table'; rows: string[][]; aligns: CellAlign[]; dashes?: number[]; html?: boolean; headRows?: number }
  | { kind: 'quote'; text: string }
  | { kind: 'image'; text: string; src: string };

/** 편집 기술 조각 — 전부 선택값. 기본(끔) 출력은 파이썬 쌍둥이(generate_hwpx.py)와 같아야 하므로 바꾸지 않는다 */
export interface MdFeatures {
  /** S2 — 기호 문단은 내어쓰기(첫 줄 기호, 둘째 줄부터 기호 뒤 글자에 맞춤), 기호 없는 문단은 intent 0, 공백 글자 들여쓰기 없음 */
  indent?: boolean;
  /** S3 — 문장 안 **강조** = 굵게+밑줄, 줄 전체 ** = 굵게만, <u>…</u> = 밑줄 */
  underline?: boolean;
  /** S4 — > 인용 블록: 휴먼고딕 11pt·줄간격 180%·모든 줄 같은 x, 「[관련 판결] …」 제목줄만 굵게 */
  quote?: boolean;
  /** S4 인용 글꼴 — 기본 휴먼고딕(정본 서식). 크기 11pt·줄간격 180%·제목줄 굵게는 그대로 두고 글꼴만 바꾼다(261123 양정 블록 내려받기) */
  quoteFont?: string;
  /** S10 — `![캡션](경로)` 한 줄을 그림으로. 그림 바이트는 MdHwpxOptions.images 로 받는다 */
  image?: boolean;
  /** S5·S6·S7 — 표 */
  table?: TableFeatures;
}

export interface TableFeatures {
  /** S5 — 떠 있는 표(treatAsChar 0 + 아래 바깥 여백 850, A14). 기본은 55% 규칙 */
  float?: boolean;
  /** S5 — 쪽 나눔 단위. 기본 CELL(칸 안에서도 나눔). TABLE = 행 경계에서만(쪽보다 긴 행은 미실측) */
  pageBreak?: 'CELL' | 'TABLE';
  /** S6 — fit = 균등 상한 + 짧은 열 먼저 + 칸 안 최장 낱말 하한 + 머리글 한 줄 하한, 구분행 대시 수가 열마다 다르면 그 비율(A11) */
  width?: 'fit';
  /** 표 본문 칸(27 계열) 정렬 — left = 왼쪽(양식 모드는 양식 칸 문단을 복제해 정렬만 LEFT). 기본·justify = 종전(프리셋 27 은 원래 LEFT, 양식 모드는 양식 칸 정렬). 가운데·오른쪽 칸과 머리행은 그대로(261124) */
  align?: 'left' | 'justify';
  /** S7 — 삼선표: 머리행 회색·윗선 0.4mm·바깥 세로선 없음, 가운데 행 아래 0.12mm, 끝 행 아래 0.3mm, 칸 여백 283/113, 칸 줄간격 110%(A12) */
  style?: 'threeLine';
  /** S8 — 가로 병합: 칸 내용이 「<」 하나면 왼쪽 칸과 합친다(C1, md 문법은 제안) */
  merge?: boolean;
  /** S9 — 세로 병합: 칸 내용이 「^」 하나면 위 칸과 합친다(머리행과는 합치지 않는다, 가로 병합 칸은 대상 아님). 한글 열림 실측 전 보류(C2) */
  vmerge?: boolean;
  /** HTML 표 전용(내부) — 원고가 rowspan 으로 머리행 병합을 명시했으면 머리행도 아래로 합친다 */
  vmergeHead?: boolean;
  /** 머리행 수(HTML 표의 <thead>·<th> 줄). 없으면 1. HTML 표는 0 일 수 있다(머리행 없는 표) */
  headRows?: number;
}

// 판례 번호 자동 굵게 — 「대법원 2017. 12. 22. 선고 2016다202947 판결」·「중앙노동위원회 2024차별34」
export const CASE_CITE =
  '((?:대법원|서울고등법원|서울중앙지방법원|청주지방법원|춘천지방법원|중앙노동위원회|지방노동위원회|서울행정법원|서울고법|부산고등법원|[가-힣]{1,30}(?:법원|노동위원회))\\s*(?:\\p{Nd}{4}\\.\\s*\\p{Nd}+\\.\\s*\\p{Nd}+\\.\\s*선고\\s*)?[0-9]{4}[가-힣]+\\p{Nd}+(?:\\s*판결)?)';
// 숫자는 \p{Nd} — 파이썬 re 의 \d 는 전각 숫자(１)도 잡는다. JS \d 로 두면 같은 원고가 다른 문단이 된다(261119 루브릭)
export const CASE_SPLIT = new RegExp(CASE_CITE, 'u');
export const CASE_FULL = new RegExp(`^${CASE_CITE}$`, 'u');
export const ROMAN = /^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/;
export const H2_MARKED = /^(\p{Nd}+[.)]\s|[가-힣][.)]\s|[①-⑳]|[□○■◇◆])/u;
export const SIG_DATE = /^\p{Nd}{4}\.\s*(\p{Nd}+|○)\.\s*(\p{Nd}+|○)\.?\s*$/u;
export const BOLD_MARK = /\*\*/g;
export const LINE_LEAD = /^(\s*(?:-\s+|\p{Nd}+\.\s+)?)(.*)$/u;
export const countBold = (s: string) => (s.replace(/`[^`]*`/g, '').match(BOLD_MARK) ?? []).length;
export const isTextLine = (s: string) => !!s.trim() && !/^(#{1,4}\s|\||---+\s*$)/.test(s.trim());

/** 원고가 한 문장을 여러 줄로 끊어 쓰면 「**」 가 줄을 넘는다. 줄마다 닫고 다음 줄에서 다시 연다.
 * 닫는 짝이 같은 문단(빈 줄·제목·표 전까지)에 있을 때만 — 짝 없는 별표는 글자 그대로 둔다 */
export function bridgeBold(lines: string[]): string[] {
  const out = [...lines];
  for (let i = 0; i < out.length; i++) {
    if (!isTextLine(out[i]) || countBold(out[i]) % 2 === 0) continue;
    let k = i + 1;
    while (k < out.length && isTextLine(out[k]) && countBold(out[k]) % 2 === 0) k++;
    if (k >= out.length || !isTextLine(out[k])) continue;
    out[i] = `${out[i].replace(/\s+$/, '')}**`;
    for (let j = i + 1; j <= k; j++) {
      const [, lead, rest] = LINE_LEAD.exec(out[j])!;
      out[j] = `${lead}**${rest}${j < k ? '**' : ''}`;
    }
    i = k;
  }
  return out;
}

export const stripBold = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1');

/** 곧은 큰따옴표를 여닫는 둥근 따옴표로 */
export function fixQuotes(s: string): string {
  let open = false;
  return s.replace(/"/g, () => ((open = !open) ? '“' : '”'));
}

export const HTML_ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'", middot: '·', ndash: '–', mdash: '—', hellip: '…', apos: "'", rarr: '→', larr: '←', times: '×', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
/** HTML <table> → 칸 격자. rowspan·colspan 은 우리 병합 표시(「^」 위와 합침, 「<」 왼쪽과 합침)로 바꾼다.
 *  칸 안 <strong>/<b> → **굵게**, <br> → <br>(칸 줄바꿈), 그 밖의 태그는 벗긴다. 격자가 맞지 않으면 null */
export function htmlTableRows(html: string): string[][] | null {
  return htmlTable(html)?.rows ?? null;
}

/** 원고 값이 병합 표시 글자(「<」「^」)와 같으면 앞에 단어 잇기(U+2060, 보이지 않음)를 붙여 병합으로 오인하지 않게 한다 */
export const LITERAL_MARK = '⁠';

/** HTML 표 하나의 칸 상한·열 상한 — 넘으면 표로 바꾸지 않고 글자로 둔다(leftovers 로 알린다) */
export const HTML_TABLE_MAX_CELLS = 200_000;
export const HTML_TABLE_MAX_COLS = 256;

/** <!-- … --> 를 지운다. 닫는 짝이 없으면 거기서 멈춘다(정규식 /<!--[\s\S]*?-->/g 와 같은 결과) */
function stripComments(html: string): string {
  let out = '';
  let pos = 0;
  for (;;) {
    const a = html.indexOf('<!--', pos);
    const b = a < 0 ? -1 : html.indexOf('-->', a + 4);
    if (b < 0) return out + html.slice(pos);
    out += html.slice(pos, a);
    pos = b + 3;
  }
}

/** <tr …>…</tr> 덩어리들(대소문자 무시). 정규식 /<tr\b[\s\S]*?<\/tr>/gi 와 같은 결과를 닫는 짝 찾기 한 번으로 */
function trBlocks(html: string): string[] | null {
  const low = html.toLowerCase();
  const open = /<tr\b/gi;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = open.exec(html))) {
    const end = low.indexOf('</tr>', m.index + 3);
    if (end < 0) break;
    out.push(html.slice(m.index, end + 5));
    open.lastIndex = end + 5;
  }
  return out.length ? out : null;
}

/** htmlTableRows + 머리행 수(<thead> 안 또는 <th> 만 있는 앞쪽 행) + <caption> 글자 */
export function htmlTable(html: string): { rows: string[][]; headRows: number; caption: string } | null {
  html = stripComments(html); // 주석으로 지운 행·칸은 인쇄하지 않는다
  if ((html.match(/<table\b/gi)?.length ?? 0) > 1) return null; // 중첩 표는 격자로 못 옮긴다 — 글자로 두고 leftovers 가 알린다
  const trs = trBlocks(html);
  if (!trs?.length) return null;
  const theadEnd = (() => {
    const m = /<\/thead>/i.exec(html);
    return m ? (html.slice(0, m.index).match(/<tr\b/gi)?.length ?? 0) : 0;
  })();
  let headRows = theadEnd;
  if (!headRows) while (headRows < trs.length && /<th\b/i.test(trs[headRows]) && !/<td\b/i.test(trs[headRows])) headRows++;
  if (headRows >= trs.length) headRows = 1;
  const cellText = (s: string) => {
    const t = s
      .replace(/<br\s*\/?>/gi, '<br>')
      .replace(/<\/(p|li|div|h[1-6])>/gi, '\u0001') // 칸 안 여러 문단·목록·제목 → 칸 줄바꿈 자리표(아래에서 하나의 <br> 로)
      .replace(/<\/?(strong|b)(?=[\s>/])[^>]*>/gi, '**')
      // 아는 태그 이름만 벗긴다 — 「x<y 그리고 y>z」 같은 글자는 둔다
      .replace(/<\/?(?:p|div|span|ul|ol|li|h[1-6]|em|i|u|s|small|sup|sub|font|a|code|mark|del|ins|img|hr|colgroup|col|thead|tbody|tfoot)(?=[\s>/])[^>]*>/gi, '')
      .replace(/&#(\d+);|&#x([0-9a-f]+);/gi, (m, d, h) => {
        const n = d ? Number(d) : parseInt(h, 16);
        return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; // 범위 밖 번호는 글자 그대로(RangeError 로 변환이 죽지 않게)
      })
      .replace(/&([a-z]+|#39);/gi, (m, e) => HTML_ENT[e] ?? m)
      .replace(/\s*\n\s*/g, ' ')
      // 블록 끝 자리표가 낀 줄바꿈 묶음만 하나로 — 원고가 쓴 <br><br> 은 그대로 둔다
      .replace(/(?:\s|\u0001|<br>)+/g, (m) => (m.includes('\u0001') ? '<br>' : m))
      .replace(/^(?:\s*<br>)+|(?:<br>\s*)+$/g, '')
      .trim();
    return t === '<' || t === '^' ? LITERAL_MARK + t : t;
  };
  const grid: string[][] = [];
  let bad = false;
  // 채울 칸 수 예산 — rowspan×colspan 을 곱해 격자를 다 채운 뒤에 거르면 45KB 원고로도 수천만 칸·수 GB 를 잡는다(G4 261201)
  let budget = HTML_TABLE_MAX_CELLS;
  let headReach = 0; // 머리 칸 rowspan 이 내려가는 끝 — 머리행 범위를 거기까지 넓혀 머리·본문이 한 칸에 섞이지 않게
  trs.forEach((tr, r) => {
    grid[r] ??= [];
    let c = 0;
    // 속성 값 안의 「>」에서 태그가 끝나지 않게 따옴표 값을 통째로 건너뛴다(fixQuotes 가 " 를 “ ” 로 바꿔 둔다)
    for (const m of tr.matchAll(/<(td|th)\b((?:["“”][^"“”]*["“”]|'[^']*'|[^>"'“”])*)>([\s\S]*?)<\/\1>/gi)) {
      while (grid[r][c] !== undefined) c++;
      const attrs: Record<string, string> = {};
      for (const a of m[2].matchAll(/([\w-]+)\s*=\s*(?:["“”]([^"“”]*)["“”]|'([^']*)'|([^\s>]+))/g)) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? '';
      const attr = (k: string) => Math.max(1, Number(/^\s*(\d+)/.exec(attrs[k] ?? '')?.[1] ?? 1));
      const cs = attr('colspan');
      const rs = attr('rowspan');
      budget -= cs * rs;
      if (cs > 64 || r + rs > trs.length || c + cs > HTML_TABLE_MAX_COLS || budget < 0) {
        bad = true; // 표 끝을 넘는 병합·비현실적 폭 — 격자를 만들지 않는다(거대한 값으로 스택이 넘치지 않게)
        return;
      }
      const text = cellText(m[3]);
      if (r < headRows) headReach = Math.max(headReach, r + rs);
      for (let a = 0; a < rs; a++) {
        grid[r + a] ??= [];
        // 덮인 칸: 첫 줄은 「<」, 아래 줄은 폭 전체 「^」 — tableXml 은 위 칸 폭 전체가 「^」 일 때만 아래로 늘린다
        for (let b = 0; b < cs; b++) {
          if (grid[r + a][c + b] !== undefined) bad = true; // 위 칸 rowspan 이 예약한 자리를 덮는다 — 격자 충돌
          grid[r + a][c + b] = a > 0 ? '^' : b > 0 ? '<' : text;
        }
      }
      c += cs;
    }
  });
  if (bad) return null;
  if (headRows > 0) headRows = Math.min(trs.length, Math.max(headRows, headReach));
  const ncol = grid.reduce((n, row) => Math.max(n, row.length), 0);
  if (!ncol || grid.length !== trs.length || grid.some((row) => row.length !== ncol || Array.from(row).some((x) => x === undefined))) return null; // Array.from — 빈 자리(희소 배열)도 undefined 로 센다
  const cap = /<caption\b[^>]*>([\s\S]*?)<\/caption>/i.exec(html);
  return { rows: grid, headRows, caption: cap ? cellText(cap[1]).replace(/<br>/g, ' ') : '' };
}

/** md 를 줄 단위 항목으로 나눈다. 빈 줄은 서명부 바로 앞 것만 남는다(간격은 문단 모양이 맡는다) */
export function parseMarkdown(md: string, opts: { pageBreak?: boolean; features?: MdFeatures } = {}): MdItem[] {
  const raw = bridgeBold(fixQuotes(md).split(/\r?\n/));
  if (raw.length && raw[raw.length - 1] === '') raw.pop();
  // 서명부 = 끝 15줄 안의 「날짜만 있는 줄」부터. 본문의 날짜 문장은 서명부가 아니다
  let sig = -1;
  // HTML 표 안의 줄(칸에 날짜만 있는 줄)은 서명부 날짜가 아니다
  const inTbl: boolean[] = [];
  let depth = 0;
  raw.forEach((l, k) => {
    if (/<table\b/i.test(l)) depth++;
    inTbl[k] = depth > 0;
    if (/<\/table>/i.test(l)) depth = Math.max(0, depth - 1);
  });
  for (let i = raw.length - 1; i > Math.max(-1, raw.length - 16); i--) {
    if (!inTbl[i] && SIG_DATE.test(raw[i].trim())) {
      sig = i;
      break;
    }
  }
  // 줄 k 이후(자기 포함) 처음 나오는 </table> 줄 — 없으면 -1
  const closeAt: number[] = new Array(raw.length);
  for (let k = raw.length - 1, next = -1; k >= 0; k--) {
    if (/<\/table>/i.test(raw[k])) next = k;
    closeAt[k] = next;
  }
  const out: MdItem[] = [];
  let i = 0;
  while (i < raw.length) {
    const line = raw[i];
    const t = line.trim();
    if (sig >= 0 && i >= sig) {
      out.push(!t || t === '---' ? { kind: 'empty', text: '' } : { kind: 'sig', text: t });
      i++;
      continue;
    }
    if (!t || /^---+\s*$/.test(t)) {
      out.push({ kind: 'empty', text: '' });
      i++;
      continue;
    }
    const img = opts.features?.image ? /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(t) : null;
    if (img) {
      out.push({ kind: 'image', text: img[1], src: img[2] });
      i++;
      continue;
    }
    if (opts.features?.quote && t.startsWith('>')) {
      out.push({ kind: 'quote', text: t.replace(/^>\s?/, '').trim() });
      i++;
      continue;
    }
    const h = /^(#{1,4})\s+(.+)$/.exec(line);
    if (h) {
      const level = h[1].length;
      const text = stripBold(h[2].trim());
      if (level === 2) {
        const roman = ROMAN.test(text);
        // 이미 번호·기호로 시작하는 제목(1. / 가. / ① / □ ○ ■)에는 □ 를 겹쳐 붙이지 않는다(261119 — 「□ 1.」 는 공문 관행에 없다)
        const marked = roman || H2_MARKED.test(text);
        out.push({ kind: 'h2', text: marked ? text : `□ ${text}`, pageBreak: roman && opts.pageBreak !== false });
      } else out.push({ kind: `h${level}` as 'h1' | 'h3' | 'h4', text, pageBreak: false });
      i++;
      continue;
    }
    if (/^<table\b/i.test(t) && closeAt[i] >= 0) {
      // pandoc 이 병합 칸이 있는 표를 내는 모양. </table> 까지 모아 한글 표로 — 못 읽으면 글자로 두고 leftovers 가 알린다
      let j = i;
      const buf: string[] = [];
      while (j < raw.length) {
        buf.push(raw[j]);
        if (/<\/table>/i.test(raw[j])) break;
        j++;
      }
      // </table> 뒤 같은 줄 글자는 다음 줄로 돌려 놓는다(버리지 않는다)
      const end = j < raw.length ? raw[j].search(/<\/table>/i) + '</table>'.length : -1;
      const tail = end > 0 ? raw[j].slice(end) : '';
      if (end > 0) buf[buf.length - 1] = raw[j].slice(0, end);
      const tb = j < raw.length ? htmlTable(buf.join('\n')) : null;
      if (tb) {
        if (tb.caption) out.push({ kind: 'body', text: `  ${tb.caption}` });
        out.push({ kind: 'table', rows: tb.rows, aligns: tb.rows[0].map(() => 'LEFT' as CellAlign), html: true, headRows: tb.headRows });
        if (tail.trim()) {
          raw[j] = tail.trim();
          i = j;
        } else i = j + 1;
        continue;
      }
    }
    if (t.startsWith('|')) {
      const rows: string[][] = [];
      let aligns: CellAlign[] = [];
      let dashes: number[] = [];
      while (i < raw.length && raw[i].trim().startsWith('|')) {
        const cells = raw[i].trim().replace(/^\|+|\|+$/g, '').split('|').map((c) => c.trim());
        if (cells.every((c) => /^[-: ]*$/.test(c))) {
          aligns = cells.map((c) => (c.startsWith(':') && c.endsWith(':') ? 'CENTER' : c.endsWith(':') ? 'RIGHT' : 'LEFT'));
          dashes = cells.map((c) => (c.match(/-/g) ?? []).length);
        } else rows.push(cells);
        i++;
      }
      if (rows.length) out.push(opts.features?.table?.width === 'fit' ? { kind: 'table', rows, aligns, dashes } : { kind: 'table', rows, aligns });
      continue;
    }
    const ul = /^(\s*)-\s+(.+)$/.exec(line);
    if (ul) {
      out.push({ kind: 'list', text: /^(\p{Nd}+\.|[가-힣]\.|[①-⑳])/u.test(ul[2]) ? `    ${ul[2]}` : `  - ${ul[2]}` });
      i++;
      continue;
    }
    const ol = /^(\s*)(\p{Nd}+\.)\s+(.+)$/u.exec(line);
    if (ol) {
      out.push({ kind: 'list', text: `  ${ol[2]} ${ol[3]}` });
      i++;
      continue;
    }
    out.push({ kind: 'body', text: `  ${t}` });
    i++;
  }
  return out.filter((x, k) => x.kind !== 'empty' || out[k + 1]?.kind === 'sig');
}

/** 배열 최댓값 — Math.max(...배열) 은 원소가 수만 개를 넘으면 호출 인자 한도로 RangeError 가 난다 */
export function maxOf(xs: Iterable<number>, init = -Infinity): number {
  let m = init;
  for (const x of xs) if (x > m) m = x;
  return m;
}

/** 표시 폭 근사 — 한글·전각 2, 그 밖 1. 칸 안 <br> 이 있으면 가장 긴 줄 */
export const dispLen = (s: string) => maxOf(s.split(/<br\s*\/?>/i).map((seg) => [...stripBold(seg)].reduce((n, ch) => n + (ch.codePointAt(0)! > 0x2e7f ? 2 : 1), 0)));

/** S6 열 폭(A11) — 비례 축소 대신: 균등 상한 → 내용이 짧은 열은 제 폭만 갖고 남는 폭을 나머지가 균등히 나눔 →
 *  칸 안 최장 낱말·머리글 한 줄 하한을 채우되 여유 있는 열에서 비례로 덜어 온다. 구분행 대시 수가 열마다 다르면 그 비율 */
export function fitWidths(rows: string[][], usable: number, half: number, pad: number, dashes?: number[]): number[] {
  const n = rows[0].length;
  let w: number[];
  if (dashes && dashes.length === n && new Set(dashes).size > 1 && dashes.every((d) => d > 0)) {
    const sum = dashes.reduce((s, x) => s + x, 0);
    w = dashes.map((d) => Math.floor((usable * d) / sum));
  } else {
    const natural = Array.from({ length: n }, (_, j) => maxOf(rows.map((r) => dispLen(r[j] ?? ''))) * half + pad);
    w = Array(n).fill(0);
    let open = Array.from({ length: n }, (_, j) => j);
    let left = usable;
    for (;;) {
      const cap = Math.floor(left / open.length);
      const short = open.filter((j) => natural[j] <= cap);
      if (!short.length) {
        for (const j of open) w[j] = cap;
        break;
      }
      for (const j of short) {
        w[j] = natural[j];
        left -= natural[j];
      }
      open = open.filter((j) => !short.includes(j));
      if (!open.length) {
        // 모두 짧으면 남는 폭을 비례로 더 준다
        const tot = w.reduce((s, x) => s + x, 0);
        w = w.map((x) => Math.floor((x * usable) / tot));
        break;
      }
    }
    const word = (s: string) => maxOf(stripBold(s).split(/\s+|<br\s*\/?>/i).map(dispLen), 0);
    const floor = Array.from({ length: n }, (_, j) => maxOf(rows.map((r) => word(r[j] ?? '')), dispLen(rows[0][j] ?? '')) * half + pad);
    if (floor.reduce((s, x) => s + x, 0) <= usable) {
      const need = w.reduce((s, x, j) => s + Math.max(0, floor[j] - x), 0);
      const spare = w.reduce((s, x, j) => s + Math.max(0, x - floor[j]), 0);
      if (need > 0 && spare > 0) w = w.map((x, j) => (x < floor[j] ? floor[j] : x - Math.floor((need * (x - floor[j])) / spare)));
    }
  }
  w[n - 1] += usable - w.reduce((s, x) => s + x, 0);
  return w;
}
