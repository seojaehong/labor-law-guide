// @vitest-environment node
// tests/unit/interpretation-jump-to-answer.acceptance.test.ts

import { readFileSync } from 'node:fs';
import * as ts from 'typescript';
import { expect, it } from 'vitest';
import { interpretationSections } from '@/lib/interpretation-sections';

// S3 C1의 합본, 두 칸이 남는 admin 행, 분리된 molab 행을 그대로 쓴다.
const f1 = {"id": "근로복지과-2485", "title": "임금이 아닌 경영성과금의 경우 퇴직연금제도 부담금 납부가능 여부 등", "doc_number": "근로복지과-2485", "decision_date": "2013-07-17", "keywords_matched": ["행정해석", "임금", "임금"], "summary": "1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 경영성과금(인센티브)을 확정기여형(DC형)의 사용자 부담금으로 추가 납부 가능하다는 행정해석(퇴직급여보장팀-3846, 2006.10.12.)이 있는데\n - 확정급여형(DB형)과 확정기여형(DC형)을 모두 도입하여 임직원들에게 선택할 수 있도록 제도를 운영하는 경우에도 동 행정해석을 적용할 수 있는지 아니면 DC형 제도를 도입한 경우에만 적용되는 것인지\n 2. 확정기여형(DC형), 확정급여형(DB형) 및 혼합형 퇴직연금제도를 모두 설정한 사업장에서 DB형과 DC형 규약에서 정한 급여수준을 혼합형 퇴직연금 규약에서 달리 정할 수 있는지\n 3. 확정기여형(DC형)에서 한명의 근로자가 복수의 퇴직연금사업자에게 DC형으로 가입할 수 있는지", "holding_points": "【질 의】\n 1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 경영성과금(인센티브)을 확정기여형(DC형)의 사용자 부담금으로 추가 납부 가능하다는 행정해석(퇴직급여보장팀-3846, 2006.10.12.)이 있는데\n - 확정급여형(DB형)과 확정기여형(DC형)을 모두 도입하여 임직원들에게 선택할 수 있도록 제도를 운영하는 경우에도 동 행정해석을 적용할 수 있는지 아니면 DC형 제도를 도입한 경우에만 적용되는 것인지\n 2. 확정기여형(DC형), 확정급여형(DB형) 및 혼합형 퇴직연금제도를 모두 설정한 사업장에서 DB형과 DC형 규약에서 정한 급여수준을 혼합형 퇴직연금 규약에서 달리 정할 수 있는지\n 3. 확정기여형(DC형)에서 한명의 근로자가 복수의 퇴직연금사업자에게 DC형으로 가입할 수 있는지\n 【회 시】\n 1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 소위 경영성과금은 근로자에게 직접 지급하더라도 특별한 사정이 없는 한 임금으로 보기 어려우므로, 이를 근로자에게 직접 지급하든(DB형) 부담금 형태로 납부하든(DC형) 근로자 수급권 측면에서는 문제가 없을 것입니다.\n - 그러므로 확정급여형(DB형) 및 확정기여형(DC형) 제도 중 어느 하나를 가입자가 자유로이 선택할 수 있도록 설정되어 있고, 정기적으로 납부해야 하는 부담금 이외에 별도로 경영성과금 등을 부담금으로 추가 납부할 수 있다는 사항을 퇴직연금규약에 명시한 경우라면\n - 위 행정해석은 확정기여형(DC형) 제도를 도입한 경우에만 적용되는 것은 아닙니다.\n 2. 근로자퇴직급여 보장법 제6조에 따라 가입자에 대해 둘 이상의 퇴직연금제도를 설정코자 하는 경우에는 DB형과 DC형에 동시에 가입하면서 각각의 규약에서 정한 급여수준에 혼합비율을 정하는 것에 불과하므로\n - 혼합형의 급여와 부담금 수준은 DB형 및 DC형에서 설정하고 있는 급여 및 부담금 수준과 동일하게 정하여야 할 것입니다.\n 3. 퇴직급여의 안정적인 축적(연간 임금총액의 12분의 1 이상 납부여부 확인) 및 원천징수 의무자(퇴직연금사업자)의 업무처리 등을 고려할 때 가입자별로 하나의 퇴직연금사업자를 선택하는 것이 바람직함을 알려드립니다.\n 육아기 근로시간 단축 근로자의 연차유급휴가 부여 \n 어린이급식관리지원센터의 운영을 위탁하는 경우, 위탁계약기간에 맞추어 3년의 기간을 정하여 근로계약을 한 경우라면 2년을 초과하여 기간제근로자로 사용할 수 있다\n---\n> [원문 링크](https://ilabor.co.kr/main/sub04_02_01.php?sid=16345)", "url": null, "original_url": null};
const f4 = {"id": "실업68430-64", "title": "해고의 효력을 다투는 자에 대한 실업급여 수급자격인정시 서약서 징구여부 등은 인정된다.", "doc_number": "실업68430-64", "decision_date": "1996-09-16", "keywords_matched": ["행정해석", "해고", "임금", "4대보험", "해고", "복직", "부당해고", "급여", "실업급여"], "summary": "노동관서에 부당해고로 인한 복직처분을 원하는 진정서를 낸 경우에도 해고가 무효로 되어 원직복귀되면 지급받은 기본급여를 반환한다는 서약서를 징구해야 하는지 여부", "holding_points": "실업급여관련업무처리요령(고운 68430-320, \"96.6.29) 및 고용보험업무편람에서 『노동위원회, 법원 등에 해고의 효력을 다투는 경우』는 해고의 효력을 다투는 방법에 대한 예시이므로 지방노동관서에 부당해고로 인한 복직처분을 원하는 진정서를 제출하는 방법으로 해고의 부당성을 주장하는 경우에도 복직될 경우 지급받은 실업급여액을 반환한다는 서약서의 징구, 구직활동의무의 특례, 지급정지의 특례 등을 인정할 수 있을 것임.\n \n\n \n다만 서약서의 양식 등은 해고의 효력을 다투는 방법 등을 고려하여 일부 수정하여 사용할 수 있을 것이며, 진정서를 처리하는 근로감독과 등과의 유기적인 협조를 통하여 해고의 효력을 다투는 상황, 복직여부, 복직가능성 등을 계속 점검하여야 할 것임.", "url": null, "original_url": null};
const f5 = {"id": "ml_0ca9be16", "title": "114안내 재택근무요원이 근로자인지 여부", "case_number": "근기 68207-1940", "decision_date": "2000-06-27", "keywords_matched": [], "inquiry_summary": "○ ○○공사에서 114안내업무를 재택근무로 아웃소싱하고, 재택근무에 필요한 시설 및 장비.물품을 제공하고 일정한 근무시간대를 지정하여 재택근무를 하게 함.○ 근무조건- 지휘명령을 하지 않으나 기본임금을 매 시간급으로 산정 지급하고, 심야시간대에 50%의 가산급을 지급함.- 귀책사유로 근무를 하지 못하거나 예정된 업무를 처리하지 못한 시간은 임금을 지급하지 않음.- 재택근무자에게 공간사용료, 전기세, 통신요금을 지급함.- 근무시간대는 임의적으로 변경할 수 없음.- 주6일간 재택근무를 하며, 1일 5시간을 원칙으로 근무함.", "answer_summary": "○ 근로기준법상 근로자라 함은 직업의 종류를 불문하고 사업 또는 사업장에 임금을 목적으로 근로를 제공하는 자를 말함.○ 당해 사안의 경우 구체적인 사실관계가 확인되지 아니하여 정확한 답변이 곤란하나, 귀 질의내용 및 계약서 내용 중 다음과 같은 점으로 보아 근로기준법상의 근로자로 봄이 타당하다고 사료됨.- 근무장소를 자택으로 지정하는 근로계약을 체결하여 출.퇴근 의무는 없으나 사용자에 의하여 근무시간이 지정되고 이에 구속되는 점- 업무수행에 필요한 시설과 장비를 제공받고 소정근로시간에 대한 기본급을 시간급 임금으로 지급하는 점- 근무를 소홀히 하는 경우 경고처분 등 징계조치 및 근로계약을 즉시 해지하는 점- 회사의 인사규정을 적용하고, 필요한 경우 근무형태의 변경이 가능한 점", "full_text": "[질의요지]\n○ ○○공사에서 114안내업무를 재택근무로 아웃소싱하고, 재택근무에 필요한 시설 및 장비.물품을 제공하고 일정한 근무시간대를 지정하여 재택근무를 하게 함.○ 근무조건- 지휘명령을 하지 않으나 기본임금을 매 시간급으로 산정 지급하고, 심야시간대에 50%의 가산급을 지급함.- 귀책사유로 근무를 하지 못하거나 예정된 업무를 처리하지 못한 시간은 임금을 지급하지 않음.- 재택근무자에게 공간사용료, 전기세, 통신요금을 지급함.- 근무시간대는 임의적으로 변경할 수 없음.- 주6일간 재택근무를 하며, 1일 5시간을 원칙으로 근무함.\n\n[회답]\n○ 근로기준법상 근로자라 함은 직업의 종류를 불문하고 사업 또는 사업장에 임금을 목적으로 근로를 제공하는 자를 말함.○ 당해 사안의 경우 구체적인 사실관계가 확인되지 아니하여 정확한 답변이 곤란하나, 귀 질의내용 및 계약서 내용 중 다음과 같은 점으로 보아 근로기준법상의 근로자로 봄이 타당하다고 사료됨.- 근무장소를 자택으로 지정하는 근로계약을 체결하여 출.퇴근 의무는 없으나 사용자에 의하여 근무시간이 지정되고 이에 구속되는 점- 업무수행에 필요한 시설과 장비를 제공받고 소정근로시간에 대한 기본급을 시간급 임금으로 지급하는 점- 근무를 소홀히 하는 경우 경고처분 등 징계조치 및 근로계약을 즉시 해지하는 점- 회사의 인사규정을 적용하고, 필요한 경우 근무형태의 변경이 가능한 점", "url": "https://www.law.go.kr/LSW/cgmExpcInfoP.do?cgmExpcDatSeq=12844&ofiClsCd=350101"};

const target = 'interpretation-answer';

function page(route: 'interpretations' | 'cases' | 'decisions'): ts.SourceFile {
  const path = 'src/app/' + route + '/[id]/page.tsx';
  return ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

function nodes(root: ts.Node): ts.Node[] {
  const result: ts.Node[] = [];

  function visit(node: ts.Node): void {
    result.push(node);
    ts.forEachChild(node, visit);
  }

  visit(root);
  return result;
}

function ancestors(node: ts.Node): ts.Node[] {
  const result: ts.Node[] = [];
  for (let p = node.parent; p; p = p.parent) result.push(p);
  return result;
}

function unwrap(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  return node;
}

// 실제 태그와 속성만 읽는다. anchorScope 값은 section의 id가 아니다.
type Tag = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function tags(file: ts.SourceFile): Tag[] {
  return nodes(file).filter((n): n is Tag =>
    ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n),
  );
}

function attr(tag: Tag, name: string): ts.Expression | undefined {
  const prop = tag.attributes.properties.find((p): p is ts.JsxAttribute =>
    ts.isJsxAttribute(p) && p.name.getText() === name,
  );

  const value = prop?.initializer;
  if (!value) return undefined;
  if (ts.isStringLiteral(value)) return value;

  if (ts.isJsxExpression(value) && value.expression) {
    return unwrap(value.expression);
  }

  return undefined;
}

function literal(node: ts.Expression | undefined): string | undefined {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

const all = tags(page('interpretations'));

function one(matches: Tag[], description: string): Tag {
  expect(matches, description).toHaveLength(1);
  return matches[0]!;
}

// 제목과 변수 선언 순서에 의존하지 않고 실제 본문을 감싼 가장 가까운 칸을 찾는다.
function cell(name: 'inquiry' | 'answer' | 'body'): ts.JsxElement {
  const content = one(all.filter(tag =>
    tag.tagName.getText() === 'CollectedSourceBody'
    && attr(tag, 'text')?.getText() === name,
  ), name);

  const section = ancestors(content).find((n): n is ts.JsxElement =>
    ts.isJsxElement(n)
    && n.openingElement.tagName.getText() === 'section',
  );

  if (!section) {
    throw new Error(name + ' 본문을 감싼 section이 없습니다.');
  }

  return section;
}

// 링크가 없는 경우에도 J2·J3·J4가 각각 독립적으로 실패해야 한다.
function jump(): ts.JsxElement {
  const tag = one(all.filter(t =>
    t.tagName.getText() === 'a'
    && literal(attr(t, 'href')) === '#' + target,
  ), '회시 바로 보기 링크');

  if (!ts.isJsxOpeningElement(tag) || !ts.isJsxElement(tag.parent)) {
    throw new Error('링크에 표시할 글자가 없습니다.');
  }

  return tag.parent;
}

function label(node: ts.JsxChild): string {
  if (ts.isJsxText(node)) return node.text;
  if (ts.isJsxExpression(node)) return literal(node.expression) ?? '';

  if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
    return node.children.map(label).join('');
  }

  return '';
}

// 조건식 안의 단순 언급, 부정 조건, 삼항식의 반대쪽 가지를 구별한다.
function requiresAnswer(expr: ts.Expression, truth = true): boolean {
  const e = unwrap(expr);

  if (
    ts.isPrefixUnaryExpression(e)
    && e.operator === ts.SyntaxKind.ExclamationToken
  ) {
    return requiresAnswer(e.operand, !truth);
  }

  if (ts.isBinaryExpression(e)) {
    const op = e.operatorToken.kind;

    if (op === (
      truth
        ? ts.SyntaxKind.AmpersandAmpersandToken
        : ts.SyntaxKind.BarBarToken
    )) {
      return requiresAnswer(e.left, truth)
        || requiresAnswer(e.right, truth);
    }

    if (op === ts.SyntaxKind.EqualsEqualsEqualsToken) {
      if (e.right.kind === ts.SyntaxKind.TrueKeyword) {
        return requiresAnswer(e.left, truth);
      }

      if (e.right.kind === ts.SyntaxKind.FalseKeyword) {
        return requiresAnswer(e.left, !truth);
      }
    }
  }

  return truth
    && (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e))
    && (ts.isIdentifier(e) ? e.text : e.name.text) === 'answerFirst';
}

function guarded(link: ts.JsxElement): boolean {
  for (let child: ts.Node = link; child.parent; child = child.parent) {
    const p = child.parent;

    if (
      ts.isBinaryExpression(p)
      && child === p.right
      && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
      && requiresAnswer(p.left)
    ) {
      return true;
    }

    if (
      ts.isConditionalExpression(p)
      && child !== p.condition
      && requiresAnswer(p.condition, child === p.whenTrue)
    ) {
      return true;
    }
  }

  return false;
}

it('J1 회시 칸만 이동 대상이며 초점을 받을 수 있다', () => {
  const answer = cell('answer').openingElement;
  const ids = all.filter(tag => literal(attr(tag, 'id')) === target);

  expect(one(ids, '이동 대상 id') === answer).toBe(true);

  for (const name of ['inquiry', 'body'] as const) {
    expect(literal(attr(cell(name).openingElement, 'id'))).not.toBe(target);
  }

  // 문자열 "-1"과 숫자 표현식 {-1}을 구별한다.
  const tab = attr(answer, 'tabIndex');

  expect(
    tab
    && ts.isPrefixUnaryExpression(tab)
    && tab.operator === ts.SyntaxKind.MinusToken
    && ts.isNumericLiteral(tab.operand)
    && tab.operand.text === '1',
  ).toBe(true);
});

it('J2 answerFirst가 참인 경우에만 회시 바로 보기 링크 하나를 둔다', () => {
  const link = jump();

  expect(guarded(link)).toBe(true);
  expect(label(link).replace(/\s+/gu, ' ').trim()).toBe('회시 바로 보기');
});

it('J3 내보내기 → 링크 → 질의 → 회시 → 본문 순서를 지키고 회시를 재배치하지 않는다', () => {
  const bar = one(
    all.filter(t => t.tagName.getText() === 'DecisionExportBar'),
    '내보내기',
  );

  const link = jump();
  const inquiry = cell('inquiry');
  const answer = cell('answer');
  const body = cell('body');
  const barNode = ts.isJsxOpeningElement(bar) ? bar.parent : bar;

  expect(barNode.end).toBeLessThanOrEqual(link.getStart());
  expect(link.end).toBeLessThanOrEqual(inquiry.getStart());
  expect(inquiry.end).toBeLessThanOrEqual(answer.getStart());
  expect(answer.end).toBeLessThanOrEqual(body.getStart());

  // S3 C4의 회귀 방지 조건을 유지한다.
  // 인라인 스타일과 조건부 클래스에 들어간 표시 순서 변경을 검사한다.
  for (const n of nodes(answer.openingElement.attributes)) {
    if (ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) {
      expect(n.name.getText()).not.toMatch(/^['"]?order['"]?$/u);
    }

    if (
      ts.isStringLiteralLike(n)
      || ts.isTemplateHead(n)
      || ts.isTemplateMiddle(n)
      || ts.isTemplateTail(n)
    ) {
      expect(n.text).not.toMatch(/(?:^|[\s:])!?-?order-|\border\s*:/u);
    }
  }
});

it('J4 링크는 세 칸의 형제이고 자신과 모든 조상에 내보내기 속성이 없다', () => {
  const link = jump();
  const parents = ancestors(link).filter(ts.isJsxElement);

  expect(parents.length).toBeGreaterThan(0);

  for (const name of ['inquiry', 'answer', 'body'] as const) {
    expect(
      ancestors(cell(name)).find(ts.isJsxElement) === parents[0],
    ).toBe(true);
  }

  // 각 여는 태그의 속성만 검사한다.
  // 형제 칸 안의 정상적인 exportAttrs는 검사 대상에서 제외한다.
  for (const element of [link, ...parents]) {
    for (const n of nodes(element.openingElement.attributes)) {
      if (ts.isJsxAttribute(n) || ts.isPropertyAssignment(n)) {
        const key = ts.isStringLiteral(n.name)
          ? n.name.text
          : n.name.getText();

        expect(key).not.toBe('data-export');
      }

      // 조건식 및 펼침 속성 안에 들어간 호출도 검사한다.
      if (ts.isCallExpression(n)) {
        const fn = unwrap(n.expression);

        expect(
          ts.isPropertyAccessExpression(fn) ? fn.name.text : fn.getText(),
        ).not.toBe('exportAttrs');
      }
    }
  }
});

it('J5 서로 다른 질의와 회시가 모두 있는 molab 행에서만 answerFirst가 참이다', () => {
  // 분리된 molab 행은 별도 본문의 유무와 관계없이 링크를 표시한다.
  expect(interpretationSections(f5).answerFirst).toBe(true);

  expect(interpretationSections({
    ...f5,
    full_text: null,
  }).answerFirst).toBe(true);

  // 합본과 두 칸이 남는 admin 행은 모두 제외한다.
  expect(interpretationSections(f1).answerFirst).toBe(false);
  expect(interpretationSections(f4).answerFirst).toBe(false);

  // 같은 글이 양쪽에 저장된 경우도 제외한다.
  expect(interpretationSections({
    ...f5,
    answer_summary: f5.inquiry_summary,
  }).answerFirst).toBe(false);

  // 한쪽이 없으면 별도 본문이 남아 있어도 링크를 표시하지 않는다.
  for (const empty of [null, '', ' \n\t']) {
    expect(interpretationSections({
      ...f5,
      inquiry_summary: empty,
    }).answerFirst).toBe(false);

    expect(interpretationSections({
      ...f5,
      answer_summary: empty,
    }).answerFirst).toBe(false);
  }

  expect(interpretationSections({
    ...f5,
    inquiry_summary: null,
    answer_summary: null,
  }).answerFirst).toBe(false);
});

it('J6 판례와 노동위 상세에는 행정해석 회시 이동 대상과 링크가 없다', () => {
  for (const route of ['cases', 'decisions'] as const) {
    const values = nodes(page(route))
      .filter(ts.isStringLiteralLike)
      .map(n => n.text);

    expect(values, route).not.toContain(target);
    expect(values, route).not.toContain('#' + target);
  }
});

/*
 * 변경 전 예상표 — 실행 결과가 아닌 명세와 사본 기준 예상
 *
 * J1  실패  회시 section에 id와 tabIndex가 없음
 * J2  실패  answerFirst 조건부 링크가 없음
 * J3  실패  내보내기와 질의 사이에 링크가 없음
 * J4  실패  조상을 검사할 링크가 없음
 * J5  통과  기존 answerFirst 조건 유지
 * J6  통과  판례와 노동위 상세 변경 없음
 */
