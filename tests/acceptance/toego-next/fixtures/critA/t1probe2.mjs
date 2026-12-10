// T1 탐침 2 — 같은 줄이 두 구역에 있는 문서에서 한 줄만 지움(줄 닻이 살아 있는 평범한 편집)
const { P } = await import('./base.mjs');
const { __numProbe } = await import('./preserve_probe.mjs');

const show = (b, a) => {
  const pub = P.checkRewrite(b, a).items.numbers;
  return pub.changes.map((c) => `${c.kind} 값=${JSON.stringify(c.value)} 줄=${JSON.stringify(c.line)} 발췌=${JSON.stringify(c.before ?? c.after)}`).join(' ; ') || '∅';
};
const cases = [
  ['두 구역의 같은 줄 중 뒤 구역 것만 삭제', '가. 본사\n- 식대 1,000원\n- 교통비 500원\n나. 지사\n- 식대 1,000원\n- 교통비 500원', '가. 본사\n- 식대 1,000원\n- 교통비 500원\n나. 지사\n- 교통비 500원'],
  ['두 구역의 같은 줄 중 앞 구역 것만 삭제', '가. 본사\n- 식대 1,000원\n- 교통비 500원\n나. 지사\n- 식대 1,000원\n- 교통비 500원', '가. 본사\n- 교통비 500원\n나. 지사\n- 식대 1,000원\n- 교통비 500원'],
  ['표 두 개의 같은 행 중 뒤 표 것만 삭제', '| 본사 | 금액 |\n|---|---|\n| 식대 | 1,000원 |\n| 교통비 | 500원 |\n\n| 지사 | 금액 |\n|---|---|\n| 식대 | 1,000원 |\n| 교통비 | 500원 |', '| 본사 | 금액 |\n|---|---|\n| 식대 | 1,000원 |\n| 교통비 | 500원 |\n\n| 지사 | 금액 |\n|---|---|\n| 교통비 | 500원 |'],
  ['한 목록 안 같은 줄 두 개 중 뒤 것 삭제(사이에 다른 줄)', '- 식대 1,000원\n- 교통비 500원\n- 식대 1,000원\n- 주차비 300원', '- 식대 1,000원\n- 교통비 500원\n- 주차비 300원'],
  ['대장 Q.4(재배열 동반) 대조', '숙박비 1,000원\n식대 1,000원\n운송비 500원\n식대 1,000원', '식대 1,000원\n운송비 500원\n숙박비 1,000원'],
];
for (const [name, b, a] of cases) {
  const r = __numProbe(b, a);
  console.log(`■ ${name}\n  전 ${JSON.stringify(b)}\n  후 ${JSON.stringify(a)}\n  기준본 정: ${show(b, a)}\n  기준본 역: ${show(a, b)}\n  무리(닻 밖): ${JSON.stringify(r.groups.map((g) => [g.b, g.a]))} · 문장 수 전 ${r.unitsB}/후 ${r.unitsA}`);
}
