// 읽기 전용 — 2판 설계가 「시드 7, 각 3,000회, 0건」이라 한 rw_fuzz(v1)·rw_fuzz2 생성기를 그대로 재생해
// 설계 규칙 ①(양쪽 이름이 「지급액」 역할을 가지면 표기 거부권을 넘는다)이 발동할 모양의 사례를 찾는다.
// 기준본(1bcb6f0f)만 실행한다. 2판 출력은 구현이 없으므로 설계 규칙으로 손 도출한다([추론]).
import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.json')) return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
    return nextLoad(url, context);
  },
});
const P = await import(pathToFileURL('D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/prose/preserve.mjs').href);

const FORMS = (v) => {
  const s = String(v);
  const c = Number(v).toLocaleString('en-US');
  return [`${c}원`, `${s}원`, `${c} 원`, `${s} 원`, `0${s}원`, `00${s}원`, `0${c}원`];
};
const LABELS = ['식대', '교통비', '간식비', '숙박비', '통신비', '야간 식대', '주차비', '보관료 지급액', '운송비 지급액', '검진비', '포장비'];
const VALUES = [1000, 1000, 1000, 2000, 500];

function run(seed0, JOIN, N) {
  let seed = seed0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const render = (items) => {
    if (JOIN === 'comma') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join(', ');
    if (JOIN === 'and') return items.map((t, k) => `${t.label}${t.part ?? ''} ${t.lit}${k < items.length - 1 ? (k % 2 ? ' 및' : '과') : ''}`).join(' ');
    if (JOIN === 'lines') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join('\n');
    if (JOIN === 'bullets') return items.map((t) => `- ${t.label}${t.part ?? ''} ${t.lit}`).join('\n');
    if (JOIN === 'sentences') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}.`).join(' ');
    if (JOIN === 'table') return items.map((t) => `| ${t.label} | ${t.lit} |`).join('\n');
    throw new Error(JOIN);
  };
  const changes = (b, a) => {
    const ch = P.checkRewrite(b, a).items.numbers.changes;
    const removed = [];
    const added = [];
    for (const c of ch) {
      if (c.kind === 'removed' || c.kind === 'changed') removed.push(c.value.before);
      if (c.kind === 'added' || c.kind === 'changed') added.push(c.value.after);
      if (c.kind === 'reordered') { removed.push('R:' + c.value.before); added.push('R:' + c.value.after); }
    }
    return { removed: removed.sort(), added: added.sort() };
  };
  const hits = [];
  let renameToExisting = 0;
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
    const mode = pick(['del', 'del', 'ins', 'delpart', 'delrename', 'delreorder', 'delfmt']);
    const before = items.map((t) => ({ ...t }));
    let after;
    let truth;
    let meta = null;
    if (mode === 'ins') {
      const v = pick(VALUES);
      const idx = used.get(v) ?? 0;
      used.set(v, idx + 1);
      const neu = { label: pick(LABELS), v, lit: FORMS(v)[idx] };
      const at = Math.floor(rnd() * (len + 1));
      after = [...before.slice(0, at), neu, ...before.slice(at)];
      truth = { removed: [], added: [neu.lit] };
    } else {
      const at = Math.floor(rnd() * len);
      const gone = before[at];
      after = before.filter((_, k) => k !== at).map((t) => ({ ...t }));
      if (mode === 'delpart' && after.length) { const t = pick(after); t.part = pick(['은', '는']); }
      if (mode === 'delrename' && after.length) {
        const t = pick(after);
        const from = t.label;
        t.label = pick(LABELS);
        meta = { gone, from, to: t.label, t };
      }
      if (mode === 'delreorder' && after.length > 1) after.reverse();
      if (mode === 'delfmt' && after.length) { const t = pick(after); t.lit = FORMS(t.v)[6] === t.lit ? FORMS(t.v)[5] : t.lit; }
      truth = { removed: [gone.lit], added: [] };
    }
    if (mode !== 'delrename' || !meta) continue;
    const b = render(before);
    const a = render(after);
    const ro = changes(b, a);
    const t = { removed: [...truth.removed].sort(), added: [...truth.added].sort() };
    const okO = JSON.stringify(ro) === JSON.stringify(t);
    // 「다른 항목의 이름으로 바꾸고 그 항목을 지운」 사례(90회차 꼴)
    if (meta.to === meta.gone.label && meta.from !== meta.to && meta.t.v === meta.gone.v) {
      renameToExisting++;
      const both = meta.from.includes('지급액') && meta.to.includes('지급액');
      hits.push({ it, okO, both, b, a, truth: t.removed, base: ro.removed });
    }
  }
  return { hits, renameToExisting };
}

const seeds = process.argv.slice(2).map(Number);
for (const seed of seeds.length ? seeds : [7]) {
  for (const J of ['comma', 'and', 'lines', 'bullets', 'sentences', 'table']) {
    const { hits } = run(seed, J, 3000);
    const correct = hits.filter((h) => h.okO);
    const pay = correct.filter((h) => h.both);
    console.log(`seed=${seed} ${J}: 90회차꼴=${hits.length} 그중 기준본 정답=${correct.length} 양쪽 지급액=${pay.length}`);
    for (const h of pay.slice(0, 3)) console.log('   ①후보', JSON.stringify(h));
    if (seed === 7 && J === 'comma') for (const h of correct.slice(0, 3)) console.log('   90회차꼴 예', JSON.stringify(h));
  }
}
