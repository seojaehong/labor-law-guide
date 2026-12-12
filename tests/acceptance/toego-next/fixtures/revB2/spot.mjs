import { pathToFileURL } from 'node:url';
const NEW = 'D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/prose/';
const OLD = 'C:/Users/iceam/dev/k-labor-release/tools/k-labor/lib/prose/';
const nn = await import(pathToFileURL(NEW + 'norms.mjs').href);
const on = await import(pathToFileURL(OLD + 'norms.mjs').href);
const np = await import(pathToFileURL(NEW + 'preserve.mjs').href);
const op = await import(pathToFileURL(OLD + 'preserve.mjs').href);

const hits = (m, t) => m.checkNorms(t, { checks: ['comma'] }).comma.hits.map((h) => `${h.line}:${h.col}/${h.grade}`).join(',') || '없음';
for (const t of [
  '| 만 18세 이상, 만 65세 미만 |',
  '| 1천 명 이상, 5천 명 미만 |',
  '| 2층 이상, 5층 이하 |',
  '| 3대 이상, 5대 미만 |',
  '| 10세대 이상, 30세대 미만 |',
  '| 50평 이상, 100평 미만 |',
  '| 10분 이상, 30분 미만 |',
  '| 지각 | 10분 이상, 1시간 미만 | 반차 차감 |',
  '| 반차 | 4시간 이상, 1일 미만 |',
  '| 인원 12,34명 이상, 9,999명 이하 |',
  '| 12,34명 이상, 9,999명 이하 |',
  '| 5명 이상, 10명 이하. |',
  '| 5명 이상, 10명 미만 |\n| 30분 이상, 1시간 미만 |',
]) console.log(`기준 ${hits(on, t)} | 신판 ${hits(nn, t)} | ${JSON.stringify(t)}`);

console.log('--- warnOnly(B) 확인');
console.log(JSON.stringify(nn.checkNorms('| 30분 이상, 1시간 미만 |', { checks: ['comma'], warnOnly: false }).comma.hits[0]));

const rw = (m, b, a) => m.checkRewrite(b, a).items.numbers.changes.map((c) => `${c.kind}:${c.value.before ?? ''}→${c.value.after ?? ''}`).join(' ; ') || '없음';
for (const [b, a, truth] of [
  ['1. 식대 1,000원\n2. 교통비 1000원', '1. 교통비 1,000원', '식대 1,000원 삭제'],
  ['- 식대 1,000원\n- 교통비 1000원', '- 교통비 1,000원', '식대 1,000원 삭제'],
  ['가. 식대 1,000원\n나. 교통비 1000원', '가. 교통비 1,000원', '식대 1,000원 삭제'],
  ['| 식대 | 1,000원 |\n| 교통비 | 1000원 |', '| 교통비 | 1,000원 |', '식대 1,000원 삭제'],
  ['식대 1,000원, 교통비 1000원, 식대 2000원', '교통비 1,000원, 식대 2000원', '식대 1,000원 삭제'],
  ['식대(중식) 1,000원, 교통비 1000원', '교통비 1,000원', '식대 1,000원 삭제'],
  ['식대가 1,000원, 교통비가 1000원', '교통비가 1,000원', '식대 1,000원 삭제'],
  ['식대 1,000원, 교통비 1000원, 간식비 500원', '교통비 1,000원, 간식비 700원', '식대 1,000원 삭제 + 간식비 500→700'],
  ['수당 10%, 상여 10%', '상여 10%', '수당 10% 삭제(통화 아님)'],
  ['식대 1,000원, 교통비 1000원', '교통비 1000원, 식대 1,000원', '순서만 바뀜'],
]) {
  console.log(`[${truth}]\n  기준 ${rw(op, b, a)}\n  신판 ${rw(np, b, a)}`);
}
