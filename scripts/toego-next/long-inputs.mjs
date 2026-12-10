const sizes = [640, 4000, 20000];
export const longIds = [
  ...sizes.map(n => 'cells-' + n), ...sizes.map(n => 'lines-' + n),
  'formal-4000', 'backslashes-400000', 'names-20000', 'candidates-101',
];

export function longInput(id) {
  let before, after;
  if (id.startsWith('cells-') || id.startsWith('lines-')) {
    const n = Number(id.split('-')[1]);
    const wide = id.startsWith('cells-');
    const cells = Array.from({ length: n }, (_, i) => {
      if (i === n - 1) return ' 식대 1000원 ';
      return i % 3 ? ` ${i % 9 + 1}인 이상, 10인 미만 ` : ' 0인 이상, 회의 ';
    });
    before = '|' + cells.join(wide ? '|' : '|\n|') + '|';
    after = before.replace('1000원', '1200원');
  } else if (id === 'formal-4000') {
    const rows = Array.from({ length: 4000 }, (_, i) => i % 2
      ? `| 근로자 ${i}인 이상, ${i + 2}인 미만 |` : '| 잔여 0인 이상, 회의 |');
    before = ['| 기준 |', '|---|', ...rows, '| 식대 1000원 |'].join('\n');
    after = before.replace('1000원', '1200원');
  } else if (id === 'backslashes-400000') {
    const tail = '| 근로자 5인 이상, 10인 미만 | 식대 1000원 |';
    before = '| ' + '\\'.repeat(400000 - 2 - tail.length) + tail;
    after = before.replace('1000원', '1200원');
  } else if (id === 'names-20000') {
    const pair = '식대 1,000원, 식대 1000원';
    before = Array(10000).fill(pair).join(', ');
    after = before.slice(0, -', 식대 1000원'.length);
  } else if (id === 'candidates-101') {
    [before, after] = [true, false].map(many => Array.from({ length: 101 }, (_, i) => {
      const n = 1000 + i, formatted = n.toLocaleString('en-US');
      return `구획 ${i}\n` + (many ? `식대 ${formatted}원, 간식비 ${n}원` : `간식비 ${formatted}원`);
    }).join('\n'));
  } else throw new Error('Unknown input ' + id);
  return { before, after };
}
