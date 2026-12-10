import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const folder = fileURLToPath(new URL('../fixtures/', import.meta.url))
const manifest = join(folder, 'manifest.json')
const session = 'C:/Users/iceam/AppData/Local/Temp/claude/12076c8e1ed6099f/40ad53ce-c43e-49b8-bc0f-f1c4f3559048/scratchpad'
const spec = 'D:/Users/iceam/dev/_goals/toego_next_spec'
const sources = ['revA2','revB2','revB_toego','critA','critA2','critB2','critB3','critA3','rev_astra','rev2_astra']
const commit = '1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e'
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
function inspect(bytes) {
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  return {sha256:sha(bytes), bytes:bytes.length, lines:text ? text.split(/\r\n|\r|\n/u).length - Number(/[\r\n]$/u.test(text)) : 0}
}
function protect(bytes, name) {
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  const sensitive = [/(?<!\d)\d{6}[- ]?[1-8]\d{6}(?!\d)/u, /(?<!\d)01[016789][- ]\d{3,4}[- ]\d{4}(?!\d)/u,
    /(?:성명|이름)\s*[:：]\s*[가-힣]{2,4}(?=[\s,."'|]|$)/u]
  if (sensitive.some(re=>re.test(text))) throw new Error('Review identifiers before copying '+name)
}
export function verifyFixtures() {
  const inventory=JSON.parse(readFileSync(manifest,'utf8'))
  if (inventory.baselineCommit!==commit || inventory.schemaVersion!==1 ||
      sources.some(source=>!inventory.files.some(f=>f.path.startsWith(source+'/')))) throw new Error('Incomplete source inventory')
  for (const entry of inventory.files) {
    const actual=inspect(readFileSync(join(folder,entry.path)))
    if (JSON.stringify(actual)!==JSON.stringify(entry.copy) || JSON.stringify(entry.source)!==JSON.stringify(entry.copy)) throw new Error('Fixture mismatch '+entry.path)
  }
  if(inventory.contracts) for(const file of inventory.contracts) {
    if(sha(readFileSync(join(folder,file.path)))!==file.sha256) throw new Error('Pinned contract mismatch '+file.path)
  }
  return {files:inventory.files.length, manifestSha256:sha(readFileSync(manifest))}
}
function copy() {
  const files=[]
  for (const source of sources) {
    const astra=source.endsWith('astra')
    const origin=join(astra ? spec : session,source)
    const entries=readdirSync(origin,{withFileTypes:true}).filter(f=>f.isFile() && (astra ? f.name==='result.md' : /\.(json|mjs|out|txt)$/u.test(f.name)))
    if (!entries.length) throw new Error('Missing corpus '+source)
    for (const {name} of entries.sort((a,b)=>a.name.localeCompare(b.name,'en'))) {
      const bytes=readFileSync(join(origin,name))
      protect(bytes,source+'/'+name)
      const path=join(folder,source,name)
      mkdirSync(join(folder,source),{recursive:true})
      if (existsSync(path) && !readFileSync(path).equals(bytes)) throw new Error('Existing fixture differs '+path)
      if (!existsSync(path)) writeFileSync(path,bytes,{flag:'wx'})
      files.push({path:source+'/'+name,source:inspect(bytes),copy:inspect(readFileSync(path))})
    }
  }
  const prior=existsSync(manifest) ? JSON.parse(readFileSync(manifest,'utf8')) : {}
  writeFileSync(manifest,JSON.stringify({...prior,schemaVersion:1,baselineCommit:commit,roots:{scratchpad:session,goals:spec},files},null,2)+'\n')
  console.log(verifyFixtures())
}
export function sealContracts() {
  const inventory=JSON.parse(readFileSync(manifest,'utf8'))
  const planned={}
  for (const [mode, name] of [['quick','shards-quick.json'],['full','shards.json']]) {
    const path=join(folder,'generated',name)
    if (!existsSync(path)) continue
    const shards=Object.values(JSON.parse(readFileSync(path,'utf8')))
    planned[mode]={shards:shards.length, rows:shards.reduce((sum,s)=>sum+s.count,0)}
  }
  if (!Object.keys(planned).length) throw new Error('No verified shard inventory to seal')
  const recipes=inventory.files.filter(file=>/(?:^|\/)(?:fz2?|fuzz|rw_fuzz[234]?)\.mjs$/u.test(file.path))
    .map(({path,source})=>({path,sha256:source.sha256}))
  const adapters=readdirSync(join(folder,'../gate')).filter(name=>/^(?:generated|history).*\.mjs$/u.test(name))
    .sort().map(name=>({path:'../gate/'+name,sha256:sha(readFileSync(join(folder,'../gate',name)))}))
  mkdirSync(join(folder,'generators'),{recursive:true})
  writeFileSync(join(folder,'generators/index.json'),JSON.stringify({recipes,adapters},null,2)+'\n')
  const files=[]
  for(const dir of ['fixed','generators','generated','oracle']) {
    const location=join(folder,dir)
    if(existsSync(location)) for(const name of readdirSync(location,{recursive:true})){
      const path=join(dir,name).replaceAll('\\','/')
      if(statSync(join(folder,path)).isFile()) files.push({path,...inspect(readFileSync(join(folder,path)))})
    }
  }
  inventory.contracts=files.sort((a,b)=>a.path.localeCompare(b.path,'en'))
  inventory.contracts.push(...adapters)
  inventory.planned=planned
  writeFileSync(manifest,JSON.stringify(inventory,null,2)+'\n')
  return verifyFixtures()
}
if (process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  if(process.argv[2]==='--copy') copy()
  else console.log(verifyFixtures())
}
