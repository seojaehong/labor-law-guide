// 퇴고 check_norms — 공개 규범 검사(한글 맞춤법 제5장 띄어쓰기 · 부록 문장 부호 · 연결어미 뒤 쉼표).
// 합성 문장만 쓴다. 기대값은 옮기기 전 파이썬 검사기(spacing_check·punct_check·comma_check)가 같은 글에 낸 값이다.
import { describe, expect, it } from 'vitest';
import { checkNorms } from '../../tools/k-labor/lib/prose/norms.mjs';
import { integerRangeCommas } from '../../tools/k-labor/lib/prose/table-boundaries.mjs';
import { toJsSource } from '../../tools/k-labor/lib/prose/check.mjs';
import { registerDocs } from '../../tools/k-labor/groups/docs.mjs';
import isolatedRowReview from '../fixtures/prose/isolated-row-review.json';

describe('T2 basic quantity ranges', () => {
  it.each([
    '1년 이상, 5명 미만', '60세 이상, 55세 이하', '55세 이상, 60년 이하',
    '3년 이상, 1년 6개월 이하', '1개월 이상, 30일 미만', '30일 이상, 1개월 미만',
    '1개월 이상, 28일 이하', '31일 이상, 1개월 이하', '1개월 이상, 31일 미만',
    '1년 이상, 12개월 미만', '12개월 1년 이상, 3년 미만', '1년 2년 이상, 4년 미만',
    '2평 이상, 30㎡ 이하', '5㎡ 이상, 10 이하', '선정된 55세 이상, 60세 미만',
    '55세 이상, 60세 미만인 경우', '근로자 5.5인 이상, 10인 미만',
    '100㎡ 이상, 200.5㎡ 미만', '12,34㎡ 이상, 2,000㎡ 미만',
    '1,000㎡ 이상, 20,00㎡ 미만', '1,000㎡ 이상, 2,000㎡ 미만, 기타',
    '1,000㎡ 이상, 1,000제곱미터 미만', '2시간 이상, 119분 이하',
  ])('retains the baseline for %s', text => {
    expect([...integerRangeCommas([{ start: 7, text }])]).toEqual([]);
  });

  it.each([
    '1년 6개월 이상, 3년 미만', '1년 6개월 이상, 2년 6개월 미만',
    '18개월 이상, 1년 6개월 이하', '1년 6개월 15일 이상, 2년 미만',
    '1년 1개월 이상, 12개월 32일 미만', '28일 이상, 1개월 이하',
    '1개월 이상, 31일 이하', '1주 2일 이상, 10일 미만',
    '100㎡ 이상, 200m² 미만', '100제곱미터 이상, 200㎡ 미만',
    '만 55세 이상, 60세 미만', '근로자 5인 이상, 1,000명 미만',
    '１,０００㎡ 이상, ２,０００제곱미터 미만', '45분 이상, 1시간 이하',
    '60초 이상, 1분 이하', '10％ 이상, 20퍼센트 미만', '1억원 이상, 10,000만원 이하',
    '9,007,199,254,740,992년 이상, 108,086,391,056,891,905개월 미만',
  ])('proves both complete endpoints in %s', text => {
    expect([...integerRangeCommas([{ start: 7, text }])]).toEqual([7 + text.indexOf('이상,') + 2]);
  });

  it('exempts only the range comma between two grouped areas', () => {
    const text = '1,000제곱미터 이상, 2,000제곱미터 미만';
    const check = (line: string) => checkNorms(line, { checks: ['comma'] }).comma.hits;
    expect(check(text)).toMatchObject([{ col: text.indexOf('이상,') + 1, word: '이상,' }]);
    expect(check('| ' + text + ' |')).toEqual([]);
    expect([...integerRangeCommas([{ start: 2, text }])]).toEqual([2 + text.indexOf('이상,') + 2]);
  });
});

const SPACING = [
  '# 합성 시험 원고 — 띄어쓰기',
  '',
  '이사장및 이사들이 참석하였음.',
  '관계 회사 및협력 회사에 통지함.',
  '그렇게 볼 수 밖에 없음.',
  '가상법 제 63조에 따름.',
  '도급인이 할수 있는 조치임.',
  '확인할 수 있는것이 확인되었음.',
  '가상 시설을 관리하는것으로 봄.',
  '이사장 및 이사들이 참석하였음.',
  '그렇게 볼 수밖에 없음.',
  '주 4.5일제 70%가 찬성하였음.',
  '법대로 처리하였고 너만큼 잘하였음.',
  '> 인용문은 검사하지 않는다 — 이사장및 이사들, 제 63조, 할수 있다',
  '문장 안 원문 인용도 검사하지 않는다 — 그는 “직원들은 야근을 할 수 밖에 없다”라고 적었음.',
  '| 표 칸 | 할수 있다 |',
  '[관련 판결] 제 3조 할수',
  '책상·걸상등이 있음.',
  '계약금액 12억3456만 원임.',
].join('\n');

const PUNCT = [
  '# 합성 시험 원고 — 문장 부호',
  '',
  '사과, 배, ……귤이 있음.',
  '사과 , 배가 있음.',
  '회의를 마쳤음 .',
  '가상 회사( 본사 )에서 열렸음.',
  '사과,,배와 귤、감이 있음.',
  '기간 : 3일.',
  '그는 “ 근무시간 ”을 말했음.',
  '그는 ‘ 시간 ’이라고 했음.',
  '’24. 10. 보고서임.',
  '사과, 배, 그리고 귤이 있음.',
  '5,6세기의 일이며 2,680시간이 걸렸음.',
  '기다렸다...그리고 끝났음.',
  '가ㆍ나와 다, 라ㆍ마가 있음.',
  '제52조 (징계)와 가상 회사 (본사)임.',
  '그는 “사과 , 배”라고 했음.',
  '> 인용 , 줄은 보지 않음',
].join('\n');

const COMMA = [
  '# 합성 시험 원고 — 쉼표',
  '',
  '회사는 이를 검토하였고, 그 결과를 알렸음.',
  '근로자가 동의하였으며, 회사도 받아들였음.',
  '징계 종류는 경고, 견책, 감급이 있음.',
  '보고, 신고, 참고 자료를 냄.',
  '그는 “검토하였고, 알렸다”라고 말했음.',
  '이상과 같이, 회신함.',
  '> 판결은 검토하였고, 그 결과를 알렸다',
  '2026. 11. 24, 가상 회사에서.',
  '다만, 예외가 있음.',
  '그러나, 결과는 같았음.',
  '따라서,\t결론을 냄.',
  '사실이 인정되는 경우,',
].join('\n');

const brief = (hits: { line: number; grade: string; word: string; ctx: string; basis?: string }[]) => hits.map((h) => [h.grade, h.line, h.word, h.ctx, h.basis]);

describe('check_norms — 띄어쓰기(제5장)', () => {
  it('파이썬 spacing_check 와 같은 걸림 — 인용·표·판결 줄·문장 안 “ ” 는 보지 않는다', () => {
    const r = checkNorms(SPACING, { checks: ['spacing'] }).spacing;
    expect(r.counts).toEqual({ A: 7, B: 2 });
    expect(brief(r.hits)).toEqual([
      ['A', 3, '장및', '이사장및 이사들이 참석', '제45항'],
      ['A', 4, '및협', '관계 회사 및협력 회사에 통지', '제45항'],
      ['A', 5, '수 밖에', '그렇게 볼 수 밖에 없음.', '제41항'],
      ['A', 6, '제 6', '가상법 제 63조에 따름.', '제43항 다만'],
      ['A', 7, '할수', '도급인이 할수 있는 조치임.', '제42항'],
      ['A', 8, '있는것', '확인할 수 있는것이 확인되었음.', '제42항'],
      ['A', 9, '하는것', '상 시설을 관리하는것으로 봄.', '제42항'],
      ['B', 18, '상·걸상등', '책상·걸상등이 있음.', '제45항'],
      ['B', 19, '억', '계약금액 12억3456만 원임', '제44항'],
    ]);
    expect(r.hits[0]).toMatchObject({ col: 3, len: 2, reason: '「및」은 띄어 쓴다(이사장 및 이사들)' });
  });

  it('quote 를 켜면 > 줄과 “ ” 안도 본다(표·판결 줄은 여전히 뺀다)', () => {
    const r = checkNorms(SPACING, { checks: ['spacing'], quote: true }).spacing;
    expect(r.counts.A).toBe(7 + 3 + 1);
  });

  // 「등」으로 끝나는 한 낱말(갈등·평등·강등…)은 열거 뒤 의존 명사 「등」이 아니다 — 대장 #17.
  // 여기서부터는 파이썬 spacing_check 와 값이 다르다(구판은 비교 기준선이라 고치지 않는다)
  const deungB = (s: string) => checkNorms(s, { checks: ['spacing'] }).spacing.hits.filter((h: { basis: string; grade: string }) => h.grade === 'B' && h.basis === '제45항');
  const WORDS = ['갈등', '평등', '차등', '균등', '동등', '대등', '열등', '우등', '고등', '초등', '중등', '전등', '가로등', '신호등', '부등', '불평등', '강등', '반등', '급등', '월등', '양성평등', '남녀평등'];

  it('열거 뒤에 와도 「등」으로 끝나는 한 낱말은 잡지 않는다(가운뎃점·쉼표·와/과)', () => {
    for (const w of WORDS) {
      for (const josa of ['', '이', '은', '을', '과', '와', ',', '.']) {
        expect(deungB(`가상 부서의 의견·${w}${josa} 예상됨`), `·${w}${josa}`).toEqual([]);
        expect(deungB(`가상 부서의 의견, ${w}${josa} 예상됨`), `,${w}${josa}`).toEqual([]);
        expect(deungB(`가상 부서의 의견과 ${w}${josa} 예상됨`), `과${w}${josa}`).toEqual([]);
      }
    }
    expect(deungB('감봉·정직·강등 중에서 고름')).toEqual([]);
  });

  // 261203 말뭉치(개체명 분석 뉴스·구어) 붙임/띄움 집계에서 가운뎃점·쉼표 뒤에 실제로 붙여 나온 한 낱말·합성어
  it('말뭉치에서 찾은 한 낱말·합성어(성평등·손등·노사갈등…)도 잡지 않는다', () => {
    const MORE = ['성평등', '손등', '발등', '형광등', '연등', '완등', '풀등', '노사갈등', '지역갈등', '계급갈등', '물가폭등', '노란신호등', '임금평등'];
    for (const w of MORE) {
      for (const josa of ['', '이', '을', ',']) {
        expect(deungB(`가상 부서의 의견·${w}${josa} 예상됨`), `·${w}${josa}`).toEqual([]);
      }
    }
  });

  // 대장 #31 — 쉼표 열거. 쉼표 한 번은 보지 않는다(「다만, 준법감시인등을」「하며, 피해근로자등이」 = 법령 정의어가 절 뒤에 온 것)
  it('쉼표가 두 번 이상 이어진 열거 끝에 붙여 쓴 「등」은 잡는다', () => {
    for (const s of ['책상, 걸상, 의자등이 있음.', '품성, 능력, 특기사항등 특출한 것', '사과, 배, 감, 귤등을 샀다.']) {
      expect(deungB(s), s).toHaveLength(1);
    }
  });

  it('쉼표 열거라도 한 낱말·합성어·「등등」이면, 쉼표가 한 번이면 잡지 않는다', () => {
    for (const s of [
      '다만, 준법감시인등을 둘 수 있다.', '조사를 하며, 피해근로자등이 요청하면', '사과, 배등이 있음.',
      '가상 부서, 의견, 갈등이 있음.', '가상 부서, 의견, 부당강등이 있음.', '가상 부서, 의견, 하등의 관계가 없다.',
      '가상 부서, 의견, 등등이 있음.','손, 발, 콧등이 아프다.',
    ]) {
      expect(deungB(s), s).toEqual([]);
    }
  });

  it('새 제외 낱말(부당강등·하등·콧등·멱등·꼴등·꼽등·등등)은 가운뎃점 뒤에서도 잡지 않는다', () => {
    for (const w of ['부당강등', '직급강등', '하등', '콧등', '멱등', '꼴등', '꼽등', '등등']) {
      expect(deungB(`가상 부서의 의견·${w}이 예상됨`), w).toEqual([]);
    }
  });

  it('진짜 열거 뒤 붙여 쓴 「등」은 계속 잡는다 — 끝 글자가 목록 낱말과 같아도', () => {
    const LIST = ['사과·배등', '책상·걸상등', '경고·해고등', '발전·송전등', '수당·연차등', '본부·지부등', '전입·이동등', '진열·배열등', '수직·수평등', '소진·고갈등', '버스·자동차등', '정직·갈등관리등'];
    for (const s of LIST) {
      const hits = deungB(`${s}이 있음.`);
      expect(hits, s).toHaveLength(1);
      expect(hits[0].word, s).toBe(s.slice(s.indexOf('·') - 1));
    }
  });

  // 의존 명사 「데」(곳·일·경우) — 뒤에 조사 「에·가」가 붙으면 어미 「-는데」가 아니다(261204 교정 말뭉치·사건 문서 측정)
  const deB = (s: string) => checkNorms(s, { checks: ['spacing'] }).spacing.hits.filter((h: { reason: string }) => h.reason.includes('「데」'));
  it('관형형 뒤 「데에·데가」를 붙여 쓰면 잡는다', () => {
    for (const s of ['위법성을 인식하는데에 장애가 됨.', '사용자를 확정하는데에도 적용함.', '그런 일을 하는데가 있다.', '갈데가 없다.', '좋은데가 많다.']) {
      const h = deB(s);
      expect(h, s).toHaveLength(1);
      expect(h[0].grade, s).toBe('B');
    }
  });
  it('어미 「-는데」, 과거형, 「쓸데없다」, 띄어 쓴 것은 잡지 않는다', () => {
    for (const s of ['비가 오는데 우산이 없다.', '설명하였는데에도 반영되지 않음.', '안 끝났는데가 아니라', '했는데가', '쓸데가 없다.', '쓸데없이 말함.', '인식하는 데에 장애가 됨.', '하는데도 고치지 않음.', '하는데를 보니']) {
      expect(deB(s), s).toEqual([]);
    }
  });

  // 의존 명사 「바」 — 뒤에 조사(와·를·가·에·이다·입니다·대로)가 붙거나 「있다·없다」가 오면 연결 어미 「-는바」가 아니다(261204 측정)
  const baB = (s: string) => checkNorms(s, { checks: ['spacing'] }).spacing.hits.filter((h: { reason: string }) => h.reason.includes('「바」'));
  it('관형형 뒤 「바」에 조사가 붙거나 「바 있다」면 잡는다', () => {
    for (const s of ['앞서 본바와 같이 판단함.', '서류를 제출하는바입니다.', '단체협약을 체결한바 있다.', '징계를 받은바 없고', '이사회에서 정하는바에 따라', '아는바가 없다.', '할바를 모른다.']) {
      const h = baB(s);
      expect(h, s).toHaveLength(1);
      expect(h[0].grade, s).toBe('B');
    }
  });
  it('연결 어미 「-는바」, 명사(알바·와인바·올바르다·바가지), 띄어 쓴 것은 잡지 않는다', () => {
    for (const s of ['자료를 검토한바, 문제가 없었다.', '편의점 알바를 한다.', '와인바에서 만났다.', '올바를 수 없다.', '물 한바가지를 부었다.', '앞서 본 바와 같이', '체결한 바 있다.', '프로틴바를 먹었다.']) {
      expect(baB(s), s).toEqual([]);
    }
  });

  // 의존 명사 「지」(시간 경과) — 받침 ㄴ 관형형 뒤 「지」 다음에 기간 표현이 오면 어미 「-ㄴ지」가 아니다(261204 측정)
  const jiB = (s: string) => checkNorms(s, { checks: ['spacing'] }).spacing.hits.filter((h: { reason: string }) => h.reason.includes('「지」'));
  it('관형형 뒤 「지」 다음에 기간이 오면 잡는다', () => {
    for (const s of ['입사한지 3년이 지났다.', '근무한지 약 6년 됨.', '발령난지 얼마 되지 않아', '들어온지 며칠 만에', '만난지가 오래되었다.', '결혼한지 두 달 만에', '옮긴지 일주일 뒤']) {
      const h = jiB(s);
      expect(h, s).toHaveLength(1);
      expect(h[0].grade, s).toBe('B');
    }
  });
  it('어미 「-는지·-ㄴ지·-든지」, 명사(질문지·기안지·세먼지), 띄어 쓴 것은 잡지 않는다', () => {
    for (const s of ['무엇을 했는지 3번 물었다.', '사실인지 2회 확인했다.', '가능한지 3일 안에 알려 달라.', '해시가 같은지 한 번 더 확인', '들은 적이 있으신지 3절을 통해', '누구든지 2명', '질문지 1번', '결재한 기안지 4부', '세먼지 3일째', '챌린지 1위', '입사한 지 3년', '왜 그런지 몇 번 물었다.']) {
      expect(jiB(s), s).toEqual([]);
    }
  });

  // 제48항 호칭 「씨」 — 세 음절 이름·가명(A·○○) 뒤만 본다(261204 측정). 한 음절 성(김씨)은 성씨를 가리키는 접미사와 갈리지 않아 보지 않는다
  const ssiB = (s: string) => checkNorms(s, { checks: ['spacing'] }).spacing.hits.filter((h: { reason: string }) => h.reason.includes('「씨」'));
  it('이름·가명 뒤에 붙인 「씨」를 잡는다', () => {
    for (const s of ['홍길동씨가 말했다.', '피해자 A씨는 진술했다.', '○○○씨의 진술', '참고인 ○○씨, 출석']) {
      const h = ssiB(s);
      expect(h, s).toHaveLength(1);
      expect(h[0].grade, s).toBe('B');
    }
    expect(ssiB('홍길동씨와 김영희씨는')).toHaveLength(2);
  });
  it('「…씨」 명사·약어·한 음절 성·띄어 쓴 것은 잡지 않는다', () => {
    for (const s of ['날씨가 좋다.', '아저씨가 왔다.', '케이에프씨에 입사했다.', '아이티씨 직원', '홍길동 씨가 말했다.', 'A 씨는', '해바라기씨를 심었다.', '김씨 문중', '마음씨가 곱다.', '말솜씨가 좋다.', '이상해씨', '복숭아씨를 뱉었다.', '씨앗을 심었다.', '케이앤씨 소속', '빨간글씨로 적었다.', '요리솜씨가 좋다.']) {
      expect(ssiB(s), s).toEqual([]);
    }
  });

  // 제42항 나머지 의존 명사(만큼·대로·뿐·듯·채·척·때문) — 관형형 뒤만 본다. 명사 뒤 조사(너만큼·법대로·너뿐)는 붙여 쓴다(261204 측정)
  const depB = (s: string, d: string) => checkNorms(s, { checks: ['spacing'] }).spacing.hits.filter((h: { reason: string }) => h.reason.includes(`「${d}」`));
  const DEP_POS: [string, string][] = [
    ['만큼', '노력한만큼 받는다.'], ['만큼', '먹을만큼 먹었다.'], ['만큼', '할 수 있는만큼 했다.'],
    ['대로', '시키는대로 했다.'], ['대로', '앞서 말씀드린대로 처리했다.'], ['대로', '보고한대로 진행'],
    ['뿐', '보고를 했을뿐 관여하지 않았다.'], ['뿐', '의견일 것일뿐이다.'], ['뿐', '시킨 일을 할뿐이다.'],
    ['듯', '화가 난듯 보였다.'], ['듯', '이해하는듯이 말했다.'],
    ['채', '동의하지 아니한채 진행했다.'], ['채', '문을 열지 않은채로 두었다.'],
    ['척', '모른척을 했다.'], ['척', '아는척 했다.'],
    ['때문', '그것때문에 다퉜다.'], ['때문', '업무때문이다.'],
  ];
  it('관형형 뒤 의존 명사(만큼·대로·뿐·듯·채·척·때문)를 붙여 쓰면 잡는다', () => {
    for (const [d, s] of DEP_POS) {
      const h = depB(s, d);
      expect(h, s).toHaveLength(1);
      expect(h[0].grade, s).toBe('B');
    }
  });
  const DEP_NEG: [string, string][] = [
    ['만큼', '예전만큼 좋지 않다.'], ['만큼', '시간만큼 중요하다.'], ['만큼', '노력한 만큼'],
    ['대로', '반대로 말했다.'], ['대로', '사실대로 말하라.'], ['대로', '그런대로 괜찮다.'], ['대로', '무한대로 늘었다.'], ['대로', '시키는 대로'],
    ['뿐', '사건뿐 아니라'], ['뿐', '파일뿐이다.'], ['뿐', '둘뿐이다.'], ['뿐', '했을 뿐'],
    ['듯', '불현듯 생각났다.'], ['듯', '그럴듯하다.'], ['듯', '비 오듯 쏟아졌다.'], ['듯', '아는듯하다.'], ['듯', '쳇바퀴 돌듯이 일했다.'], ['듯', '감싸안듯 밀쳤다.'],
    ['채', '박민채 대리'], ['채', '안채에 있다.'], ['채', '집 한 채'],
    ['척', '친척 집'], ['척', '친인척 관계'], ['척', '진척이 없다.'], ['척', '모른척하다.'], ['척', '인척 관계'],
    ['때문', '때문에 늦었다.'], ['때문', '그것 때문에'],
  ];
  it('명사 뒤 조사·「…하다」 보조 용언·명사·띄어 쓴 것은 잡지 않는다', () => {
    for (const [d, s] of DEP_NEG) expect(depB(s, d), `${d}: ${s}`).toEqual([]);
  });

  // 제41항 조사는 붙여 쓴다 — 혼자서는 낱말이 될 수 없는 조사가 띄어져 있으면 잡는다(261204 측정). 보다·밖에·마저는 동사·명사·부사와 같은 꼴이라 뺀다
  const josaB = (s: string) => checkNorms(s, { checks: ['spacing'] }).spacing.hits.filter((h: { reason: string }) => h.reason.includes('조사는 앞말에'));
  it('앞말과 띄어 쓴 조사를 잡는다', () => {
    for (const s of ['피해자 에게 말했다.', '위원회 에서 의결했다.', '1일 부터 시행한다.', '퇴근 시간 까지 기다렸다.', '권한 조차 없었다.', '그 경우 에는 감액한다.', '정규직 으로 전환', '회사로 부터 받았다.']) {
      const h = josaB(s);
      expect(h, s).toHaveLength(1);
      expect(h[0].grade, s).toBe('B');
    }
  });
  it('붙여 쓴 조사, 같은 꼴의 다른 말(보다·밖에·마저), 문장 첫머리는 잡지 않는다', () => {
    for (const s of ['피해자에게 말했다.', '한번 해 보다.', '문 밖에 서 있었다.', '남은 일을 마저 했다.', '에서 시작한다.', '위원회에서는 의결했다.', '그것보다 낫다.']) {
      expect(josaB(s), s).toEqual([]);
    }
  });

  it('줄 나눔은 파이썬 splitlines 와 같다(CRLF·U+2028 도 줄을 나눈다)', () => {
    const r = checkNorms('첫 줄\r\n이사장및 이사\u2028할수 있다', { checks: ['spacing'] }).spacing;
    expect(r.hits.map((h: { line: number }) => h.line)).toEqual([2, 3]);
  });
});

describe('check_norms — 문장 부호(부록)', () => {
  it('파이썬 punct_check 와 같은 걸림 — 따옴표 안은 글자로 채워 보고, 따옴표 띄어쓰기는 원문으로 본다', () => {
    const r = checkNorms(PUNCT, { checks: ['punct'] }).punct;
    // 261219 — 조문 표제(제52조 (징계))는 파이썬 원본과 달리 잡지 않는다(사유 문구가 「무시」라 하던 것을 판정으로 옮김)
    expect(r.counts).toEqual({ A: 12, B: 5 });
    expect(r.hits.map((h: { grade: string; line: number; word: string }) => [h.grade, h.line, h.word])).toEqual([
      ['A', 3, ', ……'], ['A', 4, ' ,'], ['A', 5, '음 .'], ['A', 6, '( '], ['A', 6, ' )'], ['A', 7, ',,'], ['A', 7, '、'], ['A', 8, '간 :'],
      ['A', 9, '“ '], ['A', 9, ' ”'], ['A', 10, '‘ '], ['A', 10, ' ’'],
      ['B', 12, ', 그리고 '], ['B', 13, '5,6'], ['B', 14, '...'], ['B', 15, '가ㆍ나와 다, 라ㆍ'], ['B', 16, '사 ('],
    ]);
    expect(r.hits[12]).toMatchObject({ ctx: '사과, 배, 그리고 귤이 있음.', basis: '§4 (1) 해설' });
    expect(r.hits[16]).toMatchObject({ ctx: '조 (징계)와 가상 회사 (본사)임.' });
  });

  it('quote 를 켜면 > 줄과 따옴표 안도 본다', () => {
    const r = checkNorms(PUNCT, { checks: ['punct'], quote: true }).punct;
    expect(r.counts.A).toBe(12 + 2);
  });
});

describe('check_norms — 연결어미 뒤 쉼표', () => {
  it('인원 단위와 서술격 인이 한 줄에 있으면 조건절만 표시한다', () => {
    const line = '| 2인 이상, 기타 | 잔여 인원이 0인 이상, 회의를 열 수 없다 |';
    expect(checkNorms(line, { checks: ['comma'] }).comma.hits).toMatchObject([{ word: '이상,', col: 25 }]);
  });

  it.each([
    '| 1 명 이상, 3만원 이상, 三 이상, 열 명 이상, 기타 |',
    '| 1주 이상, 기타 |',
    '| 이상, 미만 |',
  ])('수량 열거와 범위 머리글은 그대로 둔다 — %s', (line) => {
    expect(checkNorms(line, { checks: ['comma'] }).comma.hits).toEqual([]);
  });

  it('수량 뒤 마지막 쉼표에는 경고하지 않는다', () => {
    expect(checkNorms('| 2 이상, 1명 이상, |', { checks: ['comma'] }).comma.hits).toEqual([]);
  });

  it('한 칸에 수량과 조건절이 섞이면 조건절의 쉼표만 표시한다', () => {
    const line = '| 5인 이상, 임금이 0인 이상, 지급한다 |';
    expect(checkNorms(line, { checks: ['comma'] }).comma.hits).toMatchObject([{ word: '이상,', col: 17 }]);
  });

  it.each(['3만 원', '1억 원', '1억원'])('금액 범위 %s 뒤의 쉼표에는 경고하지 않는다', (amount) => {
    expect(checkNorms(`| ${amount} 이상, 2만 원 미만 |`, { checks: ['comma'] }).comma.hits).toEqual([]);
  });

  it('수량을 열거한 표에서도 조건절 뒤의 쉼표만 잡는다', () => {
    const text = '| 2 이상, 1명 이상, 3개 이상, 40% 이상, 기타 | 확정된 이상, 기록한다 |';
    expect(checkNorms(text, { checks: ['comma'] }).comma.hits).toMatchObject([
      { word: '이상,', col: text.lastIndexOf('이상,') + 1 },
    ]);
  });

  it('파이썬 comma_check 와 같은 걸림 — 「고」로 끝나는 명사·인용·> 줄·「이상과 같이,」는 뺀다', () => {
    const r = checkNorms(COMMA, { checks: ['comma'] }).comma;
    expect(r.counts).toEqual({ A: 6, B: 0 });
    expect(r.hits.map((h: { line: number; ctx: string }) => [h.line, h.ctx])).toEqual([
      [3, '회사는 이를 검토하였고, 그 결과를 알렸음'],
      [4, '근로자가 동의하였으며, 회사도 받아들였음'],
      [11, '다만, 예외가 있음.'],
      [12, '그러나, 결과는 같았음.'],
      [13, '따라서,\t결론을 냄.'],
      [14, '사실이 인정되는 경우,'],
    ]);
  });

  it('warnOnly 면 같은 걸림을 B 로 낸다(PDF·PPTX 추출본)', () => {
    const r = checkNorms(COMMA, { checks: ['comma'], warnOnly: true }).comma;
    expect(r.counts).toEqual({ A: 0, B: 6 });
  });

  it('「피고」「보고」로 끝나도 동사 활용(살피고·살펴보고)이면 어미로 본다 — 명사(원고·피고·결과보고·부당해고)는 그대로 뺀다', () => {
    const src = [
      '회사는 사정을 살피고, 결론을 냈음.',
      '자녀를 보살피고, 출근하였음.',
      '자료를 살펴보고, 회신하였음.',
      '경위를 알아보고, 보고하였음.',
      '지난 일을 돌아보고, 정리하였음.',
      '원고, 피고 모두 출석함.',
      '결과보고, 중간보고를 받음.',
      '부당해고, 정직이 문제됨.',
    ].join('\n');
    const r = checkNorms(src, { checks: ['comma'] }).comma;
    expect(r.hits.map((h: { line: number }) => h.line)).toEqual([1, 2, 3, 4, 5]);
  });

  it('「기고」 앞에 글자가 붙으면 동사 활용(생기고·남기고·맡기고)이라 어미로 본다 — 어절 전체가 「기고」「투고」일 때만 명사', () => {
    const src = [
      '출산전후휴가가 생기고, 유급휴가도 늘어남.',
      '기록을 남기고, 회신하였음.',
      '업무를 맡기고, 결과를 받음.',
      '자료를 살펴보고, 회신하였음.',
      '신문 기고, 강연 등 외부 활동을 함.',
      '학회지 투고, 심사를 거침.',
    ].join('\n');
    const r = checkNorms(src, { checks: ['comma'] }).comma;
    expect(r.hits.map((h: { line: number }) => h.line)).toEqual([1, 2, 3, 4]);
  });

  it('줄은 \\n 으로만 나눈다(파이썬 split("\\n"))', () => {
    const r = checkNorms('검토하였고,\u2028그 결과를 알렸음', { checks: ['comma'] }).comma;
    expect(r.counts.A).toBe(0);
  });
});

describe('check_norms — 공통', () => {
  it('checks 를 비우면 셋 다 돈다', () => {
    const r = checkNorms('도급인이 할수 있는 조치임 .');
    expect(Object.keys(r).sort()).toEqual(['comma', 'punct', 'spacing']);
    expect(r.spacing.counts.A).toBe(1);
    expect(r.punct.counts.A).toBe(1);
  });

  it('hits 는 상한까지(A 먼저) + truncated, counts 는 전부', () => {
    const text = Array.from({ length: 30 }, () => '할수 있음.').join('\n');
    const r = checkNorms(text, { checks: ['spacing'], cap: 10 }).spacing;
    expect(r.counts.A).toBe(30);
    expect(r.hits).toHaveLength(10);
    expect(r.truncated).toBe(true);
  });

  it('40만 자 글도 빠르다', () => {
    const line = '회사는 이를 검토하였고, 그 결과를 알렸음. 도급인이 할수 있는 조치임 . 사과 , 배가 있음.';
    const text = Array.from({ length: Math.ceil(400_000 / line.length) }, () => line).join('\n');
    const t = performance.now();
    checkNorms(text, { cap: 500 });
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe('check_norms — 유니코드·긴 줄(261124 보정)', () => {
  it('숫자는 파이썬 3.13(Unicode 15.1) 의 \\d 범위로 본다 — Node 판이 새로 넣은 숫자는 숫자가 아니다', () => {
    for (const ch of ['\u{11BF0}', '\u{10D40}', '\u{116D0}']) {
      expect(checkNorms(`제 ${ch}조`, { checks: ['spacing'] }).spacing.counts.A).toBe(0);
    }
    expect(checkNorms('제 ١조', { checks: ['spacing'] }).spacing.counts.A).toBe(1);
    expect(new RegExp(toJsSource('\\d'), 'u').test('\u{11BF0}')).toBe(false);
    expect(new RegExp(toJsSource('[\\d)]'), 'u').test('\u{1D7CE}')).toBe(true);
    const notDigit = new RegExp(`^${toJsSource('[\\D가]')}$`, 'u');
    expect([notDigit.test('5'), notDigit.test('\u{11BF0}'), notDigit.test('가')]).toEqual([false, true, true]);
    const digitNot1 = new RegExp(`^${toJsSource('[^\\D1]')}$`, 'u');
    expect([digitNot1.test('1'), digitNot1.test('2'), digitNot1.test('X')]).toEqual([false, true, false]);
    expect(() => toJsSource('[가-\\d]')).toThrow();
  });

  it('칸은 코드포인트로 센다(서로게이트 쌍 = 1칸, 앞 공백 포함)', () => {
    expect(checkNorms('\u{1F600}가 할수 있다', { checks: ['spacing'] }).spacing.hits[0]).toMatchObject({ col: 4, len: 2 });
    expect(checkNorms('  \u{20BB7}음 .', { checks: ['punct'] }).punct.hits[0]).toMatchObject({ col: 4, len: 3 });
    expect(checkNorms('\u{1F600}검토하였고, 끝', { checks: ['comma'] }).comma.hits[0]).toMatchObject({ col: 1, len: 7 });
  });

  it('상한 밖 걸림은 세기만 한다 — 고른 건의 칸·문맥은 상한 없이 낸 것과 같다', () => {
    const text = Array.from({ length: 40 }, (_, i) => (i % 3 ? '도급인이 할수 있는 조치임' : '이사장및 이사, 책상·걸상등이 있음')).join('\n');
    const all = checkNorms(text, { cap: 1e9 });
    const few = checkNorms(text, { cap: 7 });
    for (const k of ['spacing', 'punct', 'comma'] as const) {
      expect(few[k].counts).toEqual(all[k].counts);
      expect(few[k].hits).toEqual(all[k].hits.slice(0, 7));
    }
  });

  it('긴 한 줄·병적 입력도 줄 길이에 비례해 끝나고 판정은 그대로다', { timeout: 20_000 }, () => {
    const long = '할수 있다. '.repeat(20_000);
    expect(checkNorms(long, { checks: ['spacing'] }).spacing.counts.A).toBe(20_000);
    expect(checkNorms(`가${' '.repeat(99_998)}나`).punct.counts).toEqual({ A: 0, B: 0 });
    expect(checkNorms('“가'.repeat(50_000)).spacing.counts).toEqual({ A: 0, B: 0 });
    expect(checkNorms('가,'.repeat(50_000)).comma.counts).toEqual({ A: 0, B: 0 });
    // 같은 모양이 끝에서 맞으면 잡는다
    expect(checkNorms(`사과${' '.repeat(50)}, 배`, { checks: ['punct'] }).punct.hits[0]).toMatchObject({ col: 3, len: 51 });
    expect(checkNorms('“할수 있다” 할수 있다 “그리고 할수', { checks: ['spacing'] }).spacing.counts.A).toBe(1);
    expect(checkNorms('가,나,검토하였고, 끝', { checks: ['comma'] }).comma.hits[0]).toMatchObject({ word: '가,나,검토하였고,' });
  });
});

describe('docs 묶음 — check_norms 도구', () => {
  type Reg = { name: string; handler: (a: object) => Promise<{ content: { text: string }[] }> };
  const tools: Reg[] = [];
  registerDocs({ registerTool: (name: string, _cfg: unknown, handler: Reg['handler']) => tools.push({ name, handler }) });
  const t = tools.find((x) => x.name === 'check_norms')!;
  const call = async (a: object) => JSON.parse((await t.handler(a)).content[0].text);

  it('셋을 돌려 ok 와 함께 낸다, 주민번호 모양이면 멈춘다', async () => {
    const r = await call({ text: '도급인이 할수 있는 조치임.', checks: ['spacing', 'comma'] });
    expect(r).toMatchObject({ ok: true, spacing: { counts: { A: 1, B: 0 } }, comma: { counts: { A: 0, B: 0 } } });
    expect(r.punct).toBeUndefined();
    const stop = await call({ text: '주민번호 900101-1234567 이 있는 글' });
    expect(stop.ok).toBe(false);
    expect(stop.error).toContain('주민등록번호');
  });
});

describe('check_norms — 쉼표: 겹낫표가 겹친 인용(261204 발견 대장 #5)', () => {
  const comma = (t: string) => checkNorms(t, { checks: ['comma'] }).comma as { hits: { word: string }[] };
  it('「」 안에 「」 가 또 있어도 바깥 인용 전체를 뺀다', () => {
    expect(comma('지침은 「쟁의는 「노조법」을 따르는 것을 원칙으로 하며, 예외를 둔다」고 정한다.').hits).toEqual([]);
  });
  it('인용 밖 쉼표는 그대로 잡는다', () => {
    expect(comma('회사는 「「노조법」 제2조」를 검토하였고, 결론을 냈다.').hits.map((h) => h.word)).toEqual(['검토하였고,']);
  });
  it('짝 없는 여는 낫표는 종전처럼 다룬다', () => {
    expect(comma('「근거 「노조법」을 검토하였고, 결론을 냈다.').hits.map((h) => h.word)).toEqual(['검토하였고,']);
  });
});

// The complete hit returned by the baseline for the synthetic range fixtures.
function rangeHit(line: number, col = 10, ctx = '| 근로자 5인 이상, 10인 미만 |') {
  return {
    line, col, ctx, word: '이상,', len: 3, grade: 'A',
    reason: '연결어미 뒤 쉼표는 뺀다(쉼표가 꼭 필요한 곳이 아니면)', basis: '연결어미 뒤 쉼표',
  };
}

describe('T2 cell endings and packed baseline output', () => {
  const mixedRow = '| 근로자 5인 이상, 10인 미만 | 잔여 인원이 0인 이상, 회의를 열 수 없다 |';
  const survivingHit = (line: number) => rangeHit(line, 33, '| 잔여 인원이 0인 이상, 회의를 열 수 없');

  it('N1.65 keeps only the second baseline hit', () => {
    expect(checkNorms(mixedRow, { checks: ['comma'] })).toEqual({
      comma: { counts: { A: 1, B: 0 }, hits: [survivingHit(1)] },
    });
  });

  it('keeps the baseline hit for a conditional 한 without a unit', () => {
    const text = '| 당직 한 이상, 5인 이하 |';
    expect(checkNorms(text, { checks: ['comma'] })).toEqual({
      comma: { counts: { A: 1, B: 0 }, hits: [rangeHit(1, 8, text)] },
    });
  });

  it.each([
    [' / ', 31, '| 근로자 5인 이상, 10인 미만 /', '만 / 근로자 11인 이상, 20인 미만임 |'],
    [', ', 30, '| 근로자 5인 이상, 10인 미만, 근', '미만, 근로자 11인 이상, 20인 미만임 |'],
    ['<br>', 32, '| 근로자 5인 이상, 10인 미만<br', '<br>근로자 11인 이상, 20인 미만임 |'],
  ] as const)('keeps both baseline hits when the last range ends mid-clause (%s)', (joiner, col, first, last) => {
    const text = `| 근로자 5인 이상, 10인 미만${joiner}근로자 11인 이상, 20인 미만임 |`;
    expect(checkNorms(text, { checks: ['comma'] })).toEqual({
      comma: { counts: { A: 2, B: 0 }, hits: [rangeHit(1, 10, first), rangeHit(1, col, last)] },
    });
  });

  it.each([
    { quote: false, warnOnly: false }, { quote: true, warnOnly: false },
    { quote: false, warnOnly: true }, { quote: true, warnOnly: true },
  ])('preserves masked text and code-point columns with %j', ({ quote, warnOnly }) => {
    const text = [
      '> 검토하였고, 결정했다.', '', '| 🧭 | 근로자 5인 이상, 10인 미만 | 잔여 인원이 0인 이상, 회의를 연다 |',
    ].join('\r') + '\r\n\r\n🧭 “검토하였고, 알렸다.” 검토하였고, 결정했다.';
    const grade = warnOnly ? 'B' : 'A';
    expect(checkNorms(text, { checks: ['comma'], quote, warnOnly })).toEqual({
      comma: {
        counts: warnOnly ? { A: 0, B: 2 } : { A: 2, B: 0 },
        hits: [
          { ...rangeHit(3, 37, '| 잔여 인원이 0인 이상, 회의를 연다 |'), grade },
          { ...rangeHit(5, 17, '검토하였고, 결정했다.'), word: '검토하였고,', len: 6, grade },
        ],
      },
    });
  });

  it.each([499, 500, 501])('applies the default cap after range exclusions with %i surviving hits', count => {
    // Each baseline row has two hits. Only its second hit survives.
    const text = Array.from({ length: count }, () => mixedRow).join('\n');
    expect(checkNorms(text, { checks: ['comma'] })).toEqual({
      comma: {
        counts: { A: count, B: 0 },
        hits: Array.from({ length: Math.min(count, 500) }, (_, i) => survivingHit(i + 1)),
        ...(count > 500 && { truncated: true }),
      },
    });
  });
});

describe('bounded table integer ranges', () => {
  const row = '| 근로자 5인 이상, 10인 미만 |';
  const head = '| 구분 | 기준 |';
  const hits = (text: string) => checkNorms(text, { checks: ['comma'] }).comma.hits;

  it.each(['|', '|---|', '|---|---|---|', '|===|===|', '|---|-- --|', '|---||', '|:::|---|'])(
    'keeps a rejected header and all following pipe rows for %s', separator => {
      const text = [row.slice(0, -1) + '| 비고 |', separator, '| 가 | 나 |', row].join('\n');
      expect(hits(text)).toMatchObject([{ line: 1, col: 10 }, { line: 4, col: 10 }]);
    },
  );

  it.each(['', '---', '문자 \\| 예시', '`a|b`'])('resumes at an isolated row after %j', end => {
    expect(hits([head, '|===|===|', end, row].join('\n'))).toHaveLength(end ? 1 : 0);
    expect(hits([head, '|===|===|', end, '', row].join('\n'))).toHaveLength(0);
  });

  it('resumes at a verified fresh header and excludes overflow cells', () => {
    expect(hits([head, '|---|', row, head, '|---|---|', '| 가 | 나 ' + row].join('\n')))
      .toMatchObject([{ line: 3 }, { line: 6 }]);
  });

  it.each(['```', '~~~~'])('a fence anywhere keeps standalone warnings even after it closes %s', fence => {
    const text = [fence, row, fence.slice(1), row, fence, row, '', row].join('\n');
    expect(checkNorms(text, { checks: ['comma'] })).toEqual({
      comma: { counts: { A: 4, B: 0 }, hits: [2, 4, 6, 8].map(line => rangeHit(line)) },
    });
  });

  it.each(['  ', '    ', '- '])('preserves protected prefixes %j', prefix => {
    expect(hits(prefix + row)).toMatchObject([{ line: 1, col: 10 + prefix.length }]);
  });

  it('keeps a quoted block at its baseline', () => {
    expect(hits('> ' + row)).toHaveLength(0);
  });

  it('uses the source comma after an astral character in masked quotes', () => {
    expect(hits('| “🧭|나” ' + row + ' 잔여 인원이 0인 이상, 회의를 연다 |'))
      .toMatchObject([{ col: 41 }]);
  });

  it.each(['인 경우에는', '에 해당하면', '일 때', '이면', '사업장은 신고한다.', '이 되면 적용한다'])(
    'keeps a continued clause before %s', tail => {
      expect(hits(row + ' ' + tail + ' |')).toMatchObject([{ col: 10 }]);
    },
  );

  it.each(['`문자 | 근로자 5인 이상, 10인 미만 |', '``가`| 근로자 5인 이상, 10인 미만 |``', '“문자 | 근로자 5인 이상, 10인 미만 |', '구분\\| 근로자 5인 이상, 10인 미만 |'])(
    'does not manufacture a cell in %s', text => {
      expect(hits('| ' + text)).toHaveLength(1);
    },
  );

  it('recognizes a real delimiter after an even number of backslashes', () => {
    expect(hits('| 구분\\\\' + row)).toHaveLength(0);
  });

  it.each(['10인 미만', '9인 이하', '11세 이하', '11인 이하로 줄이면', '1,00인 미만'])(
    'keeps unproved bounds with upper endpoint %s', end => {
      expect(hits('| 직원 10인 이상, ' + end + ' |')).toMatchObject([{ col: 10 }]);
    },
  );

  it.each(['11명 이하', '1,000인 미만'])('accepts a converted or grouped headcount %s', end => {
    expect(hits('| 직원 10인 이상, ' + end + ' |')).toEqual([]);
  });

  it('accepts equal inclusive endpoints beyond Number precision', () => {
    expect(hits('| 직원 90071992547409930인 이상, 90071992547409930인 이하 |')).toHaveLength(0);
    expect(hits('| 직원 90071992547409931인 이상, 90071992547409930인 이하 |')).toHaveLength(1);
  });
});
describe('fix1a baseline warnings', () => {
  const range = '근로자 5인 이상, 10인 미만';
  const row = `| ${range} |`;
  const head = '| 구분 | 기준 |';
  const sep = '|---|---|';
  const overflow = '| 가 | 나 ' + row;
  const tight = `|${range}|비고|`;

  // Every range in these fixtures has one baseline warning at the original word.
  function keep(...lines: string[]) {
    const result = checkNorms(lines.join('\n'), { checks: ['comma'] }).comma;
    const expected = lines.flatMap((line, i) => line.includes(range)
      ? [{ word: '이상,', grade: 'A', line: i + 1, col: line.indexOf('이상,') + 1 }]
      : []);
    expect(result.counts).toEqual({ A: expected.length, B: 0 });
    expect(result.hits).toMatchObject(expected);
  }

  it.each(['`a|b', '“a|b', '「a|b', "don't use a|b", "it's a|b"])(
    '01 rejected table survives unfinished span %s', broken => {
      keep(head, '|===|===|', broken, row);
    });
  it.each(['| “미종결 | x |', '| `코드 | x |', '“가|나', "| O'Brien |", "| it's | x |"])(
    '01 unfinished row cannot widen the table %s', broken => {
      keep(head, sep, broken, overflow);
    });
  it('01 uncertain pipe row protects its range and following row', () => {
    keep(row + " don't |", row);
  });
  it.each([[head, '---|---'], ['가 | 나', sep], ['가 | 나', '---|---']])(
    '02 omitted edges preserve width %s / %s', (header, delimiter) => {
      keep(header, delimiter, overflow);
      keep(header, delimiter, tight);
    });
  it.each(['`', '``'])('03 multiline inline code %s', ticks => {
    keep('앞 ' + ticks + '예시', row, '끝' + ticks + ' 뒷말');
  });
  it.each(['> 인용', '- 항목', '1) 항목'])('03 lazy paragraph %s', start => {
    keep(start, '설명이 이어진다', row, row);
  });
  it('03 lazy quotation retains first capped warning', () => {
    expect(checkNorms(['> 인용', row, '검토하였고, 결정했다.'].join('\n'), { checks: ['comma'], cap: 1 }).comma)
      .toMatchObject({ counts: { A: 2, B: 0 }, hits: [{ line: 2, col: 10, word: '이상,' }], truncated: true });
  });
  it.each(['```a```', '```bash``` 형식으로 적는다.', '``` bad`x'])(
    '04 invalid backtick info before real fence %s', fake => {
      keep(fake, '', '```', row, '```');
    });
  it('04 fullwidth space cannot close a fence', () => keep('```', '```　', row, '```'));
  it('04 tilde info with U+2028', () => {
    keep('~~~설명\u2028추가', row, '~~~');
    keep('~~~설명\u2028<pre>', '</pre>', row, '~~~');
  });
  it.each([
    ['1. 단계', '', '    ```', '    code', '   ```'],
    ['- 항목', '  ```', '  코드'],
  ])('04 list fence before a new top-level fence %s', (...prefix) => {
    keep(...prefix, '', '본문', '', '```', row, '```');
  });
  it.each(['`x`', '끝\\`'])('05 escaped first backtick in a run %s', ending => {
    keep('| \\``앞 ' + row + ' ' + ending + ' |');
  });
  it('06 heading with pipe ends table width', () => keep(head, sep, '# 제목 | 부제', tight));
  it.each(['|', '　|', '|   ||'])('07 empty cells before continuation %s', gap => {
    keep(row + gap + ' 인 경우 |');
  });
  it.each([[head, sep], ['| 제목 |', '|---|']])('07 formal row with continuation %s', (header, delimiter) => {
    keep(header, delimiter, row + ' 인 경우 |');
  });
  it.each([['<!--', '-->'], ['<pre>', '</pre>'], ['<PRE class="example">', '</PRE>']])(
    '08 HTML block %s', (open, close) => keep(open, '', head, sep, row, close));
  it.each(['일 경우', '인 때', '일 경우에는', '의 경우', '에 해당하는 경우', '이라면'])(
    '09 continued clause %s', tail => keep(row + ' ' + tail + ' |'));
  it.each(['－', '─', '—'])('10 reject non-hyphen separator %s', dash => {
    keep(row + ' 머리 |', `|${dash}|${dash}|`, '| 가 | 나 |', row);
  });
});
describe('fix1a r2 baseline warnings', () => {
  const range = '근로자 5인 이상, 10인 미만';
  const row = '| ' + range + ' |';
  const head = '| 구분 | 기준 |';
  const sep = '|---|---|';
  const overflow = '| 가 | 나 ' + row;
  function keep(...lines: string[]) {
    const result = checkNorms(lines.join('\n'), { checks: ['comma'] }).comma;
    const expected = lines.flatMap((line, i) => line.includes(range)
      ? [{ line: i + 1, col: line.indexOf('이상,') + 1, len: 3, grade: 'A', word: '이상,' }]
      : []);
    expect(result.counts).toEqual({ A: expected.length, B: 0 });
    expect(result.hits).toMatchObject(expected);
  }

  it.each([
    ['- 항목', '', '  이어지는 문단'], ['1. 항목', '', '   이어지는 문단'],
    ['- 항목', '', '\t이어지는 문단'], ['- 가', '  - 나', '', '  바깥 항목 문단'],
    ['-', '    이어짐'], ['1.', '   항목'], ['[^1]: 각주 설명'],
    ['-', '   ```', '```'], ['<div>', '```', '', '```'],
    ['<div align="center">요약</div>'], ['<script>a()</script>'], ['<br>'],
  ])('requires isolation after %j', (...prefix) => keep(...prefix, row));
  it.each(['===', '---', '본문'])('requires isolation before %s', next => keep(row, next));
  it.each(['–', '−', '―', '‐', '‑', '‒', '━', 'ㅡ', 'ー', '~', '·', '.'])(
    'rejects the entire run with unpadded cells %s', mark =>
      keep(row + ' 머리 |', '|' + (mark.repeat(3) + '|').repeat(2), '| 가 | 나 |', row));
  it.each([' ' + row, 'a|b', '|a|b|', '|`a|b', '    | 가 |'])(
    'requires every row in the run to qualify %j', other => keep(row, other, row));
  it('accepts consecutive isolated rows with a whitespace-only boundary', () => {
    expect(checkNorms(['본문', ' \t', row, row, '', '끝'].join('\n'), { checks: ['comma'] }).comma.hits).toEqual([]);
  });
  it('keeps pipes inside a link destination', () => keep('| [문서](<예시' + row + '끝>) |'));
  it('keeps a CRLF reference title', () => keep('[문서]: /x "설명\r', row + '\r', '끝"'));
  it('keeps a multiline quotation', () => keep('「다음 예문을 인용한다.', row, '여기까지다.」'));
  it.each([
    [head, sep, overflow, '| - | - | - |'], [head, sep, overflow, '|---|---|---|'],
    ['| 구분 |', '|---|', '| 가 ' + row, '| - | - |'],
    ['구분 | 기준', '---|---', '|' + range + '|비고|', '|-|-|'],
    [head, sep, '|가|나|' + range + '|', '|-|-|-|'],
    [head, sep, '| 가 | 나 | 다 |', '|:-:|:-:|:-:|', overflow],
    ['| 구분 |', '|---|', '| 가 | 나 |', '|---|---|', '| 다 ' + row],
    [head, sep, '| 가 <!-- 메모 --> | 나 |', overflow],
    [head, sep, '| 가 <pre>x</pre> | 나 |', overflow],
  ])('retains the original header width %j', (...lines) => keep(...lines));
  it.each([
    ['<script>', '</script>'], ['  <STYLE media="all">', '</style>'], ['<textarea>', '</textarea>'],
    ['<!-- 설명', '-->'], ['<?php', '?>'], ['<!DOCTYPE html', '>'], ['<![CDATA[', ']]>'],
  ])('a line-leading HTML marker keeps standalone warnings even after the block closes %s', (open, close) => {
    keep(open, '', row, '', close);
    keep(open, '', head, sep, '| 가 ' + row, '', close);
    expect(checkNorms([open, '', close, '', row].join('\n'), { checks: ['comma'] })).toEqual({
      comma: { counts: { A: 1, B: 0 }, hits: [rangeHit(5)] },
    });
  });
  it.each(['div', 'details', 'table', 'span'])('keeps HTML content before a blank line %s', tag => {
    keep('<' + tag + '>', row, '</' + tag + '>');
    keep('<' + tag + '>', head, sep, '| 가 ' + row, '</' + tag + '>');
  });
  it('keeps the capped textarea warning', () => {
    expect(checkNorms(['<textarea>', row, '</textarea>', '검토하였고, 결정했다.'].join('\n'),
      { checks: ['comma'], cap: 1 }).comma).toMatchObject({
      counts: { A: 2, B: 0 }, hits: [{ line: 2, col: 10, word: '이상,' }], truncated: true,
    });
  });
  it('keeps the baseline response within the long fence scan budget', () => {
    const input = '~'.repeat(16_000) + '\u2028x';
    const start = performance.now();
    expect(checkNorms(input, { checks: ['comma'] }).comma).toEqual({ counts: { A: 0, B: 0 }, hits: [] });
    expect(performance.now() - start).toBeLessThan(150);
  });
});
describe('fix1a r2 additional baseline warnings', () => {
  const row = '| 근로자 5인 이상, 10인 미만 |';
  it.each([['"', '"'], ['“', '”'], ['「', '」']])('requires self-contained code spans in each cell %s', (open, close) => {
    const tick = open + '`' + close;
    expect(checkNorms('| ' + tick + ' ' + row + ' ' + tick + ' |', { checks: ['comma'] }).comma.hits)
      .toMatchObject([{ line: 1, col: 16, word: '이상,' }]);
  });
  it('keeps a formal-looking table in the second paragraph of a list item', () => {
    const text = ['1. 적용 대상', '', '   아래 표와 같다.', '| 구분 | 기준 |', '|---|---|', '| 소규모 ' + row].join('\n');
    expect(checkNorms(text, { checks: ['comma'] }).comma.hits).toMatchObject([{ line: 6, word: '이상,' }]);
  });
});
describe('fix1a r2 block precedence baseline warnings', () => {
  it('recognizes a real fence after an inline tag mention', () => {
    const row = '| 근로자 5인 이상, 10인 미만 |';
    const text = ['본문에서 `<pre>`를 설명한다.', '', '~~~설명\u2028', '</pre>', '', row, '', '~~~'].join('\n');
    expect(checkNorms(text, { checks: ['comma'] }).comma.hits)
      .toMatchObject([{ line: 6, col: 10, word: '이상,' }]);
  });
});

describe('isolated rows — round 3 baseline responses', () => {
  it.each(isolatedRowReview)('$name', ({ lines, line, col, ctx, cap, total }) => {
    expect(checkNorms(lines.join('\n'), { checks: ['comma'], cap })).toEqual({
      comma: {
        counts: { A: total ?? 1, B: 0 }, hits: [rangeHit(line, col, ctx ?? lines[line - 1])],
        ...(cap !== undefined && (total ?? 1) > cap && { truncated: true }),
      },
    });
  });

  const row = '| 근로자 5인 이상, 10인 미만 |';
  const check = (...lines: string[]) => checkNorms(lines.join('\n'), { checks: ['comma'] }).comma;
  it.each(['<code>', '`a`', '[x]', ']'])('one inline marker rejects the entire adjacent run %s', marker => {
    expect(check(row, '| ' + marker + ' |', row)).toEqual({
      counts: { A: 2, B: 0 }, hits: [rangeHit(1), rangeHit(3)],
    });
    expect(check(row, '', '| ' + marker + ' |').hits).toEqual([]);
  });
  it.each(['text ~~~', 'text ```', '> 1.\t+ * - <tag>'])('a later document marker also protects earlier rows %s', marker => {
    expect(check(row, '', marker)).toEqual({ counts: { A: 1, B: 0 }, hits: [rangeHit(1)] });
  });
  it('counts nested quotation marks across runs and resumes after the last closer', () => {
    expect(check('「『“‘', '', row, '', '’”』', '', row, '', '」', '', row)).toEqual({
      counts: { A: 2, B: 0 }, hits: [rangeHit(3), rangeHit(7)],
    });
  });
  // 4바퀴 닫힌 보호 조건: HTML 시작 줄이 있는 문서는 정식 표도 제외하지 않는다(기준본 경고 유지).
  it('keeps the baseline warning for a table in a document containing HTML lines', () => {
    expect(check('<div>', '</div>', '', '| 구분 | 기준 |', '|---|---|', '| 가 ' + row).hits).toHaveLength(1);
  });
  it('keeps the baseline warning inside YAML front matter', () => {
    expect(check('---', 'title: 예시', '', '| 근로자 5인 이상, 10인 미만 |', '', '---').hits).toHaveLength(1);
  });
});

// 1b 3각 검수(페이블·오푸스·아스트라): 입증되지 않은 칸은 기준본 경고를 남긴다.
describe('1b review — keeps the baseline comma warning', () => {
  const warns = (text: string) => checkNorms(text, { checks: ['comma'] }).comma.hits.length;
  it.each([
    ['| 월 8일 이상, 3개월 미만 |'],
    ['| 주 5일 이상, 3개월 미만 |'],
    ['| 연 15일 이상, 1개월 미만 |'],
    ['| 근속 1개월 이상, 월 60일 미만 |'],
    ['| 월 60시간 이상, 4000분 미만 |'],
    ['| 평균임금 만 5,000원 이상, 1만원 미만 |'],
    ['| 만 2,000명 이상, 15,000명 미만 |'],
    ['| 근로자 0,500명 이상, 1,000명 미만 |'],
    ['| 1㎡ 이상, 0,500㎡ 미만 |'],
    ['| 00,100㎡ 이상, 1,000㎡ 미만 |'],
    ['| ０,５００㎡ 이상, １,０００㎡ 미만 |'],
    ["'예시를 든다.\n\n| 1,000㎡ 이상, 2,000㎡ 미만 |\n\n끝.'"],
  ])('%s', (text) => {
    expect(warns(text)).toBe(1);
  });
  it.each([
    ['| 만 18세 이상, 만 60세 미만 |'],
    ['| 주 2일 이상, 5일 미만 |'],
    ['| 1,000㎡ 이상, 2,000㎡ 미만 |'],
  ])('still exempts %s', (text) => {
    expect(warns(text)).toBe(0);
  });
});

// 조각 2 검수(아스트라): 문서 보호 조건이 BOM 머리말·`1)` 목록 뒤 HTML 에도 걸려 기준본 경고를 유지한다.
describe('slice 2 review — document guard keeps the baseline warning', () => {
  const warns = (text: string) => checkNorms(text, { checks: ['comma'] }).comma.hits.length;
  it.each([
    ['\uFEFF---\n문서: 급여규정\n---\n\n구분 | 적용 기준\n--- | ---\n직원 | 근로자 5인 이상, 10인 미만'],
    ['1) <div>수당 산정</div>\n\n구분 | 적용 기준\n--- | ---\n직원 | 근로자 5인 이상, 10인 미만'],
  ])('%#', (text) => {
    expect(warns(text)).toBe(1);
  });
  it('still exempts the plain outer-pipe-less table', () => {
    expect(warns('구분 | 적용 기준\n--- | ---\n직원 | 근로자 5인 이상, 10인 미만')).toBe(0);
  });
});
