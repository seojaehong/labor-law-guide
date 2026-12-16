// @vitest-environment node
// tests/unit/interpretation-answer-up.acceptance.test.ts

import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';
import * as ts from 'typescript';
import { expect, it } from 'vitest';
import { interpretationSections } from '@/lib/interpretation-sections';
import DecisionExportBar from '@/components/decision-detail/DecisionExportBar';
import {
  buildFullText,
  buildSummaryText,
  splitExportBlocks,
  toJsonl,
  toMarkdown,
  type ExportMeta,
} from '@/lib/decision-export';

// S1의 고정 자료를 그대로 복사한다.
// f1은 합본, f4는 두 칸이 남는 admin 행, f5는 분리된 molab 행이다.
const f1 = {"id": "근로복지과-2485", "title": "임금이 아닌 경영성과금의 경우 퇴직연금제도 부담금 납부가능 여부 등", "doc_number": "근로복지과-2485", "decision_date": "2013-07-17", "keywords_matched": ["행정해석", "임금", "임금"], "summary": "1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 경영성과금(인센티브)을 확정기여형(DC형)의 사용자 부담금으로 추가 납부 가능하다는 행정해석(퇴직급여보장팀-3846, 2006.10.12.)이 있는데\n - 확정급여형(DB형)과 확정기여형(DC형)을 모두 도입하여 임직원들에게 선택할 수 있도록 제도를 운영하는 경우에도 동 행정해석을 적용할 수 있는지 아니면 DC형 제도를 도입한 경우에만 적용되는 것인지\n 2. 확정급여형(DB형), 확정기여형(DC형) 및 혼합형 퇴직연금제도를 모두 설정한 사업장에서 DB형과 DC형 규약에서 정한 급여수준을 혼합형 퇴직연금 규약에서 달리 정할 수 있는지\n 3. 확정기여형(DC형)에서 한명의 근로자가 복수의 퇴직연금사업자에게 DC형으로 가입할 수 있는지", "holding_points": "【질 의】\n 1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 경영성과금(인센티브)을 확정기여형(DC형)의 사용자 부담금으로 추가 납부 가능하다는 행정해석(퇴직급여보장팀-3846, 2006.10.12.)이 있는데\n - 확정급여형(DB형)과 확정기여형(DC형)을 모두 도입하여 임직원들에게 선택할 수 있도록 제도를 운영하는 경우에도 동 행정해석을 적용할 수 있는지 아니면 DC형 제도를 도입한 경우에만 적용되는 것인지\n 2. 확정급여형(DB형), 확정기여형(DC형) 및 혼합형 퇴직연금제도를 모두 설정한 사업장에서 DB형과 DC형 규약에서 정한 급여수준을 혼합형 퇴직연금 규약에서 달리 정할 수 있는지\n 3. 확정기여형(DC형)에서 한명의 근로자가 복수의 퇴직연금사업자에게 DC형으로 가입할 수 있는지\n 【회 시】\n 1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 소위 경영성과금은 근로자에게 직접 지급하더라도 특별한 사정이 없는 한 임금으로 보기 어려우므로, 이를 근로자에게 직접 지급하든(DB형) 부담금 형태로 납부하든(DC형) 근로자 수급권 측면에서는 문제가 없을 것입니다.\n - 그러므로 확정급여형(DB형) 및 확정기여형(DC형) 제도 중 어느 하나를 가입자가 자유로이 선택할 수 있도록 설정되어 있고, 정기적으로 납부해야 하는 부담금 이외에 별도로 경영성과금 등을 부담금으로 추가 납부할 수 있다는 사항을 퇴직연금규약에 명시한 경우라면\n - 퇴직급여 제도를 선택하는 것과 함께 경영성과금의 지급방법도 선택하는 것으로 볼 수 있으므로 상기 행정해석은 확정기여형(DC형) 제도를 도입한 경우에만 적용되는 것은 아닙니다.\n 2. 근로자퇴직급여 보장법 제6조에 따라 가입자에 대해 둘 이상의 퇴직연금제도를 설정코자 하는 경우에는 DB형 및 DC형에 동시에 가입하면서 각각의 규약에서 정한 급여수준에 혼합비율을 정하는 것에 불과하므로\n - 혼합형의 급여와 부담금 수준은 DB형 및 DC형에서 설정하고 있는 급여 및 부담금 수준과 동일하게 정하여야 할 것입니다.\n 3. 퇴직급여의 안정적인 축적(연간 임금총액의 12분의 1 이상 납부여부 확인) 및 원천징수 의무자(퇴직연금사업자)의 업무처리 등을 고려할 때 가입자별로 하나의 퇴직연금사업자를 선택하는 것이 바람직함을 알려드립니다.\n 육아기 근로시간 단축 근로자의 연차유급휴가 부여 \n 어린이급식관리지원센터의 운영을 위탁하는 경우, 위탁계약기간에 맞추어 3년의 기간을 정하여 근로계약을 한 경우라면 2년을 초과하여 기간제근로자로 사용할 수 있다\n---\n> [원문 링크](https://ilabor.co.kr/main/sub04_02_01.php?sid=16345)", "url": null, "original_url": null};
const f4 = {"id": "실업68430-64", "title": "해고의 효력을 다투는 자에 대한 실업급여 수급자격인정시 서약서 징구여부 등은 인정된다.", "doc_number": "실업68430-64", "decision_date": "1996-09-16", "keywords_matched": ["행정해석", "해고", "임금", "4대보험", "해고", "복직", "부당해고", "급여", "실업급여"], "summary": "노동관서에 부당해고로 인한 복직처분을 원하는 진정서를 낸 경우에도 해고가 무효로 되어 원직복귀되면 지급받은 기본급여를 반환한다는 서약서를 징구해야 하는지 여부", "holding_points": "실업급여관련업무처리요령(고운 68430-320, \"96.6.29) 및 고용보험업무편람에서 『노동위원회, 법원 등에 해고의 효력을 다투는 경우』는 해고의 효력을 다투는 방법에 대한 예시이므로 지방노동관서에 부당해고로 인한 복직처분을 원하는 진정서를 제출하는 방법으로 해고의 부당성을 주장하는 경우에도 복직될 경우 지급받은 실업급여액을 반환한다는 서약서의 징구, 구직활동의무의 특례, 지급정지의 특례 등을 인정할 수 있을 것임.\n \n\n \n다만 서약서의 양식 등은 해고의 효력을 다투는 방법 등을 고려하여 일부 수정하여 사용할 수 있을 것이며, 진정서를 처리하는 근로감독과 등과의 유기적인 협조를 통하여 해고의 효력을 다투는 상황, 복직여부, 복직가능성 등을 계속 점검하여야 할 것임.", "url": null, "original_url": null};
const f5 = {"id": "ml_0ca9be16", "title": "114안내 재택근무요원이 근로자인지 여부", "case_number": "근기 68207-1940", "decision_date": "2000-06-27", "keywords_matched": [], "inquiry_summary": "○ ○○공사에서 114안내업무를 재택근무로 아웃소싱하고, 재택근무에 필요한 시설 및 장비.물품을 제공하고 일정한 근무시간대를 지정하여 재택근무를 하게 함.○ 근무조건- 지휘명령을 하지 않으나 기본임금을 매 시간급으로 산정 지급하고, 심야시간대에 50%의 가산급을 지급함.- 귀책사유로 근무를 하지 못하거나 예정된 업무를 처리하지 못한 시간은 임금을 지급하지 않음.- 재택근무자에게 월정급여에 공간사용료, 전기사용료, 통신요금을 지급함.- 근무시간대는 임의적으로 변경할 수 없음.- 주6일간 재택근무를 하며, 1일 5시간을 원칙으로 근무시간을 정해 근무함.", "answer_summary": "○ 근로기준법상 근로자라 함은 직업의 종류를 불문하고 사업 또는 사업장에 임금을 목적으로 근로를 제공하는 자를 말함.○ 당해 사안의 경우 구체적인 사실관계가 확인되지 아니하여 정확한 답변이 곤란하나, 귀 질의내용 및 계약서 내용 중 다음과 같은 점으로 보아 근로기준법상의 근로자로 봄이 타당하다고 사료됨.- 근무장소를 자택으로 지정하는 근로계약을 체결하여 출.퇴근 의무는 없으나 사용자에 의하여 근무시간이 지정되고 이에 구속되는 점- 업무수행에 필요한 시설과 장비를 제공받고 소정근로시간에 대한 기본급을 시간급 임금으로 지급하는 점- 근무를 소홀히 하는 경우 경고처분 등 징계조치 및 근로계약을 즉시 해지하는 점- 회사의 인사규정을 적용하고, 필요한 경우 근무형태의 변경이 가능한 점", "full_text": "[질의요지]\n○ ○○공사에서 114안내업무를 재택근무로 아웃소싱하고, 재택근무에 필요한 시설 및 장비.물품을 제공하고 일정한 근무시간대를 지정하여 재택근무를 하게 함.○ 근무조건- 지휘명령을 하지 않으나 기본임금을 매 시간급으로 산정 지급하고, 심야시간대에 50%의 가산급을 지급함.- 귀책사유로 근무를 하지 못하거나 예정된 업무를 처리하지 못한 시간은 임금을 지급하지 않음.- 재택근무자에게 월정급여에 공간사용료, 전기사용료, 통신요금을 지급함.- 근무시간대는 임의적으로 변경할 수 없음.- 주6일간 재택근무를 하며, 1일 5시간을 원칙으로 근무시간을 정해 근무함.\n\n[회답]\n○ 근로기준법상 근로자라 함은 직업의 종류를 불문하고 사업 또는 사업장에 임금을 목적으로 근로를 제공하는 자를 말함.○ 당해 사안의 경우 구체적인 사실관계가 확인되지 아니하여 정확한 답변이 곤란하나, 귀 질의내용 및 계약서 내용 중 다음과 같은 점으로 보아 근로기준법상의 근로자로 봄이 타당하다고 사료됨.- 근무장소를 자택으로 지정하는 근로계약을 체결하여 출.퇴근 의무는 없으나 사용자에 의하여 근무시간이 지정되고 이에 구속되는 점- 업무수행에 필요한 시설과 장비를 제공받고 소정근로시간에 대한 기본급을 시간급 임금으로 지급하는 점- 근무를 소홀히 하는 경우 경고처분 등 징계조치 및 근로계약을 즉시 해지하는 점- 회사의 인사규정을 적용하고, 필요한 경우 근무형태의 변경이 가능한 점", "url": "https://www.law.go.kr/LSW/cgmExpcInfoP.do?cgmExpcDatSeq=12844&ofiClsCd=350101"};

const meta: ExportMeta = {
  id: 'qa-s3',
  kind: 'interpretation',
  title: '내보내기 확인용 자료',
  court: '고용노동부',
  date: '2026-12-16',
  caseNumber: '시험-3',
  sourceUrl: null,
  pageUrl: 'https://example.org/interpretations/qa-s3',
  textKind: '원문',
};

type HtmlNode = DefaultTreeAdapterMap['node'];
type HtmlElement = DefaultTreeAdapterMap['element'];

// 브라우저 없이 정적 HTML에서 단추의 글자를 읽는다.
// 장식용 SVG는 단추 이름에 포함하지 않는다.
function textOf(node: HtmlNode): string {
  if ('value' in node) return node.value;
  if (!('childNodes' in node) || node.nodeName === 'svg') return '';

  return node.childNodes.map(textOf).join('');
}

function renderBar(compact?: boolean) {
  const props = { meta, hasSections: true, hasSummary: true };

  // 기본 동작 시험에서는 compact 속성 자체를 생략한다.
  const html = renderToStaticMarkup(
    createElement(
      DecisionExportBar,
      compact === undefined ? props : { ...props, compact },
    ),
  );

  const root = parseFragment(html);
  const buttons: HtmlElement[] = [];

  function visit(node: HtmlNode): void {
    if ('tagName' in node && node.tagName === 'button') {
      buttons.push(node);
    }

    if ('childNodes' in node) node.childNodes.forEach(visit);
  }

  visit(root);

  return {
    buttons,
    labels: buttons.map(button =>
      textOf(button).replace(/\s+/gu, ' ').trim(),
    ),
    text: textOf(root).replace(/\s+/gu, ' '),
  };
}

it('C1 서로 다른 질의와 회시가 모두 있는 molab 행만 회시를 먼저 표시한다', () => {
  // 분리된 두 요약과 별도 본문은 기존 저장 순서와 내용을 유지한다.
  expect(interpretationSections(f5)).toMatchObject({
    answerFirst: true,
    inquiry: f5.inquiry_summary,
    answer: f5.answer_summary,
    body: f5.full_text,
    answerExportTitle: '회시 요지',
    showDetailNotice: true,
  });

  // 합본을 다시 나누거나 회시를 앞으로 보내지 않는다.
  expect(interpretationSections(f1)).toMatchObject({
    answerFirst: false,
    inquiry: '',
    body: '',
    answer: expect.stringContaining(f1.holding_points.split('\n---')[0]!),
    answerExportTitle: '회시 요지',
    showDetailNotice: true,
  });

  // admin 행은 두 칸이 모두 남아 있어도 표시 순서를 바꾸지 않는다.
  expect(interpretationSections(f4)).toMatchObject({
    answerFirst: false,
    inquiry: f4.summary,
    answer: f4.holding_points,
    body: '',
    answerExportTitle: '회시 요지',
    showDetailNotice: true,
  });

  // 별도 본문의 유무는 회시 우선 표시 조건에 영향을 주지 않는다.
  expect(interpretationSections({ ...f5, full_text: null }))
    .toMatchObject({
      answerFirst: true,
      body: '',
    });

  // 같은 글이 양쪽에 저장된 경우 기존 중복 처리 규칙을 유지한다.
  expect(interpretationSections({
    ...f5,
    answer_summary: f5.inquiry_summary,
  })).toMatchObject({
    answerFirst: false,
    answerExportTitle: null,
    showDetailNotice: false,
  });

  // 한쪽이 없으면 별도 본문이 남아 있어도 순서를 바꾸지 않는다.
  for (const empty of [null, '', ' \n\t']) {
    expect(interpretationSections({
      ...f5,
      inquiry_summary: empty,
    })).toHaveProperty('answerFirst', false);

    expect(interpretationSections({
      ...f5,
      answer_summary: empty,
    })).toHaveProperty('answerFirst', false);
  }

  expect(interpretationSections({
    ...f5,
    inquiry_summary: null,
    answer_summary: null,
  })).toHaveProperty('answerFirst', false);
});

it('C2 compact를 생략하면 기존 단추 여섯 개가 같은 순서로 나온다', () => {
  const labels = [
    '전문 복사',
    '요지 복사',
    '인용 형식 복사',
    '선택 복사',
    '.md 내려받기',
    '.jsonl 내려받기',
  ];

  expect(renderBar().labels).toEqual(labels);
  expect(renderBar(false).labels).toEqual(labels);
});

it('C3 compact의 첫 화면에는 전체 복사와 접힌 더보기만 나온다', () => {
  const { buttons, labels, text } = renderBar(true);

  // 숨겨 둔 단추가 정적 마크업에 남아 있는 경우도 검출한다.
  expect(labels).toEqual(['전체 복사', '더보기']);

  expect(buttons[1]!.attrs).toContainEqual({
    name: 'aria-expanded',
    value: 'false',
  });

  // 접힌 상태에서는 내려받기 이름과 인용 안내 문장도 없어야 한다.
  expect(text).not.toContain('.jsonl');
  expect(text).not.toContain('인용 형식 복사');
});

function pageSource(
  route: 'interpretations' | 'cases' | 'decisions',
): string {
  return readFileSync(
    'src/app/' + route + '/[id]/page.tsx',
    'utf8',
  );
}

it('C4 행정해석에서 단추를 접고 DOM 순서를 유지한 채 회시를 먼저 표시한다', () => {
  const source = pageSource('interpretations');

  // 주석이나 import에 포함된 낱말을 실제 JSX로 오인하지 않도록 구문을 읽는다.
  const file = ts.createSourceFile(
    'page.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  const bars: ts.JsxAttributes[] = [];
  const groups: ts.JsxElement[] = [];

  function visit(node: ts.Node): void {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))
      && node.tagName.getText(file) === 'DecisionExportBar'
    ) {
      bars.push(node.attributes);
    }

    if (ts.isJsxElement(node)) groups.push(node);

    ts.forEachChild(node, visit);
  }

  visit(file);

  expect(bars).toHaveLength(1);

  // compact와 compact={true}를 모두 허용한다.
  expect(bars[0]!.properties.some(prop =>
    ts.isJsxAttribute(prop)
    && prop.name.getText(file) === 'compact'
    && (
      !prop.initializer
      || prop.initializer.getText(file).replace(/\s/g, '') === '{true}'
    ),
  )).toBe(true);

  // 같은 부모의 서로 다른 자식에서 실제 본문에 넘기는 값을 찾는다.
  // 제목 선언이나 변수 선언의 등장 순서는 DOM 순서의 증거로 쓰지 않는다.
  const content =
    /<CollectedSourceBody\b[^>]*?\btext\s*=\s*\{\s*(inquiry|answer|body)\s*\}/u;

  const cells = groups.map(group => ({
    parent: group.openingElement.attributes.getText(file),
    parts: group.children
      .map(child => child.getText(file))
      .filter(part => content.test(part)),
  })).find(group => group.parts.length === 3);

  if (!cells) {
    throw new Error('질의·회시·본문을 감싸는 공통 부모가 없습니다.');
  }

  // 화면 표시 순서가 달라져도 복사와 내보내기가 읽는 순서는 그대로다.
  expect(cells.parts.map(part => content.exec(part)?.[1])).toEqual([
    'inquiry',
    'answer',
    'body',
  ]);

  expect(cells.parent).toMatch(/\bflex\b/u);
  expect(cells.parent).toMatch(
    /\bflex-col\b|flexDirection\s*:\s*['"]column['"]/u,
  );

  // 회시 칸 자체에서 answerFirst가 참일 때 앞서는지 확인한다.
  // 인라인 스타일과 같은 효과의 순서 클래스를 모두 허용한다.
  const answer = cells.parts[1]!.replace(/\s+/gu, ' ');

  const inline =
    /\border\s*:\s*(?:\w+\.)?answerFirst\s*\?\s*-1\b/u;

  const style =
    /\banswerFirst\s*(?:\?|&&)\s*\(?\s*\{\s*order\s*:\s*-1\b/u;

  const classes =
    /\banswerFirst\s*(?:\?|&&)\s*['"\x60][^'"\x60]*(?:order-first\b|-order-1\b|order-\[-1\])/u;

  expect(
    [inline, style, classes].some(pattern => pattern.test(answer)),
    '회시 칸에 answerFirst 조건부 표시 순서가 필요합니다.',
  ).toBe(true);
});

it('C5 판례와 노동위 상세에서는 compact를 사용하지 않는다', () => {
  for (const route of ['cases', 'decisions'] as const) {
    expect(pageSource(route), route).not.toMatch(/\bcompact\b/u);
  }
});

it('C6 S1의 질의·회시·본문으로 네 내보내기 함수를 기존 서명대로 호출한다', () => {
  const info: ExportMeta = {
    ...meta,
    id: f5.id,
    title: f5.title,
    date: f5.decision_date,
    caseNumber: f5.case_number,
    sourceUrl: f5.url,
    pageUrl: 'https://yellowenvelope.kr/interpretations/' + f5.id,
  };

  // S1에서 고정한 칸 이름과 역할 및 DOM 순서를 재사용한다.
  const { sections, summary, summaryOnly } = splitExportBlocks([
    {
      title: '질의 요지',
      roles: ['section', 'summary'],
      isAi: false,
      text: f5.inquiry_summary,
    },
    {
      title: '회시 요지',
      roles: ['section', 'summary'],
      isAi: false,
      text: f5.answer_summary,
    },
    {
      title: '본문',
      roles: ['section'],
      isAi: false,
      text: f5.full_text,
    },
  ]);

  if (!summary) {
    throw new Error('S1의 molab 요지가 누락됐습니다.');
  }

  // 기존 인자 구성과 반환 타입을 확인한다.
  // 실행 시점의 함수 출력으로 새로운 기대값을 만들지 않는다.
  const full: string = buildFullText(info, sections);
  const brief: string = buildSummaryText(info, summary);

  const md: string = toMarkdown(
    info,
    sections,
    summaryOnly,
    new Date('2026-12-14T00:00:00Z'),
  );

  const jsonl: string = toJsonl(info, sections, summary);

  for (const output of [full, brief, md, jsonl]) {
    expect(output.trim()).not.toBe('');
  }

  // S1의 V3에서 요구한 molab 요지 보존 조건을 재사용한다.
  const record: { summary: unknown } = JSON.parse(jsonl);
  expect(record.summary).toBeTruthy();

  // 기준판과의 전체 바이트 비교는 기존 S1 수락 시험에서 담당한다.
});

/*
 * 변경 전 예상표 — 실행 결과가 아닌 명세 기준 예상
 *
 * C1  실패  answerFirst 반환 필드 추가 필요
 * C2  통과  기존 여섯 단추 유지
 * C3  실패  compact 접힘 상태 구현 필요
 * C4  실패  compact 전달 및 회시 표시 순서 적용 필요
 * C5  통과  판례·노동위 상세 변경 없음
 * C6  통과  기존 내보내기 함수 서명과 요지 보존
 */
