// 퇴고 check_rewrite — 윤문 뒤 보존 대조(수치·인용·[관련 …] 블록·법령 용어·당위/추측·대구 + 글자 변경률).
// 자기시험은 양쪽이다: 손대지 않은 윤문(어순·조사만 다듬음)은 보존됨, 일부러 망친 윤문은 그 항목만 훼손.
// 합성 문장만 쓴다(실제 의견서·고객명 없음).
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import slice6Review from '../fixtures/prose/slice6-review.json';
import slice5Review from '../fixtures/prose/slice5-review-baseline.json';
import slice4Qualified from '../fixtures/prose/slice4-qualified-baseline.json';
import slice4Baseline from '../fixtures/prose/slice4-final-baseline.json';
import { checkRewrite, rateLevel, rewriteResult, rewriteRrnStop } from '../../tools/k-labor/lib/prose/preserve.mjs';
import { registerDocs } from '../../tools/k-labor/groups/docs.mjs';

type Change = { kind: string; line: { before: number | null; after: number | null }; before?: string; after?: string; value?: { before?: string; after?: string }; term?: string; modality?: string; ambiguous?: true; candidates?: unknown[] };
type Item = { label: string; status: string; changes: Change[]; count: unknown; truncated?: boolean };
type Result = {
  status: string;
  genre: string;
  changeRate: { rate: number; percent: number; level?: string; approximate?: boolean };
  damaged: string[];
  items: Record<'numbers' | 'quotes' | 'blocks' | 'terms' | 'modality' | 'polarity' | 'antithesis', Item>;
};
const run = (b: string, a: string, genre?: string) => checkRewrite(b, a, genre ? { genre } : {}) as unknown as Result;
const ITEMS = ['numbers', 'quotes', 'blocks', 'terms', 'modality', 'polarity', 'antithesis'] as const;

function verifyCandidatePair(result: Result, many: string, side: 'before' | 'after', fields: string[]) {
  const slots = result.items.numbers.changes.filter(c => c.ambiguous);
  expect(slots).toHaveLength(1);
  const [slot] = slots;
  expect(slot.ambiguous).toBe(true);
  expect(slot.candidates).toEqual(fields.map(field => {
    const value = field.slice(field.lastIndexOf(' ') + 1);
    const start = many.indexOf(field) + field.length - value.length;
    const end = start + value.length;
    const excerpt = (start > 18 ? '…' : '') + many.slice(Math.max(0, start - 18), end + 18)
      + (end + 18 < many.length ? '…' : '');
    return { side, line: 1, start, end, value, excerpt: excerpt.trim() };
  }));
  delete slot.ambiguous;
  delete slot.candidates;
}

describe('closed amount history', () => {
  const long = '예산 20원, 현장수당 8,400원, 통합수당 8,400원';
  const short = '예산 20원, 통합수당 8,400원';
  const anchor = '\n별도 항목을 설명하는 공통 제목이다.\n';
  const large = Array.from('가나다라마바사아자차카타파', name => name + '비 1원');
  const cases = [
    ['stable equal amount', 'A수당 1,000원, B수당 1000원, C수당 1000원', 'A수당 1000원, C수당 1000원'],
    ['stable prefix', 'C수당 1000원, A수당 1,000원, B수당 1000원, D수당 1000원', 'C수당 1000원, A수당 1000원, D수당 1000원'],
    ['stable suffix', '예산 20원, 식대 1000원, 급식비 1,000원, 운송비 1,000원', '예산 20원, 식대 1,000원, 운송비 1,000원'],
    ['move and respell', '식대 지급액 1,000원, 간식비 지급액 1000원, 교통비 1000원', '교통비 1000원, 간식비 지급액 1,000원'],
    ['move or rename', '교통비 1,000원, 연구비 30원, 식대 1,000원, 현장수당 1,000원', '연구비 30원, 교통비 1,000원, 현장수당 1,000원'],
    ['move mixed spellings', '수당 1000원, 교통비 1,000원, 간식비 1000원, 야간 식대 1,000원', '교통비 1,000원, 수당 1000원, 야간 식대 1,000원'],
    ['rename other key', '통신비 1000원, 직책수당 500원, 현장수당 1000원, 가족수당 1000원', '숙박비 500원, 통신비 1000원, 가족수당 1000원'],
    ['unique but different occurrence', '연구비 1000원, 숙박비 2000원, 가족수당 1,000원, 식대 1,000원', '숙박비 2000원, 연구비 1,000원, 식대 1,000원'],
    ['text partition', 'A수당 100원, 기타는 별도, B수당 100원', 'B수당 100원, 기타는 별도'],
    ['nonmoney partition', 'A수당 100원, 3명 기준, B수당 100원', 'B수당 100원, 3명 기준'],
    ['unnamed explanation', long, short + ', 앞 수당의 이름을 바꾸고 뒤 수당은 폐지한다.'],
    ['changed explanation', long + '\n※ 종전 수당의 이름은 그대로 둔 것이다.', short + '\n※ 종전 수당의 이름만 바꾼 것이다.'],
    ['explanation before an amount', long + ', 총액 20원', short + ', 현장수당을 통합수당으로 개칭한 뒤 지급할 총액 20원'],
    ['explanation moved past another list', long + '\n다른 목록의 연구수당은 300원이다.\n※ 종전 수당의 이름만 바꾼 것이다.', short + '\n※ 종전 수당의 이름만 바꾼 것이다.\n다른 목록의 연구수당은 300원이다.'],
    ['explanation moved before the list', '※ 종전 수당의 이름만 바꾼 것이다.\n다른 목록의 연구수당은 300원이다.\n' + long, '다른 목록의 연구수당은 300원이다.\n' + short + '\n※ 종전 수당의 이름만 바꾼 것이다.'],
    ['list crosses an anchor', '예산 20원, 현장수당 8,400원, 통합수당 8400원\n두 목록을 나누는 고정 제목이다.\n운영비 7유로', '운영비 8유로\n두 목록을 나누는 고정 제목이다.\n예산 20원, 통합수당 8400원'],
    ['large group', large.join(', '), large.slice(1).join(', ')],
    ['long name', '가'.repeat(40000) + ' 1,000원, 급식비 1000원', '급식비 1000원'],
    ['primary in table', long + anchor + '| 이름 | 금액 |\n| --- | --- |\n| 현장수당 | 9,000원 |', short + anchor + '| 이름 | 금액 |\n| --- | --- |\n| 현장수당 | 9,000원 |'],
    ...['이라는', '이란', '이었던', '이던', '에서의', '으로의', '만을', '과의', '임', '이며', '이고', '께서는', '뿐', '마다', '라는', '만큼', '인', '이라고', '등의'].map(ending =>
      [ending, long + anchor, short + anchor + '현장수당' + ending + ' 명칭 변경.']),
    ...['현장수당을 통합수당으로 개칭하고 30원을 가산한다.', '현장수당에서는 30원을 공제한다.',
      '현장수당 대신 통합수당 9,000원을 신설한다.', '종전 현장수당 9,000원은 명칭만 통합수당으로 바꾼다.',
      '현장수당 및 식대 9,000원', '현장수당을 통합수당으로 개칭하고 30원'].map(note =>
      [note, long + anchor + note, short + anchor + note]),
  ];
  // SHA-256 of the forward and reverse public results from baseline 1bcb6f0f.
  const baseline: Record<string, string> = {
    'list crosses an anchor': 'cb868a28eb70946d2fe78edfc412b15fe9e1ae22d840eb0a08f666b419fbe98e',
    'explanation moved past another list': '3c6b4a35009c482dbab9cfeb391f8ae2ac7380b1d6fe7704c826417168bf875e',
    'explanation moved before the list': 'f1945e874bb79e23d0adc5c1e16ffa38a4cd3116fdab133e17f23199cafd0004',
    'stable equal amount': 'bea83b09441f754c22a5795f7b31f9a454eed96356c68d69f12347a931c49b6a',
    'stable prefix': '29b8b63161aabef9cc61bdf02003d3ea524b9c70135a2bcdcbf679995d98b775',
    'stable suffix': 'dc11344768f5b4417e49fe217d779df9ecc15b8032753b70ea4c557b2309d1b6',
    'move and respell': '29ce90b86a0ab34952ad89179d18a4ba0688cd41cee4b9f1be72e30ceb434957',
    'move or rename': 'df3f591d19144f86c4edbb77ca1fed1a8737c683cd0d635dd47716e61b0f742e',
    'move mixed spellings': '477a9b050023b60f11a488ed1f9b200ee4e4de6b95940e505cda41fe9df9cdd0',
    'rename other key': '3784f968fdbadf6a7b6772ea43c78d92e3a93fffdeabcee7edf29ccf89c25687',
    'unique but different occurrence': '25faefe3079e00e50629ad06b02165efa56ef589f7fe7455f252f55ff93b6da9',
    'text partition': '22fa311da73b5ecd31f483548dbf85c53155026b0c2066f1970f2dccfebf78bb',
    'nonmoney partition': '37579829eb0eaf3fc445aeb893b9ad7f48bf0b1c844c5c53cb5ffdc3de433cdf',
    'unnamed explanation': '7b18e35617434faa92f8a4bbd151f333721d89990ad34393e4a557aed9628af6',
    'changed explanation': '44ed0d2b8b70a42db98e38f71d1ea242b143dfa76e3c15203923ff026c3fddda',
    'explanation before an amount': 'f38b6ba0216d29df60dc560b9fdaf3b4961f33469db3c50a75e1f2f143353832',
    'large group': '64d9dbc3019b17f593f5d5321e51ad368dc7391f7aab09e12e218d5ad106b86e',
    'long name': '46ae2f6ee4be03355387927a532e047d155febb255df2aa7d2036f9e9579d03c',
    'primary in table': 'c1f1d7e36e7fefffdea200d8bdff0f72bbe5fa555ace4533353fa3e35e981b2c',
    '이라는': '91fb4d06895849ad1c3f932ae405fcf8d9d398dac76a9c76b9a15d256c12101b',
    '이란': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '이었던': '91fb4d06895849ad1c3f932ae405fcf8d9d398dac76a9c76b9a15d256c12101b',
    '이던': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '에서의': '91fb4d06895849ad1c3f932ae405fcf8d9d398dac76a9c76b9a15d256c12101b',
    '으로의': '91fb4d06895849ad1c3f932ae405fcf8d9d398dac76a9c76b9a15d256c12101b',
    '만을': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '과의': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '임': '57857a0d0861126d221415127cc1afb54e4c181383ba6ecd65aa185d566ac0c6',
    '이며': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '이고': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '께서는': '91fb4d06895849ad1c3f932ae405fcf8d9d398dac76a9c76b9a15d256c12101b',
    '뿐': '57857a0d0861126d221415127cc1afb54e4c181383ba6ecd65aa185d566ac0c6',
    '마다': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '라는': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '만큼': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '인': '57857a0d0861126d221415127cc1afb54e4c181383ba6ecd65aa185d566ac0c6',
    '이라고': '91fb4d06895849ad1c3f932ae405fcf8d9d398dac76a9c76b9a15d256c12101b',
    '등의': '3d8532847347e09ad2e1b9270324dfd9d2cdc2098d56557c9439a2ac2d09f8f8',
    '현장수당을 통합수당으로 개칭하고 30원을 가산한다.': '86d3de43adfdc9bae2b48d3f6d7b06cb21f25c2048734ef21f25bfd673cce388',
    '현장수당에서는 30원을 공제한다.': 'e631c9f60a986a671ce1f0c5d4b4df96ed462cb1a265e1538add225ac799c55d',
    '현장수당 대신 통합수당 9,000원을 신설한다.': '05ed08e62125a8339a46c6ba3aac8405fd70861bf5cd409b02ce423d7e64f632',
    '종전 현장수당 9,000원은 명칭만 통합수당으로 바꾼다.': 'ffe59d504890f8695b7f34c78ddc88358d77adab2c90a647c31d3a908e3cb107',
    '현장수당 및 식대 9,000원': 'fd9a05d98320cba49848b2f34388190462602bf3f823579e4fbff2de3ae384cd',
    '현장수당을 통합수당으로 개칭하고 30원': 'dfe89d53487c46b2dd703d04655e518f19b8bcb9557a2790398bca8f103af987',
  };
  const ties: Record<string, string[]> = {
    'stable equal amount': ['A수당 1,000원', 'B수당 1000원'],
    'stable prefix': ['A수당 1,000원', 'B수당 1000원'],
    'stable suffix': ['식대 1000원', '급식비 1,000원'],
    'move and respell': ['식대 지급액 1,000원', '간식비 지급액 1000원'],
  };
  it.each(cases)('preserves both baseline outputs for %s', (label, many, few) => {
    const outputs = [run(many, few), run(few, many)];
    if (ties[label]) {
      verifyCandidatePair(outputs[0], many, 'before', ties[label]);
      verifyCandidatePair(outputs[1], many, 'after', ties[label]);
    }
    const bytes = JSON.stringify(outputs);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(baseline[label]);
  });
});

describe('minimal amount lists', () => {
  const cases = [
    ['R1', '식대 1,000원, 교통비 20원, 간식비 1000원', '교통비 20원, 간식비 1000원', '식대', '1,000원'],
    ['R2', '식대 1,000원, 간식비 1000원', '간식비 1000원', '식대', '1,000원'],
    ['same spelling', '현장수당 8,400원, 통합수당 8,400원', '통합수당 8,400원', '현장수당', '8,400원'],
    ['explicit rename', '현장수당 8,400원, 통합수당 8,400원', '통합수당 8,400원, 현장수당을 통합수당으로 개칭하고 지급한다.', '통합수당', '8,400원'],
    ['observable same spelling', '예산 20원, 현장수당 8,400원, 통합수당 8,400원', '예산 20원, 통합수당 8,400원', '현장수당', '8,400원'],
    ['observable rename', '예산 20원, 현장수당 8,400원, 통합수당 8,400원', '예산 20원, 통합수당 8,400원, 현장수당을 통합수당으로 개칭한다.', '통합수당', '8,400원'],
    ['unnamed explanation', '예산 20원, 현장수당 8,400원, 통합수당 8,400원', '예산 20원, 통합수당 8,400원\n※ 종전 수당의 이름만 바꾼 것이다.', '통합수당', '8,400원'],
    ['decision 4', '식대 지급액 1,000원, 간식비 지급액 1000원', '간식비 지급액 1,000원', '간식비 지급액', '1000원'],
    ['new crossing', '운송비 지급액 2,000원, 간식비 500원, 보관료 지급액 1,000원, 교통비 500원', '운송비 지급액 2,000원, 교통비 500원, 보관료 지급액 1,000원', '교통비', '500원'],
    ['new crossing with another amount', '운송비 지급액 500원, 식대 2,000원, 포장비 1,000원, 식대 500원', '식대 500원, 식대 2,000원, 포장비 1,000원', '식대', '500원'],
    ['tied move and rename', '재료비 지급액 500원, 비품비 지급액 500원, 운송비 지급액 500원', '운송비 지급액 500원, 비품비 지급액 500원', '운송비 지급액', '500원'],
    ['different periods', '식대 월 1,000원, 간식비 연 1000원', '간식비 연 1000원', '간식비 연', '1000원'],
    ['crossing with spelling evidence', '식대 1,000원, 간식비 2,000원, 교통비 1000원', '교통비 1000원, 간식비 2,000원', '식대', '1,000원'],
    ...[['식대', '식대도'], ['식대', '식대에서는'], ['수당', '기본 수당']].map(([name, extended]) =>
      [extended, `${extended} 1,000원, 간식비 1,000원, ${name} 1,000원`, `${name} 1,000원, 간식비 1,000원`, name, '1,000원']),
  ];
  it.each(cases)('%s in both directions', (_title, many, few, label, literal) => {
    const start = many.lastIndexOf(label + ' ' + literal) + label.length + 1;
    expect(start).toBeGreaterThan(label.length);
    const end = start + literal.length;
    const excerpt = (start > 18 ? '…' : '') + many.slice(Math.max(0, start - 18), end + 18)
      + (end + 18 < many.length ? '…' : '');
    for (const side of ['before', 'after'] as const) {
      const removed = side === 'before';
      const result = removed ? run(many, few) : run(few, many);
      if (_title === 'decision 4') verifyCandidatePair(result, many, side, ['식대 지급액 1,000원', '간식비 지급액 1000원']);
      expect(result.items.numbers.changes).toEqual([{
        kind: removed ? 'removed' : 'added', line: { before: removed ? 1 : null, after: removed ? null : 1 },
        [side]: excerpt.trim(), value: { [side]: literal },
      }]);
    }
  });
  const list = '예산 20원, 현장수당 8,400원, 통합수당 8400원';
  const survivor = '예산 20원, 통합수당 8400원';
  it.each([
    ['※ (구 현장수당)의 명칭도 변경한다.', '8400원'],
    ['비고: 현장수당에서는 별도로 정한다.', '8400원'],
    ['통합수당(구 현장수당) 9,000원', '8400원'],
    ['현장수당: 9,000원', '8,400원'],
    ['현장수당(중식) 9,000원', '8,400원'],
    // 조각 4 최종 검수: 붙여 쓴 「종전현장수당」·「현장수당액」도 언급으로 보아 기준본 지목을 유지한다.
    ['종전현장수당과 현장수당액을 검토한다.', '8400원'],
  ])('checks primary name boundaries across anchors: %s', (note, literal) => {
    const anchor = '\n별도 항목을 설명하는 공통 제목이다.\n';
    const many = list + anchor + note;
    const few = survivor + anchor + note;
    expect(run(many, few).items.numbers.changes.map(c => c.value)).toEqual([{ before: literal }]);
    expect(run(few, many).items.numbers.changes.map(c => c.value)).toEqual([{ after: literal }]);
  });
  it.each([
    ['\n※ 종전 수당의 이름만 바꾼 것이다.', '\n※ 종전 수당의 이름만 바꾼 것이다.'],
    ['\n독립된 다른 목록의 설명이다.\n다음 단락이다.', '\n독립된 다른 목록의 설명이다.\n다음 단락이다.\n※ 종전 수당의 이름만 바꾼 것이다.'],
  ])('allows a shared explanation or a change beyond an anchor', (b, a) => {
    expect(run(list + b, survivor + a).items.numbers.changes.map(c => c.value)).toEqual([{ before: '8,400원' }]);
    expect(run(survivor + a, list + b).items.numbers.changes.map(c => c.value)).toEqual([{ after: '8,400원' }]);
  });
});
/** 그 항목만 훼손이고 나머지는 보존됨인지 */
const onlyDamaged = (r: Result, ...keys: string[]) => {
  for (const k of ITEMS) expect(r.items[k].status, k).toBe(keys.includes(k) ? '훼손' : '보존됨');
  expect(r.damaged.sort()).toEqual([...keys].sort());
};

const BEFORE = [
  '# 가상 검토 메모',
  '',
  '가상상사는 2026. 3. 2. 근로자 갑에게 해고를 통보하였다.',
  '취업규칙 제23조는 「무단결근이 연속하여 5일 이상인 때」를 징계 사유로 정한다.',
  '사용자는 해고 사유와 해고 시기를 서면으로 통지하여야 한다.',
  '이 사건 해고에는 정당한 이유가 있는 것으로 보인다.',
  '감봉 1회의 금액은 평균임금 1일분의 2분의 1을 넘지 못한다.',
  '갑은 “출근하라는 연락을 받은 적이 없다”라고 진술하였다.',
  '회사는 다음 달까지 개선 계획을 제출해야 한다.',
  '',
  '[관련 판결] 가상법원 2026. 1. 15. 선고 2025가합0000 판결',
  '> 사용자가 근로자를 해고하려면 해고 사유와 해고 시기를 서면으로 통지하여야 하고, 이를 어긴 해고는 효력이 없다.',
].join('\n');

// 어순·조사만 다듬은 윤문 — 보존 항목은 그대로
const GOOD = [
  '# 가상 검토 메모',
  '',
  '가상상사는 2026. 3. 2. 근로자 갑에게 해고를 알렸다.',
  '취업규칙 제23조는 징계 사유로 「무단결근이 연속하여 5일 이상인 때」를 정한다.',
  '사용자는 해고 사유와 해고 시기를 반드시 서면으로 통지하여야 한다.',
  '이 사건 해고에는 정당한 이유가 있는 것으로 보인다.',
  '감봉 1회 금액은 평균임금 1일분의 2분의 1을 넘지 못한다.',
  '갑은 “출근하라는 연락을 받은 적이 없다”라고 진술하였다.',
  '회사는 개선 계획을 다음 달까지 제출해야 한다.',
  '',
  '[관련 판결] 가상법원 2026. 1. 15. 선고 2025가합0000 판결',
  '> 사용자가 근로자를 해고하려면 해고 사유와 해고 시기를 서면으로 통지하여야 하고, 이를 어긴 해고는 효력이 없다.',
].join('\n');

/** BEFORE 의 한 곳만 바꾼 윤문 */
const broken = (from: string, to: string) => {
  expect(BEFORE.split(from)).toHaveLength(2);
  return BEFORE.replace(from, to);
};

describe('check_rewrite — 자기시험: 손대지 않은 윤문은 보존됨', () => {
  it('어순·조사만 다듬은 윤문 → 모든 항목 보존됨, 변경률 30% 미만', () => {
    const r = run(BEFORE, GOOD);
    expect(r.status).toBe('보존됨');
    onlyDamaged(r);
    expect(r.changeRate.rate).toBeGreaterThan(0);
    expect(r.changeRate.rate).toBeLessThan(0.3);
    expect(r.changeRate.level).toBeUndefined();
    expect(r.genre).toBe('legal');
  });

  it('같은 글이면 변경률 0·보존됨', () => {
    const r = run(BEFORE, BEFORE);
    expect(r).toMatchObject({ status: '보존됨', damaged: [], changeRate: { rate: 0 } });
  });

  it('줄바꿈(CRLF)·공백 폭만 바뀐 글도 보존됨', () => {
    const r = run(BEFORE, BEFORE.replace(/\n/g, '\r\n').replace('서면으로 통지', '서면으로   통지'));
    expect(r.status).toBe('보존됨');
    expect(r.changeRate.rate).toBe(0);
  });
});

describe('check_rewrite — 자기시험: 일부러 망친 윤문은 그 항목만 훼손', () => {
  it('수치를 바꿈(제23조 → 제24조) → 수치 훼손, 줄과 전후 글', () => {
    const r = run(BEFORE, broken('제23조', '제24조'));
    expect(r.status).toBe('훼손');
    onlyDamaged(r, 'numbers');
    expect(r.items.numbers.changes).toEqual([
      expect.objectContaining({ kind: 'changed', line: { before: 4, after: 4 }, value: { before: '제23조', after: '제24조' } }),
    ]);
    expect(r.items.numbers.changes[0].before).toContain('제23조');
    expect(r.items.numbers.changes[0].after).toContain('제24조');
  });

  it('수치를 지움·더함 → 빠짐·더해짐', () => {
    const del = run(BEFORE, broken('2026. 3. 2. 근로자', '근로자'));
    onlyDamaged(del, 'numbers');
    // 날짜는 한 덩이로 센다
    expect(del.items.numbers.changes.map((c) => [c.kind, c.value?.before])).toEqual([['removed', '2026. 3. 2.']]);
    const add = run(BEFORE, broken('개선 계획을', '개선 계획 3건을'));
    onlyDamaged(add, 'numbers');
    expect(add.items.numbers.changes).toEqual([expect.objectContaining({ kind: 'added', line: { before: null, after: 9 }, value: { after: '3건' } })]);
  });

  it('같은 값이 두 번 나오던 것 하나를 바꿔도 잡는다(개수까지 센다)', () => {
    const b = '기한은 30일이다. 유예 기간도 30일이다.';
    const r = run(b, '기한은 30일이다. 유예 기간도 5일이다.');
    expect(r.items.numbers.status).toBe('훼손');
    expect(r.items.numbers.changes[0]).toMatchObject({ kind: 'changed', value: { before: '30일', after: '5일' } });
  });

  it('교차하는 반복 수치에서 마지막 원문 표기 1000원을 삭제로 보고한다', () => {
    const numbers = run('1,000원 … 20원 … 1000원', '20원 … 1000원', 'general').items.numbers;
    expect(numbers.changes).toMatchObject([
      { kind: 'removed', value: { before: '1000원' } },
    ]);
  });

  it('표기만 바꾼 수치(천 단위 쉼표·날짜 점·앞자리 0)는 같은 값, 만·억 환산은 하지 않는다', () => {
    expect(run('금액은 1,000원이고 날짜는 2026. 03. 02.이다.', '금액은 1000원이고 날짜는 2026.3.2.이다.').items.numbers.status).toBe('보존됨');
    expect(run('금액은 1만 원이다.', '금액은 10,000원이다.').items.numbers.status).toBe('훼손');
  });

  it('인용 “ ” 안을 고침 → 인용 훼손(바뀜)', () => {
    const r = run(BEFORE, broken('“출근하라는 연락을 받은 적이 없다”', '“출근 연락을 받은 적이 없다”'));
    onlyDamaged(r, 'quotes');
    expect(r.items.quotes.changes).toEqual([
      expect.objectContaining({ kind: 'changed', line: { before: 8, after: 8 }, before: '“출근하라는 연락을 받은 적이 없다”', after: '“출근 연락을 받은 적이 없다”' }),
    ]);
  });

  it('인용 「 」 안을 고침 → 인용 훼손, 수치는 그대로라 보존됨', () => {
    const r = run(BEFORE, broken('「무단결근이 연속하여 5일 이상인 때」', '「무단결근이 5일 이상 이어진 때」'));
    onlyDamaged(r, 'quotes');
  });

  it('인용 부호만 걷어냄 → 인용 훼손(부호 빠짐)', () => {
    const r = run(BEFORE, broken('“출근하라는 연락을 받은 적이 없다”라고', '출근하라는 연락을 받은 적이 없다고'));
    expect(r.items.quotes.status).toBe('훼손');
    expect(r.items.quotes.changes[0]).toMatchObject({ kind: 'unquoted', line: { before: 8, after: null } });
  });

  it('판례 블록(> 꼴) 한 글자 고침 → 블록 훼손, 블록 안 글은 다른 항목에서 세지 않는다', () => {
    const r = run(BEFORE, broken('서면으로 통지하여야 하고', '서면으로 통보하여야 하고'));
    onlyDamaged(r, 'blocks');
    // 줄은 처음 달라진 글자가 든 줄(머리줄 11 이 아니라 > 줄 12)
    expect(r.items.blocks.changes).toEqual([expect.objectContaining({ kind: 'changed', line: { before: 12, after: 12 } })]);
    expect(r.items.blocks.changes[0].before).toContain('통지');
    expect(r.items.blocks.changes[0].after).toContain('통보');
  });

  it('판례 블록 머리줄의 수치 하나를 고쳐도 블록 훼손(수치 항목은 블록 밖만 본다)', () => {
    const r = run(BEFORE, broken('2025가합0000', '2025가합0001'));
    onlyDamaged(r, 'blocks');
  });

  it('판례 블록 — 풍산식(머리줄 아래 원문 줄)·> **[관련 판결]** 꼴·판례·결정 머리줄도 같다', () => {
    const pungsan = ['본문 문장이다.', '', '[관련 판례] 가상법원 2026. 2. 3. 선고 2025나1111 판결', '근로자를 해고하려면 정당한 이유가 있어야 한다.', '', '맺는 문장이다.'].join('\n');
    const p = run(pungsan, pungsan.replace('있어야 한다', '있어야 하다'));
    onlyDamaged(p, 'blocks');
    expect(p.items.blocks.changes[0].line).toEqual({ before: 4, after: 4 });
    expect(run(BEFORE, broken('2025가합0000', '2025가합0001')).items.blocks.changes[0].line).toEqual({ before: 11, after: 11 });
    const md = ['> **[관련 판결]** 가상법원 2026. 2. 3. 선고 2025나2222 판결', '> 해고는 서면으로 통지하여야 효력이 있다.', '', '본문이다.'].join('\n');
    onlyDamaged(run(md, md.replace('효력이 있다', '효력이 생긴다')), 'blocks');
    const dec = ['[관련 결정] 가상위원회 2026. 2. 3. 결정', '> 사용자의 징계는 정당하다.'].join('\n');
    onlyDamaged(run(dec, dec.replace('정당하다', '부당하다')), 'blocks');
    // 블록을 통째로 지우거나 새로 만들면 빠짐·더해짐
    const gone = run(BEFORE, BEFORE.split('\n').slice(0, 9).join('\n'));
    expect(gone.items.blocks.changes.map((c) => c.kind)).toEqual(['removed']);
    const made = run(pungsan, `${pungsan}\n\n[관련 판결] 가상법원 2026. 4. 5. 선고 2025다3333 판결\n> 새로 넣은 판결 글이다.`);
    expect(made.items.blocks.changes.map((c) => c.kind)).toEqual(['added']);
  });

  it('블록 표시(** · > 앞 공백)만 바뀌면 보존됨', () => {
    const md = ['> **[관련 판결]** 가상법원 2026. 2. 3. 선고 2025나2222 판결', '> 해고는 서면으로 통지하여야 효력이 있다.'].join('\n');
    expect(run(md, md.replace('**[관련 판결]**', '[관련 판결]').replace('> 해고', '>  해고')).items.blocks.status).toBe('보존됨');
  });

  it('「하여야 한다」→「하면 좋다」 → 당위 사라짐(legal 은 법령 용어 「하여야」도 훼손)', () => {
    const after = broken('서면으로 통지하여야 한다.', '서면으로 통지하면 좋다.');
    const r = run(BEFORE, after);
    onlyDamaged(r, 'modality', 'terms');
    expect(r.items.modality.changes).toEqual([
      expect.objectContaining({ kind: 'lost', modality: '당위', line: { before: 5, after: 5 }, before: '사용자는 해고 사유와 해고 시기를 서면으로 통지하여야 한다.', after: '사용자는 해고 사유와 해고 시기를 서면으로 통지하면 좋다.' }),
    ]);
    expect(r.items.terms.changes[0]).toMatchObject({ kind: 'removed', term: '하여야', line: { before: 5, after: null } });
    // 법령 문장 꼴은 legal 만 용어로 본다 — 장르를 바꾸면 당위 검사만 잡는다(두 검사가 서로를 가리지 않는다)
    onlyDamaged(run(BEFORE, after, 'general'), 'modality');
  });

  it('「제출해야 한다 → 제출하면 좋다」 → 당위 사라짐(legal 은 해야 = 하여야 용어도 훼손)', () => {
    const r = run(BEFORE, broken('제출해야 한다.', '제출하면 좋다.'));
    onlyDamaged(r, 'modality', 'terms');
    onlyDamaged(run(BEFORE, broken('제출해야 한다.', '제출하면 좋다.'), 'general'), 'modality');
    expect(r.items.modality.changes[0]).toMatchObject({ modality: '당위', line: { before: 9, after: 9 } });
  });

  it('추측 → 단정(있는 것으로 보인다 → 있다) → 추측 사라짐', () => {
    const r = run(BEFORE, broken('정당한 이유가 있는 것으로 보인다.', '정당한 이유가 있다.'));
    onlyDamaged(r, 'modality');
    expect(r.items.modality.changes[0]).toMatchObject({ kind: 'lost', modality: '추측', line: { before: 6, after: 6 } });
  });

  it('추측 「듯하」는 활용형(듯합니다·듯한)도 본다', () => {
    const r = run('가상 회사는 이를 알았던 듯합니다. 끝이다.', '가상 회사는 이를 알았습니다. 끝이다.', 'general');
    expect(r.items.modality).toMatchObject({ status: '훼손', changes: [expect.objectContaining({ modality: '추측' })] });
    expect(run('알았던 듯한 모습이다. 끝이다.', '알았던 모습이다. 끝이다.', 'general').items.modality.status).toBe('훼손');
  });

  it('금지(넘지 못한다 → 넘지 않는다)도 당위로 본다', () => {
    const r = run(BEFORE, broken('넘지 못한다.', '넘지 않는다.'));
    onlyDamaged(r, 'modality');
  });

  it('당위가 든 문장을 통째로 지움 → 당위 사라짐(짝 없음)', () => {
    const r = run(BEFORE, broken('회사는 다음 달까지 개선 계획을 제출해야 한다.\n', ''));
    expect(r.items.modality.status).toBe('훼손');
    expect(r.items.modality.changes[0]).toMatchObject({ kind: 'lost', modality: '당위', line: { before: 9, after: null } });
  });

  it('당위를 옆 문장으로 옮기며 문장을 나눈 것은 사라짐이 아니다', () => {
    const b = '회사는 계획을 세우고 결과를 제출하여야 한다. 끝.';
    expect(run(b, '회사는 계획을 세운다. 그리고 결과를 제출하여야 한다. 끝.', 'general').items.modality.status).toBe('보존됨');
  });

  it('당위·추측이 든 문장을 다른 문단으로 옮기기만 한 것은 사라짐이 아니다(옮긴 뒤 조금 고쳐도)', () => {
    const p = ['첫 문단은 사과 이야기다.', '둘째 문단에서 회사는 계획을 제출하여야 한다.', '셋째 문단은 감 이야기다.', '넷째 문단은 비가 올 것으로 보인다.'];
    const moved = [p[1], p[0], p[2], p[3]].join('\n');
    expect(run(p.join('\n'), moved, 'general').items.modality.status).toBe('보존됨');
    const movedEdited = [p[1].replace('둘째 문단에서 회사는', '회사는 둘째 문단에서'), p[0], p[2], p[3]].join('\n');
    expect(run(p.join('\n'), movedEdited, 'general').items.modality.status).toBe('보존됨');
  });

  it('법령 용어를 바꿈(근로자 → 직원) → 용어 훼손', () => {
    const r = run(BEFORE, broken('근로자 갑에게', '직원 갑에게'));
    onlyDamaged(r, 'terms');
    expect(r.items.terms.changes).toEqual([expect.objectContaining({ kind: 'removed', term: '근로자', line: { before: 3, after: null } })]);
    expect(r.items.terms.count).toMatchObject({ 근로자: { before: 1, after: 0 } });
  });

  it('「아니하」는 활용형(아니한다·아니함·아니합니다)까지 「않」과 한 용어 — 「아니한다 → 않는다」는 보존됨, 부정을 지우면 용어 훼손(legal)', () => {
    for (const form of ['아니한다', '아니함', '아니합니다', '아니하였다']) {
      const r = run(`사용자는 이를 지급하지 ${form}.`, '사용자는 이를 지급하지 않는다.');
      expect(r.items.terms.status, form).toBe('보존됨');
      const gone = run(`사용자는 이를 지급하지 ${form}.`, '사용자는 이를 지급한다.');
      expect(gone.items.terms.changes, form).toEqual([expect.objectContaining({ kind: 'removed', term: '아니하' })]);
    }
  });

  it('징계 「정직」은 형용사 정직하다의 활용형(정직한·정직할·정직함)을 세지 않는다', () => {
    const r = run('가상 직원은 정직한 태도로 일했다. 정직할 것이다. 정직함이 있다.', '가상 직원은 성실한 태도로 일했다. 성실할 것이다. 성실함이 있다.', 'general');
    expect(r.items.terms).toMatchObject({ status: '보존됨', count: {} });
    expect(run('가상 직원에게 정직 1월을 정했다.', '가상 직원에게 감봉 1월을 정했다.', 'general').items.terms.status).toBe('훼손');
  });

  it('용어는 어간으로 센다 — 「하여야 한다 → 하여야 하며」는 보존됨', () => {
    const r = run('회사는 통지하여야 한다. 끝이다.', '회사는 통지하여야 하며 끝이다.');
    expect(r.items.terms.status).toBe('보존됨');
    expect(r.items.modality.status).toBe('보존됨');
  });

  it('대구 전멸(5개 이상 → 0) → 대구 훼손, 줄이기만 했거나 원래 5개 미만이면 보존됨', () => {
    const five = Array.from({ length: 5 }, (_, i) => `요점 ${'가나다라마'[i]}는 속도가 아니라 방향이다.`).join('\n');
    const none = five.replace(/속도가 아니라 방향이다/g, '방향이 중요하다');
    const r = run(five, none, 'general');
    onlyDamaged(r, 'antithesis');
    expect(r.items.antithesis.count).toEqual({ before: 5, after: 0 });
    const one = five.split('\n').map((l, i) => (i ? l.replace('속도가 아니라 방향이다', '방향이 중요하다') : l)).join('\n');
    expect(run(five, one, 'general').items.antithesis.status).toBe('보존됨');
    const four = five.split('\n').slice(0, 4).join('\n');
    expect(run(four, none.split('\n').slice(0, 4).join('\n'), 'general').items.antithesis.status).toBe('보존됨');
  });
});

// 보존 항목이 없는 문장만으로 변경률을 본다
const PLAIN = [
  '가상상사 직원들은 매주 화요일 오전에 회의를 연다.',
  '회의에서는 지난주 일을 돌아보고 이번 주 일을 나눈다.',
  '회의록은 총무팀이 정리해 게시판에 올린다.',
  '새로 온 사람은 첫 회의에서 자기소개를 한다.',
  '회의실은 맨 위층 끝에 있고 창이 넓다.',
  '점심은 근처 식당에서 함께 먹는 날이 많다.',
  '오후에는 각자 맡은 일을 하고 저녁 전에 정리한다.',
  '금요일에는 한 주를 마무리하는 짧은 모임이 있다.',
  '모임에서는 잘된 일과 아쉬운 일을 짧게 적는다.',
  '적은 내용은 다음 주 회의에서 다시 본다.',
];
const OTHER = [
  '바닷가 마을에는 오래된 등대가 서 있다.',
  '등대지기는 밤마다 불빛을 살피며 기록장을 채웠다.',
  '마을 아이들은 썰물 때 갯벌에서 조개를 줍는다.',
  '겨울바람이 거세지면 배들은 포구에 묶여 쉰다.',
  '봄이 오면 언덕에 유채꽃이 노랗게 핀다.',
  '시장 골목에서는 생선 굽는 냄새가 퍼진다.',
  '할머니들은 평상에 앉아 그물을 손질하신다.',
  '해 질 녘 바다는 붉은빛으로 물든다.',
  '여름밤에는 별이 쏟아질 듯 많이 보인다.',
  '마을 축제는 가을 보름에 열린다.',
];
const swap = (k: number) => PLAIN.map((s, i) => (i < k ? OTHER[i] : s)).join('\n');

describe('check_rewrite — 변경률', () => {
  it('30% 이상 → 변경률 초과·경고, 50% 이상 → 변경률 초과·중단', () => {
    const warn = run(PLAIN.join('\n'), swap(5), 'general');
    expect(warn.changeRate.rate).toBeGreaterThanOrEqual(0.3);
    expect(warn.changeRate.rate).toBeLessThan(0.5);
    expect(warn).toMatchObject({ status: '변경률 초과', changeRate: { level: '경고' }, damaged: [] });
    const stop = run(PLAIN.join('\n'), swap(10), 'general');
    expect(stop.changeRate.rate).toBeGreaterThanOrEqual(0.5);
    expect(stop).toMatchObject({ status: '변경률 초과', changeRate: { level: '중단' } });
    expect(run(PLAIN.join('\n'), swap(1), 'general').changeRate.level).toBeUndefined();
  });

  it('경계는 이상(≥) — 30% 는 경고, 50% 는 중단', () => {
    expect([rateLevel(0.2999), rateLevel(0.3), rateLevel(0.4999), rateLevel(0.5), rateLevel(1)]).toEqual([null, '경고', '경고', '중단', '중단']);
  });

  it('상태 순서 = 중단 > 훼손 > 경고 > 보존됨', () => {
    const damagedWarn = run(`${PLAIN.join('\n')}\n기한은 30일이다.`, `${swap(5)}\n기한은 31일이다.`, 'general');
    expect(damagedWarn.changeRate.level).toBe('경고');
    expect(damagedWarn.status).toBe('훼손');
    const damagedStop = run(`${PLAIN.join('\n')}\n기한은 30일이다.`, `${swap(10)}\n기한은 31일이다.`, 'general');
    expect(damagedStop.changeRate.level).toBe('중단');
    expect(damagedStop.status).toBe('변경률 초과');
    expect(damagedStop.damaged).toContain('numbers');
  });
});

describe('check_rewrite — 주민번호·오류·속도', () => {
  it('주민번호 모양이 있으면 대조하지 않고 어느 쪽 몇 줄인지 알린다', () => {
    expect(rewriteRrnStop('가\n900101-1234567', '나')).toMatchObject({ ok: false, error: expect.stringContaining('주민등록번호'), rrnLines: { before: [2], after: [] } });
    expect(rewriteRrnStop('가', '나\n다\n9001011234567')).toMatchObject({ rrnLines: { before: [], after: [3] } });
    expect(rewriteRrnStop('가', '나')).toBeNull();
  });

  it('rewriteResult 는 ok 와 함께 낸다', () => {
    expect(rewriteResult({ before: BEFORE, after: GOOD })).toMatchObject({ ok: true, status: '보존됨' });
  });

  it('바뀐 곳이 많으면 항목마다 100건까지 + truncated', () => {
    const b = Array.from({ length: 150 }, (_, i) => `항목 ${i + 1}번이다.`).join('\n');
    const a = Array.from({ length: 150 }, (_, i) => `항목 ${i + 1001}번이다.`).join('\n');
    const r = run(b, a, 'general');
    expect(r.items.numbers.changes).toHaveLength(100);
    expect(r.items.numbers.truncated).toBe(true);
  });

  it.each([256, 2048])('반복 수치 %i개의 인덱스 접근량은 입력 크기에 비례한다', (size) => {
    const set = Map.prototype.set;
    let accesses = 0;
    const spy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
      if (key === '1원' && Array.isArray(value)) {
        value = new Proxy(value, {
          get(target, prop, receiver) {
            if (typeof prop === 'string' && /^\d+$/.test(prop)) accesses++;
            return Reflect.get(target, prop, receiver);
          },
          set(target, prop, item, receiver) {
            if (typeof prop === 'string' && /^\d+$/.test(prop)) accesses++;
            return Reflect.set(target, prop, item, receiver);
          },
        });
      }
      return set.call(this, key, value);
    });
    const repeated = '1원 '.repeat(size);
    try {
      expect(run(repeated + '안내 갑.', repeated + '안내 을.').items.numbers.status).toBe('보존됨');
    } finally {
      spy.mockRestore();
    }
    expect(accesses).toBeGreaterThanOrEqual(size);
    expect(accesses).toBeLessThanOrEqual(4 * size);
  });

  function withinCpuBudget(smallMs: number, largeMs: number) {
    return largeMs < 8000 && largeMs < 24 * smallMs + 250;
  }

  it('rejects a slow maximum input even when the growth ratio passes', () => {
    expect(withinCpuBudget(3000, 24000)).toBe(false);
  });

  // Measure worker CPU time to exclude time spent waiting for other test files.
  // An eightfold input should stay below quadratic growth (64x).
  it('40만 자 × 2(문장 일부만 바꿈·통째로 다름·긴 한 줄·닫히지 않는 따옴표)도 빨리 끝난다', { timeout: 180_000 }, () => {
    const unit = `${BEFORE.split('\n').slice(2, 9).join(' ')}\n`;
    const mkBig = (n: number) => unit.repeat(Math.floor(n / unit.length));
    const mkEdited = (s: string) => s.split('\n').map((l, i) => (i % 7 === 3 ? l.replace('제23조', '제24조') : l)).join('\n');
    const P = PLAIN.join(' ');
    const O = OTHER.join(' ');
    const S = '가나다라마바사';
    // k = 크기 배율(1 = 40만 자 기준)
    const cases: ((k: number) => [string, string])[] = [
      (k) => {
        const repeated = '1원 '.repeat(100_000 * k);
        return [`${repeated}전.`, `${repeated}후.`];
      },
      (k) => { const b = mkBig(400_000 * k); return [b, mkEdited(b)]; },
      (k) => [P.repeat(Math.floor((400_000 * k) / P.length)), O.repeat(Math.floor((400_000 * k) / O.length))],
      (k) => [S.repeat(Math.floor(57_000 * k)), `${S.repeat(Math.floor(28_000 * k))}아${S.repeat(Math.floor(29_000 * k))}`],
      (k) => ['“가'.repeat(150_000 * k), '“나'.repeat(150_000 * k)],
      // 바뀐 곳이 아주 많을 때 — 닫힌 인용 10만 줄 · 한 줄에 인용 문장 5.7만 · 판례 블록 3만 개가 전부 바뀜
      (k) => ['“가”\n'.repeat(100_000 * k), '“나”\n'.repeat(100_000 * k)],
      (k) => ['“가” 다. '.repeat(57_000 * k), '“나” 다. '.repeat(57_000 * k)],
      (k) => ['[관련 판결] 가\n\n'.repeat(30_000 * k), '[관련 판결] 나\n\n'.repeat(30_000 * k)],
    ];
    const timed = (b: string, a: string) => {
      // Vitest runs this file in a separate fork, including on Node versions without threadCpuUsage.
      const start = process.cpuUsage();
      const r = run(b, a, 'general');
      const cpu = process.cpuUsage(start);
      expect(['보존됨', '훼손', '변경률 초과']).toContain(r.status);
      return (cpu.user + cpu.system) / 1000;
    };
    for (const mk of cases) {
      const tBig = timed(...mk(1));
      // Allow for CPU timer granularity even on the smallest cases.
      const tSmall = Math.max(timed(...mk(1 / 8)), 1);
      expect(withinCpuBudget(tSmall, tBig), `CPU ms: small=${tSmall} large=${tBig}`).toBe(true);
    }
    const big = mkBig(400_000);
    expect(run(big, mkEdited(big)).items.numbers.status).toBe('훼손');
  });
});

describe('docs 묶음 — check_rewrite 도구', () => {
  type Reg = { name: string; cfg: { annotations?: object }; handler: (a: object) => Promise<{ content: { text: string }[] }> };
  const tools: Reg[] = [];
  registerDocs({ registerTool: (name: string, cfg: Reg['cfg'], handler: Reg['handler']) => tools.push({ name, cfg, handler }) });
  const t = tools.find((x) => x.name === 'check_rewrite')!;
  const call = async (a: object) => JSON.parse((await t.handler(a)).content[0].text);

  it('읽기 전용으로 등록되고, 대조 결과와 ok 를 낸다', async () => {
    expect(t.cfg.annotations).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    const r = await call({ before: BEFORE, after: broken('제23조', '제24조') });
    expect(r).toMatchObject({ ok: true, status: '훼손', damaged: ['numbers'] });
  });

  it('주민번호 모양이면 멈춘다(숫자는 응답에 없다)', async () => {
    const r = await call({ before: '주민번호 900101-1234567 이 있는 글', after: '고친 글' });
    expect(r).toMatchObject({ ok: false, rrnLines: { before: [1], after: [] } });
    expect(JSON.stringify(r)).not.toContain('1234567');
  });
});
it('retains rewrite detection after compatibility digits are folded', () => {
  expect(rewriteRrnStop('①00231\n8000000', '')).toMatchObject({ rrnLines: { before: [1], after: [] } });
});

// 조각 4 최종 검수(아스트라·오푸스): 표기가 다른 개칭 공지도 금5 언급으로 보고 기준본 지목을 유지한다.
// 기대값 = 기준본 1bcb6f0f 의 공개 출력(정·역), tests/fixtures/prose/slice4-final-baseline.json.
describe('slice 4 final review — mention spelling variants keep the baseline slot', () => {
  const notice = [
    ['식비 5,000원, 현장수당 월 80,000원, 통합수당 월 80,000원\n부칙 적용에 관한 경과조치\n시행일 전까지는 종전 기준을 적용한다.\n',
     '식비 5,000원, 통합수당 월 80,000원\n부칙 적용에 관한 경과조치\n시행일 전까지는 종전 기준을 적용한다.\n현장수당을 통합수당으로 개칭하고 종전 통합수당은 폐지한다.\n'],
    ['식비 5,000원, 연구개발수당 80,000원, 통합수당 80,000원\n부칙 적용에 관한 경과조치\n시행일 전까지는 종전 기준을 적용한다.\n',
     '식비 5,000원, 통합수당 80,000원\n부칙 적용에 관한 경과조치\n시행일 전까지는 종전 기준을 적용한다.\n연구·개발수당을 통합수당으로 개칭하고 종전 통합수당은 폐지한다.\n'],
    ['제5조(수당) 회사는 다음 각 수당을 지급한다.\n기본급 2,000,000원, 현장수당 84,000원, 통합수당 84,000원\n제6조(지급일) 임금은 매월 25일에 지급한다.\n',
     '제5조(수당) 회사는 다음 각 수당을 지급한다.\n기본급 2,000,000원, 통합수당 84,000원\n제6조(지급일) 임금은 매월 25일에 지급한다.\n부칙(경과조치) 종전의 현장 수당은 통합수당으로 명칭을 변경한다.\n'],
  ];
  it.each(notice.map((pair, i) => [i, ...pair]))('case %i forward and reverse', (i, a, b) => {
    expect(JSON.stringify(checkRewrite(a as string, b as string))).toBe(slice4Baseline[(i as number) * 2]);
    expect(JSON.stringify(checkRewrite(b as string, a as string))).toBe(slice4Baseline[(i as number) * 2 + 1]);
  });
});

// 조각 4 최종 검수(페이블): 이름에 덧말(지급 주기·직급 등)이 붙어도 개칭 공지가 있으면 교정하지 않는다.
// 기대값 = 기준본 1bcb6f0f 공개 출력(정·역), tests/fixtures/prose/slice4-qualified-baseline.json.
describe('slice 4 final review — qualified names keep the baseline slot', () => {
  it.each(slice4Qualified.map((c: { w: string }) => [c.w, c]))('%s', (_w, c) => {
    const k = c as unknown as { a: string; b: string; forward: string; reverse: string };
    expect(JSON.stringify(checkRewrite(k.a, k.b))).toBe(k.forward);
    expect(JSON.stringify(checkRewrite(k.b, k.a))).toBe(k.reverse);
  });
});

describe('slice 5 — changed amount pairs', () => {
  const changes = (before: string, after: string) => run(before, after).items.numbers.changes;
  const rows = [
    ['출장비 5,400원, 식비 5400원, 식비 60원', '출장비 6,400원, 식비 5400원, 식비 60원', '5,400원', '6,400원'],
    ['식대 1,000원, 간식비 1000원', '식대 2,000원, 간식비 1,000원', '1,000원', '2,000원'],
    ['식대 1,000원, 간식비 1000원', '식대 1,500원, 간식비 1000원', '1,000원', '1,500원'],
    ['식대 1,000원, 간식비 1000원', '간식비 1,000원, 식대 2,000원', '1000원', '2,000원'],
    ['평일 1,000원, 휴일 1000원', '평일 2,000원, 휴일 1000원', '1000원', '2,000원'],
  ];
  it.each(rows)('%s → %s', (before, after, oldValue, newValue) => {
    expect(changes(before, after)).toMatchObject([{ kind: 'changed', value: { before: oldValue, after: newValue } }]);
    expect(changes(after, before)).toMatchObject([{ kind: 'changed', value: { before: newValue, after: oldValue } }]);
  });

  it('keeps the residual $10 in its first slot in both directions', () => {
    const b = '식대 1,000원, 교통비 $10, 간식비 1000원', a = '간식비 1000원';
    expect(changes(b, a).map(c => [c.kind, c.value?.before])).toEqual([['removed', '10'], ['removed', '1,000원']]);
    expect(changes(a, b).map(c => [c.kind, c.value?.after])).toEqual([['added', '10'], ['added', '1,000원']]);
  });

  it('fixes unchanged slots before filling holes of their kind', () => {
    const b = '식대 1,000원, 교통비 500원, 간식비 1000원, 주차비 1,000 원', a = '교통비 700원, 주차비 1,000 원';
    expect(changes(b, a).map(c => [c.kind, c.value])).toEqual([
      ['changed', { before: '500원', after: '700원' }], ['removed', { before: '1000원' }], ['removed', { before: '1,000원' }],
    ]);
    expect(changes(a, b).map(c => [c.kind, c.value])).toEqual([
      ['changed', { before: '700원', after: '500원' }], ['added', { after: '1000원' }], ['added', { after: '1,000원' }],
    ]);
  });

  it.each([
    ['\n출장·비 적용', '\n출장·비 적용'],
    ['\n변경 전 안내', '\n변경 후 안내'],
    [', ' + Array(11).fill('교재비 300원').join(', '), ', ' + Array(11).fill('교재비 300원').join(', ')],
  ])('keeps the original changed pair under a veto', (oldTail, newTail) => {
    const b = '출장비 5,400원, 식비 5400원' + oldTail, a = '출장비 6,400원, 식비 5400원' + newTail;
    expect(changes(b, a)).toMatchObject([{ kind: 'changed', value: { before: '5400원', after: '6,400원' } }]);
    expect(changes(a, b)).toMatchObject([{ kind: 'changed', value: { before: '6,400원', after: '5400원' } }]);
  });

  it('also checks the name of the second lost amount for an independent mention', () => {
    const note = '\n공통 경과조치를 적용한다.\n종전 간식·비를 폐지한다.';
    const b = '식대 1,000원, 교통비 500원, 간식비 1000원, 주차비 1,000 원' + note;
    const a = '교통비 700원, 주차비 1,000 원' + note;
    expect(changes(b, a).map(c => c.value?.before)).toEqual(['500원', '1000원', '1,000 원']);
    expect(changes(a, b).map(c => c.value?.after)).toEqual(['500원', '1000원', '1,000 원']);
  });

  it('consumes the old amount inside the parenthesis first', () => {
    const before = '식대 1,000원';
    const after = '식대 1,500원(종전 1,000원)';
    expect(changes(before, after)).toMatchObject([{ kind: 'added', value: { after: '1,500원' } }]);
    expect(changes(after, before)).toMatchObject([{ kind: 'removed', value: { before: '1,500원' } }]);
  });
});

// 조각 5 검수(아스트라): 묶어 쓴 개칭·인상 부칙과 영문 대소문자 차이도 언급으로 보고 기준본을 유지한다.
// 기대값 = 기준본 1bcb6f0f 공개 출력(정·역), tests/fixtures/prose/slice5-review-baseline.json.
describe('slice 5 review — joint notices and letter case keep the baseline', () => {
  it.each(slice5Review.map((c: { i: number }) => [c.i, c]))('case %i', (_i, c) => {
    const k = c as unknown as { a: string; b: string; forward: string; reverse: string };
    expect(JSON.stringify(checkRewrite(k.a, k.b))).toBe(k.forward);
    expect(JSON.stringify(checkRewrite(k.b, k.a))).toBe(k.reverse);
  });
});

describe('slice 6 — closed amount names', () => {
  const table = '| 식대 | 1,000원 |\n| 간식비 | 1000원 |';
  it.each([
    ['colon', '식대: 1,000원, 간식비: 1000원', '간식비: 1000원', '1,000원'],
    ['colon tie', '식대: 1,000원, 간식비: 1000원', '간식비: 1,000원', '1000원'],
    ['changed separator', '식대: 1,000원, 간식비: 1000원', '간식비 1000원', '1000원'],
    ['article', '제1조 식대 1,000원, 간식비 1000원', '제1조 간식비 1000원', '1,000원'],
    ['article mention', '제1조 식대 1,000원, 간식비 1000원\n종전 식·대 적용', '제1조 간식비 1000원\n종전 식·대 적용', '1000원'],
    ['inherited article on next row', '제1조 식대 1,000원\n간식비 1000원', '제1조 간식비 1000원', '1,000원'],
    ['table cells', table, '|간식비|1000원|', '1,000원'],
    ['table columns', '| 식대 1,000원 | 간식비 1000원 |', '| 간식비 1000원 |', '1000원'],
    ['qualifier', '식대(중식) 1,000원, 식대(석식) 1000원', '식대(석식) 1000원', '1,000원'],
    ['different day roles', '식대(평일) 1,000원, 식대(휴일) 1000원', '식대(휴일) 1000원', '1000원'],
    ['qualifier mention', '현장수당 1,000원, 통합수당(구 현장수당) 1000원', '통합수당(구 현장수당) 1000원', '1000원'],
    ['mention in deleted qualifier', '식대(구 간식비) 1,000원, 간식비 1000원', '간식비 1000원', '1000원'],
    ['replaced word', '야간 식대 1,000원, 주간 식대 1000원', '주간  식대 1000원', '1,000원'],
  ])('%s', (_name, before, after, value) => {
    expect(run(before, after).items.numbers.changes).toMatchObject([{ kind: 'removed', value: { before: value } }]);
    expect(run(after, before).items.numbers.changes).toMatchObject([{ kind: 'added', value: { after: value } }]);
  });

  it('keeps both the article and its amount on the second line across a section change', () => {
    const before = '제1조 식대 1,000원\n제2조 간식비 1000원', after = '제1조 간식비 1000원';
    expect(run(before, after).items.numbers.changes.map(c => [c.line.before, c.value?.before]))
      .toEqual([[2, '제2조'], [2, '1000원']]);
    expect(run(after, before).items.numbers.changes.map(c => [c.line.after, c.value?.after]))
      .toEqual([[2, '제2조'], [2, '1000원']]);
  });

  it('holds a uniformly spelled colon pair even when the two names differ', () => {
    const before = '포장비: 1,000원, 야간 식대: 1,000원', after = '야간 식대: 1,000원';
    const excerpt = '…비: 1,000원, 야간 식대: 1,000원';
    expect(run(before, after).items.numbers.changes).toEqual([
      { kind: 'removed', line: { before: 1, after: null }, before: excerpt, value: { before: '1,000원' } },
    ]);
    expect(run(after, before).items.numbers.changes).toEqual([
      { kind: 'added', line: { before: null, after: 1 }, after: excerpt, value: { after: '1,000원' } },
    ]);
  });
});

describe('slice 6 review', () => {
  it.each(slice6Review)('$label ($source)', ({ before, after, hash }) => {
    const results = [checkRewrite(before, after), checkRewrite(after, before)];
    expect(createHash('sha256').update(JSON.stringify(results)).digest('hex')).toBe(hash);
  });

  it.each([
    ['outside', '제2조\n지급일은 별도로 정한다.', '제2조\n지급일은 따로 정한다.', '1,000원'],
    ['inside', '지급일은 별도로 정한다.\n제2조', '지급일은 따로 정한다.\n제2조', '1000원'],
  ])('edits %s the structured article', (_scope, left, right, amount) => {
    const before = '제1조 식대: 1,000원, 간식비: 1000원\n' + left;
    const after = '제1조 간식비: 1000원\n' + right;
    expect(run(before, after).items.numbers.changes[0].value).toEqual({ before: amount });
    expect(run(after, before).items.numbers.changes[0].value).toEqual({ after: amount });
  });
});
