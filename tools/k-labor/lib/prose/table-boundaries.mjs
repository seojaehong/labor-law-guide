const quotes = new Map([['“', '”'], ['‘', '’'], ['「', '」'], ['『', '』'], ['"', '"'], ["'", "'"]]);
const horizontal = /^[ \t　]*$/u;
const continuation = /^(?:인 경우|에 해당하면|일 때|이면)|^(?:[가-힣]+[은는이가]|이 되면) (?:신고한다|적용한다)\.?$/u;

const protectedRow = Symbol('protected row');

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
  if (!pipes.length) return null;
  if (ticks || closing.length) return protectedRow;
  const left = horizontal.test(line.slice(0, pipes[0]));
  const right = horizontal.test(line.slice(pipes.at(-1) + 1));
  const edges = [...(left ? [] : [-1]), ...pipes, ...(right ? [] : [line.length])];
  const cells = edges.slice(1).map((end, i) => ({
    start: edges[i] + 1, text: line.slice(edges[i] + 1, end),
  }));
  const separator = cells.every(c => /^[ \t　:=_*+\-]*$/u.test(c.text));
  const valid = separator && cells.length > 0 && cells.every(c => /^[ \t　]*:?-+:?[ \t　]*$/u.test(c.text));
  const bounded = pipes[0] === 0 && right;
  const padded = cells.length === 1 || cells.every(c => !c.text || /^[ \t　]|[ \t　]$/u.test(c.text));
  return { cells, separator, valid, bounded, padded };
}

// Retain raw UTF-16 offsets. Only fully bounded rows can contribute in slice 1a.
export function tableRows(lines) {
  let fence = '';
  const rows = lines.map(line => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence) {
      if (marker && marker[1].startsWith(fence) && horizontal.test(marker[2])) fence = '';
      return line.includes('|') ? protectedRow : null;
    }
    if (marker) { fence = marker[1]; return line.includes('|') ? protectedRow : null; }
    return readRow(line);
  });
  let rejected = false;
  let width = 0;
  return rows.map((row, i) => {
    if (!row || row === protectedRow) {
      if (!row) rejected = false;
      width = 0;
      return [];
    }
    if (row.separator) {
      if (!row.valid || !rows[i - 1]?.cells || rows[i - 1].separator || rows[i - 1].cells.length !== row.cells.length) {
        rejected = true;
        width = 0;
      }
      return [];
    }
    const next = rows[i + 1];
    if (next?.separator) {
      rejected = !next.valid || next.cells.length !== row.cells.length;
      width = !rejected && row.bounded && next.bounded ? row.cells.length : 0;
    }
    if (rejected || !row.bounded || (!width && !row.padded)) return [];
    return row.cells.slice(0, width || row.cells.length).filter((_, j) => {
      if (width || !row.cells[j + 1]) return true;
      const following = row.cells[j + 1].text.replace(/[ \t　]+/gu, ' ').trim();
      return !continuation.test(following);
    });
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
