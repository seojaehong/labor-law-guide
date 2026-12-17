import { expect, it } from 'vitest';
import { checkSemantic, compileSemanticPack } from '../../tools/k-labor/lib/prose/semantic.mjs';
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
    '입장료 이용료, 대관료, 사용료',
    '기본 이용료, 대관료, 사용료',
    '교통비 식비, 숙박비, 통신비',
  ].join('\n');
  const { punct } = checkNorms(text, { checks: ['punct'] });
  expect(punct.counts).toEqual({ A: 0, B: 4 });
  expect(punct.hits).toMatchObject([
    { line: 1, word: '경고 견책' }, { line: 2, word: '견책 감봉' },
    { line: 8, word: '입장료 이용료' }, { line: 10, word: '교통비 식비' },
  ]);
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

it('#37 requires a disciplinary title before suggesting a role change', () => {
  for (const title of ['# 징계양정 검토서', '징계 검토서']) {
    expect(prose('\n' + title + '\n피신고인은 출석함.')).toMatchObject([
      { line: 3, grade: 'B', word: '피신고인', fix: '대상자' },
    ]);
  }
  expect(prose('# 조사 보고서\n## 징계 검토\n피신고인이 출석함.')).toEqual([]);
  expect(prose('징계 여부를 검토함.\n피신고인이 출석함.')).toEqual([]);
  expect(prose('피신고인은 징계를 받음.')).toEqual([]);
});

it('#39 warns once at the second standalone marker per paragraph', () => {
  const text = [
    '다만 첫째다. 다만 둘째다. 다만 셋째다.', '',
    '다만 첫째다.', '다만, 둘째다.', '   ',
    '다만 하나다.', '', '다만 하나다. 하다만 일이다. 다만큼.',
    '- 다만 하나다.', '- 다만 하나다.',
  ].join('\r\n');
  expect(prose(text)).toMatchObject([
    { line: 1, word: '다만', grade: 'B' }, { line: 4, word: '다만', grade: 'B' },
  ]);
});

it('#40 warns about abstract legal references but allows descriptions', () => {
  const text = '두 모습이므로 구분한다.\n유형 B의 모습은 다음과 같다.\n창밖의 모습은 흐릿하다.';
  expect(prose(text)).toMatchObject([
    { line: 1, grade: 'B', rule: 'review-40' }, { line: 2, grade: 'B', rule: 'review-40' },
  ]);
  expect(prose(text, 'general')).toEqual([]);
});

it('#41 asks for the content behind numbered references', () => {
  const text = '앞의 두 사정이 중요하다.\n위 세 가지가 확인되었다.\n두 사정이 있다.\n위 표에 기재한 시간과 장소가 중요하다.';
  expect(prose(text)).toMatchObject([
    { line: 1, grade: 'B', rule: 'review-41' }, { line: 2, grade: 'B', rule: 'review-41' },
  ]);
});

it('#43 exempts a literal floor without silencing other concrete nouns', () => {
  const { pack, errors } = compileSemanticPack({
    format: 2, version: 'fixture',
    re: {
      rule: [proposal.semantic.R1Prefix + '(?P<adj>다른) (?P<noun>층|문)', ''],
      skip: ['^>', ''], quote: ['“[^”]*”', ''],
    },
    rules: [['rule', 'R1']], skip: 'skip', span: 'quote', except: null,
    anchor: ['noun'], allowBy: ['adj'], fragMax: 16, allow: {},
  });
  expect(errors).toBeUndefined();
  const text = '본관 다른 층 대회의실\n다른 문을 열었다.\n다른 층의 의미를 검토한다.';
  expect(checkSemantic(text, { pack }).hits).toEqual([
    { line: 2, tag: 'R1', frag: '다른 문' },
    { line: 3, tag: 'R1', frag: '다른 층' },
  ]);
});
