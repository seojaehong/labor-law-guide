/** Only remove text that is wholly visible elsewhere; similarity/prefixes are not equivalence. */
export function isFullyCovered(text: string, visible: string): boolean {
  return text.length > 0 && visible.includes(text);
}
export function normalizeHoldingSummary(raw: string): string {
  const text=raw.trim();
  const match=text.match(/^([\s\S]*?)\n+쟁점:\s*([\s\S]*?)\n+판단:\s*([\s\S]*)$/);
  if(!match)return text;
  const parts=[{label:'',text:match[1].trim()},{label:'쟁점',text:match[2].trim()},{label:'판단',text:match[3].trim()}];
  return parts.filter((p,i)=>p.text&&!parts.some((other,j)=>j!==i&&isFullyCovered(p.text,other.text)&&(p.text!==other.text||j<i))).map(p=>p.label?`${p.label}\n${p.text}`:p.text).join('\n\n');
}

/**
 * text 의 문장(15자 이상, 공백을 지운 글자) 가운데 other 안에 그대로 들어 있는 문장의 비율(0~1).
 * 두 정리 글이 문장 단위로 겹치는지만 본다 — 통째 포함(isFullyCovered)이 아니라서 차례나 사이 글자가 달라도 잡힌다.
 * 화면에서 지우는 데 쓰지 않고, 겹치는 쪽을 접는 데만 쓴다.
 */
export function sentenceOverlapRatio(text: string, other: string, minLength = 15): number {
  const target = other.replace(/\s+/g, '');
  if (!target) return 0;
  const sentences = text.split(/[.。\n]/).map((s) => s.replace(/\s+/g, '')).filter((s) => s.length >= minLength);
  if (sentences.length === 0) return 0;
  return sentences.filter((s) => target.includes(s)).length / sentences.length;
}
