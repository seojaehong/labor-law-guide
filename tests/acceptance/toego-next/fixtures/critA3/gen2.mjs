// 3차 비평 A — ① 고정 모집단(rw_fuzz 1판·표기 제각각·시드 1~300)의 모호 집합 전부 ② 1판 난수의 상태 반복
const S = 'file:///C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const { rows } = await import(S + 'critA3/gen.mjs');
const { __numProbe } = await import(S + 'critA/preserve_probe.mjs');

const ordShow = (b, a) => __numProbe(b, a).changes.map((c) => {
  if (c.kind === 'reordered') return 'R';
  if (c.kind === 'changed') return `${c.b.ord}:${c.a.ord}`;
  return c.kind === 'removed' ? `−${c.b.ord}「${c.b.disp}」` : `+${c.a.ord}「${c.a.disp}」`;
}).join(',') || '∅';

if (process.argv[2] === 'sets') {
  const map = new Map();
  for (let s = 1; s <= 300; s++) for (const r of rows(s, 3000, false)) {
    const key = r.b + '\u0000' + r.a;
    if (!map.has(key)) map.set(key, new Map());
    const m = map.get(key);
    if (!m.has(r.truth)) m.set(r.truth, []);
    if (m.get(r.truth).length < 3) m.get(r.truth).push(`${r.mode} 시드 ${s}·${r.it}`);
  }
  for (const [key, m] of map) {
    if (m.size < 2) continue;
    const [b, a] = key.split('\u0000');
    console.log(`전 ${b}\n후 ${a}\n  이력별 정답 ${[...m].map(([t, v]) => `${t}〔${v.join(' / ')}〕`).join(' | ')}\n  기준본 정 ${ordShow(b, a)} · 역 ${ordShow(a, b)}`);
  }
}
if (process.argv[2] === 'cycle') {
  // rw_fuzz 1판의 난수 식 그대로. 같은 상태가 다시 나올 때까지의 걸음 수.
  for (const seed0 of [1, 7, 40, 69, 300]) {
    let seed = seed0;
    const seen = new Map();
    let step = 0;
    while (!seen.has(seed) && step < 5e6) { seen.set(seed, step); seed = (seed * 1103515245 + 12345) & 0x7fffffff; step++; }
    console.log(`시드 ${seed0}: ${step}걸음 뒤 상태 반복(처음 나온 걸음 ${seen.get(seed) ?? '없음'}, 고리 길이 ${seen.has(seed) ? step - seen.get(seed) : '5백만 넘음'})`);
  }
}
