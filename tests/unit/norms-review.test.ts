import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { checkNorms } from '../../tools/k-labor/lib/prose/norms.mjs';

const plain = (text: string) => checkNorms(text, { checks: ['plain'] }).plain;

it.each([
  '과반수 이상이 찬성하면 승인한다.',
  '세 묶음으로 나눠진 자료를 검토하였다.',
  '약 3일 뒤 일정도 확정되었다.',
  '약 20명 내외부 위원이 참석하였다.',
  '참석자는 약 50명 내외국인으로 구성된다.',
  '약 30분 정도검사를 실시하였다.',
  '약 2정도 함께 복용하였다.',
  '약 5 일정도 확정했다.',
  '매주 마다하지 않고 야간 점검에 참여하였다.',
  '매일 마다한 일은 없었다.',
  '기술 용어 사전에 예약어를 추가했다.',
  '미리 예약금을 입금했다.',
  '미리 예방약을 준비했다.',
  '표준국어대사전에 예고해고 항목이 수록되어 있다.',
  '용어사전에 예고 항목을 추가했다.',
  '물에 불려진 원단을 건조기에 넣는다.',
  // 다음 판(261223) — 맨 숫자 수량·「기간 동안」·명사로 끝난 「미리 예약」은 잡지 않는다
  '약 20 내외',
  '그 기간 동안에는 쉰다.',
  '미리 예약을 마쳤다.',
  // 약(藥)·사전(辭典)·매(枚)가 설 수 있는 자리 — 수락 시험 문장의 이웃
  '구입한 약 3일 정도 복용했다.',
  '감기 약 3일 정도 먹었다.',
  '식후에 약 2회 정도 복용하였다.',
  '남은 약 3일 정도이다.',
  '개정판 사전에 예고한 대로 실었다.',
  '백과 사전에 예고했다.',
  '여러 매 월마다 낸다.',
  '미리 예약함을 열었다.',
  '대중에게 시제품이 처음 보여졌다.',
])('plain skips ambiguous words and compounds in %s', (text) => {
  expect(plain(text).hits).toEqual([]);
});

it.each([
  ['약 10명 정도가 참석했다.', '약 10명 정도'],
  ['대략 5.5% 안팎이다.', '대략 5.5% 안팎'],
  ['약 20명 내외', '약 20명 내외'],
  ['약 1,000원가량을 썼다.', '약 1,000원가량'],
  ['약 3일쯤 걸린다.', '약 3일쯤'],
  ['매주마다 만난다.', '매주마다'],
  ['사전에 예고했다.', '사전에 예고'],
  ['미리 예약했다.', '미리 예약'],
  ['회의를 약 30분 정도 진행했다.', '약 30분 정도'],
  ['기간은 약 3개월 정도입니다.', '약 3개월 정도'],
  ['현장에 남은 약 10명 정도의 인원이다.', '약 10명 정도'],
  ['근로자에게 사전에 예고했다.', '사전에 예고'],
  ['보고서를 매 월마다 낸다.', '매 월마다'],
])('plain flags only the repeated expression in %s', (text, word) => {
  expect(plain(text).hits).toMatchObject([{ word, grade: 'B' }]);
});

it('plain runs on request and respects quote', () => {
  const text = '> 약 10명 정도 참석했다.\n“결과가 잊혀졌다.”';
  expect(Object.keys(checkNorms(text))).toEqual(['spacing', 'punct', 'comma']);
  expect(plain(text).hits).toEqual([]);
  expect(checkNorms(text, { checks: ['plain'], quote: true }).plain.hits).toHaveLength(2);
});

it('credits the sources of the optional plain check', () => {
  const notices = readFileSync('tools/k-labor/THIRD_PARTY_NOTICES.md', 'utf8');
  for (const source of ['hjongc/humanizer-kr', 'leeandev/stop-slop-ko', 'im-not-ai']) {
    expect(notices).toContain(source);
  }
});

it('plain bounded', () => {
  expect(plain('결과가 잊혀졌다.').hits).toHaveLength(1);
  expect(plain('약 10명 정도 참석하였다.').hits).toHaveLength(1);
  const start = performance.now();
  plain('보여질'.repeat(8000));
  plain('보여질'.repeat(30000) + '문');
  expect(performance.now() - start).toBeLessThan(800);
});
