import type { NewYearStyle } from '@/lib/office/pptx/newyear';
import { PROMPT_TARGETS, type PromptTarget } from './newyear-ai-prompt';

// 새해 법령 페이지에서 세는 버튼. 누른 횟수와 성공 여부만 보내고, 파일·입력한 글·방문자 정보는 보내지 않는다.
const styles = ['report', 'toss', 'consulting', 'blue'] as const satisfies readonly NewYearStyle[];
const fonts = ['present', 'square'] as const;

export type NewYearClick =
  | `ppt-${NewYearStyle}-${typeof fonts[number]}` | 'ppt-company' | 'ppt-company-open' | `ppt-company-${0 | 1 | 2 | 3}`
  | `prompt-${PromptTarget}` | 'copy-all' | 'copy-item';

const clicks = new Set<string>([
  ...styles.flatMap(style => fonts.map(font => `ppt-${style}-${font}` as const)),
  // open 은 고른 파일을 읽었나, 숫자는 만든 결과(0 기본 · 1 회사색상 · 2 회사장식 · 3 회사양식), 숫자 없는 것은 만들기 실패
  'ppt-company-open', 'ppt-company-0', 'ppt-company-1', 'ppt-company-2', 'ppt-company-3', 'ppt-company',
  ...PROMPT_TARGETS.map(target => `prompt-${target.id}` as const),
  'copy-all', 'copy-item',
] satisfies NewYearClick[]);

export const isNewYearClick = (value: unknown): value is NewYearClick =>
  typeof value === 'string' && clicks.has(value);

/** 기다리지 않고 실패도 무시한다. 기록이 안 돼도 내려받기와 복사는 그대로 끝나야 한다. */
export function recordNewYearClick(action: NewYearClick, ok: boolean) {
  void fetch('/api/laws/usage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ok }),
    keepalive: true,
  }).catch(() => {});
}
