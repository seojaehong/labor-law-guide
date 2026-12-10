// 쉼표 대장(5.2)의 입력 원문과 기준본 출력을 번호와 함께 뽑는다
import { readFileSync } from 'node:fs';
import { comma } from './base.mjs';

const S = 'C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const J = (f) => JSON.parse(readFileSync(S + f, 'utf8'));
const sets = { N1: J('revA2/n1.json'), N2: J('revA2/n2.json'), N3: J('revA2/n3.json') };

// mjs 파일의 쉼표 배열은 소스에서 문자열 리터럴만 읽는다(실행하지 않는다)
const lits = (src) => {
  const out = [];
  const rx = /'((?:[^'\\]|\\.)*)'/g;
  let m;
  while ((m = rx.exec(src))) out.push(JSON.parse('"' + m[1].replace(/"/g, '\\"').replace(/\\'/g, "'") + '"'));
  return out;
};
const which = process.argv[2];
if (which === 'src') {
  for (const f of ['revB_toego/n1.mjs', 'revB2/norms_cmp.mjs']) {
    console.log('=====', f);
    console.log(readFileSync(S + f, 'utf8'));
  }
} else {
  for (const [name, arr] of Object.entries(sets)) {
    console.log(`===== ${name} (${arr.length})`);
    arr.forEach((t, i) => console.log(`${name}.${i + 1}\t기준=${comma(t)}\t${JSON.stringify(t)}`));
  }
}
