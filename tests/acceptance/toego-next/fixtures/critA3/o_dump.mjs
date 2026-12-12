// 3차 비평 A — 쉼표 대장 O1·O2·OS 원문과 기준본(1bcb6f0f) 출력. 읽기 전용.
import { readFileSync } from 'node:fs';
const S = 'C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const { comma } = await import('file:///' + S + 'critA/base.mjs');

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
for (const [nm, arr] of Object.entries({ O1, O2, OS })) {
  console.log(`===== ${nm} (${arr.length})`);
  arr.forEach((t, i) => console.log(`${nm}.${i + 1}\t기준=${comma(t)}\t${JSON.stringify(t)}`));
}
