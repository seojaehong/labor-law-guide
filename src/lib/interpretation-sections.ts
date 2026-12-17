import { parseFragment } from 'parse5';
import { collectedSourceText } from '@/components/CollectedSourceBody';
import { unwrapSourceAnnotations } from '@/lib/legal-display-text';

function withoutSourceLink(text: string): string {
  return text.replace(/(?:^|\r?\n)[ \t]*---[ \t]*\r?\n\s*>[ \t]*\[원문 링크\]\([^\s()]+\)\s*$/u, '');
}

const answerHeading = /^[^\S\r\n]*(?:【[ \t]*회[ \t]*[시답][ \t]*\d*[ \t]*】|\[[ \t]*회[ \t]*[시답][ \t]*\d*[ \t]*\])(?=\s|$)/mu;
const sectionStart = /^[^\S\r\n]*(?:【|\[)\s*(?:질\s*의(?:\s*요\s*지)?|회\s*[시답]|이\s*유)\s*\d*\s*(?:】|\])/mu;
const listMarker = /^(?:\d{1,2}[.)](?!\d)|[가나다라마바사아자차카타파하]\.|○(?!○)|-(?!\d)|[①-⑳❑])[ \t]*/u;
const closing = new Map([['(', ')'], ['（', '）'], ['[', ']']]);

type Row =
  | { summary: string | null; holding_points: string | null }
  | { inquiry_summary: string | null; answer_summary: string | null; full_text?: string | null };

function suppress(reason: string) {
  return { lead: null, reason };
}

// Decode entities without letting the HTML parser discard angle-bracketed names.
function decode(text: string): string {
  if (!text.includes('&')) return text;
  return parseFragment(text.replaceAll('<', '&lt;')).childNodes
    .map(node => 'value' in node ? node.value : '').join('');
}

function field(value: string | null) {
  const original = unwrapSourceAnnotations(value ?? '');
  const text = withoutSourceLink(original);
  const visible = collectedSourceText(original);
  return { original, text, visible };
}

type Field = ReturnType<typeof field>;

function decideLead(molab: boolean, inquiry: Field, answer: Field) {
  const fallback = !molab && answer.original !== answer.text && !answer.text.trim();
  const source = fallback ? inquiry.text : answer.text;
  if (!source.trim()) return suppress('no_answer');
  const heading = molab ? null : answerHeading.exec(source);
  if (!molab && !heading && (fallback || sectionStart.test(inquiry.text) || sectionStart.test(source) || /(?:【|\[)\s*회\s*[시답]/u.test(source))) {
    return suppress('ambiguous_heading');
  }
  const offset = heading ? heading.index + heading[0].length : 0;
  if (source.slice(0, offset).includes('<!--')) return suppress('comment');
  const text = decode(source.slice(offset).trimStart()).replace(listMarker, '');
  const stack: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\n' || char === '\r') return suppress('line_break');
    if (/[“”"‘’'\x60「」『』]/u.test(char)) return suppress('quotation');
    if (text.startsWith('<!--', i) || text.startsWith('-->', i)) return suppress('comment');
    if (char === '<' || char === '>') return suppress('angle_bracket');
    if (char === '○' && text[i - 1] !== '○' && /\s/u.test(text[i + 1])) return suppress('next_item');
    if (char === stack[stack.length - 1]) {
      stack.pop();
      continue;
    }
    const close = closing.get(char);
    if (close) stack.push(close);
    if (char !== '.') continue;
    if (/[가-하]\. ?[항목호]/u.test(text.slice(i - 1, i + 3))) return suppress('item_reference');
    if (stack.length || !/[다음임함됨요]/u.test(text[i - 1])) continue;
    // Some MOLAB entries start the next bullet immediately after the period.
    if (i + 1 < text.length && !/\s/u.test(text[i + 1]) && text[i + 1] !== '○') continue;
    const lead = text.slice(0, i + 1).replace(/\s+/gu, ' ').trim();
    const length = Array.from(lead).length;
    if (length < 20 || length > 300) return suppress('length');
    if (!answer.visible.includes(lead)) return suppress('not_in_answer');
    if (inquiry.visible.includes(lead)) return suppress('in_inquiry');
    return { lead, reason: 'shown' };
  }
  return suppress('no_sentence');
}

type TextNode = { nodeName: string; value?: string; childNodes?: TextNode[] };

// Stored words with tags removed and entities decoded, but list numbers, spacing and link targets kept.
function squash(text: string): string {
  const parts: string[] = [];
  const walk = (node: TextNode) => {
    if (node.nodeName === '#text') parts.push(node.value ?? '');
    else if (node.nodeName !== '#comment') node.childNodes?.forEach(walk);
  };
  walk(parseFragment(text) as unknown as TextNode);
  return parts.join('').replace(/\s+/gu, ' ').trim();
}

function comparable(source: Field): string {
  return source.original === source.text ? source.visible : collectedSourceText(source.text);
}

function fields(row: Row) {
  const molab = 'answer_summary' in row;
  const inquiry = field(molab ? row.inquiry_summary : row.summary);
  const answer = field(molab ? row.answer_summary : row.holding_points);
  return { molab, inquiry, answer };
}

// Only comparisons drop the footer. The page and all export paths keep the stored fields.
export function interpretationSections(row: Row) {
  const { molab, inquiry, answer } = fields(row);
  const identical = Boolean(answer.original && answer.original === inquiry.original);
  const question = molab ? '' : comparable(inquiry);
  // Rendered text alone drops list numbers, tag spacing and added notices, so the stored words must match too.
  const duplicate = question && answer.visible.includes(question) && comparable(answer).includes(question)
    && squash(answer.text).includes(squash(inquiry.text));
  const hideInquiry = !molab && (identical || duplicate);
  // Master exported byte-identical fields once, under the inquiry title.
  const answerExportTitle = identical ? (molab ? null : '질의 요지') : '회시 요지';
  return {
    ...decideLead(molab, inquiry, answer),
    inquiry: hideInquiry ? '' : inquiry.original,
    answer: answer.original,
    answerFirst: molab && !identical && Boolean(inquiry.original.trim() && answer.original.trim()),
    answerExportTitle,
    showDetailNotice: Boolean(answer.original && !identical),
    body: 'full_text' in row ? unwrapSourceAnnotations(row.full_text ?? '') : '',
  };
}

// The corpus runner can pass either table's raw fields, including nullable summaries.
export function answerLead(row: Row): { lead: string | null; reason: string } {
  const { molab, inquiry, answer } = fields(row);
  return decideLead(molab, inquiry, answer);
}
