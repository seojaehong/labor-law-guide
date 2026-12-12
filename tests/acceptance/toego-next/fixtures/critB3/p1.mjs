// 읽기 전용 단발 — 기준본(1bcb6f0f) 엔진에 합성 입력만 넣는다. 레포 파일은 건드리지 않는다.
// 목적: ① 같은 표기 묵시적 개명(X a, Y a → Y a)의 기준 출력 ② 공개 슬롯 모양(가리킨 출현을 출력만으로 판정할 수 있나)
import { P } from '../critA/base.mjs';

const full = (b, a) => JSON.stringify(P.checkRewrite(b, a).items.numbers.changes);
const short = (b, a) => (P.checkRewrite(b, a).items.numbers.changes ?? []).map((c) => {
  if (c.kind === 'reordered') return 'R';
  return `${c.kind}:${c.value?.before ?? ''}${c.value?.after !== undefined ? '→' + c.value.after : ''}「${c.before ?? ''}|${c.after ?? ''}」`;
}).join(' ; ') || '∅';

const CASES = [
  ['c1 같은 표기·두 이름(정)', '식대 1,000원, 간식비 1,000원', '간식비 1,000원'],
  ['c2 실무형', '기본급 2,000,000원, 직무수당 100,000원, 자격수당 100,000원', '기본급 2,000,000원, 자격수당 100,000원'],
  ['c3 순서 반대(Y 먼저)', '간식비 1,000원, 식대 1,000원', '간식비 1,000원'],
  ['c4 결정4 순서 반대(Y a′ 먼저)', '간식비 1000원, 식대 1,000원', '간식비 1,000원'],
  ['c5 결정4 R₂.27', '식대 1,000원, 간식비 1000원', '간식비 1,000원'],
  ['c6 같은 표기 + 제3항목 변경', '식대 1,000원, 간식비 1,000원, 교통비 500원', '간식비 1,000원, 교통비 700원'],
  ['c7 같은 줄 두 출현·발췌 구별?', '식대 1,000원, 간식비 1,000원, 교통비 1,000원', '식대 1,000원, 교통비 1,000원'],
];
for (const [id, b, a] of CASES) {
  console.log(`[${id}]\n  정: ${short(b, a)}\n  역: ${short(a, b)}`);
}
console.log('\n== 슬롯 원본(c1 정) ==');
console.log(full(CASES[0][1], CASES[0][2]));
console.log('== 슬롯 원본(c7 정) ==');
console.log(full(CASES[6][1], CASES[6][2]));
