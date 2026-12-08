import { pathToFileURL } from 'node:url';
const np = await import(pathToFileURL('D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/prose/preserve.mjs').href);
const op = await import(pathToFileURL('C:/Users/iceam/dev/k-labor-release/tools/k-labor/lib/prose/preserve.mjs').href);
const rw = (m, b, a) => m.checkRewrite(b, a).items.numbers.changes.map((c) => `${c.kind}:${c.value.before ?? ''}>${c.value.after ?? ''} [${(c.before ?? c.after ?? '').slice(0, 40)}]`).join(' ; ') || '없음';
const P = [
  ['회사는 식대 1,000원, 간식비 1000원을 지급한다.', '회사는 간식비 1000원을 지급한다.', '정: 식대 1,000원 삭제'],
  ['식대 1,000원, 간식비 1000원을 지급한다.', '간식비 1,000원을 지급한다.', '정: 식대 1,000원 삭제'],
  ['식대: 1,000원, 교통비: 1000원', '교통비: 1,000원', '정: 식대 1,000원 삭제'],
  ['식대 1,000원, 교통비 1000원', '교통비가 1,000원', '정: 식대 1,000원 삭제'],
  ['지급액 1,000원, 지급액 1000원', '지급액 1000원', '정: 미확정(유지 표기 1000원)'],
];
for (const [b, a, t] of P) {
  console.log(`[${t}] ${JSON.stringify(b)} -> ${JSON.stringify(a)}`);
  console.log(`  정방향 기준 ${rw(op, b, a)}`);
  console.log(`  정방향 신판 ${rw(np, b, a)}`);
  console.log(`  역방향 기준 ${rw(op, a, b)}`);
  console.log(`  역방향 신판 ${rw(np, a, b)}`);
}
