// 읽기 전용 — 기준본(1bcb6f0f) 엔진을 그대로 불러 출력만 본다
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

const BASE = 'D:/Users/iceam/dev/_wt/toego-next/tools/k-labor/lib/prose/';
export const N = await import(pathToFileURL(BASE + 'norms.mjs').href);
export const P = await import(pathToFileURL(BASE + 'preserve.mjs').href);

export const comma = (t, o = {}) => {
  const r = N.checkNorms(t, { checks: ['comma'], ...o });
  return r.comma.hits.map((h) => (h.line === 1 ? `${h.col}` : `${h.line}/${h.col}`)).join(', ') || '0';
};
export const commaFull = (t, o = {}) => N.checkNorms(t, { checks: ['comma'], ...o }).comma;

// 수치 변경을 「문서 쪽 수치 토큰 순번」으로 — 설계 대장 표기와 같은 꼴
export const nums = (b, a) => {
  const r = P.checkRewrite(b, a);
  return r.items.numbers;
};
export const numsShow = (b, a) => {
  const n = nums(b, a);
  return (n.changes ?? []).map((c) => {
    if (c.kind === 'reordered') return `reordered[${c.value?.before} => ${c.value?.after}]`;
    const bv = c.value?.before !== undefined ? `${c.value.before}〔L${c.line.before} ${c.before}〕` : '';
    const av = c.value?.after !== undefined ? `${c.value.after}〔L${c.line.after} ${c.after}〕` : '';
    return `${c.kind}: ${bv}${bv && av ? ' → ' : ''}${av}`;
  }).join(' ; ') || '∅';
};
