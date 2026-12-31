// 임금대장 비고 칸 해석 — 「매월 N만원 추가수당」·「가불공제 N」·근무형태 변경(주6일·주5일·주4일 — 주5일 하프는 옛 이름).
// 알아보지 못한 글은 버리지 않고 unknown 으로 돌려준다. 단위가 없어 금액을 정할 수 없으면 적용하지 않고 묻는다.
import type { WorkType } from './store';

export interface RemarkParse {
  extraAllowance?: number;
  advanceDeduction?: number;
  workType?: WorkType;
  /** 알아본 조각 */
  matched: string[];
  /** 해석하지 못한 조각 */
  unknown: string[];
  /** 적용하지 않은 이유(단위 불명 등) */
  questions: string[];
}

const amount = (n: string, unit: string | undefined): number | null => {
  const v = Number(n.replace(/,/g, ''));
  if (!Number.isFinite(v)) return null;
  if (unit === '만원' || unit === '만') return Math.round(v * 10_000);
  if (unit === '원') return Math.round(v);
  return null;
};

const WORK_TYPE_WORDS: [RegExp, WorkType][] = [
  [/주\s*5\s*일?\s*하프|하프\s*근무|주\s*4\s*일/, 'fiveHalf'],
  [/주\s*6\s*일/, 'six'],
  [/주\s*5\s*일/, 'five'],
];

export function parseRemarks(text: string | null | undefined): RemarkParse {
  const out: RemarkParse = { matched: [], unknown: [], questions: [] };
  if (!text) return out;
  let rest = String(text);

  const extra = /매월\s*([\d,.]+)\s*(만원|만|원)?\s*(?:의\s*)?추가\s*수당/.exec(rest);
  if (extra) {
    const v = amount(extra[1], extra[2]);
    if (v === null) out.questions.push(`「${extra[0]}」 금액 단위(원·만원)를 알 수 없어 넣지 않았습니다.`);
    else out.extraAllowance = v;
    out.matched.push(extra[0]);
    rest = rest.replace(extra[0], ' ');
  }
  const adv = /가불\s*(?:금)?\s*공제\s*([\d,.]+)\s*(만원|만|원)?/.exec(rest);
  if (adv) {
    let v = amount(adv[1], adv[2]);
    // 단위 없이 1,000 이상이면 원으로 본다(가불을 천 만원 단위로 적지는 않는다). 1,000 미만이면 원·만원 둘 다 가능해 묻는다
    if (v === null && Number(adv[1].replace(/,/g, '')) >= 1000) v = Math.round(Number(adv[1].replace(/,/g, '')));
    if (v === null) out.questions.push(`「${adv[0]}」 금액 단위(원·만원)를 알 수 없어 넣지 않았습니다.`);
    else out.advanceDeduction = v;
    out.matched.push(adv[0]);
    rest = rest.replace(adv[0], ' ');
  }
  // 근무형태: 「주5일→주6일」 처럼 둘이면 마지막(바뀐 뒤)을 쓴다
  const found: { at: number; type: WorkType; text: string }[] = [];
  let scan = rest;
  for (const [re, type] of WORK_TYPE_WORDS) {
    const g = new RegExp(re.source, 'g');
    for (const m of scan.matchAll(g)) {
      found.push({ at: m.index ?? 0, type, text: m[0] });
      scan = scan.slice(0, m.index) + ' '.repeat(m[0].length) + scan.slice((m.index ?? 0) + m[0].length);
    }
  }
  if (found.length) {
    found.sort((a, b) => a.at - b.at);
    out.workType = found[found.length - 1].type;
    out.matched.push(...found.map((f) => f.text));
    rest = scan;
  }
  for (const piece of rest.split(/[,/·;\n]+/)) {
    const t = piece.replace(/(변경|→|->|에서|으로|로)/g, ' ').trim();
    if (t) out.unknown.push(piece.trim());
  }
  return out;
}
