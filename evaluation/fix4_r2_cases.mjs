import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const engine = root => import(pathToFileURL(resolve(root, 'tools/k-labor/lib/prose/preserve.mjs')));
const base = await engine(process.argv[2] ?? '../toego-baseline-1bcb6f0f');
const candidate = await engine('.');
const long = '예산 20원, 현장수당 8,400원, 통합수당 8,400원';
const short = '예산 20원, 통합수당 8,400원';
const anchor = '\n별도 항목을 설명하는 공통 제목이다.\n';
const cases = [
  ['reverse', '식대 20원, 간식비 3,000원, 교통비 3000원, 비품비 20원, 도서비 3000원', '비품비 20원, 도서비 3000원, 간식비 3,000원, 식대 20원'],
  ['1건', long + '\n※ 변경 내역 1건', short + '\n※ 첫째 수당을 둘째 이름으로 변경한 내역 1건'],
  ['clause before retained name', '현장수당 8,400원, 통합수당 8,400원, 정산비 20원', '통합수당 8,400원, 첫째를 둘째로 개칭하고 종전 둘째를 폐지한 뒤 정산비 20원'],
  ['Korean continuation', '도서 1,000원, 잡지 1000원\r\n별도 시설의 운영 안내입니다.\r\n도서관은 월요일에 쉰다.', '잡지 1000원\r\n별도 시설의 운영 안내입니다.\r\n도서관은 월요일에 쉰다.'],
  ['literal spacing', long + '\n항목  설명', short + '\n항목 설명'],
  ['blank line', long + '\n\n안내', short + '\n안내'],
  ['non-list first item', '비고, ' + long, '비고, ' + short],
  ...['2026. 1. 1.', '제5조', '2종', '3%', '10원이다.'].map(n => [n, long + '\n※ 현행 ' + n, short + '\n※ 변경 ' + n]),
  ...['ㆍ', '①', '_', '⑴', 'Ⅱ', '㉮', '外', 'ㄱ'].flatMap(ch =>
    ['식대' + ch + '현장수당을', '현장수당' + ch + '식대를'].map(note => [note, long + anchor + note, short + anchor + note])),
  ...['\u00a0', '\u202f', '\u3000', '\n', '\r\n'].map(space => {
    const note = anchor + '※ 기본' + space + '수당을 개칭한다.';
    return [JSON.stringify(space), long.replace('현장수당','기본 수당') + note, short + note];
  }),
];
let failed = 0;
for (const [label, before, after] of cases) {
  for (const [direction, a, b] of [['F', before, after], ['R', after, before]]) {
    const expected = JSON.stringify(base.checkRewrite(a, b));
    const actual = JSON.stringify(candidate.checkRewrite(a, b));
    if (actual !== expected) failed++;
    console.log(actual === expected ? 'PASS' : 'FAIL', direction, label);
  }
}
console.log('comparisons', cases.length * 2, 'failures', failed);
assert.equal(failed, 0);
