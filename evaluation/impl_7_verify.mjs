import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BASELINE_ROOT, openRuntime } from '../tests/acceptance/toego-next/gate/runtime.mjs';
import { fixedRows } from '../tests/acceptance/toego-next/gate/fixed.mjs';

const rows = [...fixedRows()].filter(r => /^(QA\.R4|R2\.(4|27)|R1\.2|S\.[1-8]|P\.[35]):/.test(r.id));
const copy = ['식대 1,000원, 간식비 1000원', '간식비 1000원, 식대 1,000 원, 식대 1,000원'];
const multiline = ['📝 정산\r\n- 식대 1,000원\r\n- 교통비 1000원', '📝 정산\r\n- 교통비 1,000원'];
const masked = ['식대 123,456,789,012원, 간식비 123456789012원', '간식비 123,456,789,012원'];
const bounded = [true, false].map(many => Array.from({length:101}, (_,i) => {
  const n = 1000+i, formatted = n.toLocaleString('en-US');
  return '구획 '+i+'\n'+(many ? '식대 '+formatted+'원, ' : '')+'간식비 '+(many ? n : formatted)+'원';
}).join('\n'));
const changedOnly = ['식대 1,000원, 간식비 1000원', '간식비 1,000원, 식대 2,000원'];
const twoSlots = ['식대 1,000원, 간식비 1000원, 교통비 500원', '간식비 1,000원'];
for (const [id, pair] of Object.entries({copy, multiline, masked, bounded, changedOnly, twoSlots})) {
  for (const reverse of [false,true]) {
    const [before,after] = reverse ? [...pair].reverse() : pair;
    rows.push({id:id+':'+(reverse?'reverse':'forward'),tool:'check_rewrite',args:{before,after}});
  }
}
const base=await openRuntime(BASELINE_ROOT,{baseline:true});
const current=await openRuntime(process.cwd());
try {
  const [baselines,actuals]=await Promise.all([base.invokeBatch(rows),current.invokeBatch(rows)]);
  const examples=JSON.parse(readFileSync(new URL('../tests/acceptance/toego-next/fixtures/oracle/fixed-ledger.json',import.meta.url))).companionExamples;
  for(const [i,row] of rows.entries()) {
    try {
      const actual=actuals[i], baseline=baselines[i];
      assert.equal(actual.ok,true);
      const legacy=structuredClone(actual);
      const ambiguous=legacy.items.numbers.changes.filter(s=>s.ambiguous);
      if (/^(changedOnly|twoSlots):/.test(row.id)) {
        assert.equal(ambiguous.length,0);
        assert.equal(JSON.stringify(actual),JSON.stringify(baseline));
        console.log('PASS',row.id,'baseline bytes');
        continue;
      }
      const cap=row.id.startsWith('bounded:');
      assert.equal(ambiguous.length,cap?100:1);
      if(cap) {
        assert.equal(legacy.items.numbers.total,101);
        assert.equal(legacy.items.numbers.truncated,true);
      }
      for(const slot of ambiguous) {
        assert.equal(slot.ambiguous,true);
        assert.equal(slot.candidates.length,2);
        const side=slot.kind==='removed'?'before':'after', input=row.args[side];
        const [one,two]=slot.candidates;
        assert.ok(one.start<two.start);
        for(const c of slot.candidates) {
          assert.equal(c.side,side);
          const literal=input.slice(c.start,c.end);
          assert.equal(c.line,input.slice(0,c.start).split(/\r\n|\r|\n/).length);
          assert.equal(c.value,literal.replace(/\d{12,}/g,s=>'*'.repeat(s.length)));
          assert.ok(c.excerpt.includes(c.value));
        }
        if(row.id.startsWith('copy:')) assert.deepEqual([one.value,two.value],['1,000 원','1,000원']);
        if(row.id.startsWith('multiline:')) assert.deepEqual([one.line,two.line],[2,3]);
        if(row.id.startsWith('masked:')) assert.ok(!JSON.stringify(slot.candidates).includes('123456789012'));
        delete slot.ambiguous;
        delete slot.candidates;
      }
      assert.equal(JSON.stringify(legacy),JSON.stringify(baseline));
      if(row.expectedChanges) assert.deepEqual(actual.items.numbers.changes,row.expectedChanges);
      if(row.id==='R2.4:forward' || row.id==='S.8:forward')
        assert.deepEqual(actual,examples[row.id==='R2.4:forward'?0:1]);
      console.log('PASS',row.id,ambiguous.length);
    } catch(e) {console.error('FAIL',row.id,e.message);process.exitCode=1;}
  }
} finally {await Promise.all([base.close(),current.close()]);}

