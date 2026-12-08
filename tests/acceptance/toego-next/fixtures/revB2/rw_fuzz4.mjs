import { pathToFileURL } from 'node:url';
const NEW = 'D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/prose/preserve.mjs';
const OLD = 'C:/Users/iceam/dev/k-labor-release/tools/k-labor/lib/prose/preserve.mjs';
const n = await import(pathToFileURL(NEW).href);
const o = await import(pathToFileURL(OLD).href);

// 같은 값의 서로 다른 표기(키는 같다) — 표기로 어느 토큰인지 식별한다
const UNI = process.argv[5] === 'uni';
const FORMS = (v) => { if (UNI) return Array(7).fill(Number(v).toLocaleString('en-US') + '원');
  const s = String(v);
  const c = Number(v).toLocaleString('en-US');
  return [`${c}원`, `${s}원`, `${c} 원`, `${s} 원`, `0${s}원`, `00${s}원`, `0${c}원`];
};

let seed = Number(process.argv[2] ?? 1);
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let z = Math.imul(seed ^ (seed >>> 15), 1 | seed); z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z; return ((z ^ (z >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const LABELS = ['식대', '교통비', '간식비', '숙박비', '통신비', '야간 식대', '주차비', '보관료 지급액', '운송비 지급액', '검진비', '포장비'];
const VALUES = [1000, 1000, 1000, 2000, 500];
const JOIN = process.argv[3] ?? 'comma';

function render(items) {
  if (JOIN === 'comma') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join(', ');
  if (JOIN === 'and') return items.map((t, k) => `${t.label}${t.part ?? ''} ${t.lit}${k < items.length - 1 ? (k % 2 ? ' 및' : '과') : ''}`).join(' ');
  if (JOIN === 'lines') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join('\n');
  if (JOIN === 'bullets') return items.map((t) => `- ${t.label}${t.part ?? ''} ${t.lit}`).join('\n');
  if (JOIN === 'sentences') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}.`).join(' ');
  if (JOIN === 'table') return items.map((t) => `| ${t.label} | ${t.lit} |`).join('\n');
  throw new Error(JOIN);
}

function changes(mod, b, a) {
  const r = mod.checkRewrite(b, a);
  const ch = r.items.numbers.changes;
  const removed = [];
  const added = [];
  for (const c of ch) {
    if (c.kind === 'removed' || c.kind === 'changed') removed.push(c.value.before);
    if (c.kind === 'added' || c.kind === 'changed') added.push(c.value.after);
    if (c.kind === 'reordered') { removed.push('R:' + c.value.before); added.push('R:' + c.value.after); }
  }
  return { removed: removed.sort(), added: added.sort() };
}
const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);

const stats = { total: 0, same: 0, oldOk: 0, newOk: 0, regress: 0, fixed: 0 };
const regress = [];
const N = Number(process.argv[4] ?? 3000);
for (let it = 0; it < N; it++) {
  const len = 2 + Math.floor(rnd() * 4);
  const used = new Map();
  const items = [];
  for (let k = 0; k < len; k++) {
    const v = pick(VALUES);
    const idx = used.get(v) ?? 0;
    used.set(v, idx + 1);
    items.push({ label: pick(LABELS), v, lit: FORMS(v)[idx] });
  }
  const mode = pick(['ins', 'insreorder', 'delreorder']);
  let before = items.map((t) => ({ ...t }));
  let after;
  let truth;
  if (mode === 'ins' || mode === 'insreorder') {
    const v = pick(VALUES);
    const idx = used.get(v) ?? 0;
    used.set(v, idx + 1);
    const neu = { label: pick(LABELS), v, lit: FORMS(v)[idx] };
    const at = Math.floor(rnd() * (len + 1));
    after = [...before.slice(0, at), neu, ...before.slice(at)]; if (mode === 'insreorder') after.reverse();
    truth = { removed: [], added: [neu.lit] };
  } else {
    const at = Math.floor(rnd() * len);
    const gone = before[at];
    after = before.filter((_, k) => k !== at).map((t) => ({ ...t }));
    if (mode === 'delpart' && after.length) { const t = pick(after); t.part = pick(['은', '는']); }
    if (mode === 'delrename' && after.length) { const t = pick(after); const free = LABELS.filter((l) => !before.some((x) => x.label === l)); t.label = free.length ? pick(free) : t.label; }
    if (mode === 'delreorder' && after.length > 1) after.reverse();
    if (mode === 'delfmt' && after.length) { const t = pick(after); t.lit = FORMS(t.v)[6] === t.lit ? FORMS(t.v)[5] : t.lit; }
    truth = { removed: [gone.lit], added: [] };
  }
  const b = render(before);
  const a = render(after);
  const ro = changes(o, b, a);
  const rn = changes(n, b, a);
  const t = { removed: [...truth.removed].sort(), added: [...truth.added].sort() };
  stats.total++;
  const okO = eq(ro, t);
  const okN = eq(rn, t);
  if (eq(ro, rn)) stats.same++;
  if (okO) stats.oldOk++;
  if (okN) stats.newOk++;
  if (okO && !okN) { stats.regress++; if (regress.length < 15) regress.push({ mode, b, a, truth: t, old: ro, neu: rn }); }
  if (!okO && okN) stats.fixed++;
}
console.log(JOIN, JSON.stringify(stats));
for (const r of regress) console.log(JSON.stringify(r));
