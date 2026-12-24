import { expect, it, describe } from 'vitest';
import { checkNorms } from '../../tools/k-labor/lib/prose/norms.mjs';

type PlainOptions = { quote?: boolean; wrapped?: boolean };
type PlainHit = { word: string; suggest?: unknown };

function plainHits(text: string, options: PlainOptions = {}): PlainHit[] {
  return checkNorms(text, { checks: ['plain'], ...options }).plain?.hits ?? [];
}

function expectPlainHit(text: string, word: string, options?: PlainOptions) {
  const hits = plainHits(text, options);
  expect(hits).toHaveLength(1);
  const [hit] = hits;
  expect(hit).toHaveProperty('word', expect.stringContaining(word));
  return hit;
}

describe('P1 되어지다', () => {
  it.each([
    ['모든 준비가 되어졌다.', '되어졌'],
    ['확인이 되어진 자료를 펼쳤다.', '되어진'],
    ['기록이 되어지는 과정을 살폈다.', '되어지'],
    ['이 작업은 자동으로 처리되어진다.', '되어진'],
  ])('검출 %s', (text, word) => {
    expectPlainHit(text, word);
  });

  it.each([
    '등록이 완료되었다.',
    '정리가 되어 있다.',
    '준비가 되어 가는 과정을 기록했다.',
    '연결된 장치를 점검했다.',
    '구성이 제대로 되어야 한다.',
  ])('0건 %s', (text) => {
    expect(plainHits(text)).toHaveLength(0);
  });
});

const passiveCorrections = {
  보이다: /보이다|보였다/,
  잊히다: /잊히다|잊힐/,
  쓰이다: /쓰이다|쓰였다/,
  놓이다: /놓이다|놓였다|놓여(?![지져졌진질])/,
  닫히다: /닫히다|닫혔다/,
};

describe('P2 동사별 이중 피동', () => {
  it.each([
    ['결과가 잊혀질지도 모른다.', '잊혀질', '잊히다'],
    ['문이 닫혀졌다.', '닫혀졌', '닫히다'],
    ['선반에 놓여져 있던 자료를 확인했다.', '놓여져', '놓이다'],
    ['멀리서도 색이 보여졌다.', '보여졌', '보이다'],
    ['설명은 손글씨로 쓰여졌다.', '쓰여졌', '쓰이다'],
    ['종이 상자가 선반에 놓여졌다.', '놓여졌', '놓이다'],
  ] as const)('걸린 동사에 맞는 권고 %s', (text, word, verb) => {
    const details = JSON.stringify(expectPlainHit(text, word));
    expect(details).toMatch(passiveCorrections[verb]);
    for (const [otherVerb, forms] of Object.entries(passiveCorrections)) {
      if (otherVerb !== verb) {
        expect(details, '다른 동사의 예 ' + otherVerb).not.toMatch(forms);
      }
    }
  });

  it.each([
    '물에 불려진 원단을 건조기에 넣는다.',
    '대중에게 시제품이 처음 내보여졌다.',
    '산이 멀리 보였다.',
    '문이 저절로 닫혔다.',
    '표지에 제목이 쓰여 있다.',
    '탁자 위에 열쇠가 놓였다.',
    '아까 들은 번호를 잊었다.',
    '둘로 나눠진 종이를 모았다.',
  ])('0건 %s', (text) => {
    expect(plainHits(text)).toHaveLength(0);
  });
});

describe('P3 단위를 갖춘 수량의 어림 표현', () => {
  it.each([
    ['약 10명 정도 참석했다.', '약 10명 정도'],
    ['참석자는 약 10명 정도입니다.', '약 10명 정도'],
    ['참석자는 약 10명 정도였습니다.', '약 10명 정도'],
    ['약 1,234,567원 정도가 들었다.', '약 1,234,567원 정도'],
    ['약 10명 정도씩 나누어 모였다.', '약 10명 정도'],
    ['약 1,234원 정도가 들었다.', '약 1,234원 정도'],
    ['대략 5.5% 안팎이다.', '대략 5.5% 안팎'],
    ['대략 30분가량 기다렸다.', '대략 30분가량'],
    ['약 12분쯤 걸렸다.', '약 12분쯤'],
    ['방문객은 대략 15명 내외였다.', '대략 15명 내외'],
    ['소요 시간은 약 10분 정도이다.', '약 10분 정도'],
    ['대략 15 명 가량 모였다.', '대략 15 명 가량'],
  ])('원문에 있는 표현만 권고 %s', (text, word) => {
    const hit = expectPlainHit(text, word);
    const advice = JSON.stringify(hit?.suggest ?? hit);
    const terms = ['약', '대략', '정도', '가량', '쯤', '내외', '안팎'];
    for (const term of terms) {
      if (!word.includes(term)) {
        const absentTerm = new RegExp(
          '(?<![가-힣])' + term + '(?:입니다|였습니다|이다|은|는|이|가|을|를|과|와|도|나|이나|씩)?(?![가-힣])',
        );
        expect(advice, '원문에 없는 표현 ' + term).not.toMatch(absentTerm);
      }
    }
  });

  it.each([
    '약 5 일정도 확정되었다.',
    '약 2주 내외부 점검을 실시하였다.',
    '약 20명 내외부 위원이 참석하였다.',
    '참석자는 약 50명 내외국인으로 구성된다.',
    '약 30분 정도검사를 실시하였다.',
    '약 2정도 함께 복용하였다.',
    '현장에는 약 50명 내외국인 근로자가 근무하고 있다.',
    '이 약 3개 정도를 따로 보관했다.',
    '처방받은 약 2개 정도를 복용했다.',
    '약 3명 내외과 전문의가 상주한다.',
    '약 2개 내외과 병원을 방문하였다.',
    '참석한 전문의는 약 10명 내외과 전공의였다.',
    '식후에 약 2 정도 함께 복용하였다.',
    '남은 약 5개 정도를 폐기하였다.',
    '그 약 50그램 정도를 통에 옮겼다.',
    '저 약 20밀리리터 정도를 따랐다.',
    '이런 약 10그램 정도를 덜어 냈다.',
    '받은 약 30밀리리터 정도를 덜어 냈다.',
    '먹는 약 5그램 정도를 덜어 냈다.',
    '복용 중인 약 20밀리리터 정도를 덜어 냈다.',
    '약 123 정도면 충분하다.',
    '대략 8 정도면 충분하다.',
    '수리비는 1,234,567원 정도가 들었다.',
    '약 1,234,567원이 들었다.',
    '약 20분 정도관리를 진행했다.',
    '10만 원 정도 지급했다.',
    '약 10만 원 지급했다.',
  ])('0건 %s', (text) => {
    expect(plainHits(text)).toHaveLength(0);
  });

  it.each(['개', '알', '정', '포', '병', '봉', '캡슐', '주'])(
    '약품 단위 %s는 0건',
    (unit) => {
      expect(plainHits('약 2' + unit + ' 정도를 따로 보관했다.')).toHaveLength(0);
    },
  );
});

describe('P4 매와 마다', () => {
  it.each([
    ['매주 마다 알림을 보냈다.', '매주 마다'],
    ['매월마다 기록을 새로 만들었다.', '매월마다'],
    ['매일마다 화분에 물을 주었다.', '매일마다'],
    ['매 주 마다 실시한다.', '매 주 마다'],
  ])('검출 %s', (text, word) => {
    expectPlainHit(text, word);
  });

  it.each([
    '매주 마다하지 않고 야간 점검에 참여하였다.',
    '보고서 1매 월마다 제출한다.',
    '점검표 3매 분기마다 비치한다.',
    '점검표를 한 매 일마다 작성한다.',
    '매주 금요일에 소식을 전한다.',
    '월마다 도안을 바꾼다.',
    '매월 초에 장부를 정리한다.',
    '자료를 두 매 일마다 출력한다.',
    '전단 2매 월마다 게시한다.',
    '매년 정기 점검을 한다.',
  ])('0건 %s', (text) => {
    expect(plainHits(text)).toHaveLength(0);
  });
});

describe('P5 기간 동안은 0건', () => {
  it.each([
    '그 기간 동안만 쉰다.',
    '그 기간 동안에만 쉰다.',
    '행사 기간 동안로 진입이 통제된다.',
    '계약기간 동안 임금을 지급한다.',
    '신청 기간 동안 문의를 받는다.',
    '준비 기간 동안에는 창문을 닫는다.',
    '체험 기간 동안의 일정을 적었다.',
    '비가 온 기간 동안만 창고를 열었다.',
    '보관 기간 동안 상자를 밀봉한다.',
  ])('%s', (text) => {
    expect(plainHits(text)).toHaveLength(0);
  });

  it.each([
    '가'.repeat(5) + ' 기간\n동안 유지한다.',
    '기\u200b\u200b간\n동안 보관한다.',
  ])('줄을 이어도 0건 %j', (text) => {
    expect(plainHits(text, { wrapped: true })).toHaveLength(0);
  });
});

describe('P6 미리 또는 사전에와 용언', () => {
  it.each([
    ['체험실을 미리 예약했다.', '미리 예약'],
    ['고장을 사전에 예방한다.', '사전에 예방'],
    ['혼잡을 미리 예상하고 자리를 더 마련했다.', '미리 예상'],
    ['관리자는 휴관을 사전에 예고했다.', '사전에 예고'],
    ['계측기는 수위를 미리 예측한다.', '미리 예측'],
  ])('검출 %s', (text, word) => {
    expectPlainHit(text, word);
  });

  it.each([
    '기술 용어 사전에 예약어를 추가했다.',
    '미리 예약금을 입금했다.',
    '미리 예방약을 준비했다.',
    '사전에 예약어를 등록한다.',
    '표준국어대사전에 예고해고 항목이 수록되어 있다.',
    '담당자는 미리 예약 현황을 확인했다.',
    '설계자는 미리 예상하중과 허용하중을 비교했다.',
    '관리자는 미리 예약한도를 정했다.',
    '국어 사전에 예방의 뜻이 실려 있다.',
    '그 사전에 예고의 뜻을 수록했다.',
    '미리 예상도 작성에 필요한 도구를 챙겼다.',
    '미리 예방 접종을 마쳤다.',
    '사전에 예상 질문을 정리했다.',
    '미리 예약 번호를 확인했다.',
    '국어 사전에 예고 항목을 추가했다.',
    '미리 예약할인 코드를 입력했다.',
    '사전에 예상한도를 설정했다.',
    '사전에 예고해지 통지를 보냈다.',
    '사전에 예방과 담당자에게 문의했다.',
    '당사자는 사전에 예약해지 조건을 약정하였다.',
    '이용객에게 미리 예약할인을 적용하였다.',
    '시공사는 사전에 예상도 시안을 공개하였다.',
    '기술 용어 사전에 예고 항목을 추가했다.',
    '담당자는 미리 예상가 목록을 확인했다.',
    '용어 사전에 예측하다 항목을 실었다.',
    '법률 사전에 예고하다 항목을 실었다.',
    '장소를 미리 정했다.',
    '혼잡을 예상해 출발을 앞당겼다.',
    '미리 예보를 확인했다.',
    '사전에 예측 모형을 검토했다.',
  ])('0건 %s', (text) => {
    expect(plainHits(text)).toHaveLength(0);
  });
});

describe('인용 옵션', () => {
  it.each([
    ['> 약 10명 정도 참석했다.', '약 10명 정도'],
    ['“결과가 잊혀졌다.”', '잊혀졌'],
    ['> 준비가 되어졌다.', '되어졌'],
    ['그가 “매월마다 지도를 다시 그린다.”라고 말했다.', '매월마다'],
    ['> 예상보다 일찍 공연장을 미리 예약했다.', '미리 예약'],
  ])('quote를 켰을 때만 검출 %s', (text, word) => {
    expect(plainHits(text)).toHaveLength(0);
    expect(plainHits(text, { quote: false })).toHaveLength(0);
    expectPlainHit(text, word, { quote: true });
  });

  it('같은 글의 본문은 인용을 끄더라도 검사한다', () => {
    const text = '> 약 10명 정도 참석했다.\n“결과가 잊혀졌다.”\n준비가 되어졌다.';
    expectPlainHit(text, '되어졌', { quote: false });
    expect(plainHits(text, { quote: true })).toHaveLength(3);
  });
});

describe('다른 검사의 plain 비활성', () => {
  it.each([
    '확인이 되어진 자료를 펼쳤다.',
    '문이 닫혀졌다.',
    '약 1,234,567원 정도가 들었다.',
    '대략 5.5% 안팎이다.',
    '매주 마다 알림을 보냈다.',
    '계약기간 동안 임금을 지급한다.',
    '체험실을 미리 예약했다.',
    '> 약 10명 정도 참석했다.',
    '“결과가 잊혀졌다.”',
    '안내문을 5명 에게 보냈다.',
    '1. 문을 닫는다.\n2. 상자 정리',
    '표에 약어(이하 “표지”)를 적는다.',
  ])('%s', (text) => {
    expect(checkNorms(text)).not.toHaveProperty('plain');
    expect(checkNorms(text, { checks: ['listEnd', 'abbrev', 'spell'] })).not.toHaveProperty('plain');
  });
});

it.each([
  '참가자의 과반수 이상이 응답했다.',
  '당초 일정대로 행사를 마쳤다.',
])('이전에 빠진 표현도 0건 %s', (text) => {
  expect(plainHits(text)).toHaveLength(0);
});

it('40만 자 반복 입력에서 plain 검사를 2초 안에 마친다', () => {
  const block = [
    '준비가 되어 진행한다.',
    '멀리 보인 질문판을 살폈다.',
    '약 12개월 내외부 자료를 살폈다.',
    '매주 마다하지 않고 참석한다.',
    '행사 기간 동안 관람한다.',
    '미리 예약어를 정리했다.',
  ].join('\n') + '\n';
  const tail = '\n모든 준비가 되어졌다.';
  const prefixLength = 400_000 - tail.length;
  const prefix = block.repeat(Math.floor(prefixLength / block.length));
  const text = prefix.padEnd(prefixLength, ' ') + tail;
  expect(text).toHaveLength(400_000);

  const start = performance.now();
  const hits = plainHits(text);
  const elapsed = performance.now() - start;

  expect(elapsed, 'plain 검사 경과 시간(ms)').toBeLessThan(2_000);
  expect(hits).toHaveLength(1);
  expect(hits[0]).toHaveProperty('word', expect.stringContaining('되어졌'));
}, 5_000);
