// 3차 비평 A — 3판 §5.1·§5.2 표의 「기준본」 쪽을 기준본(1bcb6f0f) 실제 출력과 기계 대조한다. 읽기 전용.
import { readFileSync } from 'node:fs';
const SP = 'C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const { comma } = await import('file:///' + SP + 'critA/base.mjs');
const { __numProbe } = await import('file:///' + SP + 'critA/preserve_probe.mjs');
const J = (f) => JSON.parse(readFileSync(SP + f, 'utf8'));
const arrayAfter = (src, marker) => {
  const at = src.indexOf(marker);
  const open = src.indexOf('[', at);
  let depth = 0; let i = open; let q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') q = c;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) break;
  }
  return Function(`return ${src.slice(open, i + 1)}`)();
};
const R = (f) => readFileSync(SP + f, 'utf8');
const md = readFileSync('D:/Users/iceam/dev/_goals/toego_next_spec/design3/result.md', 'utf8').split('\n');

// ── 금액 88행
const amt = {
  R1: J('revA2/r1.json'), R2: J('revA2/r2.json'), R3: J('revA2/r3.json'),
  S: arrayAfter(R('revB2/spot.mjs'), 'truth] of'),
  P: arrayAfter(R('revB2/probe2.mjs'), 'const P ='),
  Q: arrayAfter(R('revB2/probe3.mjs'), 'const P ='),
};
const ordShow = (b, a) => __numProbe(b, a).changes.map((c) => {
  if (c.kind === 'reordered') return 'R';
  if (c.kind === 'changed') return `${c.b.ord}:${c.a.ord}`;
  return c.kind === 'removed' ? `−${c.b.ord}` : `+${c.a.ord}`;
}).join(',') || '∅';
const head = md.findIndex((l) => l.startsWith('| 번호 | R₁ |'));
const cols = ['R1', 'R2', 'R3', 'S', 'P', 'Q'];
let bad = 0; let n = 0; const kinds = { fix: 0, amb: 0, same: 0 };
for (let k = head + 2; md[k]?.startsWith('|'); k++) {
  const cells = md[k].split('|').slice(1, -1).map((c) => c.trim().replace(/`/g, ''));
  const no = Number(cells[0]);
  cols.forEach((nm, ci) => {
    const cell = cells[ci + 1];
    if (cell === '·') return;
    const row = amt[nm][no - 1];
    if (!row) { console.log(`✗ ${nm}.${no} 대장에 있으나 배열에 없음`); bad++; return; }
    n++;
    const [b, a] = row;
    const [base, next] = cell.split('→');
    if (next === undefined) kinds.same++; else if (next.includes('?')) kinds.amb++; else kinds.fix++;
    const got = ordShow(b, a);
    if (got !== base) { bad++; console.log(`✗ ${nm}.${no} 대장 기준「${base}」 실제「${got}」`); }
  });
}
console.log(`금액: 대장 ${n}행 · 정방향 기준본 불일치 ${bad}건 · 교정 ${kinds.fix} / 미확정 ${kinds.amb} / 그대로 ${kinds.same}`);

// ── 쉼표 236행
const cm = {
  N1: J('revA2/n1.json'), N2: J('revA2/n2.json'), N3: J('revA2/n3.json'),
  O1: arrayAfter(R('revB_toego/n1.mjs'), ': ['),
  O2: arrayAfter(R('revB2/norms_cmp.mjs'), 'const cases ='),
  OS: arrayAfter(R('revB2/spot.mjs'), 'for (const t of'),
};
const chead = md.findIndex((l) => l.startsWith('| 배열 | `∅→∅`'));
let cbad = 0; let cn = 0; const tally = { zero: 0, drop: 0, keep: 0, part: 0 };
const expand = (s) => s.split(',').flatMap((p) => { const [x, y] = p.split('–').map(Number); return y ? Array.from({ length: y - x + 1 }, (_, i) => x + i) : [x]; });
const entries = (s) => [...s.matchAll(/(\d+)@(\([^)]*\)|[\d/]+)/g)].map((m) => [Number(m[1]), m[2].replace(/[()]/g, '').split(',').map((x) => x.trim()).join(', ')]);
for (let k = chead + 2; md[k]?.startsWith('|'); k++) {
  const cells = md[k].split('|').slice(1, -1).map((c) => c.trim());
  const nm = cells[0].split(' ')[0];
  const arr = cm[nm];
  const exp = new Map();
  for (const i of expand(cells[1].replace(/`/g, ''))) { exp.set(i, '0'); tally.zero++; }
  for (const [i, v] of entries(cells[2])) { exp.set(i, v); tally.drop++; }
  const keepCell = cells[3].replace(/\*\*/g, '');
  for (const [i, v] of entries(keepCell)) { exp.set(i, v); if (keepCell.includes(`${i}@(${v.replace(/, /g, ',')})→`)) tally.part++; else tally.keep++; }
  arr.forEach((t, i) => {
    cn++;
    const want = exp.get(i + 1);
    const got = comma(t);
    if (want === undefined) { cbad++; console.log(`✗ ${nm}.${i + 1} 대장 어느 칸에도 없음 (기준 ${got})`); return; }
    if (want !== got) { cbad++; console.log(`✗ ${nm}.${i + 1} 대장 기준「${want}」 실제「${got}」`); }
  });
  if (exp.size !== arr.length) console.log(`✗ ${nm} 대장 ${exp.size}행 · 배열 ${arr.length}행`);
}
console.log(`쉼표: 배열 ${cn}행 · 기준본 불일치 ${cbad}건 · 무경고 ${tally.zero} / 전부 제외 ${tally.drop} / 유지 ${tally.keep} / 일부 제외 ${tally.part}`);
