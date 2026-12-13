// 찾아 바꾸기 예상 횟수 확인 — 의존성 없는 순수 함수.
//   PC 판·원격 작업자(doc-jobs)가 쓰기 전에 거르고, 원격 도구(remote-files)가 작업자 결과를 한 번 더 맞춰 본다
//   (예상 횟수를 모르는 옛 작업자가 다 바꿔 버린 결과를 남기지 않으려고).
// Local checks use the input runs of each step. Remote checks validate the worker report.
// ★ 공개 문구 금지어 + 포괄·대신·대행·대리·지도를 이 파일의 글에 쓰지 않는다.

/**
 * @typedef {{find: string, replace: string, expectedCount?: number}} Replacement
 * @typedef {{replacements?: Replacement[], recolor?: {from?: string[], to?: string, allNonBlack?: boolean}}} EditOptions
 */
export const COUNT_MISMATCH = 'COUNT_MISMATCH';
/** expectedCount 상한(도구 입력 상한과 같게) */
export const EXPECTED_COUNT_MAX = 100_000;

const isCount = (n) => Number.isInteger(n) && n >= 1 && n <= EXPECTED_COUNT_MAX;

/** expectedCount 모양 검사 — 잘못된 항목의 찾을 글자 목록(없으면 []) */
export function badExpectedCounts(replacements = []) {
  return (replacements ?? []).filter((r) => r && r.expectedCount !== undefined && !isCount(r.expectedCount)).map((r) => r.find);
}

/** 예상 횟수를 준 항목이 하나라도 있나 */
export const hasExpectedCounts = (replacements = []) => (replacements ?? []).some((r) => r && r.expectedCount !== undefined);

export class CountMismatch extends Error {
  constructor(mismatches, counts) {
    super(countMismatchMessage(mismatches));
    this.mismatches = mismatches;
    this.counts = counts;
  }
}

// Each group is one paragraph or cell. A shared string has one physical
// representation, but each referencing cell contributes to the count.
export function planReplacements(groups, replacements) {
  const counts = [];
  const crossRun = [];
  const mismatches = [];
  for (const { find, replace, expectedCount } of replacements) {
    let found = 0;
    let left = 0;
    let replaced = 0;
    for (const { runs, weight = 1 } of groups) {
      if (!weight) continue;
      const text = runs.length === 1 ? runs[0].text : runs.map(r => r.text).join('');
      let pos = text.indexOf(find);
      if (pos < 0) continue;
      // Walk non-overlapping logical matches, including hits beginning in
      // one run and ending in another (even if a run-local hit overlaps).
      let run = 0;
      let end = runs[0].text.length;
      for (; pos >= 0; pos = text.indexOf(find, pos + find.length)) {
        while (pos >= end) end += runs[++run].text.length;
        found += weight;
        if (pos + find.length > end) left += weight;
      }
      // Simulate the existing run-local editor for the next item's input.
      for (const part of runs) {
        const pieces = part.text.split(find);
        if (pieces.length === 1) continue;
        replaced += (pieces.length - 1) * weight;
        part.text = pieces.join(replace ?? '');
      }
    }
    const identity = replacements.some((r, i) => r.find === find && i !== counts.length) ? { index: counts.length } : {};
    counts.push({ find, replaced: expectedCount === undefined ? replaced : found - left, ...identity });
    if (left) crossRun.push({ find, left, ...identity });
    if (expectedCount !== undefined && (found !== expectedCount || left || replaced !== expectedCount)) {
      mismatches.push({ find, expected: expectedCount, found, replaced: found - left, ...(left ? { crossRun: left } : {}) });
    }
  }
  if (mismatches.length) throw new CountMismatch(mismatches, counts);
  return { counts, crossRun };
}

// Validate the worker's report by search term, never by array position.
// Repeated terms need an item index to distinguish sequential operations.
export function countMismatches(replacements = [], counts, crossRun = []) {
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  const items = replacements ?? [];
  const comparable = Array.isArray(counts) && counts.length === items.length &&
    counts.every(c => typeof c?.find === 'string' && valid(c.replaced)) &&
    Array.isArray(crossRun) && crossRun.every(c => typeof c?.find === 'string' && valid(c.left));
  const out = [];
  items.forEach(({ find, expectedCount: expected }, i) => {
    if (expected === undefined) return;
    const matches = comparable ? counts.filter(c => c.find === find) : [];
    const repeated = items.filter(r => r.find === find).length > 1;
    const rows = repeated ? matches.filter(c => c.index === i) : matches;
    if (rows.length !== 1) {
      out.push({ find, expected, found: null, replaced: null });
      return;
    }
    const { replaced } = rows[0];
    const stuck = crossRun.find(c => c.find === find && (!repeated || c.index == null || c.index === i))?.left ?? 0;
    const found = replaced + stuck;
    if (replaced !== expected || found !== expected) out.push({ find, expected, found, replaced, ...(stuck ? { crossRun: stuck } : {}) });
  });
  return out;
}

const short = (s) => {
  const t = String(s ?? '');
  return t.length > 40 ? `${t.slice(0, 40)}…` : t;
};

/** 거절 문구 — 항목마다 예상·찾은 수를 적는다 */
export function countMismatchMessage(mismatches) {
  const items = mismatches.map((m) => {
    if (m.found === null) return `「${short(m.find)}」 예상 ${m.expected}곳 · 찾은 수를 확인하지 못함`;
    const stuck = m.crossRun ? ` (그중 ${m.crossRun}곳은 글자 모양 경계에 걸쳐 바꾸지 못함)` : '';
    return `「${short(m.find)}」 예상 ${m.expected}곳 · 찾음 ${m.found}곳${stuck}`;
  });
  return `찾은 수가 예상(expectedCount)과 달라 아무것도 고치지 않았습니다(결과 파일을 쓰지 않음). ${items.join('; ')}. 찾을 글자를 앞뒤 글자까지 넣어 좁히거나 expectedCount 를 고쳐 다시 주세요.`;
}
