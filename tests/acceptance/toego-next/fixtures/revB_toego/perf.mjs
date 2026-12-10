import { nP, oP, nN, oN } from './h.mjs';
const t = (f) => { const s = performance.now(); f(); return (performance.now() - s).toFixed(0) + 'ms'; };
const K = Number(process.argv[2] ?? 20000);
const cases = {
  '한 줄 서로 다른 항목명': () => { const b = Array.from({ length: K }, (_, i) => `항목${i} 1,000원`).join(', '); const a = b.replace('항목5 1,000원, ', ''); return [b, a]; },
  '한 줄 같은 항목명': () => { const b = Array.from({ length: K }, () => `식대 1,000원`).join(', '); const a = b.slice(0, b.length - 10); return [b, a]; },
  '한 줄 긴 항목명(금액 사이 500자)': () => { const pad = '가'.repeat(500); const b = Array.from({ length: K / 20 }, (_, i) => `${pad}${i} 1,000원`).join(' '); return [b, b.replace(`${pad}3 1,000원`, '')]; },
  '줄마다 금액': () => { const b = Array.from({ length: K }, (_, i) => `| 항목${i % 50} | ${i % 3 ? '1,000원' : '1000원'} |`).join('\n'); const a = b.split('\n').map((l) => l.replace('| 항목', '| 월 항목')).join('\n'); return [b, a]; },
};
for (const [name, mk] of Object.entries(cases)) {
  const [b, a] = mk();
  console.log(`${name} (${b.length}자): 기준 ${t(() => oP.checkRewrite(b, a))} / 새판 ${t(() => nP.checkRewrite(b, a))}`);
}
const n1 = '| ' + Array.from({ length: K }, () => '근로자 5인 이상, 10인 미만').join(' | ') + ' |';
const n2 = '| ' + '1'.repeat(K * 5) + '년 ' + '1'.repeat(K * 5) + '개월 이상, ' + '1'.repeat(K * 5) + '년 1개월 미만x |';
const n3 = '| 근로자 ' + '1'.repeat(K * 5) + ' 이상, ' + ' '.repeat(K * 5) + '1 |';
const n4 = '| ' + Array.from({ length: K }, () => '1년 1개월 이상,').join(' ') + ' |';
for (const [name, s] of [['표 칸 다수', n1], ['숫자 덩어리 칸', n2], ['공백 덩어리 칸', n3], ['한 칸 이상, 반복', n4]]) {
  console.log(`norms ${name} (${s.length}자): 기준 ${t(() => oN.checkNorms(s, { checks: ['comma'] }))} / 새판 ${t(() => nN.checkNorms(s, { checks: ['comma'] }))}`);
}
