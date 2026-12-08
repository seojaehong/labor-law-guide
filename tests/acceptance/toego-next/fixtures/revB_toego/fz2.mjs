// 정답이 정해진 합성 입력으로 기준본·새 판의 수치 지목을 견준다.
// 같은 값의 금액마다 서로 다른 표기(1000원·1,000원·01000원 …)를 줘서 보고된 표기로 항목을 가린다.
import { nP, oP } from './h.mjs';

let seed = Number(process.argv[2] ?? 1);
const N = Number(process.argv[3] ?? 3000);
const MODE = process.argv[4] ?? 'all';
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const FW = (s) => s.replace(/\d/g, (d) => String.fromCharCode(0xff10 + Number(d)));
function forms(v) {
  const s = String(v);
  const c = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const base = [s, c, '0' + s, '00' + s, '000' + s, '0' + c, '00' + c, FW(s), FW(c)];
  const out = [];
  for (const b of base) { out.push(b + '원'); out.push(b + ' 원'); }
  return out;
}
const LABELS = ['식대', '간식비', '교통비', '주차비', '지급액', '식대 지급액', '간식비 지급액', '기본급', '수당', '야간수당'];
const STYLE = [(l, x) => `${l} ${x}`, (l, x) => `${l}: ${x}`, (l, x) => `${l}(${x})`, (l, x) => `${l}는 ${x}`];
const JOIN = [', ', ' 및 ', '과 ', ', 그리고 ', '; ', ' / ', ' ', '를 주고, '];
const VALUES = [1000, 1000, 1000, 2000, 500];
const REL = [(l) => l + '는', (l) => '월 ' + l, (l) => `**${l}**`, (l) => l + '로'];

function build(items, join, style, multi) {
  const parts = items.map((it) => style(it.label, it.lit));
  if (multi === 'sent') return parts.map((p) => p + '이다.').join(' ');
  if (multi === 'line') return parts.join('\n');
  if (multi === 'table') return parts.map((p) => `| ${p} |`).join('\n');
  return parts.join(join) + '이다.';
}

const stat = { both: 0, regress: 0, improve: 0, bothWrong: 0, skip: 0, err: 0 };
const regress = [];
const bothWrongEx = [];

function judge(P, before, after, bMap, aMap, truthR, truthA, bCls, aCls) {
  const r = P.checkRewrite(before, after).items.numbers;
  const gotR = [];
  const gotA = [];
  for (const c of r.changes) {
    if (c.kind === 'reordered') return { ok: truthR.length === 0 && truthA.length === 0 ? 'reorder' : false, r };
    if (c.value?.before !== undefined) gotR.push(c.value.before);
    if (c.value?.after !== undefined) gotA.push(c.value.after);
  }
  const eqSet = (got, truth, map, cls) => {
    const g = got.map((lit) => map.get(lit));
    if (g.some((x) => x === undefined)) return false;
    const a = g.map((i) => cls[i]).sort();
    const b = truth.map((i) => cls[i]).sort();
    return a.length === b.length && a.every((x, k) => x === b[k]);
  };
  return { ok: eqSet(gotR, truthR, bMap, bCls) && eqSet(gotA, truthA, aMap, aCls), r };
}

for (let t = 0; t < N; t++) {
  const n = 2 + Math.floor(rnd() * 4);
  const multi = MODE === 'all' ? pick(['one', 'one', 'one', 'sent', 'line', 'table']) : MODE;
  const join = pick(JOIN);
  const style = pick(STYLE);
  const used = new Map();
  const newLit = (v) => {
    const k = used.get(v) ?? 0;
    used.set(v, k + 1);
    return forms(v)[k];
  };
  const items = [];
  for (let k = 0; k < n; k++) {
    const v = pick(VALUES);
    items.push({ id: k, label: pick(LABELS), v, lit: newLit(v) });
  }
  const before = build(items, join, style, multi);
  // 편집
  const op = pick(['del', 'del', 'add', 'chg', 'del+rel', 'add+rel', 'chg+rel']);
  let after = items.map((it) => ({ ...it }));
  const truthR = [];
  const truthA = [];
  if (op.startsWith('del')) {
    const d = Math.floor(rnd() * after.length);
    truthR.push(after[d].id);
    after.splice(d, 1);
  } else if (op.startsWith('add')) {
    const p = Math.floor(rnd() * (after.length + 1));
    const v = pick(VALUES);
    after.splice(p, 0, { id: 100, label: pick(LABELS), v, lit: newLit(v) });
    truthA.push(100);
  } else {
    const c = Math.floor(rnd() * after.length);
    truthR.push(after[c].id);
    let v = pick(VALUES);
    while (v === after[c].v) v = pick(VALUES);
    after[c] = { ...after[c], id: 200, v, lit: newLit(v) };
    truthA.push(200);
  }
  if (op.endsWith('+rel')) {
    // 윤문: 남은 항목 일부의 항목명 표기를 바꾼다(금액은 그대로)
    for (const it of after) if (it.id < 100 && rnd() < 0.4) it.label = pick(REL)(it.label);
  }
  const afterText = build(after, join, style, multi);
  const bMap = new Map(items.map((it) => [it.lit.replace(/\s+/g, ' '), it.id]));
  const aMap = new Map(after.map((it) => [it.lit.replace(/\s+/g, ' '), it.id]));
  // 구별할 수 없는 항목(항목명·값이 같은 것)은 같은 부류
  const bCls = Object.fromEntries(items.map((it) => [it.id, `${it.v}|${it.label}`]));
  const aCls = Object.fromEntries(after.map((it) => [it.id, `${it.v}|${it.label}`]));
  { const so = oP.checkRewrite(before, afterText).items.numbers, sn = nP.checkRewrite(before, afterText).items.numbers; const kc = (r) => r.status + "|" + ["changed","removed","added","reordered"].map((k) => r.changes.filter((c) => c.kind === k).length).join(","); if (kc(so) !== kc(sn)) { stat.kindDiff = (stat.kindDiff ?? 0) + 1; } }
  let o, w;
  try {
    o = judge(oP, before, afterText, bMap, aMap, truthR, truthA, bCls, aCls);
    w = judge(nP, before, afterText, bMap, aMap, truthR, truthA, bCls, aCls);
  } catch (e) { stat.err++; continue; }
  if (o.ok && w.ok) stat.both++;
  else if (o.ok && !w.ok) { stat.regress++; if (regress.length < 12) regress.push({ op, before, after: afterText, truthR, truthA, old: o.r.changes.map((c) => [c.kind, c.value]), neu: w.r.changes.map((c) => [c.kind, c.value]) }); }
  else if (!o.ok && w.ok) stat.improve++;
  else { stat.bothWrong++; if (bothWrongEx.length < 6) bothWrongEx.push({ op, before, after: afterText, neu: w.r.changes.map((c) => [c.kind, c.value]) }); }
}
console.log(JSON.stringify(stat));
for (const x of regress) console.log('REGRESS', JSON.stringify(x));
if (process.argv[5] === 'bw') for (const x of bothWrongEx) console.log('BOTHWRONG', JSON.stringify(x));
