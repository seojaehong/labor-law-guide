// 읽기 전용 — p2 의 같은 생성기에서 「지운 항목 이름으로 개명 · 두 표기 같음」 9건을 뽑아
// 생성 이력 정답(지운 출현 순번), 기준본 공개 슬롯, 3판 규칙(금1: 이름 우선, 결정 4 는 표기가 달라야 발동)이 가리킬 순번,
// 그리고 두 지목의 공개 발췌가 바이트로 갈리는지(around 재구현, SNIP=18)를 본다.
import { P } from '../critA/base.mjs';

const SNIP = 18;
const around = (safe, start, len) => {
  const pre = Array.from(safe.slice(Math.max(0, start - 2 * SNIP), start)).slice(-SNIP).join('');
  const post = Array.from(safe.slice(start + len, start + len + 2 * SNIP)).slice(0, SNIP).join('');
  const head = start - pre.length > 0 ? '…' : '';
  const tail = start + len + post.length < safe.length ? '…' : '';
  return `${head}${pre}${safe.slice(start, start + len)}${post}${tail}`.replace(/\s+/g, ' ').trim();
};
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
  for (let it = 0; it < N; it++) {
    const len = 2 + Math.floor(rnd() * 4);
    const used = new Map();
    const items = [];
    for (let k = 0; k < len; k++) {
      const v = pick(VALUES);
      const idx = used.get(v) ?? 0;
      used.set(v, idx + 1);
      items.push({ id: k, label: pick(LABELS), v, lit: FORMS(v)[idx] });
    }
    const mode = pick(['del', 'del', 'ins', 'delpart', 'delrename', 'delreorder', 'delfmt']);
    const before = items.map((t) => ({ ...t }));
    let after; let meta = null;
    if (mode === 'ins') {
      const v = pick(VALUES);
      const idx = used.get(v) ?? 0;
      used.set(v, idx + 1);
      const neu = { id: 99, label: pick(LABELS), v, lit: FORMS(v)[idx] };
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
    visit({ it, mode, meta, before, after });
  }
}
const render = (items) => {
  let s = ''; const pos = [];
  items.forEach((t, k) => {
    if (k) s += ', ';
    s += `${t.label}${t.part ?? ''} `;
    pos.push({ id: t.id, start: s.length, len: t.lit.length, label: t.label, lit: t.lit });
    s += t.lit;
  });
  return { s, pos };
};

for (let s = 1; s <= 300; s++) {
  gen(s, 3000, (r) => {
    const m = r.meta;
    if (!(r.mode === 'delrename' && m && m.to === m.gone.label && m.from !== m.to && m.t.v === m.gone.v && m.t.lit === m.gone.lit)) return;
    const B = render(r.before); const A = render(r.after);
    const ch = P.checkRewrite(B.s, A.s).items.numbers.changes;
    // 이력 정답: 지운 출현(gone) — 순번은 before 배열 위치+1
    const truthIdx = m.at + 1;
    // 3판 규칙 추정: 개명된 항목(원래 이름 from)이 금액 자리를 잃었고, 지운 항목(gone)과 같은 이름(to)이 후문에 남음 → 이름 우선이면 from 쪽 출현을 지운 것으로 본다
    const renamedIdx = r.before.findIndex((t) => t.id === m.t.id) + 1;
    const exTruth = around(B.s, B.pos[truthIdx - 1].start, B.pos[truthIdx - 1].len);
    const exV3 = around(B.s, B.pos[renamedIdx - 1].start, B.pos[renamedIdx - 1].len);
    console.log(`시드 ${s}·${r.it}회차\n  전 ${JSON.stringify(B.s)}\n  후 ${JSON.stringify(A.s)}`);
    console.log(`  이력: 지운 출현 #${truthIdx}(${m.gone.label}), 개명 #${renamedIdx}(${m.from}→${m.to})`);
    console.log(`  기준 공개: ${JSON.stringify(ch)}`);
    console.log(`  발췌(이력 정답 #${truthIdx}) = ${JSON.stringify(exTruth)}`);
    console.log(`  발췌(3판 이름 우선 #${renamedIdx}) = ${JSON.stringify(exV3)}  ${exTruth === exV3 ? '[공개 바이트 같음]' : '[공개 바이트 다름]'}`);
  });
}
