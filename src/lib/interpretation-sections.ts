import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';

function withoutSourceLink(text: string): string {
  return text.replace(/(?:^|\r?\n)[ \t]*---[ \t]*\r?\n\s*>[ \t]*\[원문 링크\]\([^\s()]+\)\s*$/u, '');
}

function normalize(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

// Only the excerpt uses parsed text. Never serialize it back into a source field.
function visibleText(node: DefaultTreeAdapterMap['node']): string {
  if ('value' in node) return node.value;
  if (!('childNodes' in node) || /^(script|style|iframe|object|svg|math|form)$/.test(node.nodeName)) return '';
  const text = node.childNodes.map(visibleText).join('');
  return /^(br|div|p|tr|td|th|li|h[1-6])$/.test(node.nodeName) ? '\n' + text + '\n' : text;
}

const answerHeading = /^[^\S\r\n]*(?:【[ \t]*회[ \t]*[시답][ \t]*\d*[ \t]*】|\[[ \t]*회[ \t]*[시답][ \t]*\d*[ \t]*\])(?=\s|$)/mu;
const sectionStart = /^[^\S\r\n]*(?:【|\[)\s*(?:질\s*의(?:\s*요\s*지)?|회\s*[시답]|이\s*유)\s*\d*\s*(?:】|\])/mu;

function adminCandidate(summary: string, detail: string, sameText: boolean): string {
  for (const field of [detail, summary]) {
    const match = answerHeading.exec(field);
    if (match) return field.slice(match.index + match[0].length);
  }
  // Do not promote a question or a document header when the answer is ambiguous.
  if (sameText || sectionStart.test(summary) || sectionStart.test(detail) || /(?:【|\[)\s*회\s*[시답]/u.test(detail)) return '';
  return detail;
}

const closing = new Map([
  ['(', ')'], ['（', '）'], ['[', ']'], ['“', '”'], ['‘', '’'],
  ['「', '」'], ['『', '』'], ['"', '"'],
]);

export function firstAnswerSentence(candidate: string): string {
  const plain = /[<&]/.test(candidate) ? visibleText(parseFragment(candidate)) : candidate;
  const text = plain.trim().replace(/^(?:\d{1,2}[.)](?!\d)|[가나다라마바사아자차카타파하]\.|○(?!○)|-(?!\d)|[①-⑳❑])\s*/u, '');
  const nextHeading = text.search(sectionStart);
  const limit = nextHeading < 0 ? text.length : nextHeading;
  const stack: string[] = [];
  for (let i = 0; i < limit; i++) {
    const char = text[i];
    if (char === stack[stack.length - 1]) {
      stack.pop();
      continue;
    }
    // A double quote can abbreviate the year in an older citation, e.g. "96.6.29.
    if (char === '"' && /^"\d{2}\.\s*\d{1,2}\.\s*\d{1,2}/.test(text.slice(i, i + 16))) continue;
    const close = closing.get(char);
    if (close) stack.push(close);
    if (stack.length) continue;
    if (char === '○' && text[i - 1] !== '○' && /\s/.test(text[i + 1])) return '';
    if (char === '\n' && /^[ \t]*(?:\d{1,2}[.)]|[가나다라마바사아자차카타파하]\.|-)\s/u.test(text.slice(i + 1))) return '';
    if (char === '.' && /[다음임함됨요]/u.test(text[i - 1]) && (i + 1 === text.length || /\s/u.test(text[i + 1]))) {
      const sentence = normalize(text.slice(0, i + 1));
      const length = Array.from(sentence).length;
      return length >= 20 && length <= 300 ? sentence : '';
    }
  }
  return '';
}

// Admin rows omit collectedBody. MOLAB can have a null full_text and still has a dedicated answer.
export function interpretationSections(summary: string, detail: string, collectedBody?: string | null) {
  const inquiry = withoutSourceLink(summary);
  const answer = withoutSourceLink(detail);
  const body = withoutSourceLink(collectedBody ?? '');
  const q = normalize(inquiry);
  const a = normalize(answer);
  const full = normalize(body);
  const candidate = collectedBody === undefined ? adminCandidate(inquiry, answer, a === q) : answer;
  // Prefer the original full text, then the inquiry on a normalized tie (as on master).
  const hideInquiry = full.includes(q) || (a.length > q.length && a.includes(q));
  const hideAnswer = full.includes(a) || q.includes(a);
  return {
    lead: firstAnswerSentence(candidate),
    inquiry: hideInquiry ? '' : inquiry,
    answer: hideAnswer ? '' : answer,
    body: full ? body : '',
  };
}
