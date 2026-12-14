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
