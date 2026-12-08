// 읽기 전용 재현 하네스 — 새 판과 기준본을 같은 입력으로 돌려 비교한다
import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

// 레포는 esbuild 로 묶어 쓰므로 json 을 속성 없이 가져온다 — 단발 재현용으로만 모듈로 바꿔 읽는다(레포 파일은 건드리지 않는다)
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

const mode = process.argv[2];
const file = process.argv[3];
const cases = JSON.parse(readFileSync(file, 'utf8'));

const commaOf = (m, t) => {
  const r = m.checkNorms(t, { checks: ['comma'] });
  const list = r.comma ?? r.results?.comma ?? r.items ?? r;
  const arr = Array.isArray(list) ? list : (list.hits ?? list.items ?? []);
  return arr.map((h) => `${h.line}:${h.col}`).join(' ') || '없음';
};
const numsOf = (m, b, a) => {
  const r = m.checkRewrite(b, a);
  const n = r.items?.numbers ?? r.numbers ?? r;
  return (n.changes ?? []).map((c) => {
    if (c.kind === 'reordered') return `reordered[${c.value?.before} => ${c.value?.after}]`;
    const bv = c.value?.before !== undefined ? `「${c.before}」(${c.value.before})` : '';
    const av = c.value?.after !== undefined ? `「${c.after}」(${c.value.after})` : '';
    return `${c.kind}:${bv}${bv && av ? ' → ' : ''}${av}`;
  }).join(' ; ') || '변경 없음';
};

if (mode === 'shape') {
  console.log(JSON.stringify(nN.checkNorms('| 근로자 5인 이상, 10제곱미터 미만 |', { checks: ['comma'] }), null, 1).slice(0, 1200));
  console.log(JSON.stringify(pN.checkRewrite('식대 1,000원, 간식비 1000원', '간식비 1000원'), null, 1).slice(0, 2500));
} else if (mode === 'norms') {
  for (const t of cases) {
    const b = commaOf(nB, t);
    const n = commaOf(nN, t);
    console.log(`${b === n ? '같음' : '다름'}\t기준=${b}\t새판=${n}\t${JSON.stringify(t)}`);
  }
} else if (mode === 'rewrite') {
  for (const [b0, a0] of cases) {
    for (const [dir, b, a] of [['정', b0, a0], ['역', a0, b0]]) {
      const x = numsOf(pB, b, a);
      const y = numsOf(pN, b, a);
      console.log(`${x === y ? '같음' : '다름'} ${dir}\n  전: ${JSON.stringify(b)}\n  후: ${JSON.stringify(a)}\n  기준: ${x}\n  새판: ${y}`);
    }
  }
}
