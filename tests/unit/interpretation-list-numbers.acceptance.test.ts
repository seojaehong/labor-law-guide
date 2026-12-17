import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';
import CollectedSourceBody from '@/components/CollectedSourceBody';
import { blockCopyText, blockMarkdown } from '@/lib/interpretation-block-copy';
import {
  buildFullText, collectNodeText, splitExportBlocks, toMarkdown,
  type ExportMeta, type ExportNode,
} from '@/lib/decision-export';

const f1 = {"id": "근로복지과-2485", "title": "임금이 아닌 경영성과금의 경우 퇴직연금제도 부담금 납부가능 여부 등", "doc_number": "근로복지과-2485", "decision_date": "2013-07-17", "keywords_matched": ["행정해석", "임금", "임금"], "summary": "1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 경영성과금(인센티브)을 확정기여형(DC형)의 사용자 부담금으로 추가 납부 가능하다는 행정해석(퇴직급여보장팀-3846, 2006.10.12.)이 있는데\n - 확정급여형(DB형)과 확정기여형(DC형)을 모두 도입하여 임직원들에게 선택할 수 있도록 제도를 운영하는 경우에도 동 행정해석을 적용할 수 있는지 아니면 DC형 제도를 도입한 경우에만 적용되는 것인지\n 2. 확정급여형(DB형), 확정기여형(DC형) 및 혼합형 퇴직연금제도를 모두 설정한 사업장에서 DB형과 DC형 규약에서 정한 급여수준을 혼합형 퇴직연금 규약에서 달리 정할 수 있는지\n 3. 확정기여형(DC형)에서 한명의 근로자가 복수의 퇴직연금사업자에게 DC형으로 가입할 수 있는지", "holding_points": "【질 의】\n 1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 경영성과금(인센티브)을 확정기여형(DC형)의 사용자 부담금으로 추가 납부 가능하다는 행정해석(퇴직급여보장팀-3846, 2006.10.12.)이 있는데\n - 확정급여형(DB형)과 확정기여형(DC형)을 모두 도입하여 임직원들에게 선택할 수 있도록 제도를 운영하는 경우에도 동 행정해석을 적용할 수 있는지 아니면 DC형 제도를 도입한 경우에만 적용되는 것인지\n 2. 확정급여형(DB형), 확정기여형(DC형) 및 혼합형 퇴직연금제도를 모두 설정한 사업장에서 DB형과 DC형 규약에서 정한 급여수준을 혼합형 퇴직연금 규약에서 달리 정할 수 있는지\n 3. 확정기여형(DC형)에서 한명의 근로자가 복수의 퇴직연금사업자에게 DC형으로 가입할 수 있는지\n 【회 시】\n 1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 소위 경영성과금은 근로자에게 직접 지급하더라도 특별한 사정이 없는 한 임금으로 보기 어려우므로, 이를 근로자에게 직접 지급하든(DB형) 부담금 형태로 납부하든(DC형) 근로자 수급권 측면에서는 문제가 없을 것입니다.\n - 그러므로 확정급여형(DB형) 및 확정기여형(DC형) 제도 중 어느 하나를 가입자가 자유로이 선택할 수 있도록 설정되어 있고, 정기적으로 납부해야 하는 부담금 이외에 별도로 경영성과금 등을 부담금으로 추가 납부할 수 있다는 사항을 퇴직연금규약에 명시한 경우라면\n - 퇴직급여 제도를 선택하는 것과 함께 경영성과금의 지급방법도 선택하는 것으로 볼 수 있으므로 상기 행정해석은 확정기여형(DC형) 제도를 도입한 경우에만 적용되는 것은 아닙니다.\n 2. 근로자퇴직급여 보장법 제6조에 따라 가입자에 대해 둘 이상의 퇴직연금제도를 설정코자 하는 경우에는 DB형 및 DC형에 동시에 가입하면서 각각의 규약에서 정한 급여수준에 혼합비율을 정하는 것에 불과하므로\n - 혼합형의 급여와 부담금 수준은 DB형 및 DC형에서 설정하고 있는 급여 및 부담금 수준과 동일하게 정하여야 할 것입니다.\n 3. 퇴직급여의 안정적인 축적(연간 임금총액의 12분의 1 이상 납부여부 확인) 및 원천징수 의무자(퇴직연금사업자)의 업무처리 등을 고려할 때 가입자별로 하나의 퇴직연금사업자를 선택하는 것이 바람직함을 알려드립니다.\n 육아기 근로시간 단축 근로자의 연차유급휴가 부여 \n 어린이급식관리지원센터의 운영을 위탁하는 경우, 위탁계약기간에 맞추어 3년의 기간을 정하여 근로계약을 한 경우라면 2년을 초과하여 기간제근로자로 사용할 수 있다\n---\n> [원문 링크](https://ilabor.co.kr/main/sub04_02_01.php?sid=16345)", "url": null, "original_url": null};

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];

const attr = (e: Element, key: string) =>
  e.attrs.find(a => a.name === key)?.value;

// S1과 같은 방식으로 파싱한 노드를 복사·내보내기 함수에 전달한다.
function node(n: Node): ExportNode {
  if ('value' in n) {
    return {
      nodeType: 3,
      nodeName: '#text',
      nodeValue: n.value,
      childNodes: [],
    };
  }

  if (!('tagName' in n)) {
    return {
      nodeType: 8,
      nodeName: '#comment',
      nodeValue: null,
      childNodes: [],
    };
  }

  return {
    nodeType: 1,
    nodeName: n.tagName.toUpperCase(),
    nodeValue: null,
    childNodes: n.childNodes.map(node),
    getAttribute: key => attr(n, key) ?? null,
  };
}

// 화면의 기본 목록 표지는 글자 노드에 없다.
// 복사 결과를 참조하지 않고 각 목록의 시작값과 직계 항목의
// 지정값을 따라 브라우저가 표시하는 번호를 독립적으로 읽는다.
function screen(n: Node): string {
  if ('value' in n) return n.value;

  if (
    !('tagName' in n) ||
    attr(n, 'hidden') !== undefined ||
    attr(n, 'class')?.split(/\s+/u).includes('sr-only')
  ) {
    return '';
  }

  if (n.tagName === 'br') return '\n';

  if (n.tagName === 'ol' || n.tagName === 'ul') {
    let next = Number(attr(n, 'start') ?? 1);

    const noMarker = (e: Element) =>
      /list-style(?:-type)?:\s*none/u.test(attr(e, 'style') ?? '') ||
      attr(e, 'class')?.split(/\s+/u).includes('list-none');

    let result = '\n';

    for (const li of n.childNodes) {
      if (!('tagName' in li) || li.tagName !== 'li') continue;

      const value = Number(attr(li, 'value') ?? next);
      next = value + 1;

      const marker = n.tagName === 'ol'
        ? String(value) + '. '
        : '• ';

      if (!noMarker(n) && !noMarker(li)) result += marker;

      result += li.childNodes.map(screen).join('').trim() + '\n';
    }

    return result;
  }

  const body = n.childNodes.map(screen).join('');

  return /^(p|div|h[1-6]|blockquote)$/u.test(n.tagName)
    ? '\n' + body + '\n'
    : body;
}

// S1의 회시 칸 역할과 제목을 사용한다.
// 질의까지 포함하는 holding_points를 한 칸에 그대로 렌더한다.
function render(text: string) {
  const html = renderToStaticMarkup(
    createElement(
      'div',
      {
        'data-export': 'section summary',
        'data-export-title': '회시 요지',
      },
      createElement(CollectedSourceBody, {
        text,
        anchorScope: 'answer',
      }),
    ),
  );

  const [cell] = parseFragment(html, {
    sourceCodeLocationInfo: true,
  }).childNodes;

  if (!cell || !('tagName' in cell)) {
    throw new Error('회시 칸이 없습니다.');
  }

  const visible = screen(cell)
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean)
    .join('\n');

  return { cell, visible, el: node(cell), html };
}

const source = f1.holding_points;

const meta: ExportMeta = {
  id: f1.id,
  kind: 'interpretation',
  title: f1.title,
  court: '고용노동부',
  date: f1.decision_date,
  caseNumber: f1.doc_number,
  sourceUrl: f1.url,
  pageUrl: 'https://example.org/interpretations/' + encodeURIComponent(f1.id),
  textKind: '원문',
};

function copy(el: ExportNode): string {
  return blockMarkdown({
    heading: '회시 요지',
    text: blockCopyText(el),
    docNumber: f1.doc_number,
    date: f1.decision_date,
    url: meta.pageUrl,
  });
}

// 질의와 회시가 같은 말로 시작하므로 표제 뒤의 실제 문장과
// 번호를 함께 대조한다.
const firstAnswer = source
  .split('【회 시】')[1]!
  .trim()
  .split('\n')[0]!
  .slice(3);

function checkNumbers(text: string, label: string): void {
  const parts = text.split('【회 시】');

  expect.soft(parts, label).toHaveLength(2);

  const numbers = (s: string) =>
    Array.from(
      s.matchAll(/^[ \t]*(\d+\.)[ \t]+/gmu),
      m => m[1],
    );

  expect.soft(numbers(parts[0] ?? ''), label + ' 질의')
    .toEqual(['1.', '2.', '3.']);

  expect.soft(numbers(parts[1] ?? ''), label + ' 회시')
    .toEqual(['1.', '2.', '3.']);

  expect.soft(
    parts[1]?.trimStart().startsWith('1. ' + firstAnswer),
    label + ' 회시 첫 문장',
  ).toBe(true);
}

describe('행정해석 수집 본문의 목록 번호', () => {
  it('A1 근로복지과-2485 화면에서 회시 첫 항목은 1번이고 4번이 아니다', () => {
    const { visible } = render(source);
    const answer = visible.split('【회 시】')[1]?.trimStart();

    expect(answer).not.toMatch(/^4\./u);
    expect(answer?.startsWith('1. ' + firstAnswer)).toBe(true);
  });

  it('A2 칸 복사에서 질의와 회시가 각각 1·2·3으로 이어진다', () => {
    const { el } = render(source);

    checkNumbers(blockCopyText(el), '칸 본문');
    checkNumbers(copy(el), '출처 포함 칸 복사');
  });

  it('A3 전문 복사와 마크다운 내려받기 모두 회시 번호를 다시 시작한다', () => {
    const { cell, el } = render(source);

    const { sections, summaryOnly } = splitExportBlocks([{
      title: attr(cell, 'data-export-title')!,
      roles: attr(cell, 'data-export')!.split(/\s+/u),
      isAi: attr(cell, 'data-export-ai') === 'true',
      text: collectNodeText(el),
    }]);

    checkNumbers(
      buildFullText(meta, sections),
      '전문 복사',
    );

    checkNumbers(
      toMarkdown(
        meta,
        sections,
        summaryOnly,
        new Date('2026-12-16T00:00:00Z'),
      ),
      '마크다운 내려받기',
    );
  });

  it('A4 시작 번호, 건너뛴 번호, 반복 번호를 화면과 복사에 그대로 둔다', () => {
    for (const text of [
      '3. 봄\n4. 여름',
      '1. 봄\n2. 여름\n5. 가을',
      '1. 봄\n1. 여름\n1. 가을',
    ]) {
      const { visible, el } = render(text);

      expect.soft(visible, text).toBe(text);
      expect.soft(blockCopyText(el), text).toBe(text);
    }
  });

  it('A5 HTML 목록의 시작값과 항목 지정값을 따르고 그 다음 번호도 이어 간다', () => {
    const { visible, el } = render(
      '<ol start="3"><li>봄</li><li value="7">여름</li><li>가을</li></ol>',
    );

    expect(visible).toBe('3. 봄\n7. 여름\n8. 가을');
    expect(blockCopyText(el)).toBe('3. 봄\n7. 여름\n8. 가을');
  });

  it('A6 괄호 번호, 하위 목록, 두 글머리표의 화면과 복사 형식을 유지한다', () => {
    // 마크다운의 괄호 번호는 순서 목록으로 렌더된다.
    const round = render('1) 접수\n2) 완료');

    expect(round.visible).toBe('1. 접수\n2. 완료');
    expect(blockCopyText(round.el)).toBe('1. 접수\n2. 완료');

    // 하위 목록의 번호는 독립적으로 시작하고 복사할 때 들여쓴다.
    const nested = render(
      '1. 접수\n   1. 서류\n   2. 기한\n2. 완료',
    );

    expect(nested.visible).toBe('1. 접수\n1. 서류\n2. 기한\n2. 완료');
    expect(nested.html).toMatch(/<li>접수\s*<ol\b/u);

    expect(blockCopyText(nested.el))
      .toBe('1. 접수\n  1. 서류\n  2. 기한\n2. 완료');

    // 하이픈과 별표는 모두 글머리표 목록으로 표시된다.
    for (const text of [
      '- 서류\n- 기한',
      '* 서류\n* 기한',
    ]) {
      const { visible, el } = render(text);

      expect(visible).toBe('• 서류\n• 기한');
      expect(blockCopyText(el)).toBe('- 서류\n- 기한');
    }
  });

  it('A7 순차 목록 세 글의 화면 HTML과 번호 및 복사 글이 고정 문자열과 같다', () => {
    // 기준판을 불러오지 않는다.
    // 직접 적은 기대 문자열과 줄바꿈, 인라인 태그까지 비교한다.
    const open =
      '<div data-export="section summary" data-export-title="회시 요지">'
      + '<div class="reading-prose break-words [&amp;_p]:mb-4 [&amp;_li]:ml-4 [&amp;_ul&gt;li]:list-disc">'
      + '<ol style="list-style-type:decimal">\n';

    const close = '\n</ol></div></div>';

    const cases = [
      {
        text: '1. 하루',
        items: '<li>하루</li>',
        shown: '1. 하루',
        copied: '1. 하루',
      },
      {
        text: '1. 오전\n2. 오후',
        items: '<li>오전</li>\n<li>오후</li>',
        shown: '1. 오전\n2. 오후',
        copied: '1. 오전\n2. 오후',
      },
      {
        text: '1. **신청**\n2. 확인\n3. 지급',
        items: '<li><strong>신청</strong></li>\n<li>확인</li>\n<li>지급</li>',
        shown: '1. 신청\n2. 확인\n3. 지급',
        copied: '1. 신청\n2. 확인\n3. 지급',
      },
    ] as const;

    for (const { text, items, shown, copied } of cases) {
      const { html, visible, el } = render(text);

      expect.soft(html, text).toBe(open + items + close);
      expect.soft(visible, text).toBe(shown);
      expect.soft(blockCopyText(el), text).toBe(copied);
    }
  });

  it('A8 질의·회시 표제와 모든 문장을 원문 순서대로 보존한다', () => {
    // 목록 표지와 배치용 공백만 정리한다.
    // 날짜, 괄호, 문장 안의 숫자와 문장부호는 남긴다.
    const prose = (s: string) => s
      .replace(/^[ \t]*(?:\d+\.|[-*•])[ \t]+/gmu, '')
      .replace(/\s+/gu, ' ')
      .trim();

    // 명세에서 범위 밖으로 정한 뒤쪽의 다른 해석 제목은 제외한다.
    const expected = prose(
      source.split('\n 육아기 근로시간')[0]!,
    );

    const { visible, el } = render(source);

    expect(visible.split('\n')).toContain('【회 시】');

    for (const text of [
      visible,
      blockCopyText(el),
      collectNodeText(el),
    ]) {
      expect.soft(prose(text).slice(0, expected.length)).toBe(expected);
    }
  });
});

// 기준판 RED/GREEN 예상표 (실행하지 않음)
// RED   A1 · A2 · A3 · A4
// GREEN A5 · A6 · A7 · A8
