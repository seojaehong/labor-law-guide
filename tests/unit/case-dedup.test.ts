import { describe, expect, it } from 'vitest';
import { sentenceOverlapRatio } from '@/lib/holding-summary';
import { splitAtReason } from '@/components/decision-detail/ReasonFoldText';

describe('sentenceOverlapRatio', () => {
  it('counts sentences of the first text found verbatim in the second, ignoring spaces', () => {
    const summary = '원고의 청구를 모두 기각한 사례이다. 전소의 소송물은 연출계약 해지에 따른 원상회복이다. 짧은 문장.';
    const points = '전소의 소송물은 연출계약 해지에 따른   원상회복이다.\n원고의 청구를 모두 기각한 사례이다.';
    expect(sentenceOverlapRatio(summary, points)).toBe(1);
  });

  it('returns 0 when nothing overlaps or either side is empty', () => {
    expect(sentenceOverlapRatio('완전히 다른 내용의 정리 문장입니다', '전혀 겹치지 않는 다른 정리 글입니다')).toBe(0);
    expect(sentenceOverlapRatio('', '아무 글')).toBe(0);
    expect(sentenceOverlapRatio('문장이 충분히 길어서 세어지는 경우', '')).toBe(0);
  });

  it('gives a partial ratio when only some sentences repeat', () => {
    const summary = '첫째 문장은 아래 정리본에 그대로 있다. 둘째 문장은 위에만 있고 아래에는 없다.';
    const points = '첫째 문장은 아래 정리본에 그대로 있다. 그 밖의 정리.';
    expect(sentenceOverlapRatio(summary, points)).toBe(0.5);
  });
});

describe('splitAtReason', () => {
  const reason = '1. 기초사실\n가. 원고는 피고 회사에 입사하였다.\n2. 판단\n가. 해고의 정당성에 관하여 본다. 원고의 청구는 이유 없다.';
  it('splits the visible text where the reason starts, keeping every character', () => {
    const text = `주문\n원고의 청구를 기각한다.\n\n이유\n${reason}`;
    const split = splitAtReason(text, reason);
    expect(split).not.toBeNull();
    expect(split![1]).toBe(reason);
    expect(split![0] + split![1]).toBe(text);
  });

  it('folds a whole section when the section text is the reason', () => {
    expect(splitAtReason(reason, reason)).toEqual(['', reason]);
  });

  it('does not split when the reason is missing or too short', () => {
    expect(splitAtReason('다른 글자', reason)).toBeNull();
    expect(splitAtReason('짧은 이유', '짧은 이유')).toBeNull();
  });
});
