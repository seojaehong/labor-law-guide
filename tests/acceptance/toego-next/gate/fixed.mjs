import { readFileSync } from 'node:fs';

const root = new URL('../fixtures/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, root), 'utf8'));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const at = (hit) => String(hit.line) + '/' + hit.col;

export function* fixedRows() {
  const entries = read('fixed/cases.json');
  const oracle = read('oracle/fixed-cases.json');
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.id)) throw new Error('Duplicate fixed input ' + entry.id);
    seen.add(entry.id);
    const contract = oracle[entry.id];
    if (!contract) throw new Error('Missing fixed contract ' + entry.id);
    yield { ...entry, ...contract };
  }
  if (seen.size !== Object.keys(oracle).length) throw new Error('Orphaned fixed oracle rows');
}

export function expectedFixed(row, B) {
  if (row.tool === 'check_norms') {
    if (!same(B.comma?.hits?.map(at), row.baselinePositions)) {
      throw new Error(row.id + ': baseline warning positions differ from fixture');
    }
    if (same(row.keptPositions, row.baselinePositions)) return B;
    const E = structuredClone(B);
    const kept = new Set(row.keptPositions);
    const omitted = E.comma.hits.filter(hit => !kept.has(at(hit)));
    for (const hit of omitted) E.comma.counts[hit.grade]--;
    E.comma.hits = E.comma.hits.filter(hit => kept.has(at(hit)));
    if (!same(E.comma.hits.map(at), row.keptPositions)) throw new Error(row.id + ': unknown expected warning');
    return E;
  }
  if (!same(B.items?.numbers?.changes, row.baselineChanges)) throw new Error(row.id + ': baseline slots differ from fixture');
  if (!row.expectedChanges) return B;
  const E = structuredClone(B);
  E.items.numbers.changes = structuredClone(row.expectedChanges);
  return E;
}

export function checkFixed(row, B, C) {
  const E = expectedFixed(row, B);
  if (same(C, B) || (row.mark !== 'knownLimit' && same(C, E))) return null;
  return row.id + ': candidate bytes differ from the allowed public response';
}

