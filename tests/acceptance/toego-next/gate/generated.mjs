import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {rwReplay, fzReplay, amountReplay, commaReplay} from './generated-replay.mjs';
import {amountHistory, commaHistory} from './history.mjs';
export {initGenerated,checkGenerated} from './generated-judge.mjs';

const forms = ['comma','and','lines','bullets','sentences','table'];
const extensionForms = ['comma','colon','lines','numbered','sentences','table'];
const digests = new Map();
function sourceDigest(path) {
  if (!digests.has(path)) digests.set(path, createHash('sha256').update(readFileSync(new URL(path,import.meta.url))).digest('hex'));
  return digests.get(path);
}
function renderExtension(items,format) {
  const parts=items.map(({label,lit},i) => {
    if (format === 'numbered') return (i+1) + '. ' + label + ' ' + lit;
    if (format === 'colon') return label + ': ' + lit;
    if (format === 'table') return '| ' + label + ' | ' + lit + ' |';
    return label + ' ' + lit + (format === 'sentences' ? '.' : '');
  });
  if (format === 'comma' || format === 'colon') return parts.join(', ');
  return parts.join(format === 'sentences' ? ' ' : '\n');
}

// Each block consumes a complete round of rw_fuzz4. Paired histories share input bytes.
function* extension(seed,format,N) {
  let round=0;
  const item=(id,label,v,lit) => ({id,label,v,lit});
  for (const draw of rwReplay(seed,'comma',N,4)) {
    const [x,y,z]=[...new Set([...draw.bItems.map(x=>x.label),'교육비','교재비','식대'])];
    const A=item(0,x,1000,'1,000원'), B=item(1,y,1000,'1000원'), Z=item(2,z,500,'500원');
    const uniform={...B,lit:A.lit};
    const changed={...Z,v:700,lit:'700원'};
    const cases=[
      ['delete+respell',[A,B],[uniform]],
      ['delete+rename',[A,B],[{...A,label:y}]],
      ['hidden-rename',[A,uniform],[{...A,label:y}],['comma','colon','numbered'].includes(format) ? undefined : 'uniform surviving amount renamed to the deleted name'],
      ['delete-only',[A,B],[B]],
      ['delete-uniform',[A,uniform],[uniform]],
      ['delete+respell+change',[A,B,Z],[uniform,changed]],
      ['delete+rename+change',[A,B,Z],[{...A,label:y},changed]],
      ['copy',[A,B],[A,{...A,id:3},B]],
      ['delete-copy',[A,{...A,id:3},B],[A,B]],
      ['delete+move',[A,Z,uniform],[uniform,Z]],
      ['copy-spelling',[B,A],[B,{...A,id:3,lit:'1,000 원'},A]],
      ['respell-survivors',[A,B,Z],[uniform,changed]],
    ];
    for (const [mode,bItems,aItems,limit] of cases) {
      yield {round:round++,mode,bItems,aItems,b:renderExtension(bItems,format),a:renderExtension(aItems,format),limit};
    }
  }
}

function makeShard({id,source,format,seed,rounds,produce,directions,ordinals,order,rename,respell,change}) {
  const sourceHash=sourceDigest(source);
  const count=(ordinals?.length ?? rounds)*directions.length;
  const rowId=(round,dir)=>id+':'+sourceHash+':'+round+':'+dir;
  return {
    id,count,source,sourceHash,format,seed,rounds,directions,
    idAt(index) {
      if (!Number.isSafeInteger(index) || index<0 || index>=count) throw RangeError('invalid scheduled index');
      const slot=Math.floor(index/directions.length);
      return rowId(ordinals ? ordinals[slot] : slot,directions[index%directions.length]);
    },
    *rows() {
      for (const sample of produce()) for (const direction of directions) {
        const id=rowId(sample.round,direction);
        if (direction==='text') {
          yield {id,direction,round:sample.round,tool:'check_norms',args:{text:sample.text,checks:['comma']},history:commaHistory(sample.text)};
          continue;
        }
        const reverse=direction==='reverse';
        const args={before:reverse?sample.a:sample.b,after:reverse?sample.b:sample.a};
        const history=amountHistory(sample,reverse,{order,rename,respell,change,format});
        yield {id,direction,round:sample.round,tool:'check_rewrite',args,history};
      }
    }
  };
}

let acceptedRounds;
const both=['forward','reverse'];
const one=['forward'];
export function* generatedShards(quick = false) {
  const rwRounds = quick ? 12 : 3000;
  for (const format of extensionForms) {
    const seed=7, blocks=quick ? 1 : 32;
    yield makeShard({id:'extension:'+format+':mixed:'+seed,source:'./generated.mjs',format,seed,rounds:blocks*12,
      produce:()=>extension(seed,format,blocks),directions:both,order:'move',rename:true,respell:true,change:true});
  }
  for (const version of [1,2,3,4]) {
    const file='rw_fuzz'+(version===1?'':version)+'.mjs';
    for (const format of forms) for (const uniform of version===4 ? [false,true] : [false]) {
      yield makeShard({id:[file,format,uniform?'uni':'mixed',7].join(':'),source:'../fixtures/revB2/'+file,format,seed:7,rounds:rwRounds,
        produce:()=>rwReplay(7,format,rwRounds,version,uniform),directions:one,order:'reverse',rename:version!==4,respell:version!==4});
    }
  }
  for (let seed=1;seed<=300;seed++) {
    if (quick && ![7,40,69].includes(seed)) continue;
    const historicRounds = quick ? 96 : 3000;
    yield makeShard({id:'historic:comma:mixed:'+seed,source:'../fixtures/revB2/rw_fuzz.mjs',format:'comma',seed,rounds:historicRounds,
      produce:()=>rwReplay(seed,'comma',historicRounds,1),directions:both,order:'reverse',rename:true,respell:true});
  }
  for (const [name,format,seed,total] of [
    ['fz','all',7,1500],
    ...[7,42].flatMap(seed=>['line','sent','table'].map(format=>['fz2',format,seed,1200])),
  ]) {
    const rounds = quick ? 12 : total;
    yield makeShard({id:[name,format,'mixed',seed].join(':'),source:'../fixtures/revB_toego/'+name+'.mjs',format,seed,rounds,
      produce:()=>fzReplay(seed,format,rounds),directions:one,rename:true,change:true});
  }
  const source='../fixtures/revA2/fuzz.mjs';
  // Archived revA2 command: fuzz.mjs rewrite 11 (fz_r.out).
  const amountSeed = 11;
  const amountRounds = quick ? 48 : 60000;
  const normRounds = quick ? 96 : 300000;
  const ordinals = quick ? Array.from(amountReplay(amountSeed,amountRounds),r=>r.round) : (acceptedRounds ??= Array.from(amountReplay(amountSeed,amountRounds),r=>r.round));
  if (!quick && ordinals.length*2!==72166) throw Error('archived amount draw sequence differs');
  yield makeShard({id:'fuzz:amount:mixed:'+amountSeed,source,format:'mixed',seed:amountSeed,rounds:amountRounds,ordinals,
    produce:()=>amountReplay(amountSeed,amountRounds),directions:both,order:'reverse',rename:true,respell:true});
  // Section 5.4 names fz_n2.out for the 300,000-line run. fz_n/fz_n3 witnesses are fixed rows.
  yield makeShard({id:'fuzz:norms:23',source,format:'norms',seed:23,rounds:normRounds,
    produce:()=>commaReplay(23,normRounds),directions:['text']});
}
