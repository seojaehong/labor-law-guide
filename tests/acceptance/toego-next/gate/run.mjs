import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, closeSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { performance } from 'node:perf_hooks'
import { verifyFixtures, sealContracts } from './fixtures.mjs'
import { frame, digest, checkRound, PairCount } from './evidence.mjs'
import { openRuntime } from './runtime.mjs'
import { fixedRows, checkFixed, expectedFixed } from './fixed.mjs'
import * as generated from './generated.mjs'
import { inspectMutations, finishMutations } from './mutations.mjs'

const {values} = parseArgs({options:{
  baseline:{type:'string',default:process.env.QA_BASELINE_ROOT || 'D:/Users/iceam/dev/_wt/toego-baseline-1bcb6f0f'},
  candidate:{type:'string',default:process.cwd()},
  quick:{type:'boolean'},
  'self-comparison':{type:'boolean'}, 'record-shards':{type:'boolean'},
  output:{type:'string'},
}})
const root=fileURLToPath(new URL('../fixtures/',import.meta.url))
const quick=Boolean(values.quick)
const lockPath=join(root,'generated',quick ? 'shards-quick.json' : 'shards.json')
const record=Boolean(values['record-shards']) || (!quick && !existsSync(lockPath))
const baseline=resolve(values.baseline), candidate=resolve(values.candidate)
const self=Boolean(values['self-comparison']) || baseline===candidate
if (self && baseline!==candidate) throw new Error('Self-comparison requires the same checkout on both sides')
if (record && existsSync(lockPath)) throw new Error('An existing shard inventory cannot be overwritten')
const locks=record ? {} : JSON.parse(readFileSync(lockPath,'utf8'))
const inventory=verifyFixtures()
const out=resolve(values.output ?? ('evaluation/toego-t1-t2/gate-0'+(quick ? '-quick' : '')))
mkdirSync(out,{recursive:true})
const rows= openSync(join(out,'rows.jsonl'),'w')
const elapsed=performance.now()
const report={schema:1, mode:quick?'quick':'full', shardAction:record?'record':'verify', inventory, selfComparison:self,baseline,candidate, shards:{}, planned:0,executed:0,
  missing:0,extra:0, directions:{}, distinctPairs:0, unreadable:0,conflicts:0,regressions:0,
  byteDifferences:0, improvements:0, ambiguous:0,knownLimits:0, mutations:[], errors:[]}
const pairs=new PairCount()
const fixedContracts=new Map()
const mutations=new Map()
const fileHash=createHash('sha256')
const note = message => { if(report.errors.length<100) report.errors.push(message) }
let base, cand
function ledgerKey(row) {
  return frame(row.tool, row.tool === 'check_norms' ? 'text' : row.direction, row.args).toString('base64')
}
function identifyContract(row,B,E) {
  const key=ledgerKey(row)
  const contract=JSON.stringify(E), prior=fixedContracts.get(key)
  // This gate accepts B on all rows. At activation an identical input must have one E.
  if(prior && prior.contract!==contract) {
    report.conflicts++
    return 'Incompatible fixed expectations with '+prior.id
  }
  fixedContracts.set(key,{id:row.id,contract})
  return null
}
function writeRecords(records) {
  const bytes=Buffer.from(records.join(''))
  writeSync(rows,bytes)
  fileHash.update(bytes)
}
async function replay(shard,isFixed) {
  const result={planned:shard.count,executed:0,failed:0}
  report.shards[shard.id]=result
const inputs=createHash('sha256'), outputs=createHash('sha256'), baselineBytes=createHash('sha256')
  result.directions={}
  let batch=[]
  async function flush(){
    if(!batch.length) return
    const requests=batch.map(({tool,args})=>({tool,args}))
    const [bs,cs]=await Promise.all([base.invokeBatch(requests),cand.invokeBatch(requests)])
    if(bs.length!==batch.length || cs.length!==batch.length) throw new Error('Runtime response count '+shard.id)
    const lines=[]
    for(const [i,row] of batch.entries()){
      const B=bs[i], C=cs[i]
      const b=JSON.stringify(B), c=JSON.stringify(C)
      const tag=row.history?.tag ?? row.mark
      const isLimit=tag==='knownLimit'
      let reason
      try {
        if(isFixed) {
          const E=expectedFixed(row,B)
          reason=identifyContract(row,B,E) || checkFixed(row,B,C)
        } else {
          reason=generated.checkGenerated(row,B,C)
          if(isLimit && fixedContracts.size && b!==fixedContracts.get(ledgerKey(row))?.contract && fixedContracts.has(ledgerKey(row))) {
            report.conflicts++; reason='Known-limit and fixed E conflict'
          }
        }
        inspectMutations(mutations,row,B,C,isFixed,shard)
      } catch(err) { report.unreadable++; reason=String(err.stack ?? err) }
      if(b!==c){report.byteDifferences++; if(self && !reason) reason='Baseline self-comparison bytes differ'}
      if(!reason && b!==c) report.improvements++
      if(tag==='ambiguous') report.ambiguous++
      if(isLimit) report.knownLimits++
      const direction=row.tool==='check_norms' ? 'text' : row.direction ?? 'forward'
      result.directions[direction]=(result.directions[direction] ?? 0)+1
      report.directions[direction]=(report.directions[direction] ?? 0)+1
      if(row.tool==='check_rewrite') pairs.add(row.args.before,row.args.after)
      // Preserve all source IDs, history, render mode, argument bytes and direction in the shard commitment.
      const payload=frame(row.id,row.tool,direction,row.args,row.history ?? row.oracle ?? {},row.b ?? '',row.e ?? '')
      inputs.update(payload)
      baselineBytes.update(frame(row.id,b))
      const rowHash=digest(frame(digest(payload),b,c))
      outputs.update(frame(row.id,rowHash))
      if(reason){
        report.regressions++; result.failed++; note(row.id+' '+reason)
        lines.push(JSON.stringify({id:row.id,hash:rowHash,reason,row,B,C})+'\n')
      }else lines.push(JSON.stringify({id:row.id,hash:rowHash})+'\n')
      result.executed++; report.executed++
    }
    writeRecords(lines); batch=[]
  }
  const started=performance.now()
  let index=0
  for(const row of shard.rows()) {
    if(index>=shard.count){report.extra++; throw new Error('Unexpected extra row '+row.id)}
    checkRound(shard,index,row.id)
    index++; batch.push(row)
    if(batch.length===192) await flush()
  }
  await flush()
  if(index<shard.count) checkRound(shard,index,undefined)
  result.elapsedSeconds=(performance.now()-started)/1000
  result.inputHash=inputs.digest('hex')
  result.resultHash=outputs.digest('hex')
  result.baselineHash=baselineBytes.digest('hex')
  const entry={count:index,directions:result.directions,first:shard.idAt(0),last:shard.idAt(index-1),inputHash:result.inputHash,baselineHash:result.baselineHash}
  if(record) locks[shard.id]=entry
  else if(JSON.stringify(locks[shard.id])!==JSON.stringify(entry)) throw new Error('Pinned shard mismatch '+shard.id)
}
try{
  const fixed=[...fixedRows()]
  const fixedIds=fixed.map(row=>row.id)
  if(!fixed.length || new Set(fixedIds).size!==fixed.length) throw new Error('Missing or duplicate fixed row IDs')
  const specs=[{id:'fixed',count:fixed.length,rows:()=>fixed,idAt:i=>fixedIds[i]},...generated.generatedShards(quick)]
  if(new Set(specs.map(s=>s.id)).size!==specs.length) throw new Error('Duplicate shard IDs')
  report.planned=specs.reduce((n,s)=>n+s.count,0)
  if(!record && Object.keys(locks).length!==specs.length) throw new Error('Shard manifest count mismatch')
  base=await openRuntime(baseline,{baseline:true})
  cand=await openRuntime(candidate,{baseline:false})
  report.baselineProvenance=base.provenance
  report.candidateProvenance=cand.provenance
  if(generated.initGenerated) await generated.initGenerated(baseline)
  for(const shard of specs) await replay(shard,shard.id==='fixed')
  report.mutations=finishMutations(mutations,specs)
  if(report.mutations.some(m=>!m.detected)) throw new Error('Mutation escaped')
  if(record && !report.regressions && !report.conflicts){
    mkdirSync(join(root,'generated'),{recursive:true})
    writeFileSync(lockPath,JSON.stringify(locks,null,2)+'\n',{flag:'wx'})
    report.inventory=sealContracts()
  }
} catch(err) {
  note(err.stack ?? String(err)); process.exitCode=1
} finally {
  closeSync(rows)
  for(const runtime of [cand,base]) if(runtime) try{await runtime.close()}catch(err){note(String(err));process.exitCode=1}
  report.distinctPairs=pairs.size
  report.missing=Math.max(0,report.planned-report.executed)
  report.rowsSha256=fileHash.digest('hex')
  report.elapsedSeconds=Number(((performance.now()-elapsed)/1000).toFixed(3))
  if(report.regressions || report.conflicts || report.unreadable || report.missing || report.extra) process.exitCode=1
  report.passed=!process.exitCode
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify({report:join(out,'report.json'),passed:report.passed,executed:report.executed,
    planned:report.planned,byteDifferences:report.byteDifferences,seconds:report.elapsedSeconds,errors:report.errors.slice(0,3)}))
}

