import { pathToFileURL } from 'node:url';
const np = await import(pathToFileURL('D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/prose/preserve.mjs').href);
const op = await import(pathToFileURL('C:/Users/iceam/dev/k-labor-release/tools/k-labor/lib/prose/preserve.mjs').href);
const rw = (m, b, a) => m.checkRewrite(b, a).items.numbers.changes.map((c) => `${c.kind}:${c.value.before ?? ''}>${c.value.after ?? ''} L${c.line.before ?? '-'}/${c.line.after ?? '-'} [${(c.before ?? c.after ?? '')}]`).join(' ; ') || '없음';
const P = [
  ['숙박비 1,000원\n야간 식대 1000원\n운송비 1,000 원\n야간 식대 1000 원', '야간 식대 1000 원\n운송비 1,000 원\n숙박비 1,000원'],
  ['숙박비 1,000원\n야간 식대 1,000원\n운송비 500원\n야간 식대 1,000원', '야간 식대 1,000원\n운송비 500원\n숙박비 1,000원'],
  ['숙박비 1,000원.\n야간 식대 1,000원.\n운송비 500원.\n야간 식대 1,000원.', '야간 식대 1,000원.\n운송비 500원.\n숙박비 1,000원.'],
  ['숙박비 1,000원\n식대 1,000원\n운송비 500원\n식대 1,000원', '식대 1,000원\n운송비 500원\n숙박비 1,000원'],
  ['숙박비 1,000원\n식대 1,000원\n운송비 500원\n식대 1,000원', '식대 1,000원\n운송비 500원\n숙박비 1,000원\n식대 1,000원'],
];
for (const [b, a] of P) {
  console.log(JSON.stringify(b), '->', JSON.stringify(a));
  console.log('  정 기준', rw(op, b, a));
  console.log('  정 신판', rw(np, b, a));
  console.log('  역 기준', rw(op, a, b));
  console.log('  역 신판', rw(np, a, b));
}
