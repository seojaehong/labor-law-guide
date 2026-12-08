// 3차 비평 A — rw_fuzz(1판) 생성 논리를 그대로 옮겨 ①회차 번호 ②분량·시간 ③같은 바이트·다른 이력 충돌을 본다.
// 엔진은 기준본(1bcb6f0f)만 읽는다. 합성값만.
const S = 'file:///C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const { P } = await import(S + 'critA/base.mjs');

const LABELS = ['식대', '교통비', '간식비', '숙박비', '통신비', '야간 식대', '주차비', '보관료 지급액', '운송비 지급액', '검진비', '포장비'];
const VALUES = [1000, 1000, 1000, 2000, 500];
const formsOf = (uni) => (v) => {
  const s = String(v);
  const c = Number(v).toLocaleString('en-US');
  if (uni) return Array(7).fill(`${c}원`);
  return [`${c}원`, `${s}원`, `${c} 원`, `${s} 원`, `0${s}원`, `00${s}원`, `0${c}원`];
};
const render = (items) => items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join(', ');

// rw_fuzz.mjs 와 같은 난수·같은 호출 순서. 위치 정답(전 문서 몇째 항목이 빠졌는가)을 함께 낸다.
export function* rows(seed0, N, uni) {
  let seed = seed0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const FORMS = formsOf(uni);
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
    if (mode === 'ins') {
      const v = pick(VALUES);
      const idx = used.get(v) ?? 0;
      used.set(v, idx + 1);
      const neu = { label: pick(LABELS), v, lit: FORMS(v)[idx] };
      const at = Math.floor(rnd() * (len + 1));
      after = [...before.slice(0, at), neu, ...before.slice(at)];
      truth = `+${at + 1}`;
    } else {
      const at = Math.floor(rnd() * len);
      after = before.filter((_, k) => k !== at).map((t) => ({ ...t }));
      if (mode === 'delpart' && after.length) { const t = pick(after); t.part = pick(['은', '는']); }
      if (mode === 'delrename' && after.length) { const t = pick(after); t.label = pick(LABELS); }
      if (mode === 'delreorder' && after.length > 1) after.reverse();
      if (mode === 'delfmt' && after.length) { const t = pick(after); t.lit = FORMS(t.v)[6] === t.lit ? FORMS(t.v)[5] : t.lit; }
      truth = `-${at + 1}`;
    }
    yield { it, mode, b: render(before), a: render(after), truth, n: before.length };
  }
}

const cmd = process.argv[2];
if (cmd === 'find') {
  // ① 회차 번호가 0부터인지 — 설계가 든 세 행
  for (const [seed, it] of [[7, 90], [40, 46], [69, 6]]) {
    for (const r of rows(seed, it + 2, false)) if (r.it >= it - 1) console.log(`시드 ${seed} · it=${r.it} · ${r.mode} · 정답 ${r.truth}\n  전 ${r.b}\n  후 ${r.a}`);
  }
}
if (cmd === 'size') {
  // ② 한 시드 3,000회 — 기준본 호출 시간과 행당 저장 바이트(원문 + 이력 + 기준 공개 응답)
  const t0 = process.hrtime.bigint();
  let bytes = 0; let n = 0;
  for (const r of rows(Number(process.argv[3] ?? 1), 3000, false)) {
    const fwd = P.checkRewrite(r.b, r.a);
    const rev = P.checkRewrite(r.a, r.b);
    const line = JSON.stringify({ id: `rw/comma/${r.it}`, before: r.b, after: r.a, history: { mode: r.mode, truth: r.truth }, B: { fwd, rev } });
    bytes += Buffer.byteLength(line) + 1; n++;
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  console.log(`행 ${n} · 양방향 ${n * 2}회 호출 · ${ms.toFixed(0)}ms · 저장 ${bytes}바이트(행당 ${(bytes / n).toFixed(0)})`);
  console.log(`시드 1~300 외삽: ${(ms * 300 / 1000 / 60).toFixed(1)}분(한 엔진·한 렌더) · ${(bytes * 300 / 1048576).toFixed(0)}MiB(기준 응답 전체 포함, 한 렌더, 압축 전)`);
  let slim = 0;
  for (const r of rows(Number(process.argv[3] ?? 1), 3000, false)) {
    const pick = (x) => x.items.numbers;
    slim += Buffer.byteLength(JSON.stringify({ before: r.b, after: r.a, history: { mode: r.mode, truth: r.truth }, B: { fwd: pick(P.checkRewrite(r.b, r.a)), rev: pick(P.checkRewrite(r.a, r.b)) } })) + 1;
  }
  console.log(`수치 칸만 남기면 행당 ${(slim / 3000).toFixed(0)}바이트 → 300시드 ${(slim * 300 / 1048576).toFixed(0)}MiB(한 렌더, 압축 전)`);
}
if (cmd === 'collide') {
  // ③ 표기를 하나로 통일하면(확장 생성기의 「표기 통일」·rw_fuzz4 uni) 같은 바이트가 서로 다른 삭제 위치 이력에서 나오는가
  const uni = process.argv[3] === 'uni';
  const seeds = Number(process.argv[4] ?? 20);
  const map = new Map();
  let total = 0;
  for (let s = 1; s <= seeds; s++) for (const r of rows(s, 3000, uni)) {
    total++;
    const key = r.b + '\u0000' + r.a;
    if (!map.has(key)) map.set(key, new Map());
    const m = map.get(key);
    if (!m.has(r.truth)) m.set(r.truth, { modes: new Set(), seed: s, it: r.it, n: r.n });
    m.get(r.truth).modes.add(r.mode);
  }
  let groups = 0; let rowsIn = 0; const show = [];
  for (const [key, m] of map) {
    if (m.size < 2) continue;
    groups++;
    const [b, a] = key.split('\u0000');
    const names = new Set(b.split(', ').map((x) => x.replace(/ [^ ]*원$/, '').replace(/ \d[\d,]*$/, '')));
    const twoName = names.size === b.split(', ').length; // 전 문서에 동명 사본 없음 = 금1 이 「이름으로 확정」하는 꼴
    if (twoName && show.length < 6) show.push({ b, a, truths: [...m].map(([t, v]) => `${t}(${[...v.modes].join('/')}, 시드 ${v.seed}·${v.it})`) });
    rowsIn += m.size;
    if (twoName) groups += 0;
  }
  let twoNameGroups = 0;
  for (const [key, m] of map) {
    if (m.size < 2) continue;
    const b = key.split('\u0000')[0];
    const labels = b.split(', ').map((x) => x.slice(0, x.lastIndexOf(' ')).replace(/ \d[\d,]*$/, ''));
    if (new Set(labels).size === labels.length) twoNameGroups++;
  }
  console.log(`${uni ? '표기 통일' : '표기 제각각(rw_fuzz 1판)'} · 시드 1~${seeds} · ${total}행 · 서로 다른 원문쌍 ${map.size}`);
  console.log(`  같은 바이트·삭제 위치가 갈리는 모호 집합 ${groups}개 (그중 전 문서에 동명 사본이 없는 것 ${twoNameGroups}개)`);
  for (const x of show) {
    const B = P.checkRewrite(x.b, x.a).items.numbers.changes.map((c) => `${c.kind}:${c.value?.before ?? ''}${c.value?.after ?? ''}〔${c.before ?? c.after}〕`).join(' ; ');
    console.log(`  전 ${x.b}\n  후 ${x.a}\n    이력별 정답 ${x.truths.join(' | ')}\n    기준본 ${B}`);
  }
}
