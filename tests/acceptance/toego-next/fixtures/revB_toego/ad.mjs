// tests/acceptance-support/toego-next/setup.ts 의 compare·amount 를 그대로 옮김
import { nP, oP } from './h.mjs';
function amount(change, side, source) {
  const literal = change.value[side];
  const context = change[side].replace(/^…|…$/gu, '');
  const line = change.line[side];
  const lines = Array.from(source.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/gu));
  const reported = lines[line - 1];
  const start = reported?.[0].indexOf(context) ?? -1;
  const within = context.indexOf(literal);
  if (!literal || !context || !reported || start < 0 || within < 0 || reported[0].indexOf(context, start + 1) >= 0) return { literal, offset: 'THROW' };
  const offset = context.indexOf(literal, within + 1) >= 0 ? null : reported.index + start + within;
  return { literal, offset };
}
function compare(P, before, after) {
  const r = P.checkRewrite(before, after).items.numbers;
  const added = [], removed = [];
  for (const c of r.changes) {
    if (c.kind === 'added') added.push(amount(c, 'after', after));
    else if (c.kind === 'removed') removed.push(amount(c, 'before', before));
    else if (c.kind === 'changed') { removed.push(amount(c, 'before', before)); added.push(amount(c, 'after', after)); }
    else return { THROW: c.kind };
  }
  return { added, removed };
}
const s = (x) => JSON.stringify(x);
for (const [b, a, note] of JSON.parse(process.argv[2])) {
  console.log(`■ ${note}\n  전 ${s(b)}\n  후 ${s(a)}\n  기준 ${s(compare(oP, b, a))}\n  새판 ${s(compare(nP, b, a))}`);
}
