// 새해 법령 페이지 의견란 — 화면과 API 가 같은 한도와 검사를 쓴다. 이메일은 적은 경우에만 받고, 이름·전화번호는 받지 않는다.
// 화면이 이 파일을 읽으므로 판(laws-newyear.ts)은 여기서 import 하지 않고 API 가 넘긴다.
import type { NewYearEdition } from '@/content/laws-newyear';

export const FEEDBACK_MAX = 2000;
export const PAGE_FEEDBACK = '페이지 전체';

const EMAIL_RX = /^[^\s@<>",;:]+@[^\s@<>",;:]+\.[^\s@<>",;:]+$/;

export type Feedback = { year: number; subject: string; message: string; email?: string };

/** 받은 값을 검사한다. 항목은 그 판에 있는 카드 id 만 받아 제목으로 바꾼다 — 보낸 글자를 메일 제목에 그대로 쓰지 않는다 */
export function parseFeedback(body: unknown, editionOf: (year: number) => NewYearEdition | null): { ok: true; value: Feedback } | { ok: false; error: string } {
  const { year, item, message, email } = (body ?? {}) as Record<string, unknown>;
  const edition = typeof year === 'number' ? editionOf(year) : null;
  if (!edition) return { ok: false, error: '요청 형식이 올바르지 않습니다.' };
  const card = item ? edition.items.find(i => i.id === item) : null;
  if (item && !card) return { ok: false, error: '요청 형식이 올바르지 않습니다.' };
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text) return { ok: false, error: '의견 내용을 적어 주세요.' };
  if (text.length > FEEDBACK_MAX) return { ok: false, error: `의견은 ${FEEDBACK_MAX.toLocaleString('ko-KR')}자까지 보낼 수 있습니다.` };
  const address = typeof email === 'string' ? email.trim() : '';
  if (address && (address.length > 254 || !EMAIL_RX.test(address))) return { ok: false, error: '이메일 형식이 올바르지 않습니다.' };
  return { ok: true, value: { year: edition.year, subject: card?.title ?? PAGE_FEEDBACK, message: text, ...(address && { email: address }) } };
}
