// 읽기 전용 — critB2/f1.mjs 의 rw_fuzz(v1) 생성기를 그대로 옮겨, 시드 1~300·comma·회차 0~2999 에서
// (가) delrename 중 「지운 항목 이름으로 개명」(결정 4 꼴) 건수, (나) 같은 표기 X a, Y a → Y a 꼴 건수,
// (다) 지정 회차(7·90, 40·46, 69·6)의 바이트를 센다. 기준본만 실행(출력은 결정 4 꼴 판정에만 씀).
const FORMS = (v) => {
  const s = String(v);
  const c = Number(v).toLocaleString('en-US');
  return [`${c}원`, `${s}원`, `${c} 원`, `${s} 원`, `0${s}원`, `00${s}원`, `0${c}원`];
};
const LABELS = ['식대', '교통비', '간식비', '숙박비', '통신비', '야간 식대', '주차비', '보관료 지급액', '운송비 지급액', '검진비', '포장비'];
const VALUES = [1000, 1000, 1000, 2000, 500];

function gen(seed0, N, visit) {
  let seed = seed0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const render = (items) => items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join(', ');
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
    let after; let meta = null;
    if (mode === 'ins') {
      const v = pick(VALUES);
      const idx = used.get(v) ?? 0;
      used.set(v, idx + 1);
      const neu = { label: pick(LABELS), v, lit: FORMS(v)[idx] };
      const at = Math.floor(rnd() * (len + 1));
      after = [...before.slice(0, at), neu, ...before.slice(at)];
    } else {
      const at = Math.floor(rnd() * len);
      const gone = before[at];
      after = before.filter((_, k) => k !== at).map((t) => ({ ...t }));
      if (mode === 'delpart' && after.length) { const t = pick(after); t.part = pick(['은', '는']); }
      if (mode === 'delrename' && after.length) {
        const t = pick(after);
        const from = t.label;
        t.label = pick(LABELS);
        meta = { gone, from, to: t.label, t, at };
      }
      if (mode === 'delreorder' && after.length > 1) after.reverse();
      if (mode === 'delfmt' && after.length) { const t = pick(after); t.lit = FORMS(t.v)[6] === t.lit ? FORMS(t.v)[5] : t.lit; }
    }
    visit({ it, mode, meta, b: render(before), a: render(after), before, after });
  }
}

const want = new Set(['7:90', '40:46', '69:6']);
let d4 = 0; let sameLit = 0; let seedsWithD4 = 0;
for (let s = 1; s <= 300; s++) {
  let local = 0;
  gen(s, 3000, (r) => {
    if (want.has(`${s}:${r.it}`)) console.log(`시드 ${s}·${r.it}회차 mode=${r.mode}\n  전 ${JSON.stringify(r.b)}\n  후 ${JSON.stringify(r.a)}`);
    if (r.mode === 'delrename' && r.meta && r.meta.to === r.meta.gone.label && r.meta.from !== r.meta.to && r.meta.t.v === r.meta.gone.v) {
      d4++; local++;
      if (r.meta.t.lit === r.meta.gone.lit) sameLit++;
    }
  });
  if (local) seedsWithD4++;
}
console.log(`시드 1~300 comma: 「지운 항목 이름으로 개명·같은 값」 ${d4}건(시드 ${seedsWithD4}개), 그중 두 표기 같음 ${sameLit}건`);
