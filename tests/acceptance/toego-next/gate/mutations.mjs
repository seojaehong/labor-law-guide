import { makeProjector } from './generated-judge.mjs'
import { checkRound, digest } from './evidence.mjs'
import { expectedFixed, checkFixed } from './fixed.mjs'
import { checkGenerated, generatedShards } from './generated.mjs'

const changes = body => body.items.numbers.changes
function retarget(body,row,side,index,kind) {
  const slot=changes(body).find(c=>c.kind===kind)
  if (!slot) throw new Error('Mutation source slot is missing: '+kind)
  const target=makeProjector(row.args.before,row.args.after).occurrences(side)[index]
  if(!target) throw new Error('Mutation source occurrence is missing')
  slot.line[side]=target.line
  slot.value[side]=target.value
  slot[side]=target.excerpt
}

const definitions=[
  ['changed-pair','R1.3:forward','B',(v,row)=>retarget(v,row,'after',0,'changed')],
  ['erase-protected-33','N1.65','E',v=>{
    if(!v.comma.hits.some(h=>h.col===33)) throw new Error('Missing protected col 33')
    v.comma.hits=[]; v.comma.counts={A:0,B:0}; delete v.comma.truncated
  }],
  ['wrong-line','QA.G1f:forward','B',v=>{
    const slot=changes(v).find(c=>c.line.after===2)
    if(!slot) throw new Error('No line 2 slot')
    slot.line.after=1
  }],
  ['missing-candidate','QA.R4:forward','E',v=>{
    const slot=changes(v).find(c=>c.candidates?.length===2)
    slot.candidates.pop()
  }],
  ['extended-excerpt','QA.R4:forward','E',(v,row)=>{
    const slot=changes(v).find(c=>c.ambiguous)
    slot.before=row.args.before===slot.before ? slot.before+' ' : row.args.before
  }],
  ['wrong-companion','R2.4:forward','E',(v,row)=>{
    const slot=changes(v).find(c=>c.candidates)
    const dst=slot.candidates[0].companionChanges[0].after
    const target=makeProjector(row.args.before,row.args.after).occurrences('after')[1]
    Object.assign(dst,target)
  }],
  ['crossing-correction','NEW.cross1:forward','B',(v,row)=>retarget(v,row,'before',1,'removed')],
]
function record(map,name,row,B,good,edit,check) {
  if(map.has(name)) throw new Error('Duplicate mutation target '+name)
  const accepted=check(row,B,good)
  if(accepted) throw new Error('Valid control rejected: '+row.id+' '+accepted)
  const replaced=structuredClone(good)
  edit(replaced,row)
  if(JSON.stringify(replaced)===JSON.stringify(good)) throw new Error('No change for '+name)
  const reason=check(row,B,replaced)
  map.set(name,{name,row:row.id,detected:Boolean(reason),reason,
    controlHash:digest(JSON.stringify(good)),replacementHash:digest(JSON.stringify(replaced)),candidateReplacement:replaced})
}
export function inspectMutations(map,row,B,C,isFixed,shard) {
  if(isFixed) {
    for(const [name,id,start,edit] of definitions) if(row.id===id) {
      record(map,name,row,B,start==='E'?expectedFixed(row,B):B,edit,checkFixed)
    }
  } else if(shard.id==='extension:lines:mixed:7' && row.id===shard.idAt(4)) {
    if(row.history?.tag!=='knownLimit') throw new Error('Missing hidden rename witness')
    record(map,'known-limit-correction',row,B,B,(v,r)=>retarget(v,r,'before',1,'removed'),checkGenerated)
  } else if(shard.id==='extension:comma:mixed:7' && row.id===shard.idAt(0)) {
    if(row.history?.tag!=='ambiguous') throw new Error('Missing ambiguous generation witness')
    record(map,'ambiguous-single',row,B,B,(v,r)=>retarget(v,r,'before',0,'removed'),checkGenerated)
  }
}
// Use archived full-mode draws which are beyond the quick prefixes, including in self-comparison.
export async function inspectDecisionMutations(map,baseline) {
  const targets=new Map([
    ['extension:comma:mixed:7',[50,'forward']],
    ['extension:colon:mixed:7',[2,'forward']],
    ['extension:numbered:mixed:7',[2,'forward']],
    ['fuzz:amount:mixed:11',[1005,'forward']],
    ['fuzz:norms:23',[63615,'text']],
  ]);
  for(const shard of generatedShards(false)) {
    const target=targets.get(shard.id);
    if(!target) continue;
    for(const row of shard.rows()) {
      const amountShard=shard.id==='fuzz:amount:mixed:11';
      const uniqueRemoval=amountShard && row.round===5596 && row.direction==='forward';
      if (!uniqueRemoval && (row.round!==target[0] || row.direction!==target[1])) continue;
      const B=await baseline.invoke(row.tool,row.args);
      const good=structuredClone(B);
      if (uniqueRemoval) {
        const h=row.history;
        const [option]=h.alternatives;
        if (h.tag!=='history' || h.cost!==1 || h.alternatives.length!==1 ||
            option.side!=='before' || option.index!==0) throw Error('Missing unique first removal witness');
        const project=makeProjector(row.args.before,row.args.after);
        changes(good)[0]=project.slot('removed',h.before[0],null);
        record(map,'unique-amount-two-candidates',row,B,good,v=>{
          const slot=structuredClone(changes(B)[0]);
          slot.ambiguous=true;
          slot.candidates=project.occurrences('before');
          if (slot.candidates.length!==2) throw Error('Expected two source amounts');
          changes(v)[0]=slot;
        },checkGenerated);
      } else if(row.tool==='check_norms') {
        const hits=B.comma.hits;
        if(hits.length!==1 || hits[0].word!=='|5인이상,' || hits[0].col!==9) throw Error('Missing attached comma witness');
        good.comma.hits=[];
        good.comma.counts[hits[0].grade]--;
        record(map,'attached-unrelated-warning',row,B,good,v=>{
          v.comma.hits=[{...hits[0],col:3,word:'상시이하,',len:5}];
          v.comma.counts[hits[0].grade]++;
        },checkGenerated);
      } else if(shard.id.startsWith('fuzz:amount')) {
        const slots=changes(good);
        if(slots.length!==1 || slots[0].kind!=='removed') throw Error('Missing amount tie witness');
        const project=makeProjector(row.args.before,row.args.after);
        slots[0].ambiguous=true;
        slots[0].candidates=project.occurrences('before');
        if(slots[0].candidates.length!==2) throw Error('Expected two amount occurrences');
        record(map,'amount-tie-one-candidate',row,B,good,v=>changes(v)[0].candidates.pop(),checkGenerated);
      } else {
        if(row.history.mode!=='hidden-rename' || row.history.tag!=='history') throw Error('Missing minimum deletion witness');
        const first=row.history.before[0];
        const slots=changes(good);
        if(slots.length!==1 || slots[0].kind!=='removed') throw Error('Expected one removal slot');
        slots[0]=makeProjector(row.args.before,row.args.after).slot('removed',first,null);
        if(JSON.stringify(good)===JSON.stringify(B)) throw Error('First target must differ from baseline');
        const name=shard.format==='comma' ? 'uniform-third-target' : shard.format+'-uniform-third-target';
        record(map,name,row,B,good,v=>{ changes(v)[0].line.before=3; },checkGenerated);
      }
      if (!amountShard || uniqueRemoval) break;
    }
  }
}

export function finishMutations(map,shards) {
  const shard=shards.find(s=>s.id==='extension:comma:mixed:7')
  if(!shard || shard.count<5) throw new Error('Missing omission control')
  const first=[...shard.rows()].slice(0,5)
  first.forEach((row,i)=>checkRound(shard,i,row.id))
  const omitted=first[2]
  const incomplete=first.filter(row=>row.round!==omitted.round)
  let reason=null
  try{incomplete.forEach((row,i)=>checkRound(shard,i,row.id))}catch(err){reason=err.message}
  map.set('missing-round',{name:'missing-round',row:omitted.id,actual:incomplete[2]?.id,detected:Boolean(reason?.includes(omitted.id)),reason})
  const expected=[...definitions.map(d=>d[0]),'ambiguous-single','known-limit-correction','missing-round','amount-tie-one-candidate','unique-amount-two-candidates','uniform-third-target','colon-uniform-third-target','numbered-uniform-third-target','attached-unrelated-warning']
  return expected.map(name=>map.get(name) ?? {name,detected:false,reason:'Mutation row was never executed'})
}
