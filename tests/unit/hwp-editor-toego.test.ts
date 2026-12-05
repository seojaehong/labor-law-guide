import { describe, expect, it } from 'vitest';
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
  it('멈춤 문구는 그대로 나오고 결과·참고는 비워진다', () => {
    const text = '900101-' + '1234567';
    const result = runToegoBrowser({ text });
    const review = makeReview([{ ...rows[0], text }], result);
    expect(review.message).toBe(result.error);
    expect(review.cards).toEqual([]);
    expect(review.counts).toEqual({ A: 0, B: 0, note: 0 });
  });
});
