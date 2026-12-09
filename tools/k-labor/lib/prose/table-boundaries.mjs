const quotes = new Map([['“', '”'], ['‘', '’'], ['「', '」'], ['『', '』'], ['"', '"'], ["'", "'"]]);
const horizontal = /^[ \t　]*$/u;
const continuation = /^(?:인 경우|일 경우|의 경우|에 해당하는 경우|에 해당하면|인 때|일 때|이라면|이면)|^(?:[가-힣]+[은는이가]|이 되면) (?:신고한다|적용한다)\.?$/u;

const protectedRow = Symbol('protected row');

const unfinished = Symbol('unfinished span with delimiter');
const unfinishedWithoutPipe = Symbol('unfinished span without outer delimiter');

function readRow(line) {
  if (!line.includes('|')) return null;
  if (/^(?: {4}| *[\t　]| *>| *[-+*][ \t]| *\d+[.)][ \t])/u.test(line)) return protectedRow;
  const pipes = [];
  const closing = [];
  let ticks = 0;
  let slashes = 0;
  const slashRun = /\\+/y;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\') {
      slashRun.lastIndex = i;
      slashRun.test(line);
      slashes = slashRun.lastIndex - i;
      i = slashRun.lastIndex - 1;
      continue;
    }
    const escaped = slashes % 2 === 1;
    slashes = 0;
    if (ch === '`' && !closing.length) {
      let end = i + 1;
      while (line[end] === '`') end++;
      const length = end - i;
      if (ticks === length) ticks = 0;
      else if (!ticks && !escaped) ticks = length;
      i = end - 1;
    } else if (!ticks && !escaped) {
      if (closing.length && ch === closing.at(-1)) closing.pop();
      else if (quotes.has(ch)) closing.push(quotes.get(ch));
      else if (!closing.length && ch === '|') pipes.push(i);
    }
  }
  if (ticks || closing.length) return pipes.length ? unfinished : unfinishedWithoutPipe;
  if (!pipes.length) return null;
  const left = horizontal.test(line.slice(0, pipes[0]));
  const right = horizontal.test(line.slice(pipes.at(-1) + 1));
  const edges = [...(left ? [] : [-1]), ...pipes, ...(right ? [] : [line.length])];
  const cells = edges.slice(1).map((end, i) => ({
    start: edges[i] + 1, text: line.slice(edges[i] + 1, end),
  }));
  const separator = cells.every(c => /^[ \t　:=_*+－─—\-]*$/u.test(c.text));
  const valid = separator && cells.length > 0 && cells.every(c => /^[ \t　]*:?-+:?[ \t　]*$/u.test(c.text));
  const bounded = pipes[0] === 0 && right;
  const padded = cells.length === 1 || cells.every(c => !c.text || /^[ \t　]|[ \t　]$/u.test(c.text));
  return { cells, separator, valid, bounded, padded };
}


// Historical limits for the bounded and standalone paths.
function tableLimits(rows, isolated) {
  let rejected = false;
  let width = 0;
  let formal = false;
  return rows.map((row, i) => {
    if (row === unfinished || row === unfinishedWithoutPipe) {
      rejected = true;
      return 0;
    }
    if (!row || row === protectedRow) {
      if (!row) rejected = false;
      width = 0;
      formal = false;
      return 0;
    }
    if (row.separator) {
      if (isolated && width && !rejected) return 0;
      if (!row.valid || !rows[i - 1]?.cells || rows[i - 1].separator || rows[i - 1].cells.length !== row.cells.length) {
        rejected = true;
        width = 0;
        formal = false;
      }
      return 0;
    }
    const next = rows[i + 1];
    if (next?.separator && (!isolated || !width || rejected)) {
      rejected = !next.valid || next.cells.length !== row.cells.length;
      width = rejected ? 0 : row.cells.length;
      formal = !rejected && row.bounded && next.bounded;
    }
    if (rejected || !row.bounded || !(formal || row.padded)) return 0;
    return width || (!isolated || isolated[i] ? row.cells.length : 0);
  });
}

// Keep the previous eligibility ceiling. A corrected block boundary can change
// the phase of every later fence or turn an old overflow cell into a standalone cell.
function previousLimits(lines, rows) {
  let fence = '';
  return tableLimits(lines.map((line, i) => {
    const marker = !/[\r\n\u2028\u2029]/u.test(line) && fencePrefix.exec(line);
    if (fence || marker) {
      if (!fence) fence = marker[1];
      else if (marker && marker[1].startsWith(fence) && horizontal.test(line.slice(marker[0].length))) fence = '';
      return line.includes('|') ? protectedRow : null;
    }
    if (rows[i] === unfinishedWithoutPipe) return null;
    if (rows[i] === unfinished) return protectedRow;
    return rows[i];
  }));
}

// Inside code a backslash is literal. Outside, it escapes only the first tick.
// A run whose interpretation differs from the old scanner cannot prove a cell.
function inlineCode(line, ticks) {
  if (!line.includes('`')) return { ticks, uncertain: ticks > 0 };
  let uncertain = ticks > 0;
  let escapedAt = -1;
  for (const match of line.matchAll(/\\+|`+/gu)) {
    let length = match[0].length;
    if (match[0][0] === '\\') {
      escapedAt = length % 2 ? match.index + length : -1;
      continue;
    }
    if (ticks) {
      if (ticks === length) ticks = 0;
    } else {
      if (match.index === escapedAt) {
        length--;
        if (length) uncertain = true;
      }
      ticks = length;
    }
  }
  return { ticks, uncertain: uncertain || ticks > 0 };
}

function htmlBlockEnd(line, end) {
  for (const token of line.matchAll(/<!--|-->|<pre(?=[\s/>]|$)|<\/pre>/giu)) {
    const tag = token[0].toLowerCase();
    if (end) {
      if (tag === end) end = '';
    } else if (tag === '<!--') end = '-->';
    else if (tag === '<pre') end = '</pre>';
  }
  return end;
}

const fencePrefix = /^ {0,3}(`{3,}|~{3,})/u;
const untilBlank = Symbol('HTML block ending at a blank line');
const rawHtml = Symbol('raw HTML block');
const blockTags = new Set(('address article aside base basefont blockquote body caption center col colgroup dd details dialog dir div dl dt fieldset figcaption figure footer form frame frameset h1 h2 h3 h4 h5 h6 head header hr html iframe legend li link main menu menuitem nav noframes ol optgroup option p param search section summary table tbody td tfoot th thead title tr track ul').split(' '));
const completeTag = /^ {0,3}(?:<[a-z][a-z0-9-]*(?:[ \t]+[a-z_:][\w.:-]*(?:[ \t]*=[ \t]*(?:"[^"]*"|'[^']*'|[^ \t"'=<>`]+))?)*[ \t]*\/?>|<\/[a-z][a-z0-9-]*[ \t]*>)[ \t]*$/iu;

function htmlTerminator(line, inParagraph) {
  const start = line.replace(/^ {0,3}/u, '');
  if (!start.startsWith('<')) return '';
  if (start.startsWith('<!--')) return '-->';
  if (start.startsWith('<?')) return '?>';
  if (start.startsWith('<![CDATA[')) return ']]>';
  if (/^<![A-Za-z]/u.test(start)) return '>';
  if (/^<(?:pre|script|style|textarea)(?=[ \t>]|$)/iu.test(start)) return rawHtml;
  const tag = /^<(\/?)([a-z][a-z0-9-]*)(?=[ \t>]|\/>|$)/iu.exec(start);
  if (!tag) return '';
  const name = tag[2].toLowerCase();
  return blockTags.has(name) || (!inParagraph && completeTag.test(line)) ? untilBlank : '';
}

function endsHtml(line, end) {
  if (end === rawHtml) return /<\/(?:pre|script|style|textarea)>/iu.test(line);
  return end !== untilBlank && line.includes(end);
}

function blockRows(lines, rows, strict = false) {
  let fence = '';
  let fenceIndent = 0;
  let listIndent = 0;
  let lazy = false;
  let htmlEnd = '';
  let terminator = '';
  let paragraph = false;
  let ticks = 0;
  return lines.map((source, i) => {
    const line = source.endsWith('\r') ? source.slice(0, -1) : source;
    const blank = /^[ \t]*$/u.test(line);
    const indent = line.match(/^ */u)[0].length;
    const inParagraph = paragraph;
    paragraph = false;
    if (terminator === untilBlank && blank) terminator = '';
    if (terminator) {
      if (endsHtml(line, terminator)) terminator = '';
      return protectedRow;
    }
    if (fence && fenceIndent && !blank && indent < fenceIndent) fence = '';
    if (fence) {
      const marker = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line.slice(fenceIndent));
      if (marker?.[1].startsWith(fence)) fence = '';
      return protectedRow;
    }
    if (htmlEnd) {
      htmlEnd = htmlBlockEnd(line, htmlEnd);
      return protectedRow;
    }
    if (blank) {
      ticks = 0;
      lazy = false;
      return null;
    }
    const list = /^( *(?:[-+*]|\d+[.)])[ \t]+)/u.exec(line);
    if (list) listIndent = list[1].length;
    else if (indent < listIndent) listIndent = 0;
    const body = line.slice(listIndent);
    const marker = fencePrefix.exec(body);
    if (marker && !(marker[1][0] === '`' && body.includes('`', marker[0].length))) {
      fence = marker[1];
      fenceIndent = listIndent;
      ticks = 0;
      lazy = false;
      return protectedRow;
    }
    if (strict) {
      const end = htmlTerminator(body, inParagraph);
      if (end) {
        if (!endsHtml(body, end)) terminator = end;
        ticks = 0;
        return protectedRow;
      }
    }
    if (!strict && /<!--|<pre(?=[\s/>]|$)/iu.test(line)) {
      htmlEnd = htmlBlockEnd(line, '');
      ticks = 0;
      return protectedRow;
    }
    if (/^ {0,3}#{1,6}(?:[ \t]|$)/u.test(line)) {
      ticks = 0;
      lazy = false;
      return protectedRow;
    }
    if (list || (strict && listIndent) || /^ *>/.test(line)) lazy = true;
    paragraph = true;
    const code = inlineCode(line, ticks);
    ticks = code.ticks;
    if (lazy || listIndent || code.uncertain) return line.includes('|') ? unfinished : protectedRow;
    return rows[i];
  });
}

// A standalone delimiter must separate complete inline fragments. Brackets or
// a code span spanning two apparent cells cannot prove that boundary.
const brackets = new Map([['(', ')'], ['[', ']'], ['<', '>']]);
function completeCell({ text }) {
  if (!/[`()[\]<>]/u.test(text)) return true;
  if (inlineCode(text, 0).uncertain) return false;
  const stack = [];
  for (const match of text.matchAll(/\\[\s\S]|[()[\]<>]/gu)) {
    const ch = match[0];
    if (brackets.has(ch)) stack.push(brackets.get(ch));
    else if (ch.length === 1 && stack.pop() !== ch) return false;
  }
  return stack.length === 0;
}

function isolatedRows(lines, rows) {
  const isolated = new Uint8Array(lines.length);
  if (lines.some(line => /```|~~~|^[ \t>*+.\d-]*</u.test(line))) return isolated;

  const blank = line => line === undefined || /^[ \t]*$/u.test(line);
  let quoteBalance = 0;
  let start = 0;
  let eligible = true;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('|')) {
      const row = rows[i];
      eligible &&= quoteBalance <= 0 && !/[<`\[\]]/u.test(line)
        && row?.bounded && row.padded && !row.separator && row.cells.every(completeCell);
    } else {
      if (eligible && blank(line)) isolated.fill(1, start, i);
      start = i + 1;
      eligible = blank(line);
    }
    for (const [mark] of line.matchAll(/[「『“‘」』”’]/gu)) {
      quoteBalance += '「『“‘'.includes(mark) ? 1 : -1;
    }
  }
  if (eligible) isolated.fill(1, start);
  return isolated;
}

// Closed outer guard for every exemption, formal tables included (review round 3):
// a document with fences or HTML-start lines gets no exemptions, and a pipe run is
// eligible only when it starts after a blank line or the document start, contains no
// separator look-alike made of symbols only, and does not sit inside an open quotation.
function guardedRuns(lines, rows) {
  const ok = new Uint8Array(lines.length);
  // 조각 2 검수: BOM 이 붙은 YAML 머리말, `1)` 번호 목록 뒤 HTML 시작 줄도 보호한다.
  if (/^\uFEFF?-{3,}[ \t]*$/u.test(lines[0] ?? '')) return ok;
  if (lines.some(line => /```|~~~|^\uFEFF?[ \t>*+.)\d-]*</u.test(line))) return ok;
  const blank = line => line === undefined || /^[ \t]*$/u.test(line);
  let curly = 0;
  let straight = 0;
  let single = 0; // 1b 검수: 여러 줄에 걸친 ASCII 작은따옴표 인용 안은 제외하지 않는다.
  for (let i = 0; i < lines.length;) {
    if (!lines[i].includes('|')) {
      for (const [mark] of lines[i].matchAll(/[「『“‘」』”’]/gu)) curly = Math.max(0, curly + ('「『“‘'.includes(mark) ? 1 : -1));
      straight += (lines[i].match(/"/gu) || []).length;
      single += (lines[i].match(/'/gu) || []).length;
      i++;
      continue;
    }
    const start = i;
    let eligible = blank(lines[start - 1]) && curly === 0 && straight % 2 === 0 && single % 2 === 0;
    for (; i < lines.length && lines[i].includes('|'); i++) {
      const row = rows[i];
      // Delimiters and outer padding contain no letters or digits. First use
      // the cheap common alphabet scan, even when a long symbol cell precedes it.
      if (eligible && row?.cells && !row.valid && !/[가-힣A-Za-z0-9]/u.test(lines[i])
        && !/[\p{L}\p{N}]/u.test(lines[i])) eligible = false;
      for (const [mark] of lines[i].matchAll(/[「『“‘」』”’]/gu)) curly = Math.max(0, curly + ('「『“‘'.includes(mark) ? 1 : -1));
      straight += (lines[i].match(/"/gu) || []).length;
      single += (lines[i].match(/'/gu) || []).length;
    }
    if (eligible) ok.fill(1, start, i);
  }
  return ok;
}

// A new proof starts at a block boundary, or at a fresh header after a rejected
// delimiter. Never infer a second width from the body of an accepted table.
function openHeaderLimits(lines, blocks, previousBlocks, guard) {
  const limits = new Uint32Array(lines.length);
  let width = 0;
  let rejected = false;
  for (let i = 0; i < lines.length; i++) {
    const row = blocks[i];
    const line = lines[i];
    if (!guard[i] || !row?.cells || row !== previousBlocks[i] || row.separator) {
      width = 0;
      rejected = false;
      continue;
    }
    const next = blocks[i + 1];
    if (!width && (!next?.separator || (!rejected && i && !/^[ \t]*$/u.test(lines[i - 1])))) continue;
    // An indented block or inline markup can disguise a header. A literal pipe
    // inside a cell can also give GFM a different width from our quote scanner.
    if (/^[ \t　]|[<>`\[\]\u2028\u2029]/u.test(line)
        || !row.cells.every(cell => completeCell(cell) && !/(?:^|[^\\])(?:\\\\)*\|/u.test(cell.text))) {
      width = 0;
      rejected = false;
      continue;
    }
    if (!width) {
      rejected = !next.valid || next.cells.length !== row.cells.length;
      if (!rejected && !row.bounded && next === previousBlocks[i + 1] && !/^[ \t]|　/u.test(lines[i + 1])) {
        width = row.cells.length;
        limits[i] = width;
      }
      i++;
      continue;
    }
    if (next?.separator) {
      width = 0;
      continue;
    }
    // Bounded body rows keep their original limits. On open-ended body rows
    // every internal delimiter must have horizontal space on at least one side.
    if (!row.bounded && row.cells.length <= width && row.cells.every((cell, j) =>
      j === 0 || /[ \t　]$/u.test(row.cells[j - 1].text) || /^[ \t　]/u.test(cell.text))) {
      limits[i] = row.cells.length;
    }
  }
  return limits;
}

// Plain, padded, bounded rows have no inline or block delimiters. When the
// entire document has this shape, every row has its own width. A single
// exceptional row sends the whole document through the contextual parser.
function plainTable(lines) {
  const cache = new Map();
  const rows = [];
  const delimiter = lines.length > 1 && /^\|(?:-+\|)+$/u.test(lines[1]);
  const width = delimiter ? lines[1].split('|').length - 2 : 0;
  for (const [i, line] of lines.entries()) {
    if (delimiter && i === 1) { rows.push([]); continue; }
    let cells = cache.get(line);
    if (!cells) {
      if (!/^\|(?: [가-힣a-zA-Z0-9 ,.㎡%]+ \|)+$/u.test(line) || !/[가-힣a-zA-Z0-9]/u.test(line)) return null;
      // Other widths need the full header/overflow and continuation rules.
      if (delimiter && line.split('|').length - 2 !== width) return null;
      cells = [];
      let continues = false;
      for (let end = line.length - 1; end > 0;) {
        const start = line.lastIndexOf('|', end - 1) + 1;
        const text = line.slice(start, end);
        if (!continues) cells.push({ start, text });
        const trimmed = text.trim();
        if (trimmed) continues = continuation.test(trimmed.replace(/ {2,}/gu, ' '));
        end = start - 1;
      }
      cells.reverse();
      if (cache.size < 256) cache.set(line, cells);
    }
    rows.push(cells);
  }
  return rows;
}

export function tableRows(lines) {
  if (!lines.some(line => line.includes('|'))) return lines.map(() => []);
  const plain = plainTable(lines);
  if (plain) return plain;
  const rows = lines.map(readRow);
  const guard = guardedRuns(lines, rows);
  // The two historical passes only cap eligibility. New HTML/fence boundaries
  // and the original header width can otherwise expose previously skipped cells.
  const ceiling = previousLimits(lines, rows);
  const previousBlocks = blockRows(lines, rows);
  const previous = tableLimits(previousBlocks);
  const blocks = blockRows(lines, rows, true);
  const limits = tableLimits(blocks, isolatedRows(lines, blocks));
  const open = openHeaderLimits(lines, blocks, previousBlocks, guard);
  return rows.map((row, i) => {
    const limit = guard[i] ? Math.max(open[i], Math.min(limits[i], previous[i], ceiling[i])) : 0;
    if (!limit) return [];
    // Inspect the next nonempty cell even if it overflows the header. A reverse
    // pass handles long runs of empty cells without repeatedly scanning ahead.
    const kept = [];
    let continues = false;
    for (let j = row.cells.length - 1; j >= 0; j--) {
      const cell = row.cells[j];
      if (j < limit && !continues) kept.push(cell);
      const text = cell.text.replace(/[ \t　]+/gu, ' ').trim();
      if (text) continues = continuation.test(text);
    }
    return kept.reverse();
  });
}

// Keep offsets in the original cell. Normalize only digits, after validating grouping.
const endpointPrefix = /^[ \t　]*(?:(?<subject>상시[ \t　]*근로자|근로자(?:[ \t　]+수:?|\(파견[ \t　]+포함\))?|직원|근속기간|근속|지각|결근|평균임금|공사[ \t　]*금액|위원[ \t　]+정수|징계|휴게|[A-Za-z]?등급)[ \t　]+)?(?:(?<modifier>상시|월|주|연|일|만|약|최대)[ \t　]+)?/u;
const quantity = /(?<number>[1-9１-９][0-9０-９]{0,2}(?:,[0-9０-９]{3})+|[0-9０-９]+)[ \t　]*(?<unit>제곱미터|㎡|m²|퍼센트|만원|억원|시간|개월|호봉|개소|세대|명|인|人|초|분|년|주|일|원|점|회|급|배|평|대|층|개|건|kg|%|％|세)?[ \t　]*/uy;
const upperBound = /(미만|이하)\.?[ \t　]*$/u;
const period = new Set(['월', '주', '연', '일']);
const calendarUnits = ['년', '개월', '주', '일'];
const conversions = new Map([
  ['인', ['명', 1n]], ['人', ['명', 1n]],
  ['분', ['초', 60n]], ['시간', ['초', 3600n]],
  ['제곱미터', ['㎡', 1n]], ['m²', ['㎡', 1n]],
  ['％', ['%', 1n]], ['퍼센트', ['%', 1n]],
  ['만원', ['원', 10000n]], ['억원', ['원', 100000000n]],
]);

function readEndpoint(text) {
  const prefix = endpointPrefix.exec(text);
  quantity.lastIndex = prefix[0].length;
  let previousRank = -1;
  let months = 0n;
  let days = 0n;
  let units = '';
  do {
    const part = quantity.exec(text);
    if (!part) return null;
    const { number, unit } = part.groups;
    const value = BigInt(number.normalize('NFKC').replaceAll(',', ''));
    const rank = calendarUnits.indexOf(unit);
    units += (unit ?? '') + '/';
    if (rank < 0) {
      if (previousRank >= 0 || quantity.lastIndex !== text.length) return null;
      // 1b 검수: 「만」은 만 나이(세)일 때만 수식으로 읽는다(「만 5,000원」 등은 보류).
      if (prefix.groups.modifier === '만' && unit !== '세') return null;
      const [family, scale] = conversions.get(unit) ?? [unit, 1n];
      return { ...prefix.groups, family, units, months: 0n, value: value * scale };
    }
    if (prefix.groups.modifier === '만' && unit !== '년' && unit !== '개월') return null;
    if (rank <= previousRank) return null;
    previousRank = rank;
    if (unit === '년' || unit === '개월') months += value * (unit === '년' ? 12n : 1n);
    else days += value * (unit === '주' ? 7n : 1n);
  } while (quantity.lastIndex < text.length);
  return { ...prefix.groups, family: '기간', units, months, value: days };
}

export function integerRangeCommas(cells) {
  const positions = new Set();
  for (const { start, text } of cells) {
    const separator = text.indexOf('이상,');
    if (separator < 0) continue;
    // Same-unit short integer ranges need neither normalization nor conversion.
    const simple = /^ *(?:근로자 |직원 )?([0-9]{1,9})(인|명|원|개|시간) 이상, *([0-9]{1,9})\2 (미만|이하) *$/u.exec(text);
    if (simple) {
      const low = Number(simple[1]), high = Number(simple[3]);
      if (low < high || (low === high && simple[4] === '이하')) positions.add(start + separator + 2);
      continue;
    }
    const end = upperBound.exec(text);
    if (!end) continue;
    const low = readEndpoint(text.slice(0, separator));
    const high = readEndpoint(text.slice(separator + '이상,'.length, end.index));
    if (!low || !high || low.family !== high.family) continue;
    if (low.subject && high.subject && low.subject.replace(/[ \t　]/gu, '') !== high.subject.replace(/[ \t　]/gu, '')) continue;
    if (period.has(low.modifier) && period.has(high.modifier) && low.modifier !== high.modifier) continue;
    // 1b 검수: 주기 수식이 한쪽에만 있으면(빈도 대 기간) 단위 표기가 같을 때만 범위로 본다.
    if (period.has(low.modifier) !== period.has(high.modifier) && low.units !== high.units) continue;
    // Cancel shared months before taking the smallest possible upper-minus-lower difference.
    const months = high.months - low.months;
    const gap = months * (months < 0n ? 31n : 28n) + high.value - low.value;
    if (gap > 0n || (gap === 0n && end[1] === '이하')) positions.add(start + separator + '이상'.length);
  }
  return positions;
}
