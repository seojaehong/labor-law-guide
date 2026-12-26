import { describe, expect, it } from 'vitest';
import { minwonSearchHint } from '../../src/lib/same-question/minwon';
import { representativeQuestion } from '../../src/lib/same-question/representative';

describe('대표 질문 예시', () => {
  it('민원 내용이 아닌 미리 작성한 문구만 반환한다', () => {
    const result = representativeQuestion(minwonSearchHint('가상회사 직원 김예시 연장근로 문의'));
    expect(result).toBe('월급에 포함된 고정 연장수당은 어떻게 확인하나요?');
    expect(result).not.toMatch(/가상회사|김예시/);
  });
  it('더 구체적인 주제를 먼저 매칭한다', () => {
    expect(representativeQuestion(minwonSearchHint('연차수당이 궁금해요'))).toBe('쓰지 못한 연차는 언제 수당으로 받을 수 있나요?');
  });
  it('미등록 주제의 질문은 표시하지 않는다', () => {
    for (const value of [null, '산재', '가상회사', '__proto__']) {
      expect(representativeQuestion(value)).toBeNull();
    }
  });
});
