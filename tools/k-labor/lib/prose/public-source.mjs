// Public checks report offsets in the original UTF-16 text even after line normalization.
const BREAK = /\r\n|[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/g;
const PAIRS = new Map([['「', '」'], ['『', '』'], ['“', '”'], ['‘', '’'], ['"', '"']]);

function maskQuotes(text) {
  const stack = [];
  let changes;
  for (const m of text.matchAll(/[「」『』“”‘’"]/g)) {
    const ch = m[0];
    if (stack.length && stack[stack.length - 1].close === ch) {
      changes ??= new Int32Array(text.length + 1);
      changes[stack.pop().start]++;
      changes[m.index + 1]--;
    } else if (PAIRS.has(ch)) {
      stack.push({ start: m.index, close: PAIRS.get(ch) });
    }
  }
  if (!changes) return text;
  for (let i = 1; i < text.length; i++) changes[i] += changes[i - 1];
  // A full stop breaks the public patterns. Keep every line break and UTF-16 offset.
  return text.replace(/[^\r\n\v\f\x1c-\x1e\x85\u2028\u2029]+/g, (row, at) => {
    let out = '';
    for (let i = 0; i < row.length; i++) {
      const k = at + i;
      out += changes[k] > 0 && row[i] !== '*' ? '.' : row[i];
    }
    return out;
  });
}

export function publicSource(text) {
  const starts = [0];
  for (const m of text.matchAll(BREAK)) starts.push(m.index + m[0].length);
  const lines = text.split(BREAK);
  const masked = maskQuotes(text);
  const maskedLines = masked === text ? lines : masked.split(BREAK);
  const columns = new Map();

  // The public rhetoric pack's only inline formatting transform removes paired stars.
  function offset(line, col) {
    const i = line - 1;
    if (!columns.has(i)) {
      if (!lines[i].includes('**')) {
        columns.set(i, null);
        return starts[i] + col;
      }
      const original = [];
      for (let k = 0; k < lines[i].length; k++) {
        if (lines[i].startsWith('**', k)) k++;
        else original.push(k);
      }
      columns.set(i, original);
    }
    return starts[i] + (columns.get(i)?.[col] ?? col);
  }
  return { lines, starts, maskedLines, offset };
}
