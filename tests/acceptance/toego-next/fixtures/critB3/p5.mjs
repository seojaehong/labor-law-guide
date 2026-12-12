// 읽기 전용 — 게이트 규모 추정: rw_fuzz(v1)/comma 시드 1 의 3,000회차를 정·역으로 기준본 checkRewrite 에 넣어 시간을 잰다.
import { P } from '../critA/base.mjs';
const FORMS = (v) => {
  const s = String(v);
  const c = Number(v).toLocaleString('en-US');
  return [`${c}원`, `${s}원`, `${c} 원`, `${s} 원`, `0${s}원`, `00${s}원`, `0${c}원`];
};
const LABELS = ['식대', '교통비', '간식비', '숙박비', '통신비', '야간 식대', '주차비', '보관료 지급액', '운송비 지급액', '검진비', '포장비'];
const VALUES = [1000, 1000, 1000, 2000, 500];
let seed = 1;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const render = (items) => items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join(', ');
const pairs = [];
for (let it = 0; it < 3000; it++) {
  const len = 2 + Math.floor(rnd() * 4);
  const used = new Map(); const items = [];
  for (let k = 0; k < len; k++) { const v = pick(VALUES); const idx = used.get(v) ?? 0; used.set(v, idx + 1); items.push({ label: pick(LABELS), v, lit: FORMS(v)[idx] }); }
  const mode = pick(['del', 'del', 'ins', 'delpart', 'delrename', 'delreorder', 'delfmt']);
  let after;
  if (mode === 'ins') { const v = pick(VALUES); const idx = used.get(v) ?? 0; used.set(v, idx + 1); const neu = { label: pick(LABELS), v, lit: FORMS(v)[idx] }; const at = Math.floor(rnd() * (len + 1)); after = [...items.slice(0, at), neu, ...items.slice(at)]; }
  else {
    const at = Math.floor(rnd() * len); after = items.filter((_, k) => k !== at).map((t) => ({ ...t }));
    if (mode === 'delpart' && after.length) { const t = pick(after); t.part = pick(['은', '는']); }
    if (mode === 'delrename' && after.length) { const t = pick(after); t.label = pick(LABELS); }
    if (mode === 'delreorder' && after.length > 1) after.reverse();
    if (mode === 'delfmt' && after.length) { const t = pick(after); t.lit = FORMS(t.v)[6] === t.lit ? FORMS(t.v)[5] : t.lit; }
  }
  pairs.push([render(items), render(after)]);
}
const t0 = process.hrtime.bigint();
let bytes = 0;
for (const [b, a] of pairs) { bytes += JSON.stringify(P.checkRewrite(b, a).items.numbers).length; bytes += JSON.stringify(P.checkRewrite(a, b).items.numbers).length; }
const ms = Number(process.hrtime.bigint() - t0) / 1e6;
console.log(`3,000회차 × 정·역 = 6,000 호출: ${ms.toFixed(0)}ms, 호출당 ${(ms / 6000).toFixed(3)}ms, 수치 출력 평균 ${(bytes / 6000).toFixed(0)}바이트`);
console.log(`시드 1~300 × 3,000 × 정·역 = 1,800,000 호출 추정: ${((ms / 6000) * 1.8e6 / 1000 / 60).toFixed(1)}분(기준·후보 각각), 출력 ${(bytes / 6000 * 1.8e6 / 1e6).toFixed(0)}MB(수치 칸만, 압축 전)`);
