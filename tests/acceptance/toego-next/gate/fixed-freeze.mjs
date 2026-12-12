import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { freezeInputs } from './fixed-sources.mjs';
import { initGenerated, makeProjector } from './generated-judge.mjs';
import { expectedFixed, checkFixed } from './fixed.mjs';

const root = resolve(process.argv[2] || '.');
const sha = '1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e';
assert.equal(execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),sha);
assert.equal(execFileSync('git',['--no-optional-locks','-C',root,'status','--porcelain','--','tools/k-labor/lib/prose'],{encoding:'utf8'}).trim(),'');
registerHooks({load(url,ctx,next) {
  return next(url,url.endsWith('.json') ? {...ctx,importAttributes:{...ctx.importAttributes,type:'json'}} : ctx);
},resolve(spec,ctx,next){
  return next(spec,spec.endsWith('.json')?{...ctx,importAttributes:{...ctx.importAttributes,type:'json'}}:ctx);
}});
await initGenerated(root);
const engine = name => import(pathToFileURL(resolve(root,'tools/k-labor/lib/prose/'+name+'.mjs')));
const { checkRewrite } = await engine('preserve');
const { checkNorms } = await engine('norms');
const fixtures = new URL('../fixtures/',import.meta.url);
const manual = JSON.parse(readFileSync(new URL('oracle/fixed-ledger.json',fixtures),'utf8'));
const rows=[], contracts={};
function slotDescriptors(expression) { return expression==='∅'?[]:expression.split(','); }
function unpack(part) {
  const [pair, choices] = part.split('?');
  if (pair==='R') return {kind:'reordered'};
  if (pair.includes(':')) {
    const [b,a]=pair.split(':').map(Number);
    return {kind:'changed',b,a};
  }
  assert.match(pair,/^[+-]\d+$/);
  const removed = pair.startsWith('-');
  return {kind:removed?'removed':'added', [removed?'b':'a']:Number(pair.slice(1)), choices};
}
function derive(row, B) {
  const projector = makeProjector(row.args.before,row.args.after);
  const before=projector.occurrences('before'), after=projector.occurrences('after');
  const occurrence=(side,index) => {
    const range=(side==='before'?before:after)[index-1];
    assert.ok(range,row.id+' invalid '+side+' ordinal '+index);
    return projector.occurrence(side,range.start,range.end);
  };
  const build = (part, index, base) => {
    const {kind,b,a,choices} = unpack(part);
    if(kind==='reordered') { assert.equal(B.items.numbers.changes[index]?.kind,kind); return B.items.numbers.changes[index]; }
    const slot = projector.slot(kind,b?before[b-1]:null,a?after[a-1]:null);
    if(!choices) return slot;
    const side=kind==='removed'?'before':'after';
    const candidates = [...choices].map(n => occurrence(side,Number(n)));
    // Actual independent value changes are determined by surviving label/key pairs.
    if (/^(R2\.4|S\.8|R1\.2):/.test(row.id)) {
      const endpoints = row.id.startsWith('R2.4') ? [3,1] : row.id.startsWith('S.8') ? [3,2] : [2,1];
      const [bi,ai] = row.direction==='forward'?endpoints:[endpoints[1],endpoints[0]];
      for(const c of candidates) c.companionChanges=[{before:occurrence('before',bi),after:occurrence('after',ai)}];
    }
    assert.equal(base,false);
    return {...slot,ambiguous:true,candidates};
  };
  const baselineChanges=slotDescriptors(row.base).map((part,i)=>build(part,i,true));
  assert.deepEqual(baselineChanges,B.items.numbers.changes,row.id+' baseline targets');
  const expectedChanges=slotDescriptors(row.expected).map((part,i)=>build(part,i,false));
  if (row.mark==='knownLimit') assert.deepEqual(expectedChanges,baselineChanges,row.id);
  return {
    baselineChanges,
    ...(row.base!==row.expected?{expectedChanges}:{}),
    ordinals:{baseline:row.base,expected:row.expected},
    occurrences:{before:before.map(({start,end})=>[start,end]),after:after.map(({start,end})=>[start,end])},
  };
}
function freezeRow(row) {
  const {id,tool,direction,args,origin,mark,witness,recordedHistory}=row;
  const input = {id,tool,direction,args,origin};
  const base = {ok:true,...(tool==='check_rewrite'?checkRewrite(args.before,args.after):checkNorms(args.text,args))};
  const contract={mark,...(witness?{witness}:{}),...(recordedHistory?{recordedHistory}:{}),
    ...(tool==='check_rewrite'?derive(row,base):{baselinePositions:row.baselinePositions,keptPositions:row.keptPositions})};
  const active={...input,...contract};
  const expected=expectedFixed(active,base);
  assert.equal(checkFixed(active,base,base),null);
  assert.equal(checkFixed(active,base,expected),null);
  if(id==='R2.4:forward'||id==='S.8:forward') assert.deepEqual(expected,manual.companionExamples[id.startsWith('R2')?0:1],id);
  rows.push(input);
  assert.ok(!contracts[id],id);
  contracts[id]=contract;
}
const failures=[];
for(const row of freezeInputs()) {
  try { freezeRow(row); }
  catch(error) { failures.push(row.id+' '+error.message); }
}
if(failures.length) throw new Error(failures.join('\n'));
mkdirSync(new URL('fixed/',fixtures),{recursive:true});
writeFileSync(new URL('fixed/cases.json',fixtures),JSON.stringify(rows,null,2)+'\n');
writeFileSync(new URL('oracle/fixed-cases.json',fixtures),JSON.stringify(contracts,null,2)+'\n');
console.log(JSON.stringify({fixed:rows.length,rewrite:rows.filter(r=>r.tool==='check_rewrite').length,norms:rows.filter(r=>r.tool==='check_norms').length}));

