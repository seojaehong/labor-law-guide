// 찾아 바꾸기 예상 횟수 확인 — 의존성 없는 순수 함수.
//   PC 판·원격 작업자(doc-jobs)가 쓰기 전에 거르고, 원격 도구(remote-files)가 작업자 결과를 한 번 더 맞춰 본다
//   (예상 횟수를 모르는 옛 작업자가 다 바꿔 버린 결과를 남기지 않으려고).
// 규칙: replacements[i].expectedCount 가 있는 항목만 본다.
//   찾은 수 = 바꾼 수(counts[i].replaced) + 글자 모양 경계에 걸쳐 못 바꾼 수(crossRun 의 left).
//   바꾼 수와 찾은 수가 둘 다 예상과 같아야 통과 — 몇 자리는 못 바꾸고 남았거나, 문서에 예상보다 많거나 적으면 거절한다.
// ★ 공개 문구 금지어 + 포괄·대신·대행·대리·지도를 이 파일의 글에 쓰지 않는다.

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

/**
 * 예상과 어긋난 항목. counts 는 replacements 와 같은 순서의 [{find, replaced}], crossRun 은 [{find, left}].
 * 돌려줌 [{find, expected, found, replaced, crossRun?}] — 없으면 []
 * counts 가 없거나 길이가 다르면(결과를 맞춰 볼 수 없으면) 예상을 준 항목을 모두 어긋난 것으로 낸다(found: null).
 */
export function countMismatches(replacements = [], counts, crossRun = []) {
  const left = new Map();
  // 같은 찾을 글자가 두 번 와도 남은 수는 한 문서에서 센 같은 값이라 더하지 않는다
  for (const c of crossRun ?? []) if (c && typeof c.find === 'string' && !left.has(c.find)) left.set(c.find, Number(c.left) || 0);
  const comparable = Array.isArray(counts) && counts.length === (replacements ?? []).length;
  const out = [];
  (replacements ?? []).forEach((r, i) => {
    if (!r || r.expectedCount === undefined) return;
    if (!comparable) {
      out.push({ find: r.find, expected: r.expectedCount, found: null, replaced: null });
      return;
    }
    const replaced = Number(counts[i]?.replaced) || 0;
    const stuck = left.get(r.find) ?? 0;
    const found = replaced + stuck;
    if (replaced !== r.expectedCount || found !== r.expectedCount) out.push({ find: r.find, expected: r.expectedCount, found, replaced, ...(stuck ? { crossRun: stuck } : {}) });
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
