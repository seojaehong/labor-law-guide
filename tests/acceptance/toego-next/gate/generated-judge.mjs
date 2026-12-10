import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const bytes = x => JSON.stringify(x);
let renderer;
export async function initGenerated(root) {
  const target=pathToFileURL(resolve(root,'tools/k-labor/lib/prose/preserve.mjs')).href;
  const oracleURL=target+'?gate0-history-projector';
  const hook=registerHooks({load(url,context,next) {
    if (url.startsWith(pathToFileURL(resolve(root,'tools/k-labor')).href + '/') && new URL(url).pathname.endsWith('.json')) {
      return {format:'module',shortCircuit:true,source:'export default '+readFileSync(new URL(url),'utf8')+';'};
    }
    if (url!==oracleURL) return next(url,context);
    return {format:'module',shortCircuit:true,source:readFileSync(new URL(target),'utf8')+
      '\nexport {parse,numbersOf,place,tokenShow,norm,safeOf};'};
  }});
  try { renderer=await import(oracleURL); }
  finally { hook.deregister(); }
}
export function makeProjector(before,after) {
  if (!renderer) throw Error('initGenerated requires the pinned baseline root');
  const docs={before:renderer.parse(before),after:renderer.parse(after)};
  const indexed={};
  for (const [side,text] of Object.entries({before,after})) {
    const doc=docs[side];
    const byRange=new Map();
    let offset=0;
    const tokens=renderer.place(renderer.numbersOf(doc.units));
    doc.units.forEach((u,i)=>{
      if (!tokens[i]?.length) return;
      const at=text.indexOf(u.raw,offset);
      if (at<0) throw Error('unit cannot be located in input');
      offset=at+u.raw.length;
      for (const tok of tokens[i]) byRange.set((at+tok.start)+':'+(at+tok.start+tok.len),tok);
    });
    indexed[side]=byRange;
  }
  const show=renderer.tokenShow(docs.before,docs.after,c=>{
    const value={};
    for (const [side,t] of [['before',c.b],['after',c.a]]) {
      if (t) value[side]=renderer.norm(renderer.safeOf(docs[side].units[t.u]).slice(t.start,t.start+t.len));
    }
    return {value};
  });
  function lookup(side,r) {
    if (!r) return undefined;
    const t=indexed[side].get(r.start+':'+r.end);
    if (!t) throw Error('occurrence is not a baseline token on '+side+' '+r.start+'..'+r.end);
    return t;
  }
  function slot(kind,b,a) { return show({kind,b:lookup('before',b),a:lookup('after',a)}); }
  function occurrence(side,start,end) {
    const r={start,end};
    const item=side==='before'?slot('removed',r,null):slot('added',null,r);
    return {side,line:item.line[side],start,end,value:item.value[side],excerpt:item[side]};
  }
  function occurrences(side) {
    return Array.from(indexed[side].keys(),k=>occurrence(side,...k.split(':').map(Number)));
  }
  return {slot,occurrence,occurrences};
}

function canRemove(hit, annotations) {
  const commaCol=hit.col+[...hit.word].length-1;
  return hit.word.endsWith('이상,') && annotations.some(p=>p.line===hit.line && p.col+2===commaCol);
}

function judgeComma(row,B,C) {
  const group=B.comma;
  if (!group || !C.comma || !Array.isArray(C.comma.hits)) return 'comma output missing';
  // At most sixteen drawn vocabulary tokens per line: public hits cover the entire pre-cap population.
  if (group.truncated || group.hits.length!==group.counts.A+group.counts.B) return 'incomplete pre-cap baseline';

  const expected=structuredClone(B);
  const retained=[];
  let j=0;
  for (const h of group.hits) {
    if (j<C.comma.hits.length && bytes(C.comma.hits[j])===bytes(h)) { retained.push(h); j++; }
    else {
      if (!canRemove(h,row.history.removable)) return 'removed protected comma';
      if (!(h.grade in expected.comma.counts)) return 'unknown comma grade';
      expected.comma.counts[h.grade]--;
    }
  }
  expected.comma.hits=retained;
  return j===C.comma.hits.length && bytes(C)===bytes(expected) ? null : 'comma order, multiplicity, counts or other public bytes differ';
}

function decisionTwo(h,project,B) {
  const option=h.alternatives[0];
  if (option.index<0 || h.alternatives.length!==1) return null;
  const side=option.side, other=side==='before'?'after':'before';
  const x=h[side][option.index];
  const same=t=>t.label===x.label && t.key===x.key;
  const group=h[side].map((t,i)=>({t,i})).filter(({t})=>same(t));
  const smaller=h[other].filter(same);
  if (group.length<2 || smaller.length!==group.length-1) return null;
  const kind=side==='before'?'removed':'added';
  const slots=B.items.numbers.changes.filter(c=>c.kind===kind);
  if (slots.length!==1) return null;
  const matches=group.filter(({t})=>bytes(project.slot(kind,side==='before'?t:null,side==='after'?t:null))===bytes(slots[0]));
  if (matches.length!==1) return null;
  const maximum=(keep)=> {
    const available=keep.map(({t})=>t.value);
    let n=0;
    for (const t of smaller) {
      const i=available.indexOf(t.value);
      if(i>=0){available.splice(i,1);n++;}
    }
    return n;
  };
  if (maximum(group.filter(e=>e.i!==matches[0].i))===maximum(group)) return null;
  return group.map(({i})=>({...option,index:i}));
}

export function checkGenerated(row,B,C) {
  const h=row.history;
  if (!h || !['history','ambiguous','knownLimit'].includes(h.tag)) return 'missing history';
  if (row.tool==='check_norms') {
    if (!Array.isArray(h.removable) || !Array.isArray(h.pipe)) return 'missing comma annotations';
    if (bytes(B)===bytes(C)) return null;
    return judgeComma(row,B,C);
  }
  if (!h.alternatives?.length || !Number.isInteger(h.cost)) return 'missing minimum history';
  if (bytes(B)===bytes(C)) return null;
  if (h.tag==='knownLimit') return 'knownLimit requires exact baseline';
  const expected=projectAmount(row,B);
  if (typeof expected==='string') return expected;
  return bytes(expected)===bytes(C)?null:'public response does not describe the complete minimum history';
}

function projectAmount(row,B) {
  const h=row.history;
  try {
    const project=makeProjector(row.args.before,row.args.after);
    const options=decisionTwo(h,project,B) ?? h.alternatives;
    const expected=structuredClone(B);
    const slots=expected.items.numbers.changes;
    const first=options[0];
    const side=first.side;
    const kind=side==='before'?'removed':'added';
    const indices=slots.flatMap((c,i)=>c.kind===kind?[i]:[]);
    if (first.index>=0 && indices.length!==1) return 'no unique baseline addition/removal slot';
    if (options.length>1) {
      if (first.index<0) return 'ambiguous change without an addition/removal slot';
      const at=indices[0];
      const candidates=new Map();
      for (const opt of options) {
        const r=h[side][opt.index];
        const candidate=project.occurrence(side,r.start,r.end);
        if (opt.changed.length) candidate.companionChanges=opt.changed.map(([i,j])=>({
          before:project.occurrence('before',h.before[i].start,h.before[i].end),
          after:project.occurrence('after',h.after[j].start,h.after[j].end)
        }));
        const key=r.start+':'+r.end;
        if (candidates.has(key) && bytes(candidates.get(key))!==bytes(candidate)) return 'incompatible companions for one occurrence';
        candidates.set(key,candidate);
      }
      slots[at].ambiguous=true;
      slots[at].candidates=[...candidates.values()].sort((a,b)=>a.start-b.start);
    } else {
      if (first.index>=0) {
        const r=h[side][first.index];
        slots[indices[0]]=project.slot(kind,side==='before'?r:null,side==='after'?r:null);
      }
      if (first.changed.length) {
        const changes=slots.flatMap((c,i)=>c.kind==='changed'?[i]:[]);
        if (changes.length!==first.changed.length) return 'change pairing incompatible with baseline slots';
        first.changed.forEach(([i,j],k)=>{slots[changes[k]]=project.slot('changed',h.before[i],h.after[j]);});
      }
    }
    return expected;
  } catch (err) {
    return 'could not project generator occurrence: '+err.message;
  }
}

export function generatedContract(row,B) {
  if (row.tool==='check_norms') {
    const group=B.comma;
    if (group.truncated || group.hits.length!==group.counts.A+group.counts.B) return '';
    const indices=group.hits.flatMap((hit,i)=>canRemove(hit,row.history.removable)?[i]:[]);
    return commaContract(indices,true);
  }
  if (row.history.tag==='knownLimit') return '';
  const E=projectAmount(row,B);
  // With no representable correction, only the baseline can pass checkGenerated.
  if (typeof E==='string') return '';
  return amountContract(B,E);
}

function amountContract(B,E) {
  const answer=bytes(E.items.numbers.changes);
  return answer===bytes(B.items.numbers.changes)?'':answer;
}

function commaContract(indices,subsets) {
  if (!indices.length) return '';
  return bytes([subsets && indices.length>1?'subsets':'exact',indices]);
}

export function fixedContract(row,B,E) {
  if (row.mark==='knownLimit') return '';
  if (row.tool==='check_rewrite') return amountContract(B,E);
  if (B===E) return '';
  const kept=new Set(row.keptPositions);
  return commaContract(B.comma.hits.flatMap((hit,i)=>kept.has(hit.line+'/'+hit.col)?[]:[i]),false);
}
