import { checkRewrite as baseline } from '../../toego-baseline-1bcb6f0f/tools/k-labor/lib/prose/preserve.mjs';
import { checkRewrite as candidate } from '../tools/k-labor/lib/prose/preserve.mjs';

const same = '비용에 관한 일반 사항을 여기 기재한다.\n'.repeat(18000);
const items = Array.from({ length: 2000 }, (_, i) => '비' + String.fromCharCode(0xac00 + i) + ' 1,000원');
const rows = [
  ['콜론', '식대: 1,000원, 간식비: 1000원', '간식비: 1000원', 5000],
  ['조문', '제1조 식대 1,000원, 간식비 1000원', '제1조 간식비 1000원', 5000],
  ['표', '| 식대 | 1,000원 |\n| 간식비 | 1000원 |', '|간식비|1000원|', 5000],
  ['앞 괄호', '식대(중식) 1,000원, 식대(석식) 1000원', '식대(석식) 1000원', 5000],
  ['출장비', '출장비 5,400원, 식비 5400원, 식비 60원', '출장비 6,400원, 식비 5400원, 식비 60원', 3000],
  ['잔여', '식대 1,000원, 교통비 500원, 간식비 1000원, 주차비 1,000 원', '교통비 700원, 주차비 1,000 원', 3000],
  ['긴 목록', items.join(', '), items.slice(1).join(', '), 12],
  ['긴 설명', same + '출장비 5,400원, 식비 5400원', same + '출장비 6,400원, 식비 5400원', 1],
  ['다수 줄', '출장비 5,400원, 식비 5400원\n'.repeat(17000), '출장비 6,400원, 식비 5400원\n'.repeat(17000), 1],
];
function measure(engine, b, a, runs) {
  const start = process.cpuUsage();
  for (let i = 0; i < runs; i++) engine(b, a);
  const delta = process.cpuUsage(start);
  return (delta.user + delta.system) / 1000;
}
const median = times => times.slice().sort((x, y) => x - y)[Math.floor(times.length / 2)];
for (const [name, before, after, runs] of rows) {
  for (const [direction, b, a] of [['forward', before, after], ['reverse', after, before]]) {
    for (const engine of [baseline, candidate]) measure(engine, b, a, Math.max(1, Math.floor(runs / 2)));
    const times = [[], []];
    for (let pair = 0; pair < 7; pair++) {
      for (const i of pair % 2 ? [1, 0] : [0, 1]) {
        times[i].push(measure(i ? candidate : baseline, b, a, runs));
      }
    }
    const ms = times.map(median);
    const ratio = ms[1] / ms[0];
    console.log(JSON.stringify({name, direction, chars: [b.length, a.length], runs, times, ms, ratio}));
    if (ratio > 1.5) process.exitCode = 1;
  }
}

