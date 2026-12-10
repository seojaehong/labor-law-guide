// 2판 대장(5.2)을 기준본 실제 출력과 기계 대조하고, 1판 기대값과 달라진 행을 뽑는다. 읽기 전용.
import { readFileSync } from 'node:fs';
const S = 'C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const U = 'file:///' + S;
const { comma } = await import(U + 'critA/base.mjs');
const { sets, note } = await import(U + 'critA/ledger_amount.mjs');

const J = (f) => JSON.parse(readFileSync(S + f, 'utf8'));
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
const csets = {
  N1: J('revA2/n1.json'), N2: J('revA2/n2.json'), N3: J('revA2/n3.json'),
  O1: arrayAfter(readFileSync(S + 'revB_toego/n1.mjs', 'utf8'), ': ['),
  O2: arrayAfter(readFileSync(S + 'revB2/norms_cmp.mjs', 'utf8'), 'const cases ='),
  OS: arrayAfter(readFileSync(S + 'revB2/spot.mjs', 'utf8'), 'for (const t of'),
};
const D = 'D:/Users/iceam/dev/_goals/toego_next_spec/';
const v2 = readFileSync(D + 'design2/result.md', 'utf8').split('\n');
const v1 = readFileSync(D + 'design/result_v1.md', 'utf8').split('\n');
const cells = (l) => l.split('|').slice(1, -1).map((c) => c.trim());

// ── 금액
console.log('■ 금액 대장 — 2판 「기준본」 쪽 × 기준본 실제 출력, 그리고 1판 기대와 달라진 행');
const tab = (md, headStart) => {
  const head = md.findIndex((l) => l.startsWith(headStart));
  const rows = [];
  for (let k = head + 2; md[k]?.startsWith('|'); k++) rows.push(cells(md[k]));
  return rows;
};
const a2 = tab(v2, '| 번호 | R₁');
const a1 = tab(v1, '| 번호 | R₁');
const clean = (s) => s.replace(/[`*\s]/g, '');
let badA = 0;
let chg = 0;
const lostImprove = [];
const newChange = [];
['R1', 'R2', 'R3', 'S', 'P', 'Q'].forEach((nm, ci) => {
  sets[nm].forEach(([b, a], i) => {
    const c2 = clean(a2[i]?.[ci + 1] ?? '');
    const c1 = clean(a1[i]?.[ci + 1] ?? '');
    const base2 = c2.split('→')[0];
    const exp2 = c2.includes('→') ? c2.split('→')[1] : base2;
    const base1 = c1.split('⇒')[0].replace(/!.*$/, '');
    const exp1 = c1.includes('⇒') ? c1.split('⇒')[1] : base1;
    const f = note(b, a);
    if (f.s !== base2) { badA++; console.log(`  ✗ ${nm}.${i + 1} 2판 대장 기준본「${base2}」 ≠ 실제「${f.s}」`); }
    if (exp2 !== base2) chg++;
    const improved1 = c1.includes('⇒');
    const improved2 = c2.includes('→');
    if (improved1 && !improved2) lostImprove.push(`${nm}.${i + 1}`);
    if (!improved1 && improved2) newChange.push(`${nm}.${i + 1}(${c2})`);
    if (improved1 && improved2 && exp1 !== exp2) console.log(`  · ${nm}.${i + 1} 기대가 달라짐: 1판「${c1}」 → 2판「${c2}」`);
  });
});
console.log(`  기준본 열 불일치 ${badA}건 · 2판에서 기준본과 달라지는 정방향 ${chg}건`);
console.log(`  1판은 교정이었는데 2판은 기준 유지(개선 포기) ${lostImprove.length}건: ${lostImprove.join(' ')}`);
console.log(`  1판은 유지였는데 2판은 교정(새로 달라짐) ${newChange.length}건: ${newChange.join(' ')}`);

// ── 쉼표
console.log('■ 쉼표 대장 — 2판 목록 × 기준본 실제 출력');
const rowOf = (nm) => v2.find((l) => l.startsWith(`| ${nm} · `));
let badC = 0;
let removedRows = 0;
let keptRows = 0;
let zero = 0;
const parseList = (s) => {
  const m = new Map();
  for (const x of s.matchAll(/(\d+)@(\(([^)]*)\)|[^\s`*.→]+)(?:→(\S+?))?(?=[\s`*.]|$)/gu)) {
    m.set(Number(x[1]), { at: (x[3] ?? x[2]).replace(/행/g, '/').replace(/열/g, ''), to: x[4] });
  }
  return m;
};
const normHits = (s) => s.replace(/\s/g, '');
for (const nm of Object.keys(csets)) {
  const c = cells(rowOf(nm));
  const rem = parseList(c[1]);
  const keep = parseList(c[2]);
  csets[nm].forEach((t, i) => {
    const n = i + 1;
    const base = normHits(comma(t));
    const exp = rem.get(n) ?? keep.get(n);
    if (!exp) {
      if (base !== '0') { badC++; console.log(`  ✗ ${nm}.${n} 대장에 없음(∅→∅ 로 읽힘)인데 기준본=${base}  ${JSON.stringify(t)}`); } else zero++;
      return;
    }
    const want = normHits(exp.at).replace(/^(\d+)\/(\d+)$/, '$1/$2');
    if (want !== base) { badC++; console.log(`  ✗ ${nm}.${n} 대장「${exp.at}」 ≠ 기준본「${base}」  ${JSON.stringify(t)}`); }
    if (rem.has(n)) removedRows++; else keptRows++;
  });
}
console.log(`  불일치 ${badC}건 · 전부 제외 ${removedRows}행 · 유지/일부 ${keptRows}행 · ∅→∅ ${zero}행 · 합 ${removedRows + keptRows + zero}`);
