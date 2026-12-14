type Sections = Record<'inquiry' | 'answer' | 'reason' | 'body', string>;

const heading = /(?:【|\[)\s*(질\s*의(?:\s*요\s*지)?|회\s*[시답]|이\s*유)\s*(\d*)\s*(?:】|\])/g;

function splitField(text: string, fallback: keyof Sections): Sections {
  const parts: Sections = { inquiry: '', answer: '', reason: '', body: '' };
  let key = fallback;
  let start = 0;
  for (const match of text.matchAll(heading)) {
    parts[key] += text.slice(start, match.index);
    key = match[1].startsWith('질') ? 'inquiry' : match[1].startsWith('회') ? 'answer' : 'reason';
    if (parts[key]) parts[key] += '\n\n';
    // Keep numbered labels with their paragraphs when regrouping interleaved Q&A.
    start = match.index + (match[2] ? 0 : match[0].length);
  }
  parts[key] += text.slice(start);
  return parts;
}

function mergeText(current: string, incoming: string): string {
  const a = current.trim().replace(/\s+/g, ' ');
  const b = incoming.trim().replace(/\s+/g, ' ');
  // Some summaries stop mid-sentence at the storage limit.
  if (a.startsWith(b)) return current.trim();
  if (b.startsWith(a)) return incoming.trim();
  return current.trim() + '\n\n' + incoming.trim();
}

export function interpretationSections(summary: string, detail: string, collectedBody: string): Sections {
  const answer = detail.trim().replace(/(?:^|\n)(?:[ \t]*---\s*)?[ \t]*>\s*\[원문 링크\]\([^\r\n]+\)$/, '').trim();
  const sections = splitField(summary, 'inquiry');
  const fields = [
    splitField(answer === summary.trim() ? '' : answer, 'answer'),
    splitField(collectedBody, 'body'),
  ];
  for (const field of fields) {
    for (const key of ['inquiry', 'answer', 'reason', 'body'] as const) {
      sections[key] = mergeText(sections[key], field[key]);
    }
  }
  return sections;
}

export function firstAnswerSentence(answer: string): string {
  const text = answer
    .replace(/<(script|style|iframe|object|svg|math|form)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<br\s*\/?>|<\/(?:p|div|tr|li)>/gi, '\n')
    .replace(/<\/?[a-z][^>]*(?:>|$)/gi, '')
    .trim()
    .replace(/^(?:【|\[)\s*회\s*[시답]\s*\d+\s*(?:】|\])\s*/, '')
    .replace(/^(?:(?:\d+[.)](?!\d)|[가나다라마바사아자차카타파하]\.|○(?!○)|[❑①-⑳-])\s*)+/, '');
  // A doubled circle can mask a name. Only a single circle starts another bullet.
  const paragraph = text.split(/(?<!○)○(?!○)/, 1)[0];
  const sentence = paragraph.match(/^[\s\S]*?[다음임함됨요]\./)?.[0] ?? paragraph.split(/\r?\n/, 1)[0];
  const lead = sentence.replace(/\s+/g, ' ').trim();
  return lead.length > 160 ? lead.slice(0, 160) + '…' : lead;
}
