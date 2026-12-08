// Endpoints are ordinal indexes into the two render-time occurrence arrays.
function* orders(indexes, order) {
  yield [indexes, 0];
  if (indexes.length < 2) return;
  if (order === 'reverse') yield [[...indexes].reverse(), 1];
  if (order === 'move') {
    for (let i = 0; i < indexes.length; i++) {
      for (let j = 0; j < indexes.length; j++) {
        if (i === j) continue;
        const moved = [...indexes];
        moved.splice(j, 0, moved.splice(i, 1)[0]);
        yield [moved, 1];
      }
    }
  }
}

function range(n) { return Array.from({length:n}, (_, i) => i); }

function origins(text, items) {
  let cursor = 0;
  return items.map(item => {
    const start = text.indexOf(item.lit, cursor);
    if (start < 0) throw Error('rendered amount missing at ordinal ' + item.id);
    const end = start + item.lit.length;
    cursor = end;
    return {id:item.id, label:item.label, part:item.part ?? '', key:item.v, value:item.lit, start,end};
  });
}

export function amountHistory(sample, reverse, contract) {
  const before = origins(reverse ? sample.a : sample.b, reverse ? sample.aItems : sample.bItems);
  const after = origins(reverse ? sample.b : sample.a, reverse ? sample.bItems : sample.aItems);
  const longer = before.length >= after.length ? before : after;
  const shorter = longer === before ? after : before;
  if (longer.length - shorter.length > 1) throw Error('unexpected generator arity');
  const removedSide = longer === before ? 'before' : 'after';
  const omitChoices = longer.length === shorter.length ? [-1] : range(longer.length);
  let minimum = Infinity;
  const winners = new Map();
  // Enumerate every arity-preserving alignment allowed by the renderer. Reversing the
  // before/after documents also inverts both endpoints of an actual key change.
  for (const omit of omitChoices) {
    const remaining = range(longer.length).filter(i => i !== omit);
    for (const [order, permutationCost] of orders(remaining, contract.order)) {
      let cost = (omit < 0 ? 0 : 1) + permutationCost;
      const changed = [];
      for (let j = 0; j < order.length; j++) {
        const i = order[j];
        const x = longer[i], y = shorter[j];
        const renamed = x.label !== y.label;
        if (renamed && !contract.rename) { cost = Infinity; break; }
        cost += Number(renamed);
        if (contract.format !== 'table') cost += Number(x.part !== y.part);
        if (x.key !== y.key) {
          if (!contract.change) { cost = Infinity; break; }
          cost++;
          changed.push(removedSide === 'before' ? [i,j] : [j,i]);
        } else if (x.value !== y.value) {
          if (!contract.respell) { cost = Infinity; break; }
          cost++;
        }
        if (cost > minimum) break;
      }
      if (!Number.isFinite(cost) || cost > minimum) continue;
      if (cost < minimum) { minimum = cost; winners.clear(); }
      const endpoints = {side:removedSide, index:omit, changed};
      winners.set(JSON.stringify(endpoints), endpoints);
    }
  }
  if (!winners.size) throw Error('no replayable minimum history for ' + sample.mode);
  const alternatives = [...winners.values()];
  const tag = sample.limit ? 'knownLimit' : alternatives.length > 1 ? 'ambiguous' : 'history';
  return {tag,mode:sample.mode,cost:minimum,reason:sample.limit,before,after,alternatives};
}

// The archived random vocabulary only contains these units. All offsets refer to
// original generator text. Quoted or escaped material is never certified by this
// single-line, standalone-table annotator.
const unit = {인:['people',1], 명:['people',1], 년:['months',12], 개월:['months',1], 분:['minutes',1], 시간:['minutes',60], 원:['money',1]};
export function commaHistory(text) {
  const removable = [];
  const pipe = [];
  let quote = null;
  for (let i=0; i<text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (quote !== null) { if (text[i] === quote) quote = null; continue; }
    if (['“','"','`'].includes(text[i])) { quote = text[i] === '“' ? '”' : text[i]; continue; }
    if (text[i] === '|') pipe.push(i);
  }
  if (!/^(?: {0,3})\|/.test(text) || pipe[0] !== text.indexOf('|')) return {tag:'history',pipe,removable};
  for (let k=0; k<pipe.length; k++) {
    const from = pipe[k]+1;
    const cell = text.slice(from,pipe[k+1] ?? text.length);
    const m = /^\s*(?:(?:상시\s+)?근로자\s+)?(\d+(?:,\d{3})*)\s*(인|명|년|개월|분|시간|원)\s+(이상,)\s*(\d+(?:,\d{3})*)\s*(인|명|년|개월|분|시간|원)\s+(미만|이하)\.?\s*$/.exec(cell);
    if (!m || unit[m[2]][0] !== unit[m[5]][0]) continue;
    const lower = Number(m[1].replaceAll(',','')) * unit[m[2]][1];
    const upper = Number(m[4].replaceAll(',','')) * unit[m[5]][1];
    if (lower > upper || (lower === upper && m[6] === '미만')) continue;
    const word = from + cell.indexOf('이상,');
    removable.push({line:1,col:[...text.slice(0,word)].length+1,comma:word+2});
  }
  return {tag:'history',pipe,removable};
}
