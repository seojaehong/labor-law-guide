// 긴 입력의 소요 시간을 두 판에서 잰다(합성 입력만)
import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.json')) {
      return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const NEW = new URL('./snap/tools/k-labor/lib/prose/', import.meta.url).pathname.slice(1);
const BASE = 'C:/Users/iceam/dev/k-labor-release/tools/k-labor/lib/prose/';
const load = async (root, f) => import(pathToFileURL(root + f).href);
const [nN, nB, pN, pB] = await Promise.all([load(NEW, 'norms.mjs'), load(BASE, 'norms.mjs'), load(NEW, 'preserve.mjs'), load(BASE, 'preserve.mjs')]);

const time = (f) => {
  const t = performance.now();
  let n;
  try { n = f(); } catch (e) { n = 'ERR ' + e.message; }
  return [Math.round(performance.now() - t), n];
};
const norms = (name, text) => {
  const count = (m) => () => m.checkNorms(text, { checks: ['comma'] }).comma.hits.length;
  const [tb, cb] = time(count(nB));
  const [tn, cn] = time(count(nN));
  console.log(`norms\t${name}\t글자=${text.length}\t기준 ${tb}ms(${cb}건)\t새판 ${tn}ms(${cn}건)`);
};
const rewrite = (name, b, a) => {
  const count = (m) => () => m.checkRewrite(b, a).items.numbers.changes.length;
  const [tb, cb] = time(count(pB));
  const [tn, cn] = time(count(pN));
  console.log(`rewrite\t${name}\t글자=${b.length}+${a.length}\t기준 ${tb}ms(${cb}건)\t새판 ${tn}ms(${cn}건)`);
};

const K = 100000;
norms('긴 앞말(낱말 10만)', '| ' + '가 '.repeat(K) + '5인 이상, 10인 미만 |');
norms('한글 수사 낱말 10만', '| ' + '일 '.repeat(K) + '이상, 5 이하 |');
norms('붙은 한글 수사 20만 자', '| ' + '일이삼사오육칠팔구십'.repeat(20000) + 'X 이상, 5 이하 |');
norms('붙은 일 20만 자', '| ' + '일'.repeat(200000) + 'X 이상, 5 이하 |');
norms('붙은 만 20만 자', '| ' + '만'.repeat(200000) + 'X 이상, 5 이하 |');
norms('숫자 20만 자', '| ' + '1'.repeat(200000) + 'X 이상, 5 이하 |');
norms('년 개월 되풀이', '| ' + '1년 1개월 1일 '.repeat(30000) + '이상, 5일 이하 |');
norms('공백 20만 + 앞말', '| 가' + ' '.repeat(200000) + '5인 이상, 10인 미만 |');
norms('칸 2만 개', '|' + ' 근로자 5인 이상, 10인 미만 |'.repeat(20000));
norms('칸 2만 개(조건절)', '|' + ' 근로자 5인 이상, 회의를 연다 |'.repeat(20000));
norms('줄 5만', '| 근로자 5인 이상, 10인 미만 |\n'.repeat(50000));
norms('이모지 줄 2만 칸', '|' + ' 🧭 근로자 5인 이상, 10인 미만 |'.repeat(20000));
norms('역슬래시 20만', '| ' + '\\'.repeat(200001) + ' 5인 이상, 10인 미만 |');
norms('쉼표 10만 칸 하나', '| 5인 이상' + ', 5인 이상'.repeat(100000) + ' |');
norms('상한 긴 수', '| 5인 이상, ' + '1'.repeat(200000) + 'X 미만 |');
norms('상한 긴 한글 수사', '| 5인 이상, ' + '일'.repeat(200000) + 'X 미만 |');

const item = (i, v) => `항목${String.fromCharCode(0xac00 + (i % 11000))}${String.fromCharCode(0xac00 + ((i / 11000) | 0))} ${v}`;
const many = (n, fmt) => Array.from({ length: n }, (_, i) => item(i, fmt(i))).join(', ');
rewrite('같은 금액 2만 개 중 첫 항목 삭제', many(20000, (i) => (i % 2 ? '1000원' : '1,000원')), many(20000, (i) => (i % 2 ? '1000원' : '1,000원')).split(', ').slice(1).join(', '));
rewrite('서로 다른 금액 2만 개', many(20000, (i) => `${i + 1}원`), many(20000, (i) => `${i + 2}원`));
rewrite('같은 이름 2만 개', Array.from({ length: 20000 }, () => '지급액 1000원').join(', '), Array.from({ length: 19999 }, () => '지급액 1000원').join(', '));
const lines = (n, fmt) => Array.from({ length: n }, (_, i) => item(i, fmt(i))).join('\n');
rewrite('줄 2만 개', lines(20000, (i) => (i % 2 ? '1000원' : '1,000원')), lines(20000, (i) => (i % 2 ? '1000원' : '1,000원')).split('\n').slice(1).join('\n'));
