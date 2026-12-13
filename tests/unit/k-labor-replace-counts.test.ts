// doc_replace 예상 횟수(expectedCount) — 찾은 수 맞춰 보기·거절 문구. 의존성 없는 순수 함수라 kordoc 없이 돈다.
import { describe, expect, it } from 'vitest';
import { badExpectedCounts, countMismatchMessage, countMismatches, hasExpectedCounts } from '../../tools/k-labor/lib/replace-counts.mjs';

describe('replace-counts — 예상 횟수 맞춰 보기', () => {
  const R = [
    { find: '갑', replace: '을', expectedCount: 2 },
    { find: '병', replace: '정' },
    { find: '무', replace: '기', expectedCount: 3 },
  ];

  it('예상을 준 항목만 본다 — 모두 맞으면 []', () => {
    expect(countMismatches(R, [{ find: '갑', replaced: 2 }, { find: '병', replaced: 9 }, { find: '무', replaced: 3 }], [])).toEqual([]);
    expect(hasExpectedCounts(R)).toBe(true);
    expect(hasExpectedCounts([{ find: '갑', replace: '을' }])).toBe(false);
    expect(hasExpectedCounts(undefined)).toBe(false);
  });

  it('많거나 적으면 항목마다 예상·찾은 수', () => {
    expect(countMismatches(R, [{ find: '갑', replaced: 3 }, { find: '병', replaced: 0 }, { find: '무', replaced: 1 }], [])).toEqual([
      { find: '갑', expected: 2, found: 3, replaced: 3 },
      { find: '무', expected: 3, found: 1, replaced: 1 },
    ]);
  });

  it('글자 모양 경계에 걸쳐 못 바꾼 자리도 찾은 수에 넣는다 — 다 못 바꾸면 수가 맞아도 거절', () => {
    // 3곳 중 2곳만 바뀜 → 찾은 수는 맞지만 바꾼 수가 모자라 거절
    expect(countMismatches(R, [{ find: '갑', replaced: 2 }, { find: '병', replaced: 0 }, { find: '무', replaced: 2 }], [{ find: '무', left: 1 }])).toEqual([
      { find: '무', expected: 3, found: 3, replaced: 2, crossRun: 1 },
    ]);
    // 2곳 예상인데 바꾼 2곳 + 못 바꾼 1곳 = 3곳 → 거절
    expect(countMismatches(R, [{ find: '갑', replaced: 2 }, { find: '병', replaced: 0 }, { find: '무', replaced: 3 }], [{ find: '갑', left: 1 }])).toEqual([
      { find: '갑', expected: 2, found: 3, replaced: 2, crossRun: 1 },
    ]);
  });

  it('바꾼 수를 맞춰 볼 수 없으면(옛 작업자 등) 예상을 준 항목을 모두 거절', () => {
    expect(countMismatches(R, undefined, [])).toEqual([
      { find: '갑', expected: 2, found: null, replaced: null },
      { find: '무', expected: 3, found: null, replaced: null },
    ]);
    expect(countMismatches(R, [{ find: '갑', replaced: 2 }], [])).toHaveLength(2);
  });

  it('expectedCount 모양 — 1 이상의 정수만', () => {
    expect(badExpectedCounts([{ find: 'a', replace: '', expectedCount: 0 }, { find: 'b', replace: '', expectedCount: 1.5 }, { find: 'c', replace: '', expectedCount: '2' }, { find: 'd', replace: '', expectedCount: 2 }, { find: 'e', replace: '' }])).toEqual(['a', 'b', 'c']);
    expect(badExpectedCounts(undefined)).toEqual([]);
  });

  it('거절 문구 — 항목마다 예상·찾은 수, 긴 찾을 글자는 줄임, 금지어 없음', () => {
    const m = countMismatchMessage([
      { find: '갑', expected: 2, found: 3, replaced: 3 },
      { find: '가'.repeat(60), expected: 1, found: 1, replaced: 0, crossRun: 1 },
      { find: '무', expected: 3, found: null, replaced: null },
    ]);
    expect(m).toContain('「갑」 예상 2곳 · 찾음 3곳');
    expect(m).toContain(`「${'가'.repeat(40)}…」 예상 1곳 · 찾음 1곳 (그중 1곳은 글자 모양 경계에 걸쳐 바꾸지 못함)`);
    expect(m).toContain('「무」 예상 3곳 · 찾은 수를 확인하지 못함');
    expect(m).toContain('아무것도 고치지 않았습니다');
    expect(m).not.toMatch(/포괄|대신|대행|대리|지도/);
  });
});

it('rejects non-integer worker values without coercion or substitution by another find', () => {
  const items = [{ find: 'A', replace: 'X', expectedCount: 1 }];
  for (const replaced of [true, '1', 1.5, -1, null]) {
    expect(countMismatches(items, [{ find: 'A', replaced }])).toEqual([{ find: 'A', expected: 1, found: null, replaced: null }]);
  }
  expect(countMismatches(items, [{ find: 'B', replaced: 1 }])).toHaveLength(1);
});

it('uses the request index for duplicate terms only and rejects ambiguous replies', () => {
  const items = [{ find: 'A', replace: 'AA', expectedCount: 1 }, { find: 'A', replace: 'X', expectedCount: 2 }];
  expect(countMismatches(items, [{ find: 'A', index: 1, replaced: 2 }, { find: 'A', index: 0, replaced: 1 }])).toEqual([]);
  expect(countMismatches(items, [{ find: 'A', replaced: 1 }, { find: 'A', replaced: 2 }])).toHaveLength(2);
});
