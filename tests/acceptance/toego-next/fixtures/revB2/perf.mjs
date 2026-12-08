import { pathToFileURL } from 'node:url';
const NEW = 'D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/prose/';
const OLD = 'C:/Users/iceam/dev/k-labor-release/tools/k-labor/lib/prose/';
const nn = await import(pathToFileURL(NEW + 'norms.mjs').href);
const on = await import(pathToFileURL(OLD + 'norms.mjs').href);
const np = await import(pathToFileURL(NEW + 'preserve.mjs').href);
const op = await import(pathToFileURL(OLD + 'preserve.mjs').href);

const K = Number(process.argv[2] ?? 50000);
const normCases = {
  '가 단어 다수 + 범위': '| ' + '가 '.repeat(K) + '5인 이상, 10인 미만 |',
  '일 단어 다수': '| ' + '일 '.repeat(K) + '이상, 1 이하 |',
  '일 한 덩이': '| ' + '일'.repeat(K * 2) + ' 이상, 1 이하 |',
  '만 단어 다수': '| ' + '만 '.repeat(K) + '1 이상, 1 이하 |',
  '이일 교대': '| ' + '이일 '.repeat(K) + '년 이상, 1 이하 |',
  '천단위 쉼표 긴 수': '| ' + '1' + ',000'.repeat(K) + ',00명 이상, 1명 이하 |',
  '긴 숫자 년개월': '| ' + '1'.repeat(K) + '년 ' + '2'.repeat(K) + '개월 ' + '3'.repeat(K) + '일x 이상, 1 이하 |',
  '칸 다수': '|' + ' 5인 이상, 10인 미만 |'.repeat(K / 5),
  '이스케이프 다수': '| ' + '\\|'.repeat(K) + ' 5인 이상, 10인 미만 |',
  '서로게이트+인용 다수 칸': '|' + ' “🧭” 5인 이상, 10인 미만 |'.repeat(K / 10),
  '표 행 2만 줄': Array.from({ length: 20000 }, (_, k) => `| 항목${k} | 근로자 ${k}인 이상, ${k + 5}인 미만 | 비고 |`).join('\n'),
};
for (const [name, t] of Object.entries(normCases)) {
  const t0 = performance.now();
  const a = on.checkNorms(t, { checks: ['comma'] });
  const t1 = performance.now();
  const b = nn.checkNorms(t, { checks: ['comma'] });
  const t2 = performance.now();
  console.log(`norms ${name} 길이 ${t.length} | 기준 ${(t1 - t0).toFixed(0)}ms(${a.comma.hits.length}) | 신판 ${(t2 - t1).toFixed(0)}ms(${b.comma.hits.length})`);
}

const items = (m, f) => Array.from({ length: m }, (_, k) => `항목${'가'.repeat(k % 7 + 1)} ${f(k)}`).join(', ');
const rwCases = {
  '같은 금액 2천 개 한 문장(유일 라벨 아님)': [items(2000, () => '1,000원'), items(1999, () => '1000원')],
  '같은 금액 2천 개, 라벨 유일': [
    Array.from({ length: 2000 }, (_, k) => `비${String.fromCharCode(0xac00 + k)} 1,000원`).join(', '),
    Array.from({ length: 1999 }, (_, k) => `비${String.fromCharCode(0xac00 + k + 1)} 1000원`).join(', '),
  ],
  '긴 접두 한글': ['가 '.repeat(K) + '1,000원, 식대 1000원', '가 '.repeat(K) + '1,000원'],
};
for (const [name, [b, a]] of Object.entries(rwCases)) {
  const t0 = performance.now();
  const x = op.checkRewrite(b, a);
  const t1 = performance.now();
  const y = np.checkRewrite(b, a);
  const t2 = performance.now();
  console.log(`rewrite ${name} | 기준 ${(t1 - t0).toFixed(0)}ms(${x.items.numbers.changes.length}) | 신판 ${(t2 - t1).toFixed(0)}ms(${y.items.numbers.changes.length})`);
}
