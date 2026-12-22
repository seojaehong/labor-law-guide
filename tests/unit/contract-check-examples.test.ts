import { expect, it } from 'vitest';
import { wageExamples } from '@/lib/contract-check/examples';

it('보기 시급과 기본급은 1월 1일에 새해 최저임금으로 바뀐다', () => {
  expect(wageExamples('20261231')).toEqual({ hourly: '예: 10,320', base: '예: 2,156,880' });
  expect(wageExamples('20270101')).toEqual({ hourly: '예: 10,700', base: '예: 2,236,300' });
});

it('장부에 없는 날짜와 서버 렌더링에서는 보기를 비운다', () => {
  expect(wageExamples('20280101')).toEqual({});
  expect(wageExamples('')).toEqual({});
});
