// 보강 확인 — 5.1 쉼표 보존 행(이스케이프 포함)·보존 시험 G1 기준본 출력·대장의 0→n 칸 유무·8,000행 표 파서 시간
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { comma, P } = await import('./base.mjs');
const { __numProbe } = await import('./preserve_probe.mjs');

console.log('■ 5.1 쉼표 보존 행(대장 값 → 기준본 실제)');
for (const [want, t] of [
  ['19', '분류 표시는 A\\| 근로자 5인 이상, 10인 미만'],
  ['3/16', '| 머리 | 비고 |\n| --- | --- |\n| 여부 \\| 근로자 5인 이상, 10인 미만 | 참고 |'],
  ['36', '다만 상시근로자 수가 다음과 같은 경우 적용한다\\|근로자 5인 이상, 10인 미만'],
  ['21', '사업장 규모가 A\\|\\|근로자 5인 이상, 10인 미만'],
]) console.log(`  대장 ${want} · 기준본 ${comma(t)}\t${JSON.stringify(t)}`);

console.log('■ 보존 시험 G1 — 기준본 출력(문서 쪽 순번)');
const show = (b, a) => __numProbe(b, a).changes.map((c) => {
  if (c.kind === 'reordered') return 'reordered';
  if (c.kind === 'changed') return `changed 전#${c.b.ord}「${c.b.disp}」→후#${c.a.ord}「${c.a.disp}」`;
  return c.kind === 'removed' ? `removed 전#${c.b.ord}「${c.b.disp}」` : `added 후#${c.a.ord}「${c.a.disp}」`;
}).join(' ; ') || '∅';
for (const [id, b, a] of [
  ['G1d', '식대 1,000원, 간식비 1,000원', '식대는 1,000원, 간식비 1,000원, 식대 1000원'],
  ['G1e', '평일 1일 식대 8,000원, 휴일 1일 식대 10,000원', '평일 1일 식대는 8,000원, 휴일 1일 식대 8000원'],
  ['G1f', '| 야간수당 1000원 |\n| 기본급 1000 원 |\n| 기본급 1,000원 |', '| 월 야간수당 1000원 |\n| 월 야간수당 1,000 원 |\n| 월 기본급 1000 원 |\n| 월 기본급 1,000원 |'],
]) {
  const pub = P.checkRewrite(b, a).items.numbers.changes.map((c) => `${c.kind} 줄=${JSON.stringify(c.line)} 값=${JSON.stringify(c.value)}`).join(' ; ');
  console.log(`  ${id} 정: ${show(b, a)}  〔${pub}〕\n  ${id} 역: ${show(a, b)}`);
}

console.log('■ 쉼표 대장 5.2 — 무경고가 경고로 바뀌는 칸(0→n)·늘어나는 칸');
const md = readFileSync('D:/Users/iceam/dev/_goals/toego_next_spec/design/result.md', 'utf8').split('\n');
const head = md.findIndex((l) => l.startsWith('| 입력 번호 | N1 |'));
let grow = 0;
let cells = 0;
for (let k = head + 2; md[k]?.startsWith('|'); k++) {
  for (const c of md[k].split('|').slice(2, -1).map((x) => x.trim()).filter(Boolean)) {
    cells++;
    if (!c.includes('→')) continue;
    const [l, r] = c.replace(/!/g, '').split('→').map((x) => x.split(',').map((y) => y.trim()).filter((y) => y && y !== '0'));
    if (r.some((y) => !l.includes(y))) { grow++; console.log('  늘어남:', md[k]); }
  }
}
console.log(`  칸 ${cells}개 중 새 경고가 생기는 칸 ${grow}개`);

if (process.argv[2] === 'perf') {
  const NM = 'D:/Users/iceam/dev/_wt/toego-next/node_modules/';
  const imp = (p) => import(pathToFileURL(NM + p).href);
  const { fromMarkdown } = await imp('mdast-util-from-markdown/index.js');
  const { gfmTable } = await imp('micromark-extension-gfm-table/index.js');
  const { gfmTableFromMarkdown } = await imp('mdast-util-gfm-table/index.js');
  const parse = (t) => fromMarkdown(t, { extensions: [gfmTable()], mdastExtensions: [gfmTableFromMarkdown()] });
  parse('| a | b |\n|---|---|\n| 1 | 2 |');
  console.log('■ GFM 파서 — 표 한 개의 행 수를 늘릴 때(각 1회)');
  for (const n of [1000, 2000, 4000, 8000]) {
    const t = '| 구분 | 기준 |\n|---|---|\n' + Array.from({ length: n }, (_, i) => `| ${i} | 근로자 5인 이상, 10인 미만 |`).join('\n');
    const s0 = performance.now(); comma(t); const base = performance.now() - s0;
    const s = performance.now(); parse(t); const g = performance.now() - s;
    console.log(`  ${n}행 ${t.length}자 — 기준본 쉼표 ${base.toFixed(1)}ms · GFM 파서 ${g.toFixed(0)}ms`);
  }
}
