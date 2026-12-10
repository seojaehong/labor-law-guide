// 2판 비평 A — 마무리 확인: ①생성기 되짚기가 저장 생성기와 같은가(시드 7·90회차) ②G1a~k 양방향 기준본 ③출장비·검진비 원문
const S = 'C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const { note } = await import('file:///' + S + 'critA/ledger_amount.mjs');

// ① rw_fuzz v1 과 같은 순서로 시드 7 의 90회차(0부터)를 다시 만든다
const FORMS = (v) => {
  const s = String(v);
  const c = Number(v).toLocaleString('en-US');
  return [`${c}원`, `${s}원`, `${c} 원`, `${s} 원`, `0${s}원`, `00${s}원`, `0${c}원`];
};
const LABELS = ['식대', '교통비', '간식비', '숙박비', '통신비', '야간 식대', '주차비', '보관료 지급액', '운송비 지급액', '검진비', '포장비'];
const VALUES = [1000, 1000, 1000, 2000, 500];
function iter(seed0, want) {
  let seed = seed0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  for (let it = 0; it <= want; it++) {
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
    if (mode === 'ins') {
      const v = pick(VALUES);
      const idx = used.get(v) ?? 0;
      used.set(v, idx + 1);
      const neu = { label: pick(LABELS), v, lit: FORMS(v)[idx] };
      const at = Math.floor(rnd() * (len + 1));
      after = [...before.slice(0, at), neu, ...before.slice(at)];
    } else {
      const at = Math.floor(rnd() * len);
      after = before.filter((_, k) => k !== at).map((t) => ({ ...t }));
      if (mode === 'delpart' && after.length) { const t = pick(after); t.part = pick(['은', '는']); }
      if (mode === 'delrename' && after.length) { const t = pick(after); t.label = pick(LABELS); }
      if (mode === 'delreorder' && after.length > 1) after.reverse();
      if (mode === 'delfmt' && after.length) { const t = pick(after); t.lit = FORMS(t.v)[6] === t.lit ? FORMS(t.v)[5] : t.lit; }
    }
    if (it === want) {
      const r = (xs) => xs.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join(', ');
      return { mode, b: r(before), a: r(after) };
    }
  }
}
for (const [seed, it] of [[7, 90], [40, 46], [69, 6]]) {
  const x = iter(seed, it);
  const f = note(x.b, x.a);
  console.log(`① 시드 ${seed}·${it}회차 ${x.mode}: ${JSON.stringify(x.b)} → ${JSON.stringify(x.a)}   기준본 ${f.s}`);
}

// ② G1a~k
const G = [
  ['G1a', '복리후생비는 월 1,000원(식대), 월 1000원(간식비)', '복리후생비는 월 1,000원(식대)'],
  ['G1b', '제1조 정액 수당 1,000원, 제2조 수당 1000원', '제1조 수당 1,000원'],
  ['G1c', '1월 식대 1,000원', '1월 식대는 1,000원, 2월 식대 1000원'],
  ['G1d', '식대 1,000원, 간식비 1,000원', '식대는 1,000원, 간식비 1,000원, 식대 1000원'],
  ['G1e', '평일 1일 식대 8,000원, 휴일 1일 식대 10,000원', '평일 1일 식대는 8,000원, 휴일 1일 식대 8000원'],
  ['G1f', '| 야간수당 1000원 |\n| 기본급 1000 원 |\n| 기본급 1,000원 |', '| 월 야간수당 1000원 |\n| 월 야간수당 1,000 원 |\n| 월 기본급 1000 원 |\n| 월 기본급 1,000원 |'],
  ['G1g', '회사는 1,000원의 식대와 500원의 교통비와 1000원의 간식비를 준다.', '회사는 500원의 교통비와 1,000원의 식대를 준다.'],
  ['G1h', '1,000원의 식대, 500원의 교통비 및 1000원의 간식비', '500원의 교통비 및 1,000원의 식대'],
  ['G1i', '식대는 1,000원으로 한다. 다만 간식비는 1인당 1000원으로 한다.', '식대는 1인당 1,000원으로 한다.'],
  ['G1j', '식대 1,000원을 지급하고, 간식비는 2026. 3. 1.부터 1000원을 지급한다.', '식대는 2026. 3. 1.부터 1,000원을 지급한다.'],
  ['G1k', '식대는 1,000원으로 하고, 간식비는 종전 500원에서 1000원으로 올린다.', '식대는 종전 500원에서 1,000원으로 올린다.'],
];
console.log('② G1a~k 기준본(정 / 역) — 대장 146행: −2 / −3,−4 / +3,+4 / +3 / 4:4 / +2 / −3 / −3 / −3 / −3 / −3');
console.log('   ' + G.map(([id, b, a]) => `${id} ${note(b, a).s} / ${note(a, b).s}`).join('  ·  '));

// ③ 2차 검수 원문
for (const [b, a] of [
  ['출장비 5,400원, 식비 5400원, 식비 60원', '출장비 6,400원, 식비 5400원, 식비 60원'],
  ['검진비 5,400원, 교재비 5400원, 실습비 5,400 원', '연수비 5,400원, 실습비 5,400 원'],
  ['회비 30원, 과 운영비 8400원, 운영비 8,400원', '과 운영비 8400원'],
]) {
  const f = note(b, a);
  console.log(`③ ${JSON.stringify(b)} → ${JSON.stringify(a)}   기준본 정 ${f.s} / 역 ${note(a, b).s}   (전: ${f.fb} | 후: ${f.fa})`);
}
