// 찾아 바꾸기 예상 횟수 확인 — 의존성 없는 순수 함수.
//   PC 판·원격 작업자(doc-jobs)가 쓰기 전에 거르고, 원격 도구(remote-files)가 작업자 결과를 한 번 더 맞춰 본다
//   (예상 횟수를 모르는 옛 작업자가 다 바꿔 버린 결과를 남기지 않으려고).
// Compare only the engine report. Never rescan document text.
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

export function validateReplacements(items) {
  if (!Array.isArray(items) || items.some(r => typeof r?.find !== 'string' || !r.find || (r.replace != null && typeof r.replace !== 'string'))) {
    throw new Error('찾을 글자와 바꿀 글자는 문자열로 주세요. 찾을 글자는 비울 수 없습니다.');
  }
}

// Only repeated terms need an index to survive reordering by a worker.
export function identifyCounts(counts) {
  const seen = new Set();
  const repeated = new Set();
  for (const { find } of counts) {
    if (seen.has(find)) repeated.add(find);
    seen.add(find);
  }
  return repeated.size ? counts.map((c, index) => repeated.has(c.find) ? { ...c, index } : c) : counts;
}

export function countMismatches(replacements = [], counts, crossRun = []) {
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  const slots = new Map();
  replacements.forEach(({ find }, i) => slots.set(find, slots.has(find) ? null : i));
  const matches = c => slots.has(c?.find) && (c.index == null || (valid(c.index) && replacements[c.index]?.find === c.find));
  const values = new Map();
  const comparable = Array.isArray(counts) && counts.length === replacements.length && counts.every(c => {
    if (!matches(c) || !valid(c.replaced)) return false;
    const i = slots.get(c.find) ?? c.index;
    if (i == null || values.has(i)) return false;
    values.set(i, c.replaced);
    return true;
  }) && Array.isArray(crossRun) && crossRun.every(c => matches(c) && valid(c.left));
  const left = new Map();
  if (comparable) {
    for (const c of crossRun) left.set(c.find, (left.get(c.find) ?? 0) + c.left);
  }
  const out = [];
  replacements.forEach(({ find, expectedCount: expected }, i) => {
    if (expected === undefined) return;
    if (!comparable) {
      out.push({ find, expected, found: null, replaced: null });
      return;
    }
    const replaced = values.get(i);
    const stuck = left.get(find) ?? 0;
    if (replaced !== expected || stuck !== 0) {
      out.push({ find, expected, found: replaced + stuck, replaced, ...(stuck ? { crossRun: stuck } : {}) });
    }
  });
  return out;
}

/** 작업자가 보낸 불일치 목록에서 정한 칸만 남긴다 — 문서 본문 같은 다른 칸은 넘기지 않는다 */
export function pickMismatches(list) {
  if (!Array.isArray(list)) return [];
  const num = (n) => (Number.isSafeInteger(n) ? n : null);
  return list.slice(0, 1000).map((m) => ({
    find: typeof m?.find === 'string' ? m.find : '',
    expected: num(m?.expected),
    found: num(m?.found),
    replaced: num(m?.replaced),
    ...(num(m?.crossRun) ? { crossRun: num(m.crossRun) } : {}),
  }));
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
  return `바꾼 수가 예상(expectedCount)과 다르거나 남은 자리 경고가 있어 아무것도 고치지 않았습니다(결과 파일을 쓰지 않음). ${items.join('; ')}. 바꾼 수와 남은 자리 경고를 확인해 주세요.`;
}
