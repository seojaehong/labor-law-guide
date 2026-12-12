// 설계 대장 5.2 쉼표 표의 「기준본」 쪽을 기준본 실제 출력과 기계 대조한다. 배열 길이와 대장 행 수도 본다.
import { readFileSync } from 'node:fs';
import { comma } from './base.mjs';

const S = 'C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const J = (f) => JSON.parse(readFileSync(S + f, 'utf8'));

// mjs 소스에서 배열 리터럴 하나를 잘라 평가한다(문자열·유니코드 이스케이프만 있는 배열)
const arrayAfter = (src, marker) => {
  const at = src.indexOf(marker);
  const open = src.indexOf('[', at);
  let depth = 0;
  let i = open;
  let q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') q = c;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) break;
  }
  return Function(`return ${src.slice(open, i + 1)}`)();
};
const O1 = arrayAfter(readFileSync(S + 'revB_toego/n1.mjs', 'utf8'), ': [');
const O2 = arrayAfter(readFileSync(S + 'revB2/norms_cmp.mjs', 'utf8'), 'const cases =');
const OS = arrayAfter(readFileSync(S + 'revB2/spot.mjs', 'utf8'), 'for (const t of');
const sets = { N1: J('revA2/n1.json'), N2: J('revA2/n2.json'), N3: J('revA2/n3.json'), O1, O2, OS };

const md = readFileSync('D:/Users/iceam/dev/_goals/toego_next_spec/design/result.md', 'utf8').split('\n');
const head = md.findIndex((l) => l.startsWith('| 입력 번호 | N1 |'));
const rows = [];
for (let k = head + 2; md[k]?.startsWith('|'); k++) rows.push(md[k].split('|').slice(1, -1).map((c) => c.trim()));
const names = ['N1', 'N2', 'N3', 'O1', 'O2', 'OS'];
const norm = (s) => s.replace(/\s+/g, '');
let bad = 0;
const dump = process.argv[2];
names.forEach((nm, ci) => {
  const arr = sets[nm];
  const ledgerCount = rows.filter((r) => r[ci + 1] !== '').length;
  console.log(`== ${nm}: 배열 ${arr.length}건 · 대장 ${ledgerCount}건${arr.length === ledgerCount ? '' : '  ← 건수 불일치'}`);
  arr.forEach((t, i) => {
    const cell = rows[i]?.[ci + 1] ?? '(대장 없음)';
    const baseL = norm(cell.split('→')[0].replace('!', ''));
    const base = norm(comma(t));
    const ok = baseL === base;
    if (!ok) bad++;
    if (!ok || dump === nm || dump === 'all') console.log(`${ok ? '  ' : '✗ '}${nm}.${i + 1}\t대장「${cell}」\t기준본=${base}\t${JSON.stringify(t)}`);
  });
});
console.log(`기준본 열 불일치 ${bad}건`);
