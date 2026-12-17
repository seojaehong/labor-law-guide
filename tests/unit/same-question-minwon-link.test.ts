// 민원마당은 수집하지 않는다. 사람이 직접 찾아볼 링크만 둔다.
import { expect, it } from 'vitest';
import { MINWON_FASTCOUNSEL_URL, minwonSearchHint } from '@/lib/same-question/minwon';

it('고용노동부 빠른인터넷상담 목록으로만 보낸다', () => {
  const u = new URL(MINWON_FASTCOUNSEL_URL);
  expect(u.protocol).toBe('https:');
  expect(u.hostname).toBe('www.moel.go.kr');
  expect(u.pathname).toBe('/minwon/fastcounsel/fastcounselList.do');
  expect(u.search).toBe('');
});

it('검색창에 넣을 주제어를 정해 둔 목록에서 가장 긴 것으로 고른다', () => {
  expect(minwonSearchHint('OOO 과장이 [연락처] 연차수당을 안 줘요')).toBe('연차수당');
  expect(minwonSearchHint('주휴수당 계산 방법이 궁금합니다')).toBe('주휴수당');
  expect(minwonSearchHint('육아휴직 중 퇴직금')).toBe('육아휴직');
  expect(minwonSearchHint('???')).toBeNull();
});
