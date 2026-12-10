import { nP, oP, nums } from './h.mjs';
const fmt = (r) => r.changes.map((c) => `${c.kind}(${c.value?.before ?? ''}→${c.value?.after ?? ''} | b:${c.before ?? ''} | a:${c.after ?? ''} | L${c.line?.before ?? '-'}/${c.line?.after ?? '-'})`).join(' ; ') || '(없음)';
const pairs = JSON.parse(process.argv[2]);
for (const [b, a, note] of pairs) {
  console.log(`■ ${note ?? ''}\n  전: ${JSON.stringify(b)}\n  후: ${JSON.stringify(a)}`);
  console.log(`  기준: ${fmt(nums(oP, b, a))}`);
  console.log(`  새판: ${fmt(nums(nP, b, a))}`);
}
