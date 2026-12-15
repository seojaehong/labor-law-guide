import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';
import { describe, expect, it } from 'vitest';
import CollectedSourceBody, { collectedSourceText } from '@/components/CollectedSourceBody';
import { answerLead, interpretationSections } from '@/lib/interpretation-sections';
import { blockCopyText } from '@/lib/interpretation-block-copy';

const sentence = '이 경우에는 해당 사업장의 근무 조건을 확인해야 합니다.';
const footer = '\r\n---\r\n> [원문 링크](https://example.org/source)';
const admin = (holding_points: string, summary = '어떤 기준을 적용하나요?') => ({ summary, holding_points });
const molab = (answer_summary: string, inquiry_summary = '질문', full_text: string | null = null) =>
  ({ inquiry_summary, answer_summary, full_text });

function rendered(text: string): string {
  function read(node: DefaultTreeAdapterMap['node']): string {
    if ('value' in node) return node.value;
    return 'childNodes' in node ? node.childNodes.map(read).join(' ') : '';
  }
  const html = renderToStaticMarkup(createElement(CollectedSourceBody, { text }));
  return read(parseFragment(html)).replace(/\s+/gu, ' ').trim();
}

describe('whole interpretation fields', () => {
  it('hides a real 1,500-character prefix and preserves the entire answer including its footer', () => {
    const question = '질의 원문을 그대로 유지합니다. '.repeat(100);
    const summary = question.slice(0, 1500);
    const detail = ['【질 의】', question, '【회 시】', sentence, '【이 유】', '추가 근거'].join('\n');
    expect(summary).toHaveLength(1500);
    expect(interpretationSections(admin(detail + footer, summary))).toMatchObject({
      lead: sentence, inquiry: '', answer: detail + footer, body: '',
    });
    const changed = summary.slice(0, 700) + '변' + summary.slice(701);
    expect(interpretationSections(admin(detail, changed)).inquiry).toBe(changed);
  });

  it('compares rendered text and removes only terminal source links from the comparison', () => {
    const detail = '앞 문단\n\n절차 &amp; 확인\n\n뒷 문단';
    const summary = '절차 & 확인' + footer;
    expect(interpretationSections(admin(detail, summary)).inquiry).toBe('');
    // Markdown emphasis changes the stored words, so both fields stay (삼각검수 3바퀴).
    const emphasized = '앞 문단\n\n**절차** &amp; 확인\n\n뒷 문단';
    expect(interpretationSections(admin(emphasized, summary)).inquiry).toBe(summary);
    const note = summary + ' (단, 시행일 이후 폐지)';
    expect(interpretationSections(admin(detail, note)).inquiry).toBe(note);
  });

  it.each([
    '<!-- ' + sentence + ' -->',
    '<style>' + sentence,
    '<div title="' + sentence + '">다른 내용</div>',
    '[다른 내용](https://example.org "' + sentence + '")',
  ])('keeps questions that only occur in non-visible text %#', (hidden) => {
    expect(interpretationSections(admin(hidden, sentence))).toMatchObject({
      inquiry: sentence, answer: hidden, lead: null,
    });
  });

  it('only removes the question on a tie and never absorbs a shorter answer', () => {
    expect(interpretationSections(admin(sentence, sentence))).toMatchObject({
      lead: null, inquiry: '', answer: sentence, answerExportTitle: '질의 요지',
    });
    const detail = sentence.replace(' ', '\n ') + footer;
    expect(interpretationSections(admin(detail, sentence))).toMatchObject({
      lead: null, inquiry: '', answer: detail, answerExportTitle: '회시 요지',
    });
    const longer = '질문\n' + sentence;
    expect(interpretationSections(admin(sentence, longer))).toMatchObject({
      lead: null, inquiry: longer, answer: sentence,
    });
  });

  it('keeps all MOLAB fields, even when repeated, and never promotes the full text', () => {
    const full = '[질의요지]\n질의\n[회답]\n' + sentence + footer;
    expect(interpretationSections(molab(sentence, '질의', full))).toMatchObject({
      lead: sentence, inquiry: '질의', answer: sentence, body: full,
    });
    expect(interpretationSections(molab(sentence, sentence, full))).toMatchObject({
      lead: null, inquiry: sentence, answer: sentence, body: full, answerExportTitle: null,
    });
    expect(answerLead(molab('', '문의', full))).toEqual({ lead: null, reason: 'no_answer' });
  });

  it('does not let a heading in the inquiry override a separate answer or bypass visibility', () => {
    const summary = '[질의] 문의합니다.\r\n[회답] ' + sentence;
    expect(answerLead(admin('별도로 검토할 사항임', summary)).lead).toBeNull();
    expect(interpretationSections(admin(footer, summary))).toMatchObject({
      lead: null, inquiry: summary, answer: footer,
    });
    expect(answerLead(admin('일자 2010-08-17 [질의] 문의 [회시] ' + sentence)).lead).toBeNull();
  });
});

describe('first complete answer sentence', () => {
  it.each([
    '근로시간(위임.위탁에 관한 설명임. 추가 조건이 있음.)에 따라 달라집니다.',
    '해당 근로자 김○철의 임.직원 해당 여부를 확인합니다.',
    '2006. 10. 12.부터 인정함.',
    '-5도 이하일 때만 이 근무 기준을 적용합니다.',
    '𠀀'.repeat(298) + '다.',
  ])('shows the entire sentence only when the rendered answer contains it %#', (text) => {
    const row = admin('【회 시】\n1. ' + text + ' 다음 설명입니다.');
    const result = answerLead(row);
    expect(result).toEqual({ lead: text, reason: 'shown' });
    expect(rendered(row.holding_points)).toContain(result.lead);
    expect(rendered(row.summary)).not.toContain(result.lead);
  });

  it('recognizes the next bullet after a completed MOLAB sentence', () => {
    expect(answerLead(molab('○ ' + sentence + '○ 다음 설명')).lead).toBe(sentence);
    expect(answerLead(molab('○ ' + sentence.slice(0, -1) + '○ 다음 설명')).lead).toBeNull();
  });

  it('decodes entities, removes annotations, and detects a repetition after rendering', () => {
    const raw = '<law_cite ref="name">사업장</law_cite> &amp; 근무 조건을 다시 확인해야 합니다.';
    const lead = '사업장 & 근무 조건을 다시 확인해야 합니다.';
    expect(answerLead(molab(raw))).toEqual({ lead, reason: 'shown' });
    expect(answerLead(molab(raw, '문의 **사업장** & 근무 조건을 다시 확인해야 합니다. 맞나요?')))
      .toEqual({ lead: null, reason: 'in_inquiry' });
  });

  it.each([
    ['짧음. ' + sentence, 'length'],
    ['가'.repeat(299) + '다.', 'length'],
    ['가. 귀 질의1)에 대하여○ ' + sentence, 'next_item'],
    ['1. 첫 항목에는 문장 끝이 없음\n② ' + sentence, 'line_break'],
    ['기존 &#39;설명임.&#39;은 적용하지 않습니다.', 'quotation'],
    ['기존 “가능함. 다만 「예외임.」이라고 봄.”이라는 설명은 폐기됨.', 'quotation'],
    ['<A사>가 제시한 기준을 적용하여 확인합니다.', 'angle_bracket'],
    ['설명 &lt;A사&gt;가 제시한 기준을 적용하여 확인합니다.', 'angle_bracket'],
    ['기준은 해당 사업장의 별표 다. 항에 따릅니다.', 'item_reference'],
    ['<!--\n[회시]\n' + sentence + '\n-->', 'comment'],
    ['**사업장**의 적용 기준을 다시 확인해야 합니다.', 'not_in_answer'],
    ['2006. 10. 12.부터 인정함.', 'not_in_answer'],
  ])('reports a stable reason for an uncertain candidate %#', (text, reason) => {
    expect(answerLead(admin(text))).toEqual({ lead: null, reason });
  });

  it.each([sentence + footer, '<!-- 질문 -->' + sentence, '1. **질문**\n2. A &amp; B', '<style>숨김</style>'])(
    'matches the actual sanitized Markdown renderer %#', (text) => {
      expect(collectedSourceText(text)).toBe(rendered(text));
    },
  );
});

it('preserves spacing inside a verbatim block, removing only blank lines around it', () => {
  const value = '\r\n  첫째  \n\n   둘째  \n';
  const el = {
    nodeType: 1, nodeName: 'DIV', nodeValue: null,
    childNodes: [{ nodeType: 3, nodeName: '#text', nodeValue: value, childNodes: [] }],
    getAttribute: (key: string) => key === 'data-export-verbatim' ? '' : null,
  };
  expect(blockCopyText(el)).toBe('  첫째  \n\n   둘째  ');
  expect(blockCopyText({ ...el, textContent: value })).toBe('  첫째  \n\n   둘째  ');
});

it('보이는 글은 같아도 저장된 글자가 다른 질의 칸은 숨기지 않는다(삼각검수 3바퀴)', () => {
  const cases: Array<[string, string]> = [
    ['2024. 10.12.부터 수당을 지급해야 합니까?', '2025. 10.12.부터 수당을 지급해야 합니까?'],
    ['회신 자료 (공식 원문 미확인)', '[회신 자료](https://ilabor.co.kr/abc)'],
    ['상여금을 지급 합니다.', '상여금을 <strong>지급</strong>합니다.'],
  ];
  for (const [summary, holding] of cases) {
    expect(interpretationSections(admin(holding, summary)).inquiry).toBe(summary);
  }
  const summary = '상여금을 지급해야 하나요?';
  expect(interpretationSections(admin('【질 의】\n' + summary + '\n【회 시】\n지급 대상임.', summary)).inquiry).toBe('');
});
