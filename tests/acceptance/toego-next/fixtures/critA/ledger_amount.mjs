// 금액 대장(5.2)의 입력·기준본 출력을 대장 표기(문서 쪽 수치 토큰 순번)로 뽑아 대장 칸과 나란히 둔다
import { readFileSync } from 'node:fs';
const { P } = await import('./base.mjs');

const { __numProbe, checkRewrite } = await import('./preserve_probe.mjs');

const S = 'C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad/';
const J = (f) => JSON.parse(readFileSync(S + f, 'utf8'));
const arrayAfter = (src, marker) => {
  const at = src.indexOf(marker);
  const open = src.indexOf('[', at);
  let depth = 0;
  let i = open;
  let q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') q = c;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) break;
  }
  return Function(`return ${src.slice(open, i + 1)}`)();
};
export const sets = {
  R1: J('revA2/r1.json'), R2: J('revA2/r2.json'), R3: J('revA2/r3.json'),
  S: arrayAfter(readFileSync(S + 'revB2/spot.mjs', 'utf8'), 'truth] of'),
  P: arrayAfter(readFileSync(S + 'revB2/probe2.mjs', 'utf8'), 'const P ='),
  Q: arrayAfter(readFileSync(S + 'revB2/probe3.mjs', 'utf8'), 'const P ='),
};

export const note = (b, a) => {
  const r = __numProbe(b, a);
  // 사본이 원본과 같은 공개 출력을 내는지 매번 확인
  const x = JSON.stringify(P.checkRewrite(b, a).items.numbers);
  const y = JSON.stringify(checkRewrite(b, a).items.numbers);
  if (x !== y) throw new Error('사본 출력이 원본과 다르다');
  const s = r.changes.map((c) => {
    if (c.kind === 'reordered') return 'reordered';
    if (c.kind === 'changed') return `${c.b.ord}:${c.a.ord}`;
    return c.kind === 'removed' ? `−${c.b.ord}` : `+${c.a.ord}`;
  }).join(',') || '∅';
  const toks = (l) => l.map((t) => `${t.ord}=${t.disp}`).join(' ');
  return { s, fb: toks(r.fb), fa: toks(r.fa), groups: r.groups.length };
};

if (process.argv[1].endsWith('ledger_amount.mjs')) {
  const md = readFileSync('D:/Users/iceam/dev/_goals/toego_next_spec/design/result.md', 'utf8').split('\n');
  const head = md.findIndex((l) => l.startsWith('| 번호 | R₁'));
  const rows = [];
  for (let k = head + 2; md[k]?.startsWith('|'); k++) rows.push(md[k].split('|').slice(1, -1).map((c) => c.trim()));
  const names = ['R1', 'R2', 'R3', 'S', 'P', 'Q'];
  names.forEach((nm, ci) => {
    const arr = sets[nm];
    const ledgerCount = rows.filter((r) => r[ci + 1] !== '').length;
    console.log(`== ${nm}: 배열 ${arr.length}건 · 대장 ${ledgerCount}건${arr.length === ledgerCount ? '' : '  ← 건수 불일치'}`);
    arr.forEach(([b, a, truth], i) => {
      const f = note(b, a);
      const v = note(a, b);
      console.log(`${nm}.${i + 1}\t대장「${rows[i]?.[ci + 1] ?? '(없음)'}」\t기준 정=${f.s} 역=${v.s}${truth ? `\t[${truth}]` : ''}\n\t전 ${JSON.stringify(b)}\n\t후 ${JSON.stringify(a)}\n\t토큰 전: ${f.fb} | 후: ${f.fa}`);
    });
  });
}
