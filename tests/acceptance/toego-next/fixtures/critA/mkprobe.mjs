// 스크래치 사본 — 기준본 preserve.mjs 를 복사해 import 만 절대 경로로 바꾸고, 수치 토큰 순번을 내보내는 함수 하나를 덧붙인다(레포는 건드리지 않는다)
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROOT = 'D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/';
let src = readFileSync(ROOT + 'prose/preserve.mjs', 'utf8');
const abs = (rel) => pathToFileURL(ROOT + rel).href;
src = src
  .replace("from '../common.mjs'", `from '${abs('common.mjs')}'`)
  .replace("from '../cite-check.mjs'", `from '${abs('cite-check.mjs')}'`)
  .replace("from './check.mjs'", `from '${abs('prose/check.mjs')}'`);
if (/from '\.\.?\//.test(src)) throw new Error('남은 상대 import 가 있다');
src += `
// ── 탐침(스크래치 전용): 수치 토큰 목록과 seqDiff 결과를 문서 쪽 순번으로
export function __numProbe(before, after) {
  const B = parse(before);
  const A = parse(after);
  const anchors = dissolveShort(anchorPairs(B.units.map((u) => u.key), A.units.map((u) => u.key)), B.units, A.units);
  const hunks = hunksOf(anchors, B.units.length, A.units.length);
  const { groups } = pairUp(B, A, hunks);
  const numB = place(numbersOf(B.units));
  const numA = place(numbersOf(A.units));
  const flat = (P, tok) => tok.flatMap((l) => l ?? []).map((t, k) => { t.ord = k + 1; t.disp = norm(safeOf(P.units[t.u]).slice(t.start, t.start + t.len)); return t; });
  const fb = flat(B, numB);
  const fa = flat(A, numA);
  const changes = seqDiff(groups, numB, numA);
  return { groups, fb, fa, changes, unitsB: B.units.length, unitsA: A.units.length };
}
`;
writeFileSync(new URL('./preserve_probe.mjs', import.meta.url), src);
console.log('ok');
