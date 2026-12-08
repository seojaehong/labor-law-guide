// Replay adapters for the archived generators. Inputs are emitted before their historical product comparisons.
export function rw4Random(seed) {
  return () => { seed = (seed + 0x6D2B79F5) | 0; let z = Math.imul(seed ^ (seed >>> 15), 1 | seed); z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z; return ((z ^ (z >>> 14)) >>> 0) / 4294967296; };
}
function legacyRandom(seed) {
 return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
}
export function* rwReplay(seed, JOIN, N, version, uniform=false) {
const FORMS = (v) => {
  if (uniform) return Array(7).fill(Number(v).toLocaleString('en-US') + '원');
  const s = String(v);
  const c = Number(v).toLocaleString('en-US');
  return [`${c}원`, `${s}원`, `${c} 원`, `${s} 원`, `0${s}원`, `00${s}원`, `0${c}원`];
};

const rnd = version <= 2 ? legacyRandom(seed) : rw4Random(seed);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const LABELS = ['식대', '교통비', '간식비', '숙박비', '통신비', '야간 식대', '주차비', '보관료 지급액', '운송비 지급액', '검진비', '포장비'];
const VALUES = [1000, 1000, 1000, 2000, 500];


function render(items) {
  if (JOIN === 'comma') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join(', ');
  if (JOIN === 'and') return items.map((t, k) => `${t.label}${t.part ?? ''} ${t.lit}${k < items.length - 1 ? (k % 2 ? ' 및' : '과') : ''}`).join(' ');
  if (JOIN === 'lines') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}`).join('\n');
  if (JOIN === 'bullets') return items.map((t) => `- ${t.label}${t.part ?? ''} ${t.lit}`).join('\n');
  if (JOIN === 'sentences') return items.map((t) => `${t.label}${t.part ?? ''} ${t.lit}.`).join(' ');
  if (JOIN === 'table') return items.map((t) => `| ${t.label} | ${t.lit} |`).join('\n');
  throw new Error(JOIN);
}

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
  const mode = version === 4 ? pick(['ins','insreorder','delreorder']) : pick(['del', 'del', 'ins', 'delpart', 'delrename', 'delreorder', 'delfmt']);
  let before = items.map((t) => ({ ...t }));
  let after;

  if (mode === 'ins' || mode === 'insreorder') {
    const v = pick(VALUES);
    const idx = used.get(v) ?? 0;
    used.set(v, idx + 1);
    const neu = { id: len, label: pick(LABELS), v, lit: FORMS(v)[idx] };
    const at = Math.floor(rnd() * (len + 1));
    after = [...before.slice(0, at), neu, ...before.slice(at)];
    if (mode === 'insreorder') after.reverse();
  } else {
    const at = Math.floor(rnd() * len);
    
    after = before.filter((_, k) => k !== at).map((t) => ({ ...t }));
    if (mode === 'delpart' && after.length) { const t = pick(after); t.part = pick(['은', '는']); }
    if (mode === 'delrename' && after.length) { const t = pick(after); const choices = version <= 2 ? LABELS : LABELS.filter(l => !before.some(x => x.label === l)); if (choices.length) t.label = pick(choices); }
    if (mode === 'delreorder' && after.length > 1) after.reverse();
    if (mode === 'delfmt' && after.length) { const t = pick(after); t.lit = FORMS(t.v)[6] === t.lit ? FORMS(t.v)[5] : t.lit; }

  }
  const b = render(before);
  const a = render(after);

 yield {round:it,mode,b,a,bItems:before,aItems:after};
}
}
export function* fzReplay(seed, MODE, N) {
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
    after[c] = { ...after[c], originalId:after[c].id, id: 200, v, lit: newLit(v) };
    truthA.push(200);
  }
  if (op.endsWith('+rel')) {
    // 윤문: 남은 항목 일부의 항목명 표기를 바꾼다(금액은 그대로)
    for (const it of after) if (it.id < 100 && rnd() < 0.4) it.label = pick(REL)(it.label);
  }
  const afterText = build(after, join, style, multi);

 yield {round:t,mode:op,b:before,a:afterText,bItems:items,aItems:after};
}
}
export function* commaReplay(seed,N) {
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const pick = (a) => a[Math.floor(rnd() * a.length)];
  const vocab = ['|', '|', '|', String.fromCharCode(92) + '|', String.fromCharCode(92), ' ', ' ', ' ', '근로자', '상시', '5인', '10인', '5명', '3년', '6개월', '30분', '1시간', '1,000원', '5',
    '이상,', '이상,', '이상,', '이상', '미만', '이하', '미만.', '“', '”', '"', '🧭', '회의를 연다', '\t', ',', '잔여 인원이', '0인', '기타'];
  for (let i = 0; i < N; i++) {
    const len = 3 + Math.floor(rnd() * 14);
    let t = rnd() < 0.7 ? '| ' : '';
    for (let k = 0; k < len; k++) t += pick(vocab) + (rnd() < 0.6 ? ' ' : '');

 yield {round:i,text:t};
}
}
export function* amountReplay(seed,N) {
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const pick = (a) => a[Math.floor(rnd() * a.length)];
  const labels = ['식대', '간식비', '교통비', '주차비', '숙박비', '통신비', '야근 식대', '직책수당'];
  const amounts = [['1,000원', '1000원', '1,000 원'], ['500원', '500 원', '0500원'], ['2,000원', '2000원', '2,000 원']];
  const seps = [', ', ', ', ' 및 ', '과 '];
  const join = (items) => items.map((it, k) => (k ? it.sep : '') + `${it.label}${it.josa} ${it.disp}`).join('');
  for (let i = 0; i < N; i++) {
    const n = 2 + Math.floor(rnd() * 4);
    const pool = [...labels].sort(() => rnd() - 0.5).slice(0, n);
    const used = new Map();
    const items = pool.map((label,id) => {
      const a = Math.floor(rnd() * amounts.length);
      const f = used.get(a) ?? 0;
      used.set(a, f + 1);
      return { id, label, a, disp: amounts[a][f % 3], sep: pick(seps), josa: rnd() < 0.2 ? pick(['는', '은', '를']) : '' };
    });
    const drop = Math.floor(rnd() * n);
    let rest = items.filter((_, k) => k !== drop).map((it) => ({ ...it }));
    const variant = Math.floor(rnd() * 3);
    // 0 = 그대로, 1 = 남은 항목 표기만 바꿈, 2 = 남은 항목 차례 바꿈
    if (variant === 1) rest = rest.map((it) => ({ ...it, disp: pick(amounts[it.a]), josa: rnd() < 0.3 ? '는' : it.josa }));
    if (variant === 2) rest = [...rest].reverse();
    if (!rest.length) continue;
    const before = join(items);
    const after = join(rest);
    const dropped = items[drop];
    // 같은 금액이 여럿일 때만 본다
    if (items.filter((it) => it.a === dropped.a).length < 2) continue;

 const convert = x => ({id:x.id,label:x.label,part:x.josa,v:x.a,lit:x.disp});
 yield {round:i,mode:['delete','format','reverse'][variant],b:before,a:after,bItems:items.map(convert),aItems:rest.map(convert)};
}
}
