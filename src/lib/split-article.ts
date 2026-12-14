/**
 * 본문을 **중간 제목 경계**에서 둘로 가른다. 글 중간에 구독 상자를 끼우려고 쓴다(#403).
 *
 * 🔴 왜 제목에서만 자르나 — 본문은 ReactMarkdown 한 덩이로 그려진다. 아무 데서나 자르면
 * 표·목록·코드펜스가 반으로 끊겨 **양쪽 다 깨진다.** `##` 로 시작하는 줄은 블록의 시작이
 * 보장되는 유일한 자리라 거기서만 자른다. 적당한 제목이 없으면 **자르지 않는다**(null).
 * 상자를 못 넣는 것보다 본문이 깨지는 쪽이 훨씬 나쁘다.
 */
export interface SplitArticle {
  head: string;
  tail: string;
}

/** 코드펜스 안의 ## 은 제목이 아니다 — 펜스를 세어 건너뛴다 */
function headingLineIndexes(lines: string[]): number[] {
  const out: number[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence && /^##\s+\S/.test(line)) out.push(i);
  }
  return out;
}

/**
 * @param content 마크다운 본문
 * @param minLines 앞·뒤 토막이 각각 이 줄 수보다 짧으면 자르지 않는다(상자가 머리나 꼬리에
 *   붙어 버리는 것을 막는다). 기본 12줄.
 */
export function splitAtMiddleHeading(content: string, minLines = 12): SplitArticle | null {
  if (!content) return null;
  const lines = content.split('\n');
  if (lines.length < minLines * 2) return null;

  const candidates = headingLineIndexes(lines).filter(
    (i) => i >= minLines && lines.length - i >= minLines,
  );
  if (candidates.length === 0) return null;

  const middle = lines.length / 2;
  let best = candidates[0];
  for (const i of candidates) {
    if (Math.abs(i - middle) < Math.abs(best - middle)) best = i;
  }

  return {
    head: lines.slice(0, best).join('\n').trimEnd(),
    tail: lines.slice(best).join('\n'),
  };
}
