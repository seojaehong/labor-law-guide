// 2판 비평 A — 저장 생성기(rw_fuzz v1)를 그대로 되짚어, 2판 금1 거부 2 의 예외 ①(지급액)이 걸리는 delrename 회차를 찾는다.
// 생성 순서·난수는 revB2/rw_fuzz.mjs 와 같다. 엔진은 기준본만 부른다(2판 출력은 규칙을 손으로 따라 적는다).
const S = 'file:///C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const { P } = await import(S + 'critA/base.mjs');

const FORMS = (v) => {
  const s = String(v);
  const c = Number(v).toLocaleString('en-US');
  return [`${c}원`, `${s}원`, `${c} 원`, `${s} 원`, `0${s}원`, `00${s}원`, `0${c}원`];
};
const LABELS = ['식대', '교통비', '간식비', '숙박비', '통신비', '야간 식대', '주차비', '보관료 지급액', '운송비 지급액', '검진비', '포장비'];
const VALUES = [1000, 1000, 1000, 2000, 500];
const render = (items) => items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join(', ');

function changes(b, a) {
  const ch = P.checkRewrite(b, a).items.numbers.changes;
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

function run(seed0, N) {
  let seed = seed0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const hits = [];
  let delrename = 0;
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
    let info = null;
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
        const old = t.label;
        t.label = pick(LABELS);
        delrename++;
        if (before.some((x) => x.label === t.label) && t.label !== old) renameToExisting++;
        info = { gone, old, neu: t.label, tv: t.v, tlit: t.lit };
      }
      if (mode === 'delreorder' && after.length > 1) after.reverse();
      if (mode === 'delfmt' && after.length) { const t = pick(after); t.lit = FORMS(t.v)[6] === t.lit ? FORMS(t.v)[5] : t.lit; }
      truth = { removed: [gone.lit], added: [] };
    }
    if (mode !== 'delrename' || !info) continue;
    // 예외 ①이 걸리는 꼴: 지운 항목 Y(지급액) 와 같은 값의 다른 지급액 항목 X 를 Y 로 개명 — 수정문에 「Y a」 하나만 남고 원문에는 「X a」「Y a′」가 있다
    const role = (l) => l.endsWith('지급액');
    if (!(role(info.old) && role(info.neu) && info.old !== info.neu && info.gone.label === info.neu && info.gone.v === info.tv)) continue;
    const yBefore = before.filter((x) => x.label === info.neu && x.v === info.tv);
    const yAfter = after.filter((x) => x.label === info.neu && x.v === info.tv);
    const xAfter = after.filter((x) => x.label === info.old && x.v === info.tv);
    const b = render(before);
    const a = render(after);
    const base = changes(b, a);
    const t = { removed: [...truth.removed].sort(), added: [] };
    hits.push({ seed: seed0, it, len, b, a, truth: t.removed, base: base.removed, baseOk: eq(base, t), uniq: yBefore.length === 1 && yAfter.length === 1 && xAfter.length === 0, xLit: info.tlit, yLit: info.gone.lit });
  }
  return { hits, delrename, renameToExisting };
}

const seeds = process.argv.slice(2).map(Number);
let total = 0;
let ren = 0;
let ex = 0;
const all = [];
for (const s of seeds) {
  const r = run(s, 3000);
  total += r.delrename; ren += r.renameToExisting; ex += r.hits.length;
  all.push(...r.hits);
}
console.log(`시드 ${seeds.length}개 × 3,000회(comma): delrename ${total}회 · 그중 「원문에 있던 다른 이름」으로 개명 ${ren}회 · 지급액↔지급액(예외 ① 꼴) ${ex}회`);
for (const h of all.filter((x) => x.uniq && x.baseOk).slice(0, 12)) console.log(JSON.stringify(h));
console.log(`그중 이름·키 유일 ∧ 기준본이 생성 이력 정답과 일치: ${all.filter((x) => x.uniq && x.baseOk).length}회`);
