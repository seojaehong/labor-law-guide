// 표1 이 기대는 GFM 파서의 비용을 기준본 쉼표 검사와 같은 입력으로 잰다(단발 측정, 예열 1회 뒤 3회)
import { pathToFileURL } from 'node:url';
import { N } from './base.mjs';

const NM = 'D:/Users/iceam/dev/_wt/toego-next/node_modules/';
const imp = (p) => import(pathToFileURL(NM + p).href);
const { fromMarkdown } = await imp('mdast-util-from-markdown/index.js');
const { gfmTable } = await imp('micromark-extension-gfm-table/index.js');
const { gfmTableFromMarkdown } = await imp('mdast-util-gfm-table/index.js');
const parse = (t) => fromMarkdown(t, { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] });

const table = '| 구분 | 기준 |\n|---|---|\n' + Array.from({ length: 4000 }, (_, i) => `| ${i} | 근로자 5인 이상, 10인 미만 |`).join('\n');
const body = Array.from({ length: 8000 }, () => '잔여 인원이 0인 이상, 회의를 열 수 없다. 근로자 5인 이상, 10인 미만인 사업장은 신고한다.').join('\n\n');
const med = (f) => {
  f();
  const ts = [];
  for (let k = 0; k < 3; k++) { const s = performance.now(); f(); ts.push(performance.now() - s); }
  return ts.sort((a, b) => a - b)[1].toFixed(1);
};
for (const [name, t] of [['표 4,000행', table], ['본문 8,000문단', body]]) {
  console.log(`${name} ${t.length}자 — 기준본 쉼표 ${med(() => N.checkNorms(t, { checks: ['comma'] }))}ms · GFM 파서 ${med(() => parse(t))}ms`);
}
