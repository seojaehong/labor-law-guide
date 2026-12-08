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
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\') { slashes++; continue; }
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


// A width from a header without outer pipes only limits the old standalone rule.
// Only a fully bounded header and separator can admit tightly packed cells.
function tableLimits(rows) {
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
      if (!row.valid || !rows[i - 1]?.cells || rows[i - 1].separator || rows[i - 1].cells.length !== row.cells.length) {
        rejected = true;
        width = 0;
        formal = false;
      }
      return 0;
    }
    const next = rows[i + 1];
    if (next?.separator) {
      rejected = !next.valid || next.cells.length !== row.cells.length;
      width = rejected ? 0 : row.cells.length;
      formal = !rejected && row.bounded && next.bounded;
    }
    return !rejected && row.bounded && (formal || row.padded) ? width || row.cells.length : 0;
  });
}

// Keep the previous eligibility ceiling. A corrected block boundary can change
// the phase of every later fence or turn an old overflow cell into a standalone cell.
function previousLimits(lines, rows) {
  let fence = '';
  return tableLimits(lines.map((line, i) => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence || marker) {
      if (!fence) fence = marker[1];
      else if (marker && marker[1].startsWith(fence) && horizontal.test(marker[2])) fence = '';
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

function blockRows(lines, rows) {
  let fence = '';
  let fenceIndent = 0;
  let listIndent = 0;
  let lazy = false;
  let htmlEnd = '';
  let ticks = 0;
  return lines.map((source, i) => {
    const line = source.endsWith('\r') ? source.slice(0, -1) : source;
    const blank = /^[ \t]*$/u.test(line);
    const indent = line.match(/^ */u)[0].length;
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
    const marker = /^ {0,3}(`{3,}|~{3,})([\s\S]*)$/u.exec(body);
    if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
      fence = marker[1];
      fenceIndent = listIndent;
      ticks = 0;
      lazy = false;
      return protectedRow;
    }
    if (/<!--|<pre(?=[\s/>]|$)/iu.test(line)) {
      htmlEnd = htmlBlockEnd(line, '');
      ticks = 0;
      return protectedRow;
    }
    if (/^ {0,3}#{1,6}(?:[ \t]|$)/u.test(line)) {
      ticks = 0;
      lazy = false;
      return protectedRow;
    }
    if (list || /^ *>/.test(line)) lazy = true;
    const code = inlineCode(line, ticks);
    ticks = code.ticks;
    if (lazy || listIndent || code.uncertain) return line.includes('|') ? unfinished : protectedRow;
    return rows[i];
  });
}

export function tableRows(lines) {
  const rows = lines.map(readRow);
  const ceiling = previousLimits(lines, rows);
  const limits = tableLimits(blockRows(lines, rows));
  return rows.map((row, i) => {
    const limit = Math.min(limits[i], ceiling[i]);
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

// Parse entire endpoints; a suffix of a condition or of a grouped number cannot qualify.
// Area, age, currency scales and composite durations have separate grammars.
const endpoint = /(?:(?<subject>상시[ \t　]*근로자|근로자(?:[ \t　]+수:?|\(파견[ \t　]+포함\))?|직원|근속기간|근속|지각|결근|평균임금|공사[ \t　]*금액|위원[ \t　]+정수|징계|휴게|[A-Za-z]?등급)[ \t　]+)?(?:(?<modifier>상시|월|주|연|일|만|약|최대)[ \t　]+)?(?<number>[0-9０-９]+)(?:[ \t　]*(?<unit>시간|개월|호봉|개소|세대|명|인|人|초|분|년|주|일|원|점|회|급|배|평|대|층|개|건|kg|%|％))?/u;
const lower = new RegExp('^[ \\t　]*' + endpoint.source + '[ \\t　]*이상$', 'u');
const upper = new RegExp('^[ \\t　]*' + endpoint.source + '[ \\t　]*(?<bound>미만|이하)\\.?[ \\t　]*$', 'u');

const period = new Set(['월', '주', '연', '일']);

export function integerRangeCommas(cells) {
  const positions = new Set();
  for (const { start, text } of cells) {
    const comma = text.indexOf(',');
    if (comma < 0) continue;
    const low = lower.exec(text.slice(0, comma))?.groups;
    const high = upper.exec(text.slice(comma + 1))?.groups;
    if (!low || !high || low.unit !== high.unit) continue;
    if (low.subject && high.subject && low.subject.replace(/[ \t　]/gu, '') !== high.subject.replace(/[ \t　]/gu, '')) continue;
    if (period.has(low.modifier) && period.has(high.modifier) && low.modifier !== high.modifier) continue;
    const a = low.number.normalize('NFKC').replace(/^0+(?=\d)/u, '');
    const b = high.number.normalize('NFKC').replace(/^0+(?=\d)/u, '');
    if (a.length < b.length || (a.length === b.length && (a < b || (a === b && high.bound === '이하')))) {
      positions.add(start + comma);
    }
  }
  return positions;
}
