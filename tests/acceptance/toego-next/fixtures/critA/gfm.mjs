// 저장소에 이미 있는 GFM 파서가 어떤 줄을 표 행으로 보는지 확인(절대경로 import — 정션 없음)
import { pathToFileURL } from 'node:url';
import { comma } from './base.mjs';

const NM = 'D:/Users/iceam/dev/_wt/toego-next/node_modules/';
const imp = (p) => import(pathToFileURL(NM + p).href);
const { fromMarkdown } = await imp('mdast-util-from-markdown/index.js');
const { gfmTable } = await imp('micromark-extension-gfm-table/index.js');
const { gfmTableFromMarkdown } = await imp('mdast-util-gfm-table/index.js');

const cells = (text) => {
  const tree = fromMarkdown(text, { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] });
  const out = [];
  const walk = (n) => {
    if (n.type === 'tableCell') out.push(`L${n.position.start.line}:${n.position.start.column}-${n.position.end.column}「${text.slice(n.position.start.offset, n.position.end.offset)}」`);
    for (const c of n.children ?? []) walk(c);
  };
  walk(tree);
  return out;
};

const R = '근로자 5인 이상, 10인 미만';
const cases = [
  ['표 바로 뒤 본문(빈 줄 없음)', `| 구분 | 기준 |\n|---|---|\n| 가 | 나 |\n${R}`],
  ['표 바로 뒤 본문(빈 줄 있음)', `| 구분 | 기준 |\n|---|---|\n| 가 | 나 |\n\n${R}`],
  ['표 바로 뒤 조건절 본문', `| 구분 | 기준 |\n|---|---|\n| 가 | 나 |\n잔여 인원이 0인 이상, 회의를 열 수 없다`],
  ['본문 줄이 머리줄이 되는가', `${R}\n---`],
  ['본문 줄 + 한 칸 구분줄', `${R}\n|---|`],
  ['문단 끝줄이 머리줄(표가 문단을 끊는가)', `다음 기준을 적용한다\n구분 | 기준\n--- | ---\n${R} | 일반`],
  ['구분줄 칸 수 불일치', `| 구분 | 기준 |\n|---|\n| ${R} | 가 |`],
  ['인용 안 표', `> | 구분 | 기준 |\n> |---|---|\n> | ${R} | 가 |`],
  ['목록 안 표', `- 항목\n\n  | 구분 | 기준 |\n  |---|---|\n  | ${R} | 가 |`],
  ['4칸 들여쓴 표', `    | 구분 | 기준 |\n    |---|---|\n    | ${R} | 가 |`],
  ['코드 울타리 안 표', '```\n| 구분 | 기준 |\n|---|---|\n| ' + R + ' | 가 |\n```'],
  ['머리줄 없이 구분줄만 사이에', `| ${R} |\n|---|\n| ${R} |`],
  ['한 칸 표 + 뒤 본문', `| 기준 |\n|---|\n${R}`],
];
for (const [name, t] of cases) {
  console.log(`■ ${name}\n  입력 ${JSON.stringify(t)}\n  기준본 쉼표 ${comma(t)}\n  GFM 칸 ${cells(t).join(' ') || '(표 없음)'}`);
}
