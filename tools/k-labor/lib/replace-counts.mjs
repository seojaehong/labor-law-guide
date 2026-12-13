// 찾아 바꾸기 예상 횟수 확인 — 의존성 없는 순수 함수.
//   PC 판·원격 작업자(doc-jobs)가 쓰기 전에 거르고, 원격 도구(remote-files)가 작업자 결과를 한 번 더 맞춰 본다
//   (예상 횟수를 모르는 옛 작업자가 다 바꿔 버린 결과를 남기지 않으려고).
// Local checks use successive doc_read snapshots. Remote checks validate the worker report.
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

export const COUNT_BASIS = 'doc_read-v1';

export function validateReplacements(items) {
  if (!Array.isArray(items) || items.some(r => typeof r?.find !== 'string' || !r.find || (r.replace != null && typeof r.replace !== 'string'))) {
    throw new Error('찾을 글자와 바꿀 글자는 문자열로 주세요. 찾을 글자는 비울 수 없습니다.');
  }
}

export function countOf(text, find) {
  if (typeof find !== 'string' || !find) throw new Error('찾을 글자는 빈 문자열일 수 없습니다.');
  let n = 0;
  for (let i = text.indexOf(find); i >= 0; i = text.indexOf(find, i + find.length)) n++;
  return n;
}

// A run-local match may overlap the leftmost literal match ("a" + "aa").
// Compare the actual edit with the intended one in that ambiguous case.
// A new match created at a join ("abb" -> "ab") is not an unedited position.
export function remaining(before, after, item, found, physical) {
  const { find } = item;
  const replace = item.replace ?? '';
  const left = countOf(after, find);
  if (!found) return left;
  if (replace.includes(find)) {
    const intended = before.split(find).join(replace);
    const created = countOf(intended, find);
    if (left !== created) return Math.abs(left - created);
    if (find !== replace && after === before) return found;
    return after === intended && find !== replace ? 0 : Math.abs(found - physical);
  }
  if (left) return after === before.split(find).join(replace) ? 0 : left;
  const period = (find + find).indexOf(find, 1);
  if (period < find.length && before.includes(find + find.slice(-period)) &&
      after !== before.split(find).join(replace)) return 1;
  return 0;
}

// Validate the worker's report by search term, never by array position.
// Repeated terms need an item index to distinguish sequential operations.
export function countMismatches(replacements = [], counts, crossRun = []) {
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  const items = replacements ?? [];
  const terms = new Set(items.map(r => r.find));
  const repeated = new Set(items.filter((r, i) => items.findIndex(t => t.find === r.find) !== i).map(r => r.find));
  const matches = c => typeof c?.find === 'string' && terms.has(c.find) && (c.index == null || (valid(c.index) && items[c.index]?.find === c.find));
  const comparable = Array.isArray(counts) && counts.length === items.length &&
    counts.every(c => matches(c) && valid(c.replaced) && (!repeated.has(c.find) || c.index != null)) &&
    new Set(counts.map(c => repeated.has(c.find) ? c.index : c.find)).size === items.length &&
    Array.isArray(crossRun) && crossRun.every(c => matches(c) && valid(c.left));
  const out = [];
  items.forEach(({ find, expectedCount: expected }, i) => {
    if (expected === undefined) return;
    const rows = comparable ? counts.filter(c => c.find === find && (!repeated.has(find) || c.index === i)) : [];
    if (rows.length !== 1) {
      out.push({ find, expected, found: null, replaced: null });
      return;
    }
    const { replaced } = rows[0];
    const stuck = crossRun.reduce((sum, c) => sum + (c.find === find && (c.index == null || c.index === i) ? c.left : 0), 0);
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
