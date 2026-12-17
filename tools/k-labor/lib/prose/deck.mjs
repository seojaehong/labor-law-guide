// Mask balanced quotations without changing code-point columns, including nested dialogue.
const pairs = new Map([['「', '」'], ['“', '”']]);
function maskDialogue(text) {
  const stack = [];
  const chars = [...text];
  let start = 0;
  for (let i = 0; i < chars.length; i++) {
    const close = pairs.get(chars[i]);
    if (close) {
      if (!stack.length) start = i;
      stack.push(close);
    } else if (stack.length && stack.at(-1) === chars[i]) {
      stack.pop();
      if (!stack.length) chars.fill('·', start, i + 1);
    }
  }
  return chars.join('');
}

export function deckLines(text) {
  const lines = Array.isArray(text) ? text.map((p) => p.text) : text.split(/\r\n?|\n/);
  return lines.map((line) => maskDialogue(line.trimEnd()));
}

// Only the first non-empty paragraph of a shape can be its title.
// Anchor one group finding on the first card, never on a concatenation of titles.
export function trioStarts(rows, lines, rx, maxDelta) {
  const slides = new Map();
  const starts = new Set();
  if (!Array.isArray(rows)) return starts;
  rows.forEach(({ slide, shape }, i) => {
    if (slide == null || shape == null || !lines[i].trim()) return;
    if (!slides.has(slide)) slides.set(slide, { seen: new Set(), titles: [] });
    const { seen, titles } = slides.get(slide);
    const key = String(shape);
    if (seen.has(key)) return;
    seen.add(key);
    rx.lastIndex = 0;
    if (rx.test(lines[i])) titles.push({ i, length: [...lines[i].trim()].length });
  });
  for (const { titles } of slides.values()) {
    // A separate, longer headline can have the same ending. Ignore ambiguous
    // groups of four or more rather than choosing three arbitrary cards.
    titles.sort((a, b) => a.length - b.length);
    let start = 0;
    for (let end = 1; end <= titles.length; end++) {
      if (end < titles.length && titles[end].length - titles[end - 1].length <= maxDelta) continue;
      if (end - start === 3 && titles[end - 1].length - titles[start].length <= maxDelta) {
        starts.add(Math.min(titles[start].i, titles[start + 1].i, titles[start + 2].i));
      }
      start = end;
    }
  }
  return starts;
}
