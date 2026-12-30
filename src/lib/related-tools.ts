import { TOOLS } from '@/content/tools-registry';
import { TOOL_INDEX } from '@/content/tools-groups';

/**
 * 글 주제 → 맞는 계산기. 261219 마케팅.
 * 글 독자(주 ~900명)가 도구로 거의 안 넘어가서(주 ~50명) 글 안에서 바로 가는 길을 낸다.
 * 앞에 있을수록 같은 점수일 때 먼저 고른다 — 좁은 말(연차수당)을 넓은 말(연차)보다 앞에 둔다.
 */
const RULES: { href: string; words: string[] }[] = [
  { href: '/tools/retirement-tax', words: ['퇴직소득세'] },
  { href: '/tools/severance.html', words: ['퇴직금'] },
  { href: '/tools/midyear-settlement', words: ['연말정산'] },
  { href: '/tools/leave-pay', words: ['연차수당', '미사용연차'] },
  { href: '/tools/attendance-rate', words: ['출근율'] },
  { href: '/tools/leave', words: ['연차휴가', '연차'] },
  { href: '/tools/weekly-holiday-pay', words: ['주휴수당', '주휴'] },
  { href: '/tools/min-wage', words: ['최저임금'] },
  { href: '/tools/notice-pay', words: ['해고예고'] },
  { href: '/tools/ordinary-wage-check', words: ['통상임금'] },
  { href: '/tools/headcount', words: ['상시근로자', '5인미만', '5인이상'] },
  { href: '/tools/take-home-pay', words: ['실수령'] },
  { href: '/tools/daily-worker-tax', words: ['일용근로', '일용직'] },
  { href: '/tools/shutdown-allowance', words: ['휴업수당'] },
  { href: '/tools/wage-delay-interest', words: ['지연이자'] },
  { href: '/tools/holiday-pay', words: ['공휴일', '노동절', '근로자의날'] },
  { href: '/tools/childcare-reduction', words: ['육아기근로시간단축', '육아기단축'] },
  // 배우자 출산휴가 글이 통상임금 계산기로 새던 것을 막는다(빙 인용 상위 글, 261223 마케팅).
  // 2026. 9. 18. 시행 이름 「배우자 출산전후휴가」는 띄어쓰기를 지우면 「출산전후휴가」로 이미 걸린다
  { href: '/tools/hr-forms', words: ['육아휴직', '출산전후휴가', '가족돌봄', '배우자출산휴가'] },
  // 261231 — '3.3%' 를 뺀다. 숫자 하나로 제도를 맞히려 했더니 다른 제도에 붙었다.
  //   12/31 브리핑의 「민간 장애인 의무고용률은 3.3%로 오른다」에 프리랜서 근로자성 점검이 붙었다(재홍님 지적).
  //   장애인 의무고용률 3.3% 와 사업소득 원천징수 3.3% 는 숫자만 같고 다른 제도다.
  //   실측 — 본문에 「3.3」이 든 글 75편 중 프리랜서·근로자성 맥락이 있는 25편은 **전부** 그 두 낱말을 갖고 있다.
  //   빼도 놓치는 글이 없다.
  { href: '/tools/contractor-check', words: ['프리랜서', '근로자성'] },
  { href: '/tools/contract-check', words: ['근로계약서'] },
  { href: '/tools/pay-proration', words: ['일할계산'] },
  { href: '/tools/work-rules', words: ['취업규칙'] },
];

export interface RelatedTool {
  href: string;
  title: string;
  summary: string;
}

const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 모든 규칙의 낱말(띄어쓰기 없앰). 넓은 말을 셀 때 그 말을 품은 좁은 말을 먼저 지우는 데 쓴다 */
const ALL_WORDS = RULES.flatMap((r) => r.words.map((w) => w.replace(/\s+/g, '').toLowerCase()));

/**
 * hay 에서 needle 을 센다. 단 needle 을 품은 더 긴 낱말(「연차」에 대한 「연차수당」)은 먼저 지운다.
 * 그러지 않으면 「연차수당」 글에서 「연차」 계산기가 같은 글자를 한 번 더 세어 앞질렀다(서버1 검수, 12/19).
 */
function countOwn(hay: string, needle: string): number {
  let h = hay;
  for (const longer of ALL_WORDS) {
    if (longer !== needle && longer.length > needle.length && longer.includes(needle)) h = h.split(longer).join(' ');
  }
  return count(h, needle);
}

function count(hay: string, needle: string): number {
  if (!needle) return 0;
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    n += 1;
    i = hay.indexOf(needle, i + needle.length);
  }
  return n;
}

/**
 * 제목(5점)·태그(3점)·본문 앞 4,000자(1점, 낱말마다 최대 5점)에서 낱말을 센다.
 * 제목이나 태그에 걸렸거나, 본문에 3번 이상 나온 도구만 고른다(지나가는 말로는 안 붙인다).
 */
export function pickRelatedTools(
  input: { title: string; tags?: string[] | null; content?: string | null },
  limit = 2,
): RelatedTool[] {
  const title = squash(input.title || '');
  const tags = squash((input.tags || []).join(' '));
  const body = squash((input.content || '').slice(0, 4000));

  const scored = RULES.map((rule, order) => {
    let score = 0;
    let strong = false;
    for (const w of rule.words.map(squash)) {
      const t = countOwn(title, w);
      const g = countOwn(tags, w);
      if (t || g) strong = true;
      score += t * 5 + g * 3 + Math.min(countOwn(body, w), 5);
    }
    return { rule, order, score, strong };
  })
    .filter((s) => s.strong || s.score >= 3)
    .sort((a, b) => b.score - a.score || a.order - b.order);

  const out: RelatedTool[] = [];
  for (const s of scored) {
    const tool = TOOLS.find((t) => t.href === s.rule.href);
    if (!tool) continue;
    out.push({ href: tool.href, title: tool.title, summary: TOOL_INDEX[tool.href]?.summary || '' });
    if (out.length >= limit) break;
  }
  return out;
}
