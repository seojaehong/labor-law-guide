import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const files = new URL('../fixtures/', import.meta.url);
const tests = new URL('../', import.meta.url);
const text = name => readFileSync(new URL(name, files), 'utf8').replace(/^\uFEFF/, '');
const lines = name => text(name).split(/\r?\n/);
const json = name => JSON.parse(text(name));
const ledger = json('oracle/fixed-ledger.json');
const cases = [];

function inverse(expression) {
  return expression.split(',').map(slot => {
    if (slot.startsWith('-')) return '+' + slot.slice(1);
    if (slot.startsWith('+')) return '-' + slot.slice(1);
    return slot.replace(/^(\d+):(\d+)$/, '$2:$1');
  }).join(',');
}

function amount(name, before, after, [base, expected], origin, details = {}) {
  for (const direction of ['forward', 'reverse']) {
    const reverse = direction === 'reverse';
    const flip = expression => reverse ? (/^Q\.[234]$/.test(name) ? '+2' : inverse(expression)) : expression;
    cases.push({
      id: name + ':' + direction, direction, tool: 'check_rewrite', origin,
      args: reverse ? { before: after, after: before } : { before, after },
      base: flip(base), expected: flip(expected),
      mark: expected.includes('?') ? 'ambiguous' : 'history', ...details,
    });
  }
}
function comma(name, value, [baselinePositions, keptPositions], origin, options = {}) {
  cases.push({ id: name, direction: 'forward', tool: 'check_norms', origin,
    args: { text: value, checks: ['comma'], ...options }, baselinePositions, keptPositions, mark: 'history' });
}

function ledgerCases() {
  const rows = lines('critA/amount_all.txt');
  let amountCount = 0;
  for (let k = 0; k < rows.length; k++) {
    const id = /^([A-Z0-9]+\.\d+)\t/.exec(rows[k])?.[1];
    if (!id) continue;
    const before = JSON.parse(rows[k + 1].split('\t전 ')[1]);
    const after = JSON.parse(rows[k + 2].split('\t후 ')[1]);
    const source = { R1:'revA2/r1.json', R2:'revA2/r2.json', R3:'revA2/r3.json', S:'revB2/spot.mjs', P:'revB2/probe2.mjs', Q:'revB2/probe3.mjs' }[id.split('.')[0]];
    amount(id, before, after, ledger.amount[id], source + '#' + id.split('.')[1]);
    amountCount++;
  }
  assert.equal(amountCount, 88);
  let commaCount = 0;
  for (const file of ['critA/comma_all.txt','critA3/o_dump.txt']) {
    for (const line of lines(file)) {
      const match = /^([NO][\dS]\.\d+)\t기준=[^\t]+\t(.+)$/s.exec(line);
      if (!match) continue;
      const [family, ordinal] = match[1].split('.');
      const source = { N1:'revA2/n1.json', N2:'revA2/n2.json', N3:'revA2/n3.json', O1:'revB_toego/n1.mjs', O2:'revB2/norms_cmp.mjs', OS:'revB2/spot.mjs' }[family];
      comma(match[1],JSON.parse(match[2]),ledger.comma[match[1]],source + '#' + ordinal);
      commaCount++;
    }
  }
  assert.equal(commaCount, 236);
}

function qaCases() {
  const qa = name => readFileSync(new URL(name + '.test.ts', tests), 'utf8');
  const literal = /"((?:\\.|[^"\\])*)"/g;
  const stringLiterals = line => [...line.matchAll(literal)].map(m => JSON.parse(m[0]));
  const compare = [['-3','-1'],['-2','-1'],['-1,-3','-1,-3'],['-2','-2?12'],['1:1,+3','1:1,+3']];
  for (const m of qa('rewrite').matchAll(/id: "R(\d+)[^"]*",\s*before: ("(?:\\.|[^"\\])*"),\s*after: ("(?:\\.|[^"\\])*")/g)) {
    amount('QA.R' + m[1],JSON.parse(m[2]),JSON.parse(m[3]),compare[+m[1]-1],'rewrite.test.ts#R' + m[1]);
  }
  const one = '지급액 1000원', two = one + ', ' + one;
  amount('QA.R6',two,one,['-2','-2'],'rewrite.test.ts#R6');
  const equal = '식대 1,000원, 간식비 1000원';
  amount('QA.R7',equal,equal,['∅','∅'],'rewrite.test.ts#R7');
  const g1 = ['-2','-3,-4','+3,+4','+3','4:4','+2','-3','-3','-3','-3','-3'];
  const coordinates = {
    G2a:'19', G2b:'3/16', G2c:'36', G2d:'21', G2e:'10', G2f:'10', G2g:'10',
    G3a:'9', G3b:'9', G3c:'10', G3d:'10', G3e:'11', G3f:'8', G3g:'7', G3h:'9', G3i:'10',
    T1a:'', T1b:'', T1c:'10', T1d:'11', T1e:'10', T1f:'', T2a:'11', T2b:'11', T2c:'11,18',
  };
  for (const source of ['guards','norms']) for (const line of qa(source).split('\n')) {
    if (!/^\s*\["[GT]\d[a-z]/.test(line)) continue;
    const [label, before, after] = stringLiterals(line), id = label.split(' ')[0];
    if (id.startsWith('G1')) {
      const expression = g1[id.charCodeAt(2)-97];
      amount('QA.'+id,before,after,[expression,expression],'guards.test.ts#'+id);
    } else {
      const positions = (coordinates[id] || '').split(',').filter(Boolean).map(x => x.includes('/') ? x : '1/'+x);
      comma('QA.'+id,before,[positions,/^(G3|T1)/.test(id)?[]:positions],source+'.test.ts#'+id);
    }
  }
  comma('QA.T3','근로자 5인 이상, 10인 미만',[['1/8'],['1/8']],'norms.test.ts#T3');
}
function savedCases() {
  for (const [file, notation] of Object.entries({
    'o7.txt': ['5:5','+4','3:3','+3','+6','+4','+5','3:3','+3','+6','+4','+5'],
    o_line_7:['+2'], o_sent_7:['+2'], o_table_7:['+2'],
  })) {
    const path='revB_toego/' + (file.endsWith('.txt')? file : file+'.txt');
    const entries = lines(path);
    notation.forEach((n,i) => {
      const v=JSON.parse(entries[i+1].slice(entries[i+1].indexOf('{')));
      amount('saved.'+file+'.'+(i+2),v.before,v.after,[n,n],path+'#'+(i+2),{recordedHistory:{operation:v.op,removed:v.truthR,added:v.truthA}});
    });
  }
  for (const [file, ranges] of Object.entries({ 'fz_n.out':[[6,30]],'fz_n3.out':[[2,61],[66,66],[68,92]] })) {
    const path = 'revA2/'+file;
    const entries = lines(path);
    for (const [start,end] of ranges) for(let i=start;i<=end;i++){
      const match=/^\s*("(?:[^"\\]|\\.)*")\s+기준=\[([^\]]*)\]/u.exec(entries[i-1]);
      assert.ok(match,path+':'+i);
      const positions=match[2].trim().split(/\s+/).filter(Boolean).map(x=>x.replace(':','/'));
      comma('saved.'+file+'.'+i,JSON.parse(match[1]),[positions,positions],path+'#'+i);
    }
  }
}
function amountProbes() {
  let group='',ordinal=0;
  const rows=lines('critA2/p1.out');
  for (let i=0;i<rows.length;i++) {
    if(rows[i].startsWith('■')){group=rows[i].slice(2,3);ordinal=0;continue;}
    if(!rows[i].startsWith('  전 ')) continue;
    ordinal++;
    const b=JSON.parse(rows[i].slice(4)), a=JSON.parse(rows[i+1].slice(4));
    const compact=line=>{
      if(line.includes('reordered')) return 'R';
      const slots=[...line.matchAll(/(removed|added|changed) (?:전#(\d+)「[^」]*」)?(?:→)?(?:후#(\d+)「[^」]*」)?/g)];
      return slots.map(([,kind,x,y])=>kind==='removed'?'-'+x:kind==='added'?'+'+y:x+':'+y).join(',')||'∅';
    };
    const base=compact(rows[i+2]), reverse=compact(rows[i+3]);
    let expected=base;
    const detail={};
    if(group==='A' && ordinal!==6) expected=base.endsWith('-3')?base+'?13':base+'?12';
    if(group==='A' && ordinal>=8) detail.companion=[2,1];
    if((group==='A' && ordinal===6)||(group==='C' && ordinal===7)){
      detail.mark='knownLimit'; detail.witness='Recorded implicit rename with deletion or unnamed independent explanation';
    }
    if(group==='D' && [9,10].includes(ordinal) || group==='E' && [1,3].includes(ordinal)) expected=base+'?12';
    if(group==='D' && ordinal===12) continue; // This extra probe is outside the registered section 5.3 expectations.
    const id='probe.amount.'+group+'.'+ordinal;
    amount(id,b,a,[base,expected],'critA2/p1.out#'+(i+1),detail);
    const rev=cases.at(-1);
    if(reverse!==rev.base) { if(base!==expected) throw new Error(id+' asymmetric improvement'); rev.base=reverse;rev.expected=reverse; }
  }
  const anchor=lines('critA/t1probe2.txt');
  const forms=['-3','-1','-3','-3'];
  for(const [i,base] of forms.entries()){
    const idx=anchor.findIndex((line,j)=>line.startsWith('  전 ')&&anchor.slice(0,j).filter(x=>x.startsWith('■')).length===i+1);
    amount('probe.anchor.'+(i+1),JSON.parse(anchor[idx].slice(4)),JSON.parse(anchor[idx+1].slice(4)),[base,base],'critA/t1probe2.txt#'+(idx+1));
  }
}
function revisionCases() {
  amountProbes();
  const source = 'design31/result.md#5.3';
  amount('NEW.cross1','운송비 지급액 2,000원, 간식비 500원, 보관료 지급액 1,000원, 교통비 500원','운송비 지급액 2,000원, 교통비 500원, 보관료 지급액 1,000원',['-4','-4'],source,{mark:'ambiguous',witness:'delete different occurrence and either move or rename; cost 2 each'});
  amount('NEW.cross2','운송비 지급액 500원, 식대 2,000원, 포장비 1,000원, 식대 500원','식대 500원, 식대 2,000원, 포장비 1,000원',['-4','-4'],source,{mark:'ambiguous',witness:'delete different occurrence and either move or rename; cost 2 each'});
  amount('NEW.changed','식대 1,000원, 간식비 1000원','간식비 1,000원, 식대 2,000원',['2:2','2:2'],source);
  amount('NEW.copies','식대 1,000원, 간식비 1000원','간식비 1000원, 식대 1,000 원, 식대 1,000원',['+3','+3?23'],source,{witness:'decision 2: subtracting third occurrence reduces maximal formatting matches'});
  for(const [i,suffix] of ['식대에서는','식대부터는','식대까지는','식대 지급액','식대 항목','식대의 경우','월 기본 수당','기본수당'].entries()) {
    const name=i<6?'식대':'수당';
    amount('NEW.affix'+(i+1),name+' 1,000원, 간식비 1,000원',suffix+' 1,000원, 간식비 1,000원, '+name+' 1,000원',['+3','+3'],source);
  }
  const tails=['사업장은 신고한다.','적용한다.','사업장은 신고 대상','이 되면 신고한다.','회사는 식대를 지급한다.','비고'];
  for(const [i,tail] of tails.entries()) comma('NEW.tail'+(i+1),'| 근로자 5인 이상, 10인 미만 | '+tail+' |',[['1/10'],i===0||i===3?['1/10']:[]],source);
  amount('NEW.limit1','주차비 1,000원, 식대 1,000원','식대 1,000원',['-2','-1'],'critA3/p_t1.mjs#A.1',{witness:'simple deletion costs one; renaming the survivor costs two'});
  amount('NEW.limit1.long','야간 식대 1,000원, 보관료 지급액 1,000원','보관료 지급액 1,000원',['-2','-1'],'261210 decision B; extension:comma round 50');
  amount('NEW.limit2','현장수당 8,400원, 통합수당 8,400원','통합수당 8,400원\n※ 종전 수당의 이름만 바꾼 것이다.',['-2','-2'],source,{mark:'knownLimit',witness:'rename first to 통합수당 and remove second; unnamed explanatory sentence'});
}
export function freezeInputs() {
  if (!cases.length) { ledgerCases(); qaCases(); savedCases(); revisionCases(); }
  return cases;
}

