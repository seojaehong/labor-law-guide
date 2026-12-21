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

/**
 * 코드펜스 안의 ## 은 제목이 아니다 — 펜스를 세어 건너뛴다
 *
 * 🔴 2026-12-21 — HTML 제목도 센다. 종전에는 마크다운 `## ` 만 봤는데
 *   **블로그 본문은 HTML 이라 후보가 늘 0 이었고 상자가 한 번도 안 나왔다.**
 *   필자 지침이 「HTML만(`<h2>` `<h3>`) / 마크다운 금지」라 앞으로도 `## ` 는 생기지 않는다.
 *   실측(daily-20261221-01): 마크다운 제목 0줄 · `<h2>` 8줄 · `<h3>` 11줄.
 *   #466(review-39 오탐)과 같은 뿌리 — 마크다운 전제 도구를 HTML 본문에 돌린 것이다.
 */
function headingLineIndexes(lines: string[]): number[] {
  const out: number[] = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    // 마크다운 `## ` 또는 줄 머리에서 여는 HTML 제목 태그
    if (/^##\s+\S/.test(line) || /^\s*<h[2-4][\s>]/i.test(line)) out.push(i);
  }
  return out;
}

/**
 * @param content 본문. **HTML 또는 마크다운** — 블로그 글은 HTML 이다(필자 지침: 마크다운 금지)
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

  // 🔴 2026-12-21 — 줄 수가 아니라 **글자 수**로 중앙을 고른다.
  //   우리 본문은 한 줄 길이가 들쭉날쭉하다(실측 daily-20261221-01: 61줄 17,703자,
  //   가장 긴 줄 6,289자 — 「한 줄 브리핑」 묶음). 줄 수로 고르면 30행이 뽑히는데
  //   그 지점은 글의 22% 밖에 안 된다. 글자 수로 고르면 47행(34%)이 뽑힌다.
  //   ⚠ 34% 도 중앙은 아니다 — 진짜 중앙이 6,289자짜리 한 줄 **안쪽**에 있어서
  //     줄 경계로는 더 가까이 갈 수 없다. 그 줄을 쪼개는 것은 따로 볼 일이다.
  const offsets: number[] = [];
  let acc = 0;
  for (const line of lines) {
    offsets.push(acc);
    acc += line.length + 1;
  }
  const middle = acc / 2;
  let best = candidates[0];
  for (const i of candidates) {
    if (Math.abs(offsets[i] - middle) < Math.abs(offsets[best] - middle)) best = i;
  }

  return {
    head: lines.slice(0, best).join('\n').trimEnd(),
    tail: lines.slice(best).join('\n'),
  };
}
