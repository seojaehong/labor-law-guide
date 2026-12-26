import { collectNodeText, type ExportNode } from '@/lib/decision-export';
import { trimBlankLines } from '@/lib/judgment-reason';

function textContent(node: ExportNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  return Array.from(node.childNodes, textContent).join('');
}

export function blockCopyText(el: ExportNode & { textContent?: string | null }): string {
  return el.getAttribute?.('data-export-verbatim') != null
    ? trimBlankLines(el.textContent ?? textContent(el))
    : collectNodeText(el);
}

export function blockMarkdown(input: {
  heading: string;
  text: string;
  docNumber: string | null;
  date: string | null;
  url: string;
}): string {
  const { heading, text, docNumber, date, url } = input;
  const source = (docNumber ?? '행정해석') + (date ? ' (' + date + ')' : '');
  return '### ' + heading + '\n\n' + text.trim() + '\n\n> 출처: ' + source + ' · ' + url;
}
