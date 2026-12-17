import { expect, it } from 'vitest';
import { checkProse } from '../../tools/k-labor/lib/prose/check.mjs';
import proposal from '../../evaluation/toego_261217/pack_patch.json';
import { checkNorms } from '../../tools/k-labor/lib/prose/norms.mjs';

it('#44 exempts the standalone noun but retains verb endings', () => {
  const text = [
    '기업 이미지 제고, 수출량 증가, 고용 확대',
    '기록을 남기고, 결과를 알림.',
    '문제를 제기하고, 답을 기다림.',
  ].join('\n');
  const { comma } = checkNorms(text, { checks: ['comma'] });
  expect(comma.hits.map((h: { line: number }) => h.line)).toEqual([2, 3]);
});

it('#38 flags a missing separator only between parallel items', () => {
  const text = [
    '경고 견책, 감봉, 정직, 해고',
    '징계 종류는 견책 감봉, 정직, 해고 등이다.',
    '경고, 견책, 감봉, 정직, 해고',
    '기업 이미지 제고, 수출량 증가, 고용 확대',
    '서면 경고, 감봉, 정직',
    '“경고 견책, 감봉, 정직”',
    '경고 견책, 감봉',
  ].join('\n');
  const { punct } = checkNorms(text, { checks: ['punct'] });
  expect(punct.counts).toEqual({ A: 0, B: 2 });
  expect(punct.hits).toMatchObject([{ line: 1, word: '경고 견책' }, { line: 2, word: '견책 감봉' }]);
});

it('#46 limits awkward endings to the end of a list item', () => {
  const text = [
    '내용을 확인할 것.',
    '- 내용을 확인할 것.',
    '* 기록을 보관할 것을 권함',
    '1. 문서를 작성한 것(근거 자료).',
    '2) 문서를 확인할 것을 권함에 따라 수정함.',
    '- 자료를 제출할 것',
    '  이라고 적었음.',
    '> - 기록을 보관할 것',
    '~~~', '- 자료를 제출할 것', '~~~',
  ].join('\n');
  const { listEnd } = checkNorms(text, { checks: ['listEnd'] });
  expect(listEnd.counts).toEqual({ A: 0, B: 3 });
  expect(listEnd.hits).toMatchObject([
    { line: 2, word: '할 것' }, { line: 3, word: '할 것을 권함' }, { line: 4, word: '한 것' },
  ]);
});

function prose(text: string, genre = 'legal') {
  const pack = { pack: 'fixture', private: true, rules: proposal.rules };
  const result = checkProse(text, { packs: [pack], genre, allowFull: true, detail: 'full' });
  expect(result.incomplete).toBeUndefined();
  expect(result.counts.A).toBe(0);
  return result.hits;
}

it('#36 separates fact review narration from other sections', () => {
  const sample = '저희는 출근 기록을 다시 세어 결근 일수를 확인하였음.';
  expect(prose(sample)).toMatchObject([{ grade: 'B', rule: 'review-36' }]);
  const text = [
    '# 보고서', '## 1. 사실관계', sample, '저희가 두 표를 대조하였음.',
    '저희는 일수를 확인하였음.', '기록을 확인하였음.', '저희는 자리에 있었음.',
    '## 검토 절차', sample,
  ].join('\n');
  expect(prose(text).map((h: { line: number }) => h.line)).toEqual([3, 4, 5]);
  expect(prose(sample, 'general')).toEqual([]);
});
