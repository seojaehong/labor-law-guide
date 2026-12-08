// 합성 입력 무작위 대조 — 두 판의 결과가 갈리는 곳을 종류별로 센다
import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.json')) {
      return { format: 'module', source: `export default ${readFileSync(fileURLToPath(url), 'utf8')};`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});
const NEW = new URL('./snap/tools/k-labor/lib/prose/', import.meta.url).pathname.slice(1);
const BASE = 'C:/Users/iceam/dev/k-labor-release/tools/k-labor/lib/prose/';
const load = async (root, f) => import(pathToFileURL(root + f).href);
const [nN, nB, pN, pB] = await Promise.all([load(NEW, 'norms.mjs'), load(BASE, 'norms.mjs'), load(NEW, 'preserve.mjs'), load(BASE, 'preserve.mjs')]);

let seed = Number(process.argv[3] ?? 7);
const rnd = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const pick = (a) => a[Math.floor(rnd() * a.length)];
const mode = process.argv[2];
const show = (label, list, n = 12) => {
  console.log(`## ${label}: ${list.length}건`);
  for (const x of list.slice(0, n)) console.log('  ' + x);
};

if (mode === 'norms') {
  const vocab = ['|', '|', '|', String.fromCharCode(92) + '|', String.fromCharCode(92), ' ', ' ', ' ', '근로자', '상시', '5인', '10인', '5명', '3년', '6개월', '30분', '1시간', '1,000원', '5',
    '이상,', '이상,', '이상,', '이상', '미만', '이하', '미만.', '“', '”', '"', '🧭', '회의를 연다', '\t', ',', '잔여 인원이', '0인', '기타'];
  const comma = (m, t) => m.checkNorms(t, { checks: ['comma'] }).comma.hits.map((h) => `${h.line}:${h.col}`).join(' ');
  const lostBody = [];
  const lostTable = [];
  const gained = [];
  const gainedRow = [];
  const errors = [];
  const N = 300000;
  for (let i = 0; i < N; i++) {
    const len = 3 + Math.floor(rnd() * 14);
    let t = rnd() < 0.7 ? '| ' : '';
    for (let k = 0; k < len; k++) t += pick(vocab) + (rnd() < 0.6 ? ' ' : '');
    let b;
    let n;
    try { b = comma(nB, t); n = comma(nN, t); } catch (e) { errors.push(JSON.stringify(t) + ' ' + e.message); continue; }
    if (b === n) continue;
    const bs = new Set(b.split(' ').filter(Boolean));
    const ns = new Set(n.split(' ').filter(Boolean));
    const lost = [...bs].filter((x) => !ns.has(x));
    const more = [...ns].filter((x) => !bs.has(x));
    const row = `${JSON.stringify(t)}  기준=[${b}] 새판=[${n}]`;
    const isTableRow = /^[ \t]*[|]/.test(t);
    if (lost.length) (isTableRow ? lostTable : lostBody).push(row);
    if (more.length) (isTableRow ? gainedRow : gained).push(row);
  }
  show('표 행에서 새 경고가 생김', gainedRow, 60);
  console.log(`쉼표 무작위 ${N}줄`);
  show('오류', errors);
  show('표 행이 아닌 줄에서 경고가 사라짐(가장 위험)', lostBody, 20);
  show('표 행에서 경고가 사라짐', lostTable, 25);
  show('새 경고가 생김', gained, 25);
} else {
  const labels = ['식대', '간식비', '교통비', '주차비', '숙박비', '통신비', '야근 식대', '직책수당'];
  const amounts = [['1,000원', '1000원', '1,000 원'], ['500원', '500 원', '0500원'], ['2,000원', '2000원', '2,000 원']];
  const seps = [', ', ', ', ' 및 ', '과 '];
  const join = (items) => items.map((it, k) => (k ? it.sep : '') + `${it.label}${it.josa} ${it.disp}`).join('');
  const nums = (m, b, a) => m.checkRewrite(b, a).items.numbers.changes;
  const sig = (cs) => cs.map((c) => `${c.kind}:${c.value?.before ?? ''}>${c.value?.after ?? ''}`).join(';');
  const stats = { total: 0, same: 0, newRight: 0, baseRight: 0, bothWrong: 0 };
  const baseRightNewWrong = [];
  const errors = [];
  const noisy = [];
  const N = 60000;
  for (let i = 0; i < N; i++) {
    const n = 2 + Math.floor(rnd() * 4);
    const pool = [...labels].sort(() => rnd() - 0.5).slice(0, n);
    const used = new Map();
    const items = pool.map((label) => {
      const a = Math.floor(rnd() * amounts.length);
      const f = used.get(a) ?? 0;
      used.set(a, f + 1);
      return { label, a, disp: amounts[a][f % 3], sep: pick(seps), josa: rnd() < 0.2 ? pick(['는', '은', '를']) : '' };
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
    for (const [dir, b, a] of [['삭제', before, after], ['추가', after, before]]) {
      let cb;
      let cn;
      try { cb = nums(pB, b, a); cn = nums(pN, b, a); } catch (e) { errors.push(`${JSON.stringify(b)} => ${JSON.stringify(a)} ${e.message}`); continue; }
      stats.total++;
      const side = dir === '삭제' ? 'before' : 'after';
      const kind = dir === '삭제' ? 'removed' : 'added';
      const right = (cs) => cs.filter((c) => c.kind !== 'reordered').length === 1 && cs.some((c) => c.kind === kind && c.value[side] === dropped.disp);
      const rb = right(cb);
      const rn = right(cn);
      if (sig(cb) === sig(cn)) stats.same++;
      if (rb && !rn) { stats.baseRight++; baseRightNewWrong.push(`${dir} ${JSON.stringify(b)} => ${JSON.stringify(a)} | 정답 ${dropped.label} ${dropped.disp} | 기준 ${sig(cb)} | 새판 ${sig(cn)}`); }
      else if (!rb && rn) stats.newRight++;
      else if (!rb && !rn) { stats.bothWrong++; if (noisy.length < 400) noisy.push(`${dir} ${JSON.stringify(b)} => ${JSON.stringify(a)} | 정답 ${dropped.label} ${dropped.disp} | 기준 ${sig(cb)} | 새판 ${sig(cn)}`); }
    }
  }
  console.log('수치 무작위', JSON.stringify(stats));
  show('오류', errors);
  show('기준본은 맞고 새판은 틀림', baseRightNewWrong, 25);
  show('둘 다 못 맞힘(표본)', noisy, 12);
}
