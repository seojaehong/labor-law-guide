import { todayKst } from '@/lib/tool-kit';

// 근로계약서 작성 도구를 끝낸 기록 — 처음인지 다시인지, 그리고 처음 끝낸 직후 한 번 묻는 용도 답.
// 🔒 정해진 네 이름 중 하나만 보낸다. 방문자 번호·날짜·계약서 입력값은 보내지 않는다. 끝낸 적이 있다는 표시는 이 브라우저에만 있다.
// 구글 애널리틱스로 보내지 않는다 — 그쪽 기록에는 브라우저를 구분하는 쿠키 번호가 붙는다.

const events = ['first', 'again', 'work', 'trial'] as const;
export type FinishEvent = (typeof events)[number];

export const isFinishEvent = (value: unknown): value is FinishEvent => (events as readonly unknown[]).includes(value);

/** 처음 끝낸 날짜(YYYY-MM-DD). 다른 날 다시 끝내면 AGAIN 으로 바뀐다 */
export const FINISH_KEY = 'llg.finish.v1:contract-write';
const AGAIN = 'again';

/**
 * 이번에 끝낸 것을 표시하고 무엇으로 셀지 돌려준다. 한 브라우저에서 first 한 번, again 한 번뿐이라 건수가 곧 브라우저 수다.
 * 같은 날 여러 번 받는 것(엑셀·한글·PDF, 직원 여러 명)은 다시 온 것이 아니다.
 * 표시를 남길 수 없으면 처음인지 알 수 없으므로 세지 않는다(null).
 */
export function markFinish(): 'first' | 'again' | null {
  try {
    const today = todayKst();
    const seen = localStorage.getItem(FINISH_KEY);
    if (seen === today || seen === AGAIN) return null;
    const mark = seen === null ? today : AGAIN;
    localStorage.setItem(FINISH_KEY, mark);
    if (localStorage.getItem(FINISH_KEY) !== mark) return null;
    return seen === null ? 'first' : 'again';
  } catch {
    return null;
  }
}

/** 기다리지 않고 실패도 무시한다. 기록이 안 돼도 내려받기는 그대로 끝나야 한다 */
export function recordFinish(event: FinishEvent): void {
  void fetch('/api/tools/contract-write/usage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event }),
    keepalive: true,
  }).catch(() => {});
}
