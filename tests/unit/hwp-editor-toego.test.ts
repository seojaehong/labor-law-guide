import { describe, expect, it, vi } from 'vitest';
import { revealReviewLine } from '../../src/app/hwp-editor/ReviewPanel';
import { makeReview, reviewRange, joinParagraphs } from '../../src/lib/toego/editor-review';
import { runToegoBrowser } from '../../src/lib/toego/entry.mjs';
import type { IndexedPara } from '../../src/lib/hwp/para-index';

const path = [{ controlIndex: 1, cellIndex: 2, cellParaIndex: 0 }, { controlIndex: 0, cellIndex: 4, cellParaIndex: 1 }];
const rows: IndexedPara[] = [
  { text: '끝이다 .', loc: { section: 0, para: 0, path: [] }, controls: 0 },
  { text: '', loc: { section: 1, para: 0, path: [] }, controls: 1 },
  { text: '첫줄\r\n😀끝이다 .', loc: { section: 1, para: 0, path }, controls: 0 },
];
describe('편집 문서의 퇴고', () => {
  it('확대 화면의 위·아래 경계와 고정 메뉴에 가려진 줄만 이동한다', () => {
    const scrollBy = vi.fn();
    const viewport = { offsetTop: 250, height: 422 };
    vi.stubGlobal('window', { visualViewport: viewport, innerHeight: 844, scrollBy });
    vi.stubGlobal('document', { querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 118 }) }) });
    try {
      revealReviewLine(250, 264);
      revealReviewLine(180, 194);
      revealReviewLine(666, 680);
      viewport.offsetTop = 100;
      revealReviewLine(110, 124);
      expect(scrollBy.mock.calls.map(([options]) => options.top)).toEqual([-70, 8, -8]);
    } finally { vi.unstubAllGlobals(); }
  });
  it('같은 출처·위치는 한 카드로 묶고 각 검사의 원건수와 원문 선택을 유지한다', () => {
    const text = '😀 잠재력을 잠금 해제한다. 잠재력을 잠금 해제한다.\n이는 협업의 중요성을 강조한다.';
    const result = runToegoBrowser({ text });
    const review = makeReview([{ ...rows[0], text }], result);
    expect(review.counts.B).toBe(3);
    expect(review.advisories).toHaveLength(0);
    expect(review.cards.map(c => c.advisories?.map(a => a.check))).toEqual([['semantic'], ['semantic'], ['rhetoric']]);
    expect(review.cards.every(c => c.target && c.replacement === undefined)).toBe(true);
    expect(result).toMatchObject({ prose: { counts: { B: 3 } }, semantic: { count: 2 }, rhetoric: { counts: { B: 1 } } });
  });
  it('유니코드 줄 구분자 뒤의 카드와 원문 위치는 같은 줄을 가리킨다', () => {
    const text = '안내 사항\u2028😀 잠재력을 잠금 해제한다. 이는 협업의 중요성을 강조한다.';
    const review = makeReview([{ ...rows[0], text }], runToegoBrowser({ text }));
    expect(review.cards.map(c => [c.line, c.col])).toEqual([[2, 8], [2, 17]]);
  });
  it('같은 위치에서도 출처가 다른 안내는 독립 카드이며 바꾸기를 제공하지 않는다', () => {
    const text = '잠재력을 잠금 해제한다.';
    const result = runToegoBrowser({ text });
    if (!result.semantic?.ok || !result.rhetoric?.ok) throw new Error('Public sections are required');
    const [hit] = result.semantic.hits;
    result.rhetoric.hits = [hit.sourceRule, 'other'].map(sourceRule => ({
      ...hit, sourceRule, grade: 'B', alt: '', family: 'example', rule: sourceRule,
    }));
    result.rhetoric.counts.B = 2;
    const review = makeReview([{ ...rows[0], text }], result);
    expect(review.counts.B).toBe(2);
    expect(review.cards[0].advisories?.map(a => a.check)).toEqual(['semantic', 'rhetoric']);
    expect(review.advisories).toHaveLength(1);
    expect(review.advisories[0]).not.toHaveProperty('target');
    expect(review.advisories[0]).not.toHaveProperty('replacement');
  });
  it('문체와 새 검사 목록이 잘리면 요약은 실제로 표시한 카드만 센다', () => {
    const text = Array(501).fill('이는 협업의 중요성을 강조한다.').join('\n');
    const result = runToegoBrowser({ text });
    const review = makeReview([{ ...rows[0], text }], result);
    expect(review.counts.B).toBe(500);
    expect(review.displayedOnly).toBe(true);
    expect(result).toMatchObject({ prose: { counts: { B: 501 } }, rhetoric: { counts: { B: 501 } } });
  });
  it('의존 명사 수는 문맥을 확인하도록 안내하고 바꾸기를 주지 않는다', () => {
    const text = '공사장에 살수 차량을 배치한다.\n할수 있다.\n할수박';
    const { cards } = makeReview([{ ...rows[0], text }], runToegoBrowser({ text, genre: 'general' }));
    expect(cards.some(c => c.piece === '살수')).toBe(true);
    expect(cards.some(c => c.piece === '할수')).toBe(true);
    expect(cards.filter(c => c.check === 'spacing').map(c => c.replacement)).toEqual([undefined, undefined]);
  });
  it('167,000자 한 문단의 마침표 500곳을 같은 위치 대응표로 변환한다', () => {
    const text = '설명 '.repeat(55_000) + ' 다 .'.repeat(500);
    const started = performance.now();
    const result = runToegoBrowser({ text, genre: 'general' });
    const checked = performance.now();
    const { cards } = makeReview([{ ...rows[0], text }], result, text);
    const elapsed = performance.now() - checked;
    console.info(`chars=${text.length} cards=${cards.length} engineMs=${Math.round(checked - started)} mappingMs=${Math.round(elapsed)}`);
    expect(cards).toHaveLength(500);
    expect(cards.at(-1)?.target).toMatchObject({ at: 166_997, length: 3 });
    expect(elapsed).toBeLessThan(1000);
  });
  it('빈 문단·구역·중첩 셀을 유지하고 반복 표현의 둘째 위치를 코드포인트로 찾는다', () => {
    const text = joinParagraphs(rows);
    expect(text).toBe('끝이다 .\n\n첫줄\r\n😀끝이다 .');
    const review = makeReview(rows, runToegoBrowser({ text, genre: 'general' }));
    const card = review.cards.at(-1)!;
    expect(card.piece).toBe('다 .');
    expect(card.replacement).toBe('다.');
    expect(card.target).toMatchObject({ loc: rows[2].loc, at: 7, length: 3 });
    expect(reviewRange(rows, 4, 7)).toBeNull();
    expect(review.counts).toEqual({ A: 2, B: 0, note: 0 });
  });
  it('앞 문단과 같은 문단의 이모지를 각각 한 자로 세고 서로게이트 쌍 안쪽은 거부한다', () => {
    const input = [{ ...rows[0], text: '😀😀' }, { ...rows[2], text: '😀끝이다 .\u2028😀끝이다 .' }];
    const text = joinParagraphs(input);
    const review = makeReview(input, runToegoBrowser({ text, genre: 'general' }));
    expect(review.cards.map(c => c.target?.at)).toEqual([3, 10]);
    expect(reviewRange(input, 5, 6)).toBeNull();
    expect(reviewRange(input, 6, 7)).toBeNull();
  });
  it('참고는 엔진 메모로만 세고 안내용 fix를 대체문으로 쓰지 않는다', () => {
    const p = [{ ...rows[0], text: '정보에 입각한 판단' }];
    const result = runToegoBrowser({ text: p[0].text, genre: 'legal' });
    result.prose.notes = [{ kind: 'note', text: '합성 참고' }];
    const review = makeReview(p, result);
    expect(review.counts.note).toBe(1);
    expect(review.cards[0].replacement).toBeUndefined();
  });
  it('카드가 잘려도 건수는 엔진이 센 전체 값이다', () => {
    const text = Array(1000).fill('끝이다 .').join('\n');
    const result = runToegoBrowser({ text, genre: 'general' });
    const review = makeReview([{ ...rows[0], text }], result);
    expect(review.limited).toBe(true);
    expect(review.cards.length).toBeLessThan(1000);
    expect(review.counts.A).toBe(1000);
  });
  it('returns the oversized-input error before reading any paragraph for coordinate mapping', () => {
    const text = '😀'.repeat(400_001);
    const result = runToegoBrowser({ text });
    expect(result.reason).toBe('40만 자 초과');
    const read = vi.fn(() => text);
    const row = { ...rows[0], get text() { return read(); } };
    expect(makeReview([row], result).message).toBe(result.reason);
    expect(read).not.toHaveBeenCalled();
  });
  it('멈춤 문구는 그대로 나오고 결과·참고는 비워진다', () => {
    const text = '900101-' + '1234567';
    const result = runToegoBrowser({ text });
    const review = makeReview([{ ...rows[0], text }], result);
    expect(review.message).toBe(result.error);
    expect(review.cards).toEqual([]);
    expect(review.counts).toEqual({ A: 0, B: 0, note: 0 });
  });
});
