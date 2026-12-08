import { makeProjector } from './generated-judge.mjs'
import { checkRound, digest } from './evidence.mjs'
import { expectedFixed, checkFixed } from './fixed.mjs'
import { checkGenerated } from './generated.mjs'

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
  const expected=[...definitions.map(d=>d[0]),'ambiguous-single','known-limit-correction','missing-round']
  return expected.map(name=>map.get(name) ?? {name,detected:false,reason:'Mutation row was never executed'})
}
