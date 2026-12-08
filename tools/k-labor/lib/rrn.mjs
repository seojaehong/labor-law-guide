// Match on folded text, but always report positions in the original string.
const invisible = /[\p{Cf}\p{Mn}\p{Me}\p{Cn}\p{Co}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u115F\u1160\u3164\uFFA0\u2800\uFFFC]/u;
const dash = /[\p{Pd}\u2212\u02D7\u2796\u3161\u1173\u30FC\u2500\u2501\u4E00]/u;
const wholeHex64 = /^[0-9a-f]{64}$/i;
const hex64 = /\b[0-9a-f]{64}\b/gi;
const alnum = /[0-9a-z]/i;

function fold(source, documentView = false) {
  const offsets = [];
  let delta = 0;
  const folded = source.replace(/[^\t\n\x20-\x7e]/gu, (ch, at) => {
    let value = ch.normalize('NFKC');
    if (invisible.test(ch) || (documentView && /[\r\u2028\u2029]/u.test(ch))) value = '';
    else if (/\p{No}/u.test(ch)) value = '#';
    else if (dash.test(value)) value = '-';
    if (ch.length !== value.length) {
      delta += ch.length - value.length;
      offsets.push({ end: at + ch.length - delta, delta });
    }
    return value;
  });
  // Matches arrive in order. At a deleted character a start belongs to the
  // following digit, while an end belongs to the preceding digit.
  let i = 0;
  function original(at, start) {
    while (i < offsets.length && (start ? offsets[i].end <= at : offsets[i].end < at)) i++;
    return at + (i ? offsets[i - 1].delta : 0);
  }
  return { folded, original };
}

const gap = String.raw`\s*`;
const horizontal = String.raw`[^\S\r\n\u2028\u2029\t]*`;
const d = String.raw`\d`;
const pair = (a, b) => a + gap + b;
const month = `(?:${pair('0', '[1-9]')}|${pair('1', '[0-2]')})`;
const day = `(?:${pair('0', '[1-9]')}|${pair('[12]', d)}|${pair('3', '[01]')})`;
const birth = pair(d, d) + gap + month + gap + day;
const six = Array(6).fill(d).join(gap);
const tail = (first) => first + gap + six;
const punct = String.raw`[-./_*~()]{1,3}`;
// A Markdown column separator is structural only next to an explicit dash.
const column = String.raw`(?:\|\s*)?`;
const dashed = gap + column + '-{1,3}' + gap + column;
const bounded = (body) => new RegExp(String.raw`(?<!\d)(?:${body})(?!\d)`, 'gu');

// Document paragraphs keep their bare line boundary. Plain-text policies can
// accept all whitespace between the two complete halves.
function complete(head, first, bareGap = horizontal) {
  const right = tail(first);
  const bareHead = head.replaceAll(gap, '');
  const bareTail = right.replaceAll(gap, '');
  return head + '(?:' + dashed + '|' + punct + ')' + right + '|' + bareHead + bareGap + bareTail;
}
const partial = six + gap + '-' + gap + '[1-8]' + `(?:${gap}${d}){0,6}`;
// Use month/day and first-tail-digit rules for input. No checksum is required.
// The output and log policies retain their historically wider masking rules.
const policies = {
  xlsx: bounded(complete(birth, '[1-8]')),
  document: bounded(complete(birth, '[1-8]')),
  prose: bounded(complete(birth, '[1-8]', gap)),
  partial: bounded(partial),
  fullShape: bounded(complete(six, '[1-8]')),
  log: bounded(six + gap + '-' + gap + tail(d)),
  a2a: bounded(six + gap + '-' + gap + tail('[1-4]')),
  roster: bounded(complete(six, d)),
};

// Keep the original policies on their original text views. Folding can change
// a digit boundary, and a wider match can overlap a narrower one.
const legacyBirth = String.raw`\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])`;
const legacyMiddle = String.raw`\s*(?:-\s*)?`;
export const legacyLike = bounded(legacyBirth + legacyMiddle + '[1-8]' + String.raw`\d{6}`);
const legacyDocument = bounded(legacyBirth + String.raw`(?:[-./_*~()]{1,3}|[^\S\n]*(?:-{1,3}[^\S\n]*)?)[1-8]\d{6}`);
const legacyMask = {
  fullShape: bounded(String.raw`\d{6}` + legacyMiddle + String.raw`[1-8]\d{6}`),
  partial: bounded(String.raw`\d{6}\s*-\s*[1-8]\d{0,6}`),
  a2a: /\b\d{6}\s*-\s*[1-4]\d{6}\b/g,
  log: /\d{6}\s*-\s*\d{7}/g,
};
function* rawMatches(source, pattern) {
  for (const m of source.matchAll(pattern)) {
    yield { start: m.index, end: m.index + m[0].length, digits: m[0].replace(/\D/g, '') };
  }
}

function* foldedMatches(source, policy, documentView = false, workbook = policy === 'xlsx') {
  const { folded, original } = fold(source, documentView);
  // A non-separator sentinel prevents a digest from joining surrounding digits.
  const t = workbook ? folded : folded.replace(hex64, h => (documentView ? ' ' : '#').repeat(h.length));
  let wordEnd = 0;
  let firstLetter = -1;
  let lastLetter = -1;
  for (const match of t.matchAll(documentView ? legacyDocument : policies[policy])) {
    const at = match.index;
    const end = at + match[0].length;
    if (workbook && (/\p{Nd}$/u.test(t.slice(Math.max(0, at - 2), at)) ||
        /^\p{Nd}/u.test(t.slice(end, end + 2)))) continue;
    if ((policy === 'document' || policy === 'prose') && /^\d{13}$/.test(match[0])) {
      if (at >= wordEnd) {
        let start = at;
        wordEnd = end;
        while (start > 0 && alnum.test(t[start - 1])) start--;
        while (wordEnd < t.length && alnum.test(t[wordEnd])) wordEnd++;
        const word = t.slice(start, wordEnd);
        firstLetter = lastLetter = -1;
        if (word.length >= 16 && /^[0-9a-f]+$/i.test(word)) {
          firstLetter = start + word.search(/[a-f]/i);
          for (let j = wordEnd - 1; j >= start; j--) {
            if (/[a-f]/i.test(t[j])) { lastLetter = j; break; }
          }
        }
      }
      if (firstLetter >= 0 && firstLetter < at && lastLetter >= end) continue;
    }
    yield { start: original(at, true), end: original(end, false), digits: match[0].replace(/\D/g, '') };
  }
}

// Merge sorted streams by source position without dropping overlapping IDs.
function* ordered(first, second) {
  let a = first.next();
  let b = second.next();
  while (!a.done || !b.done) {
    if (!a.done && !b.done && a.value.start === b.value.start && a.value.end === b.value.end) {
      yield a.value;
      a = first.next();
      b = second.next();
    } else if (b.done || (!a.done && a.value.start <= b.value.start)) {
      yield a.value;
      a = first.next();
    } else {
      yield b.value;
      b = second.next();
    }
  }
}

export function* rrnMatches(value, policy = 'document') {
  const source = String(value ?? '');
  if (policy === 'legacyDocument') {
    yield* foldedMatches(source, 'document', true);
    return;
  }
  const extended = foldedMatches(source, policy);
  if (policy === 'document') yield* ordered(foldedMatches(source, policy, true), extended);
  else if (policy === 'prose') yield* ordered(rawMatches(source.replace(hex64, h => '_'.repeat(h.length)), legacyLike), extended);
  else yield* extended;
}

// Both the old and extended mask consume complete IDs before partial ones.
// Scan partials only in the remaining gaps so they cannot truncate a full ID.
function* maskRanges(source, legacy, workbook = false) {
  const scan = (s, policy) => legacy ? rawMatches(s, legacyMask[policy]) : foldedMatches(s, policy, false, workbook);
  let at = 0;
  function* partials(end) {
    if (at === end) return;
    for (const m of scan(source.slice(at, end), 'partial')) {
      yield { start: at + m.start, end: at + m.end };
    }
  }
  for (const m of scan(source, 'fullShape')) {
    yield* partials(m.start);
    yield m;
    at = m.end;
  }
  yield* partials(source.length);
}

export function maskRrn(source, policy = 'mask', marker = '******-*******') {
  if (policy === 'mask' && wholeHex64.test(source)) return source;
  let ranges;
  if (policy === 'xlsx') {
    // Workbook text can contain an ID inside a longer token, even a hex digest.
    ranges = foldedMatches(source, 'xlsx');
    if (!wholeHex64.test(source)) {
      // Full and partial masks must see the same folded digit boundaries.
      ranges = ordered(ranges, maskRanges(source, false, true));
    }
  } else if (policy === 'mask' || policy === 'excerpt') {
    ranges = ordered(maskRanges(source, true), maskRanges(source, false));
    if (policy === 'excerpt') {
      // Excerpts can end inside a number; the original guard also hid digit runs.
      const fragments = rawMatches(source, /\d{6}\s*-\s*\d{1,7}/g);
      ranges = ordered(ranges, ordered(fragments, rawMatches(source, /\d{6,}/g)));
    }
  } else {
    ranges = ordered(rawMatches(source, legacyMask[policy]), foldedMatches(source, policy));
  }
  let out = '';
  let at = 0;
  let end = 0;
  const render = () => {
    const part = source.slice(at, end);
    if (policy === 'excerpt' && /^\d+$/.test(part)) return '*'.repeat(part.length);
    if (/[\r\n|\u2028\u2029]/u.test(part) && !/^\d{6}\s+[1-8]\d{6}$/.test(part)) {
      return part.replace(/[^\s|\p{Pd}]/gu, '*');
    }
    return marker;
  };
  for (const m of ranges) {
    if (m.start >= end) {
      if (at < end) out += render();
      out += source.slice(end, m.start);
      at = m.start;
    }
    end = Math.max(end, m.end);
  }
  return out + (at < end ? render() : '') + source.slice(end);
}
