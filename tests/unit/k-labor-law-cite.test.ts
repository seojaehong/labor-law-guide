// verify_law_citations 의 인용 추출(parseLawCitations)·법령명 목록 — 네트워크 없음. G4 3인 재현 입력(261201)
import { describe, expect, it } from 'vitest';

import { articleUnits, BLOCKING, judgeUnit, parseLawCitations } from '../../tools/k-labor/lib/law-cite.mjs';
import { LAW_BY_KEY, LAW_NAMES, nameKey } from '../../tools/k-labor/lib/law-names.mjs';

type Cite = { kind: string; label: string; law?: string; lawId?: string | null; reason?: string; viaSame?: string };
const rows = (s: string) => (parseLawCitations(s).cites as Cite[]).map((c) => `${c.kind} ${c.label}`);

describe('조문 인용 추출 — 법령 이름은 목록에 있는 것만', () => {
  it('띄어 쓴·긴 법령명은 통째로, 약칭은 공식 이름으로', () => {
    expect(rows('근로자퇴직급여 보장법 제8조 제1항에 따라')).toEqual(['check 근로자퇴직급여 보장법 제8조 제1항']);
    expect(rows('노동조합 및 노동관계조정법 제81조 제1항 제4호')).toEqual(['check 노동조합 및 노동관계조정법 제81조 제1항 제4호']);
    expect(rows('남녀고용평등과 일·가정 양립 지원에 관한 법률 제14조의2')).toEqual(['check 남녀고용평등과 일ㆍ가정 양립 지원에 관한 법률 제14조의2']);
    expect(rows('근기법 제23조, 퇴직급여법 제8조, 중처법 제4조')).toEqual(['check 근로기준법 제23조', 'check 근로자퇴직급여 보장법 제8조', 'check 중대재해 처벌 등에 관한 법률 제4조']);
    expect(rows('헌법재판소 결정과 헌법 제32조 제3항')).toEqual(['check 대한민국헌법 제32조 제3항']);
    const c = parseLawCitations('근로기준법 제60조').cites[0] as Cite;
    expect(c).toMatchObject({ law: '근로기준법', lawId: '001872' });
  });

  it('목록 밖 이름(사내 규정·행정규칙·일반 낱말)은 대조 대상 아님 — 법령으로 묻지 않는다', () => {
    for (const s of ['회사 취업규칙 제12조', '「단체협약」 제30조', '「근로계약서」 제3조', '회사 인사규칙 제5조', '「합성 검토 메모」 제1조', '개정법 제60조', '노동법 제5조', '「근로감독관 집무규정」 제68조']) {
      const r = parseLawCitations(s).cites as Cite[];
      expect(r.length, s).toBe(1);
      expect(r[0].kind, s).toBe('skip');
      expect(r[0].law, s).toBeUndefined();
    }
  });

  it('시행령·시행규칙 — 「」 뒤, 홀로 쓴 것은 앞 법령의 하위법령', () => {
    expect(rows('「근로기준법」 시행령 제2조 제1항')).toEqual(['check 근로기준법 시행령 제2조 제1항']);
    expect(rows('근로기준법 제2조 및 시행령 제2조')).toEqual(['check 근로기준법 제2조', 'check 근로기준법 시행령 제2조']);
    expect(rows('중대재해 처벌 등에 관한 법률 제4조. 같은 법 시행령 제4조, 같은 영 제5조')).toEqual([
      'check 중대재해 처벌 등에 관한 법률 제4조', 'check 중대재해 처벌 등에 관한 법률 시행령 제4조', 'check 중대재해 처벌 등에 관한 법률 시행령 제5조',
    ]);
    expect((parseLawCitations('근로기준법 시행령 제2조').cites[0] as Cite).lawId).toBeNull();
  });

  it('같은 법 — 이름만 나온 법령도 앞 법령이 되고, 제목에서 끊기며, 목록 밖 이름 뒤면 대조 대상 아님', () => {
    expect(rows('근로기준법 제60조\n\n## 2. 퇴직금\n\n근로자퇴직급여 보장법에서 정한 중간정산은 같은 법 제8조에 따른다.')).toEqual([
      'check 근로기준법 제60조', 'check 근로자퇴직급여 보장법 제8조',
    ]);
    expect(rows('최저임금법은 효력을 정하는데, 근로기준법 제60조가 있고 같은 법 제54조도 있다.')).toEqual(['check 근로기준법 제60조', 'check 근로기준법 제54조']);
    expect(rows('근로기준법 제60조\n## 3\n같은 법 제999조')).toEqual(['check 근로기준법 제60조', 'unresolved 같은 법 제999조']);
    expect(rows('「근로감독관 집무규정」 제68조. 같은 법 제200조')).toEqual(['skip 근로감독관 집무규정 제68조', 'skip 근로감독관 집무규정 제200조']);
    expect(rows('같은 법 제5조')).toEqual(['unresolved 같은 법 제5조']);
  });

  it('문서 안 정의 약칭 「(이하 "노조법")」', () => {
    expect(rows('「노동조합 및 노동관계조정법」(이하 "노조법"이라 한다) 제81조제1항제1호. 노조법 제82조')).toEqual([
      'check 노동조합 및 노동관계조정법 제81조 제1항 제1호', 'check 노동조합 및 노동관계조정법 제82조',
    ]);
    expect(rows('「근로기준법」(이하 "법"이라 한다) 제23조에 따른다. 법 제26조')).toEqual(['check 근로기준법 제23조', 'check 근로기준법 제26조']);
  });

  it('열거·같은 조·제목 괄호·가지호·목·단서', () => {
    expect(rows('근로기준법 제60조 제1항 및 제2항, 제200조에 따른다.')).toEqual(['check 근로기준법 제60조 제1항', 'check 근로기준법 제60조 제2항', 'check 근로기준법 제200조']);
    expect(rows('근로기준법 제60조 제1항 및 같은 조 제2항')).toEqual(['check 근로기준법 제60조 제1항', 'check 근로기준법 제60조 제2항']);
    expect(rows('근로기준법 제44조 내지 제999조')).toEqual(['check 근로기준법 제44조', 'check 근로기준법 제999조']);
    expect(rows('근로기준법 제60조 제1항부터 제4항까지')).toEqual(['check 근로기준법 제60조 제1항', 'check 근로기준법 제60조 제4항']);
    expect(rows('근로기준법 제60조(연차 유급휴가) 제9항')).toEqual(['check 근로기준법 제60조(연차 유급휴가) 제9항']);
    expect(rows('근로기준법 제2조 제1항 제1호의3 가목 단서')).toEqual(['check 근로기준법 제2조 제1항 제1호의3 가목 단서']);
    expect(rows('근로기준법 제23조 1항')).toEqual(['check 근로기준법 제23조 제1항']);
  });

  it('구법·부칙·인용블록은 대조 대상 아님, 표기 변형(줄 넘김·굵게·겹낫표·전각)은 읽는다', () => {
    expect(rows('구 근로기준법 제102조에 따라')).toEqual(['skip 구 근로기준법 제102조']);
    expect(rows('구 근로기준법(2019. 1. 15. 법률 제16270호로 개정되기 전의 것) 제60조')).toEqual(['skip 구 근로기준법 제60조']);
    expect(rows('근로기준법 부칙 제2조')).toEqual(['skip 근로기준법 부칙 제2조']);
    expect(rows('> 근로기준법 제102조에 따라')).toEqual(['skip 근로기준법 제102조']);
    expect(rows('근로기준법\n제60조')).toEqual(['check 근로기준법 제60조']);
    expect(rows('**근로기준법** 제23조, 「「근로기준법」」 제60조, 『근로기준법』 제54조, 근로기준법상 제2조, 근로기준법 제６０조')).toEqual([
      'check 근로기준법 제23조', 'check 근로기준법 제60조', 'check 근로기준법 제54조', 'check 근로기준법 제2조', 'check 근로기준법 제60조',
    ]);
  });

  it('이름 없이 쓴 「제N조」는 대조하지 않고 unbound 줄로 센다(표 칸을 넘어 잇지 않는다)', () => {
    expect(parseLawCitations('법 제60조처럼\n둘째 줄 제5조').unbound).toEqual([1, 2]);
    const t = parseLawCitations('| 근로기준법 | 제60조 |');
    expect(t.cites).toEqual([]);
    expect(t.unbound).toEqual([1]);
  });

  it('긴 글·병적 입력도 빠르다(30만 자)', () => {
    const cases = ['근로기준법 제60조 제1항 및 '.repeat(10_000), '법'.repeat(300_000), '「'.repeat(300_000), '1,'.repeat(150_000), `${'가'.repeat(299_990)} 제1조`, '같은 법 제1조 '.repeat(30_000)];
    for (const s of cases) {
      const t0 = performance.now();
      parseLawCitations(s.slice(0, 300_000));
      expect(performance.now() - t0, s.slice(0, 12)).toBeLessThan(3_000);
    }
  });
});

// G4 2차(아스트라·오푸스·페이블, 40a8bd21 대상) 재현 입력 — G4r2_수렴표.md A1~A17
describe('G4 2차 — 인용 추출', () => {
  const kinds = (s: string) => (parseLawCitations(s).cites as Cite[]).map((c) => c.kind);

  it('A11 「조의 + 수량」은 가지번호가 아니다', () => {
    expect(rows('근로기준법 제26조의 30일 전에 예고한다')).toEqual(['check 근로기준법 제26조']);
    expect(rows('근로기준법 제60조 제6항 제2호의 3가지 경우')).toEqual(['check 근로기준법 제60조 제6항 제2호']);
    expect(rows('근로기준법 제76조의3 제1항')).toEqual(['check 근로기준법 제76조의3 제1항']);
  });

  it('A12 「각 목」「각 호」는 목·호 번호가 아니다', () => {
    expect(rows('근로기준법 제60조 제6항 제1호 각 목 외의 부분')).toEqual(['check 근로기준법 제60조 제6항 제1호']);
    expect(rows('근로기준법 제60조 제6항 각 호')).toEqual(['check 근로기준법 제60조 제6항']);
  });

  it('A10 낫표 안 시행령(「근로기준법 시행령」 제N조)과 그 뒤 약칭', () => {
    expect(rows('「근로기준법 시행령」 제2조 제1항')).toEqual(['check 근로기준법 시행령 제2조 제1항']);
    expect(rows('「근로기준법 시행령」(이하 "영"이라 한다) 제2조. 영 제3조')).toEqual(['check 근로기준법 시행령 제2조', 'check 근로기준법 시행령 제3조']);
  });

  it('A7 목록 밖 법령(조 없이 언급·시행령 포함)은 앞 법령 자리를 바꾼다, 모법 없는 시행령은 보류', () => {
    expect(rows('근로기준법 제60조. 「가상지원법」에 따른 업무는 같은 법 제102조에 따른다.')).toEqual(['check 근로기준법 제60조', 'skip 가상지원법 제102조']);
    expect(rows('근로기준법 제43조. 출입국관리법 시행령 제88조')).toEqual(['check 근로기준법 제43조', 'skip 출입국관리법 시행령 제88조']);
    expect(rows('근로기준법 제60조. 출입국관리법은 체류를 정하고, 같은 법 제120조가 벌칙이다.')).toEqual(['check 근로기준법 제60조', 'skip 출입국관리법 제120조']);
    expect(rows('근로기준법 제60조. 공무원연금법상 제64조, 같은 법 제65조')).toEqual(['check 근로기준법 제60조', 'skip 공무원연금법 제64조', 'skip 공무원연금법 제65조']);
    expect(kinds('회사 취업규칙은 근로기준법 제23조를 따르고 같은 규칙 제45조가 절차를 정한다.')).toEqual(['check', 'unresolved']);
    expect(rows('산업안전보건기준에 관한 규칙 제42조, 같은 규칙 제43조')).toEqual(['check 산업안전보건기준에 관한 규칙 제42조', 'check 산업안전보건기준에 관한 규칙 제43조']);
    expect(rows('안전보건규칙 제42조. 같은 규칙 제43조')).toEqual(['check 산업안전보건기준에 관한 규칙 제42조', 'check 산업안전보건기준에 관한 규칙 제43조']);
    expect(kinds('## 2\n시행령 제5조')).toEqual(['unresolved']);
    // 「방법」「적법」 같은 낱말은 법령 이름이 아니다 — 앞 법령을 끊지 않는다
    expect(rows('근로기준법 제60조. 이 방법은 적법하고, 같은 법 제54조도 같다.')).toEqual(['check 근로기준법 제60조', 'check 근로기준법 제54조']);
  });

  it('A8 구법 표지는 같은 법·동법·시행령·약칭이 물려받는다, 약칭 정의 괄호는 구법이 아니다', () => {
    expect(rows('구 근로기준법 제60조 및 같은 법 제102조')).toEqual(['skip 구 근로기준법 제60조', 'skip 구 근로기준법 제102조']);
    expect(kinds('구 근로기준법(2019. 1. 15. 법률 제16270호로 개정되기 전의 것) 제60조, 같은 법 제102조, 동법 시행령 제2조')).toEqual(['skip', 'skip', 'skip']);
    expect(kinds('구 근로기준법(이하 "구법"이라 한다) 제60조. 구법 제102조')).toEqual(['skip', 'skip']);
    expect(kinds('(구) 근로기준법 제60조')).toEqual(['skip']);
    expect(rows('근로기준법(이하 "개정법"이라 한다) 제102조')).toEqual(['check 근로기준법 제102조']);
  });

  it('A9 약칭은 정의한 자리부터, 인용블록 정의는 블록 안만, 「(이하 같다)」는 약칭 아님', () => {
    expect(rows('근로기준법(이하 "준거법"이라 한다). 준거법 제102조.\n> 최저임금법(이하 "준거법"이라 한다).')).toEqual(['check 근로기준법 제102조']);
    expect(rows('근로기준법(이하 "법"이라 한다) 제60조. 법 제54조. 최저임금법(이하 "법"이라 한다) 제6조. 법 제7조')).toEqual([
      'check 근로기준법 제60조', 'check 근로기준법 제54조', 'check 최저임금법 제6조', 'check 최저임금법 제7조',
    ]);
    const before = parseLawCitations('법 제5조. 「근로기준법」(이하 "법"이라 한다) 제23조. 법 제26조');
    expect((before.cites as Cite[]).map((c) => c.label)).toEqual(['근로기준법 제23조', '근로기준법 제26조']);
    expect(before.unbound).toEqual([1]);
    expect(rows('「근로기준법」(이하 같다) 제60조. 같다 제1조')).toEqual(['check 근로기준법 제60조']);
    // 정의 약칭이 목록 이름을 덮지 않는다
    expect(rows('「최저임금법」(이하 "근로기준법"이라 한다) 제6조. 근로기준법 제60조')).toEqual(['check 최저임금법 제6조', 'check 근로기준법 제60조']);
  });

  it('A2 빈 약칭은 등록하지 않는다', () => {
    expect(rows('「근로기준법」(이하 "··"이라 한다) 제1조')).toEqual(['check 근로기준법 제1조']);
  });

  it('A13 경로 읽기 — CRLF·조와 항 사이 줄바꿈·문장 뒤 같은 조·같은 조는 조만 물려받음·가목 및 나목·제1항, 2항', () => {
    expect(rows('근로기준법\r\n제102조')).toEqual(['check 근로기준법 제102조']);
    expect(rows('근로기준법 제60조\n제3항')).toEqual(['check 근로기준법 제60조 제3항']);
    expect(rows('근로기준법 제54조제2항. 같은 조 제9항.')).toEqual(['check 근로기준법 제54조 제2항', 'check 근로기준법 제54조 제9항']);
    expect(rows('근로기준법 제60조제6항제1호 및 같은 조 제2호')).toEqual(['check 근로기준법 제60조 제6항 제1호', 'check 근로기준법 제60조 제2호']);
    expect(rows('근로기준법 제60조제6항제1호 가목 및 나목')).toEqual(['check 근로기준법 제60조 제6항 제1호 가목', 'check 근로기준법 제60조 제6항 제1호 나목']);
    expect(rows('근로기준법 제60조 제1항, 2항')).toEqual(['check 근로기준법 제60조 제1항', 'check 근로기준법 제60조 제2항']);
    expect(rows('근로기준법 제60조(2020. 3. 31. 개정) 제1항')).toEqual(['check 근로기준법 제60조 제1항']);
    expect(parseLawCitations('같은 조 제2항은 이렇다').unbound).toEqual([1]);
    expect(kinds('근로기준법 제60조제4항부터 제2항까지')).toEqual(['unresolved', 'unresolved']);
    expect(kinds('근로기준법 제60조의0')).toEqual(['unresolved']);
  });

  it('A17 외국법·개정안·글자마다 띄운 이름은 대조하지 않는다', () => {
    expect(kinds('프랑스 민법 제1382조')).toEqual(['skip']);
    expect(kinds('근로기준법(안) 제120조')).toEqual(['skip']);
    expect(kinds('보 상 법 제5조').filter((k) => k === 'check')).toEqual([]);
    expect(rows('근로자퇴직급여보장법 제8조')).toEqual(['check 근로자퇴직급여 보장법 제8조']);
  });

  it('A14 공백 덩어리·약칭 정의 반복도 빠르다', () => {
    const cases = [`근로기준법 제60조${' '.repeat(299_000)}`, `가법${' '.repeat(299_000)}`, '「근로기준법」(이하 "가나"이라 한다) 제1조 '.repeat(8_000), `근로기준법${'\t'.repeat(299_000)}제1조`];
    for (const s of cases) {
      const t0 = performance.now();
      parseLawCitations(s.slice(0, 300_000));
      expect(performance.now() - t0, s.slice(0, 12)).toBeLessThan(3_000);
    }
  });
});

describe('G4 2차 — 리뷰어 재현 스크립트 보강', () => {
  const kinds = (s: string) => (parseLawCitations(s).cites as Cite[]).map((c) => c.kind);

  it('띄어 쓴 긴 목록 밖 법령·그 시행령은 대조하지 않고, 끝이 목록 이름이면 목록 법령으로 읽는다', () => {
    expect(kinds('근로기준법 제5조. 국가를 당사자로 하는 계약에 관한 법률 시행령 제76조')).toEqual(['check', 'skip']);
    expect(kinds('근로기준법 제5조. 고용정책 기본법 시행령 제31조 제2항')).toEqual(['check', 'skip']);
    expect(rows('근로기준법 제5조. 그리고 중대재해 처벌 등에 관한 법률 제4조')).toEqual(['check 근로기준법 제5조', 'check 중대재해 처벌 등에 관한 법률 제4조']);
    // 조 없이 언급한 띄어 쓴 목록 밖 법률 뒤 「같은 법」은 묶지 않고 보류(G4 3차)
    expect(rows('근로기준법 제5조. 국가를 당사자로 하는 계약에 관한 법률은 다르고, 같은 법 제7조')).toEqual(['check 근로기준법 제5조', 'unresolved 같은 법 제7조']);
  });

  it('일반 낱말 약칭·앞에 다른 말이 붙은 이름·조 뒤 구법 괄호', () => {
    expect(kinds('근로기준법(이하 "규정"이라 한다) 제5조. 회사 규정 제300조')).toEqual(['check']);
    // 「국제 형법」은 다른 법령, 「개정 근로기준법」은 시행 중인 개정법이라 대조한다(G4 3차)
    expect(kinds('국제 형법 제400조, 개정 근로기준법 제120조, 프랑스의 민법 제1382조, 군 형법 제92조의6')).toEqual(['skip', 'check', 'skip', 'skip']);
    expect(kinds('산업안전보건법 제66조의2(2019. 1. 15. 전부 개정되기 전의 것)')).toEqual(['skip']);
  });

  it('전각 괄호·같은 법률·동령·줄 끝 법령 이름 뒤 사규 조문 줄·읽지 못한 목 번호', () => {
    expect(rows('근로기준법（이하 “법”） 제5조. 법 제6조')).toEqual(['check 근로기준법 제5조', 'check 근로기준법 제6조']);
    expect(rows('근로기준법 제5조. 같은 법률 제6조')).toEqual(['check 근로기준법 제5조', 'check 근로기준법 제6조']);
    expect(rows('근로기준법 시행령 제5조, 동령 제9조')).toEqual(['check 근로기준법 시행령 제5조', 'check 근로기준법 시행령 제9조']);
    const head = parseLawCitations('이 사건에 적용되는 법령은 근로기준법\n제120조(징계) 회사는 다음 각 호의 징계를 할 수 있다.');
    expect(head.cites).toEqual([]);
    expect(head.unbound).toEqual([2]);
    expect(rows('근로기준법 제12조 제3호 허목, 근로기준법 제12조 제3호 갸목')).toEqual(['check 근로기준법 제12조 제3호 허목', 'unresolved 근로기준법 제12조 제3호']);
  });
});

describe('G4 2차 — 판정(합성 조문 단위)', () => {
  const law = (units: unknown[]) => ({ 조문: { 조문단위: units } });
  const U = (no: string, extra: Record<string, unknown> = {}) => ({ 조문번호: no, 조문여부: '조문', 조문제목: '합성', 조문내용: `제${no}조(합성) 합성 본문이다.`, ...extra });
  const P = (p: Record<string, unknown>) => ({ artNo: 5, artBranch: null, title: null, paragraph: null, item: null, mok: null, part: null, ...p });
  const judge = (units: unknown[], p: Record<string, unknown>, ymd = '20261210') => judgeUnit(articleUnits(law(units)), P(p), ymd).verdict;

  it('A3 손상 응답 — 조문여부 없는 단위·항 번호 못 읽음·빈 항 내용은 차단·일치하지 않는다', () => {
    expect(articleUnits(law([U('1'), { 조문번호: '5', 조문내용: '제5조 합성' }]))).toBeNull();
    const hs = [{ 항번호: '①', 항내용: '① 합성 첫째' }, { 항내용: '② 번호 칸 없는 둘째' }];
    expect(judge([U('5', { 항: hs })], { paragraph: 2 })).toBe('확인 못 함');
    expect(judge([U('5', { 항: [{ 항번호: '①', 항내용: '① 합성' }, { 항번호: '②', 항내용: '' }] })], { paragraph: 2 })).toBe('확인 못 함');
  });

  it('A4 기준일 뒤 시행 — 조문시행일자·참고자료 나열(및·축약), 삭제 판정보다 먼저', () => {
    expect(judge([U('5', { 조문시행일자: '20270101' })], {})).toBe('확인 못 함');
    const hs = [{ 항번호: '①', 항내용: '① 합성' }, { 항번호: '②', 항내용: '② 합성' }];
    expect(judge([U('5', { 항: hs, 조문참고자료: '[시행일: 2027.1.1] 제5조제1항 및 제2항' })], { paragraph: 2 })).toBe('확인 못 함');
    expect(judge([U('5', { 조문내용: '제5조 삭제 <2026.12.1>', 조문참고자료: '[시행일: 2027.1.1] 제5조' })], {})).toBe('확인 못 함');
  });

  it('A5 조 제목 「삭제」여도 본문이 살아 있으면 삭제된 조문이 아니다', () => {
    expect(judge([U('5', { 조문제목: '삭제', 조문내용: '제5조(삭제) 합성 기록의 보존기간이 지나면 해당 기록을 삭제한다.' })], {})).toBe('일치');
    expect(judge([U('5', { 조문제목: '삭제', 조문내용: '제5조(삭제)' })], {})).toBe('삭제된 조문');
  });

  it('A6 단서·전단·후단 — 그 단위 자체 글로만 확인, 못 하면 보류(차단 아님)', () => {
    const one = [{ 항번호: '①', 항내용: '① 합성 책임을 진다. 그러나 합성 사유가 있으면 그러하지 아니하다.' }];
    expect(judge([U('5', { 항: one })], { paragraph: 1, part: '단서' })).toBe('확인 못 함');
    const child = [{ 항번호: '①', 항내용: '① 다음 각 호와 같다.', 호: [{ 호번호: '1.', 호내용: '1. 합성. 다만, 합성 예외' }] }];
    expect(judge([U('5', { 항: child })], { paragraph: 1, part: '단서' })).toBe('확인 못 함');
    expect(judge([U('5', { 항: [{ 항번호: '①', 항내용: '① 합성 원칙이다. 다만, 합성 예외이다.' }] })], { paragraph: 1, part: '단서' })).toBe('일치');
    expect(judge([U('5', { 항: [{ 항번호: '①', 항내용: '① 한 문장뿐이다.' }] })], { paragraph: 1, part: '후단' })).toBe('확인 못 함');
    expect(judge([U('5', { 항: [{ 항번호: '①', 항내용: '① 앞 문장이다. 이 경우 뒤 문장이다.' }] })], { paragraph: 1, part: '후단' })).toBe('일치');
    expect(BLOCKING.has('단서 없음')).toBe(false);
  });

  it('범위 삭제·호가지번호 칸·항 배열 없이 ①② 든 본문', () => {
    const range = [U('20', { 조문내용: '제20조 내지 제22조 삭제 <2020.1.1>' }), U('23')];
    // 범위 삭제는 차단하지 않고 보류(G4 3차 — 「삭제 여부는 위원회가 심의한다」 같은 살아 있는 글·가지조 범위를 가리지 못한다)
    expect(judge(range, { artNo: 21 })).toBe('확인 못 함');
    expect(judge(range, { artNo: 20 })).toBe('확인 못 함');
    expect(judge(range, { artNo: 30 })).toBe('조문 없음');
    const ho = [{ 항번호: '①', 항내용: '① 각 호', 호: [{ 호번호: '1.', 호내용: '1. 합성' }, { 호번호: '1.', 호가지번호: '2', 호내용: '1의2. 합성 가지호' }] }];
    expect(judge([U('5', { 항: ho })], { paragraph: 1, item: { n: 1, b: 2 } })).toBe('일치');
    expect(judge([U('5', { 조문내용: '제5조(합성) ① 합성 첫째. ② 합성 둘째.' })], { paragraph: 2 })).toBe('확인 못 함');
  });

  it('A16 가드 — 목 구조 없음·호 번호 못 읽음은 보류, 삭제 표지만 남은 조는 차단', () => {
    const ho = [{ 항번호: '①', 항내용: '① 각 호', 호: [{ 호번호: '1.', 호내용: '1. 합성' }] }];
    expect(judge([U('5', { 항: ho })], { paragraph: 1, item: { n: 1, b: null }, mok: '가' })).toBe('확인 못 함');
    const badHo = [{ 항번호: '①', 항내용: '① 각 호', 호: [{ 호번호: '1.', 호내용: '1. 합성' }, { 호번호: '둘', 호내용: '둘 합성' }] }];
    expect(judge([U('5', { 항: badHo })], { paragraph: 1, item: { n: 2, b: null } })).toBe('확인 못 함');
    expect(judge([U('5', { 조문내용: '제5조 삭제 <2020.1.1>' })], {})).toBe('삭제된 조문');
    expect(judge([U('5')], { artNo: 6 })).toBe('조문 없음');
  });
});

describe('G4 3차 — 차단 자격·경로 모호성·물려받기', () => {
  const kinds = (s: string) => (parseLawCitations(s).cites as Cite[]).map((c) => c.kind);
  const direct = (s: string) => (parseLawCitations(s).cites as (Cite & { direct?: boolean })[]).map((c) => `${c.kind}${c.kind === 'check' ? (c.direct ? '+' : '-') : ''} ${c.label}`);

  it('직접 인용만 차단 자격(+), 같은 법·약칭·홀로 쓴 시행령·같은 조는 물려받은 인용(-)', () => {
    expect(direct('근로기준법 제5조, 같은 법 제6조')).toEqual(['check+ 근로기준법 제5조', 'check- 근로기준법 제6조']);
    expect(direct('「노동조합 및 노동관계조정법」(이하 "법"이라 한다) 제81조. 법 제82조')).toEqual(['check+ 노동조합 및 노동관계조정법 제81조', 'check- 노동조합 및 노동관계조정법 제82조']);
    expect(direct('근로기준법 제17조, 시행령 제8조')).toEqual(['check+ 근로기준법 제17조', 'check- 근로기준법 시행령 제8조']);
    expect(direct('근로기준법 제60조 제1항에 따른다. 같은 조 제2항')).toEqual(['check+ 근로기준법 제60조 제1항', 'check- 근로기준법 제60조 제2항']);
    expect(direct('근로기준법 제60조 제1항 및 제2항')).toEqual(['check+ 근로기준법 제60조 제1항', 'check+ 근로기준법 제60조 제2항']);
  });

  it('붙여 쓴 목록 이름(「근로기준법대로」「…법소정의」)도 이름으로 읽는다 — 뒤 「같은 법」이 그 앞 법령에 묶이지 않는다', () => {
    expect(rows('최저임금법 제6조와 달리 근로기준법대로 처리한다. 같은 법 제102조')).toEqual(['check 최저임금법 제6조', 'check 근로기준법 제102조']);
    expect(rows('최저임금법 제6조에 따른다. 한편 근로기준법소정의 연차휴가는 같은 법 제60조 제1항에 따른다.')).toEqual(['check 최저임금법 제6조', 'check 근로기준법 제60조 제1항']);
    expect(rows('근로기준법령 제5조')).toEqual(['skip 근로기준법령 제5조']);
  });

  it('일반 구절(「다른 법률」「해당 법률」「산정방법」「「해고통지서」」)은 앞 법령 자리를 바꾸지 않는다, 구 표지는 그대로', () => {
    expect(rows('근로기준법 제23조. 다른 법률에 특별한 규정이 없으면 같은 법 제24조')).toEqual(['check 근로기준법 제23조', 'check 근로기준법 제24조']);
    expect(rows('근로기준법 제2조. 평균임금의 산정방법은 같은 법 시행령 제2조')).toEqual(['check 근로기준법 제2조', 'check 근로기준법 시행령 제2조']);
    expect(rows('근로기준법 제27조. 「해고통지서」로 알려야 하고, 같은 법 제28조')).toEqual(['check 근로기준법 제27조', 'check 근로기준법 제28조']);
    expect(kinds('따라서 구 중대재해 처벌 등에 관한 법률 제9조 제5항')).toEqual(['skip']);
  });

  it('같은 조는 이름 없는 「제N조」·빈 줄을 건너 잇지 않고, 구법·부칙 표지를 물려받는다', () => {
    const r = parseLawCitations('근로기준법 제23조 제1항에 따른다. 한편 회사 인사규정은 제45조에서 징계를 정하고, 같은 조 제5항은 감봉이다.');
    expect((r.cites as Cite[]).map((c) => c.label)).toEqual(['근로기준법 제23조 제1항']);
    expect(kinds('근로기준법 제60조(2016. 1. 1. 개정되기 전의 것). 같은 조 제3항')).toEqual(['skip', 'skip']);
  });

  it('(안)·외국법에 붙인 약칭은 그 상태를 물려받는다, 인용블록에서만 유효한 약칭이 본문의 시행령을 삼키지 않는다', () => {
    expect(kinds('근로기준법(안)(이하 "법안"이라 한다) 제5조. 법안 제120조는 신설이다.')).toEqual(['skip', 'skip']);
    expect(rows('> 최저임금법 시행령(이하 "시행령"이라 한다) 제1조.\n근로기준법 제54조. 시행령 제2조.')).toEqual(['skip 최저임금법 시행령 제1조', 'check 근로기준법 제54조', 'check 근로기준법 시행령 제2조']);
  });

  it('가지번호인지 수량인지 모르면 보류, 목 뒤 조사·「각 목」·숫자 든 제목', () => {
    expect(kinds('근로기준법 제56조의 1.5배, 근로기준법 제23조의 1항, 근로기준법 제60조의 15~25일')).toEqual(['unresolved', 'unresolved', 'unresolved']);
    expect(rows('근로기준법 제43조의6만 적용한다. 근로기준법 제76조의3인 경우')).toEqual(['check 근로기준법 제43조의6', 'check 근로기준법 제76조의3']);
    expect(rows('근로기준법 제60조 제6항 제1호 가목에 따라')).toEqual(['check 근로기준법 제60조 제6항 제1호 가목']);
    expect(rows('근로기준법 제60조 제6항 제1호 각 목에 해당')).toEqual(['check 근로기준법 제60조 제6항 제1호 각 목']);
    expect(rows('근로기준법 제54조(연차 1일 부여)')).toEqual(['check 근로기준법 제54조(연차 1일 부여)']);
    expect(kinds('근로기준법 제60조 제6항 제1호의0')).toEqual(['unresolved']);
  });

  it('줄 끝 법령 이름 + 다음 줄 사규 조문 머리는 잇지 않되, 괄호 뒤 조사·제N항이면 인용이다', () => {
    expect(parseLawCitations('근로기준법\n제120조(징계) 제출 기한은 3일이다.').cites).toEqual([]);
    expect(rows('근로기준법\n제23조(해고 등의 제한)에 위반된다')).toEqual(['check 근로기준법 제23조(해고 등의 제한)']);
  });
});

describe('G4 3차 — 판정: 정형 증거만 차단', () => {
  const law = (units: unknown[]) => ({ 조문: { 조문단위: units } });
  const U = (no: string, extra: Record<string, unknown> = {}) => ({ 조문번호: no, 조문여부: '조문', 조문제목: '합성', 조문내용: `제${no}조(합성) 합성 본문이다.`, ...extra });
  const P = (p: Record<string, unknown>) => ({ artNo: 5, artBranch: null, title: null, paragraph: null, item: null, mok: null, part: null, ...p });
  const judge = (units: unknown[], p: Record<string, unknown>, ymd = '20261210') => judgeUnit(articleUnits(law(units)), P(p), ymd).verdict;

  it('「제5조(삭제)」 머리 뒤에 살아 있는 항이 있으면 삭제가 아니다, 제목만 「삭제」이고 본문이 비면 보류', () => {
    expect(judge([U('5', { 조문내용: '제5조(삭제)', 항: [{ 항번호: '①', 항내용: '① 보존기간이 끝나면 신청 기록을 삭제한다.' }] })], { paragraph: 1 })).toBe('일치');
    expect(judge([U('5', { 조문제목: '삭제', 조문내용: '제5조' })], {})).toBe('확인 못 함');
  });

  it('꺾쇠 주석이 여럿 붙은 삭제 표지는 삭제, 본문이 빈 부모의 항·호는 보류', () => {
    expect(judge([U('5', { 조문내용: '제5조 삭제 <2007.4.11> <종전 제5조는 제6조로 이동>' })], {})).toBe('삭제된 조문');
    expect(judge([U('5', { 조문내용: '제5조(합성)' })], { paragraph: 2 })).toBe('확인 못 함');
    expect(judge([U('5', { 조문내용: '제5조(합성)' })], { item: { n: 1, b: null } })).toBe('확인 못 함');
  });

  it('기준일 뒤 시행 목록을 다 읽지 못하면 그 조에서 차단하지 않는다(대상 없는 [시행일]·같은 조)', () => {
    expect(judge([U('5', { 조문내용: '제5조 삭제 <2026.12.1>', 조문참고자료: '[시행일: 2027.7.1]' })], {})).toBe('확인 못 함');
    const hs = [{ 항번호: '①', 항내용: '① 합성' }];
    expect(judge([U('5', { 항: hs, 조문참고자료: '[시행일: 2027.7.1] 제5조제1항 및 같은 조 제2항' })], { paragraph: 2 })).toBe('확인 못 함');
    // 목록을 다 읽었고 겹치지 않으면 그대로 차단
    expect(judge([U('5', { 항: hs, 조문참고자료: '[시행일: 2027.7.1] 제5조제1항' })], { paragraph: 3 })).toBe('항 없음');
  });

  it('번호가 겹치거나 서로 어긋난 응답은 보류', () => {
    const dupHo = [{ 항번호: '①', 항내용: '① 각 호', 호: [{ 호번호: '1의2.', 호가지번호: '3', 호내용: '1의3. 합성' }] }];
    expect(judge([U('5', { 항: dupHo })], { paragraph: 1, item: { n: 1, b: 3 } })).toBe('확인 못 함');
    const dupHang = [{ 항번호: '①', 항내용: '① 합성' }, { 항번호: '①', 항내용: '① 합성 둘' }];
    expect(judge([U('5', { 항: dupHang })], { paragraph: 2 })).toBe('확인 못 함');
  });

  it('「본문」·「각 목」·인용 낱말 「다만」은 확인하지 못하면 보류', () => {
    const one = [{ 항번호: '①', 항내용: '① 안내문에는 “다만”이라는 용어를 적지 않는다.' }];
    expect(judge([U('5', { 항: one })], { paragraph: 1, part: '단서' })).toBe('확인 못 함');
    expect(judge([U('5', { 항: one })], { paragraph: 1, part: '본문' })).toBe('확인 못 함');
    const noMok = [{ 항번호: '①', 항내용: '① 각 호', 호: [{ 호번호: '1.', 호내용: '1. 합성' }] }];
    expect(judge([U('5', { 항: noMok })], { paragraph: 1, item: { n: 1, b: null }, allMok: true })).toBe('확인 못 함');
  });
});

describe('법령명 목록', () => {
  it('공식 이름·법령 ID 6자리·약칭이 겹치지 않는다', () => {
    const seen = new Map<string, string>();
    for (const [law, id, ...alias] of LAW_NAMES as string[][]) {
      expect(id, law).toMatch(/^\d{6}$/);
      for (const n of [law, ...alias]) {
        const k = nameKey(n);
        expect(seen.has(k) ? `${n} ↔ ${seen.get(k)}` : '', n).toBe('');
        seen.set(k, law);
      }
    }
    expect(LAW_BY_KEY.get(nameKey('근기법'))).toEqual({ law: '근로기준법', lawId: '001872' });
  });
});

describe('G4 4차 — 불변식: 차단은 직접·확신 인용만, 일치는 인용 전체를 읽었을 때만', () => {
  const q = (s: string) =>
    (parseLawCitations(s).cites as (Cite & { direct?: boolean; confident?: boolean })[]).map(
      (c) => `${c.kind}${c.kind === 'check' ? `${c.direct ? '+' : '-'}${c.confident === false ? '?' : ''}` : ''} ${c.label}`,
    );
  const kindOf = (s: string) => (parseLawCitations(s).cites as Cite[]).map((c) => c.kind);

  it('열거 속 「같은 조」는 물려받은 인용, 줄 넘김 뒤 조문은 차단 자격 없음', () => {
    expect(q('근로기준법 제60조 제1항 및 같은 조 제99항')).toEqual(['check+ 근로기준법 제60조 제1항', 'check- 근로기준법 제60조 제99항']);
    expect(q('근로기준법\n제54조 제1항')).toEqual(['check- 근로기준법 제54조 제1항']);
    expect(q('근로기준법\n제120조 징계의 종류는 다음과 같다.')).toEqual(['check- 근로기준법 제120조']);
  });

  it('수량을 가지번호·항·호로 읽지 않는다(「조의 1,000원」「500만원」「4인 이상」「12항목」「3호기」「제3호증」)', () => {
    for (const t of ['최저임금법 제6조의 1,000원을 지급한다.', '근로기준법 제116조의 500만원 이하의 과태료', '근로기준법 제54조의 4인 이상', '근로기준법 제9조 12항목', '최저임금법 제6조 제1항 3호기']) {
      expect(kindOf(t)).toEqual(['unresolved']);
    }
    expect(kindOf('근로기준법 제60조 제1항과 제3호증')).toEqual(['check', 'unresolved']);
    expect(kindOf('근로기준법 제16조 및 제13호서식')).toEqual(['check', 'unresolved']);
  });

  it('이름 왼쪽·괄호가 다른 법령을 가리키면 확신 없음(?) — 차단도 일치도 하지 않는다', () => {
    for (const t of ['독일의 현행 민법 제2000조', '미국 연방 형법 제1001조', '러시아 민법 제1300조', '일본국 민법 제709조', '바이마르 헌법 제165조', '공무원 노조법 제6조 제4항', '교원 노조법 제6조 제1항', '합성국의 「최저임금법」 제7조']) {
      expect(q(t)[0]).toMatch(/^check-\? /);
    }
    for (const t of ['민법(일본) 제1200조', '최저임금법(시행규칙) 제1조', '산업안전보건법(산업안전보건기준에 관한 규칙) 제619조', '유럽 일반 개인정보 보호법(GDPR) 제88조']) {
      expect(q(t)[0]).toMatch(/^check-\? /);
    }
    expect(kindOf('근로기준법 (안) 제200조')).toEqual(['skip']);
    expect(kindOf('근로기준법(정부안) 제200조')).toEqual(['skip']);
    expect(kindOf('최저임금법(부칙) 제999조')).toEqual(['skip']);
    // 흔한 앞말은 그대로 직접 인용
    for (const t of ['이 경우 근로기준법 제5조', '「근로기준법」 제5조', '(근로기준법 제5조)', '현행 근로기준법 제5조', '근로기준법 제5조 및 최저임금법 제6조']) {
      expect(q(t)[0]).toMatch(/^check\+ /);
    }
  });

  it('인용 끝에 읽지 못한 조문 단위가 남으면 보류(「③」「의 제3항」「중 제3항」「제2문」「3)」「각 호 외의 부분 단서」「단서 후단」)', () => {
    for (const t of ['근로기준법 제60조 ③', '최저임금법 제6조 제1항의 제99호', '근로기준법 제60조의 제3항', '근로기준법 제60조 중 제3항', '근로기준법 제60조 제1항 제2문', '근로기준법 제60조 3)', '근로기준법 제60조 제1항 각 호 외의 부분 단서', '근로기준법 제60조 제1항 단서 후단']) {
      expect(kindOf(t)).toEqual(['unresolved']);
    }
  });

  it('목록 밖 법령의 약칭·이름은 목록 법령에 묶이지 않는다', () => {
    expect(kindOf('「합성기관 근무기준법」(이하 "근기법"이라 한다). 근기법 제999조')).toEqual(['skip']);
    expect(q('「공무원의 노동조합 설립 및 운영 등에 관한 법률」(이하 "노조법"이라 한다). 노조법 제12조')).toEqual(['check- 공무원의 노동조합 설립 및 운영 등에 관한 법률 제12조']);
    expect(rows('고용정책 기본법은 고용을 정한다. 같은 법 제54조 제1항')).toEqual(['unresolved 같은 법 제54조 제1항']);
    expect(rows('청년고용촉진 특별법에 따른다. 같은 법 제5조')).toEqual(['unresolved 같은 법 제5조']);
    expect(rows('근로기준법 제5조. 약사법에 따른다. 같은 법 제7조')).toEqual(['check 근로기준법 제5조', 'skip 약사법 제7조']);
    // 약칭 「법」 뒤에 조사 아닌 글자(「법적」)는 약칭이 아니다
    expect(rows('근로기준법(이하 "법"이라 한다) 제5조. 최저임금법 제6조는 법적 효력이 있다. 같은 법 제1조')).toEqual(['check 근로기준법 제5조', 'check 최저임금법 제6조', 'check 최저임금법 제1조']);
  });

  it('같은 약칭 정의 수만 번에도 30만 자 1초 안', () => {
    const t = '헌법(이하 "법"이라 한다) '.repeat(8000) + '법 제1조 '.repeat(20000);
    const t0 = performance.now();
    parseLawCitations(t.slice(0, 300_000));
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('G4 4차 — 판정: 모순된 응답에서는 확정하지 않는다', () => {
  const law = (units: unknown[]) => ({ 조문: { 조문단위: units } });
  const U = (no: string, extra: Record<string, unknown> = {}) => ({ 조문번호: no, 조문여부: '조문', 조문제목: '합성', 조문내용: `제${no}조(합성) 합성 본문이다.`, ...extra });
  const P = (p: Record<string, unknown>) => ({ artNo: 5, artBranch: null, title: null, paragraph: null, item: null, mok: null, part: null, ...p });
  const judge = (units: unknown[], p: Record<string, unknown>, ymd = '20261210') => judgeUnit(articleUnits(law(units)), P(p), ymd).verdict;
  const HO = (n: string, extra: Record<string, unknown> = {}) => ({ 호번호: n, 호내용: `${n}. 합성 기록을 보관한다.`, ...extra });

  it('같은 조 번호가 두 번 오면 순서와 상관없이 보류', () => {
    const live = U('5');
    const dead = U('5', { 조문내용: '제5조 삭제 <2020.1.1>' });
    expect(judge([live, dead], {})).toBe('확인 못 함');
    expect(judge([dead, live], {})).toBe('확인 못 함');
  });

  it('삭제 표지의 조 번호가 다르거나 살아 있는 자식이 있으면 보류', () => {
    expect(judge([U('5', { 조문내용: '제6조 삭제' })], {})).toBe('확인 못 함');
    expect(judge([U('5', { 조문내용: '제5조 삭제', 호: [HO('1')] })], { item: { n: 1, b: null } })).toBe('확인 못 함');
    expect(judge([U('5', { 항: [{ 항번호: '①', 항내용: '① 삭제', 호: [HO('1')] }] })], { paragraph: 1 })).toBe('확인 못 함');
    expect(judge([U('5', { 조문내용: '제5조 삭제 <2020.1.1>' })], {})).toBe('삭제된 조문');
  });

  it('목 번호를 못 읽거나 겹치면 보류, 「각 목」은 번호와 내용이 있는 목이 있어야', () => {
    const unit = (moks: unknown[]) => [U('5', { 호: [HO('1', { 목: moks })] })];
    expect(judge(unit([{ 목번호: '가.', 목내용: '가. 합성' }, { 목내용: '나. 합성 기록을 보관한다.' }]), { item: { n: 1, b: null }, mok: '나' })).toBe('확인 못 함');
    expect(judge(unit([{ 목번호: '가.', 목내용: '가. 합성' }, { 목번호: '가.', 목내용: '가. 합성2' }]), { item: { n: 1, b: null }, mok: '나' })).toBe('확인 못 함');
    expect(judge(unit([{ 목번호: '가.', 목내용: '가. 합성' }]), { item: { n: 1, b: null }, mok: '나' })).toBe('목 없음');
    expect(judge(unit([{}]), { item: { n: 1, b: null }, allMok: true })).toBe('확인 못 함');
  });

  it('「각 호」는 호가 있어야 일치', () => {
    expect(judge([U('5', { 항: [{ 항번호: '①', 항내용: '① 합성 본문이다.' }] })], { paragraph: 1, allHo: true })).toBe('확인 못 함');
    expect(judge([U('5', { 항: [{ 항번호: '①', 항내용: '① 다음 각 호와 같다.', 호: [HO('1')] }] })], { paragraph: 1, allHo: true })).toBe('일치');
  });

  it('다른 조 참고자료의 기준일 뒤 시행 표지(쌍점 없는 꼴 포함)가 이 조를 가리키면 확정하지 않는다', () => {
    const dead = U('5', { 항: [{ 항번호: '①', 항내용: '① 삭제' }, { 항번호: '②', 항내용: '② 합성 본문이다.' }] });
    expect(judge([dead, U('6', { 조문참고자료: '[시행일: 2027.1.1] 제5조제1항' })], { paragraph: 1 })).toBe('확인 못 함');
    expect(judge([dead, U('6', { 조문참고자료: '[시행일 2027.1.1] 제5조제1항' })], { paragraph: 1 })).toBe('확인 못 함');
    expect(judge([dead, U('6', { 조문참고자료: '[시행일: 2027.1.1] 제50조' })], { paragraph: 1 })).toBe('삭제된 항');
    expect(judge([U('5', { 조문참고자료: '[시행일: 2027.7.1] 같은 조 제2항', 항: [{ 항번호: '①', 항내용: '① 합성.' }, { 항번호: '②', 항내용: '② 합성.' }] })], { paragraph: 2 })).toBe('확인 못 함');
  });

  it('인용 제목은 조문제목이 비면 본문 머리 괄호와 대조, 둘 다 없으면 보류', () => {
    expect(judge([U('5', { 조문제목: '', 조문내용: '제5조(기록보존) 합성 기록을 보관한다.' })], { title: '기록폐기' })).toBe('제목 다름');
    expect(judge([U('5', { 조문제목: '', 조문내용: '제5조(기록보존) 합성 기록을 보관한다.' })], { title: '기록보존' })).toBe('일치');
    expect(judge([U('5', { 조문제목: '', 조문내용: '제5조 합성 기록을 보관한다.' })], { title: '기록보존' })).toBe('확인 못 함');
  });
});

describe('G4 5차 — 4차 수정의 회귀', () => {
  const q = (s: string) =>
    (parseLawCitations(s).cites as (Cite & { direct?: boolean; confident?: boolean })[]).map(
      (c) => `${c.kind}${c.kind === 'check' ? `${c.direct ? '+' : '-'}${c.confident === false ? '?' : ''}` : ''} ${c.label}`,
    );

  it('목록 약칭을 원래 법령으로 다시 정의하면 앞선 재정의를 되돌린다(직접 인용)', () => {
    expect(q('최저임금법(이하 "근기법"이라 한다). 근로기준법(이하 "근기법"이라 한다). 근기법 제6조')).toEqual(['check+ 근로기준법 제6조']);
    expect(q('「공무원의 노동조합 설립 및 운영 등에 관한 법률」(이하 "노조법"이라 한다).\n「노동조합 및 노동관계조정법」(이하 "노조법"이라 한다).\n노조법 제7조.')).toEqual(['check+ 노동조합 및 노동관계조정법 제7조']);
  });

  it('약칭 뒤 조사 「뿐」은 약칭, 조사 아닌 글자로 거절한 약칭은 되살리지 않는다', () => {
    expect(rows('최저임금법(이하 "법"이라 한다). 근로기준법과 대조할 대상은 법뿐이다. 같은 법 제1조')).toEqual(['check 최저임금법 제1조']);
    expect(rows('공무원의 노동조합 설립 및 운영 등에 관한 법률(이하 "노조법"이라 한다).\n노동조합 및 노동관계조정법 제1조. 노조법적 쟁점을 검토한다. 같은 법 제1조.')).toEqual([
      'check 노동조합 및 노동관계조정법 제1조', 'check 노동조합 및 노동관계조정법 제1조',
    ]);
  });

  it('인용블록 정의가 64개를 넘어도 문서 정의를 찾는다', () => {
    const t = '최저임금법(이하 "법"이라 한다).\n' + '> 근로기준법(이하 "법"이라 한다).\n'.repeat(64) + '근로기준법 제1조. 법 제6조. 같은 법 제6조.';
    expect(rows(t)).toEqual(['check 근로기준법 제1조', 'check 최저임금법 제6조', 'check 최저임금법 제6조']);
  });

  it('평범한 문장 부사·조사 뒤 인용은 그대로(예컨대·가령·일단, 대로·처럼·마다, 내지, 「의 제3자」, 「각 호 및」)', () => {
    for (const t of ['예컨대 근로기준법 제60조 제1항에 따른다.', '가령 근로기준법 제60조 제1항에 따른다.', '일단 「근로기준법」 제60조 제3항이 해당한다.']) expect(q(t)[0]).toMatch(/^check\+ /);
    for (const t of ['근로기준법 제60조제1항대로 처리한다.', '근로기준법 제60조 제1항처럼', '근로기준법 제60조 제1항마다', '최저임금법 제6조 제1항의 제3자에 대한 효력']) expect(rows(t)[0]).toMatch(/^check /);
    expect(rows('최저임금법 제6조 제1항내지 제2항')).toEqual(['check 최저임금법 제6조 제1항', 'check 최저임금법 제6조 제2항']);
    const c = parseLawCitations('최저임금법 제6조 제3항 각 호 및 제1항').cites as (Cite & { path: { allHo?: boolean } })[];
    expect(c.map((x) => Boolean(x.path.allHo))).toEqual([true, false]);
  });
});

describe('G4 5차 — 판정 회귀', () => {
  const law = (units: unknown[]) => ({ 조문: { 조문단위: units } });
  const U = (no: string, extra: Record<string, unknown> = {}) => ({ 조문번호: no, 조문여부: '조문', 조문제목: '합성', 조문내용: `제${no}조(합성) 합성 본문이다.`, ...extra });
  const P = (p: Record<string, unknown>) => ({ artNo: 5, artBranch: null, title: null, paragraph: null, item: null, mok: null, part: null, ...p });
  const judge = (units: unknown[], p: Record<string, unknown>, ymd = '20261210') => judgeUnit(articleUnits(law(units)), P(p), ymd).verdict;

  it('제목은 본문 머리의 조 번호가 이 조일 때만 머리 괄호로 대조', () => {
    expect(judge([U('5', { 조문제목: ' ', 조문내용: '제6조(목적) 합성 본문이다.' })], { title: '목적' })).toBe('확인 못 함');
  });

  it('과거 시행 표지의 대상은 미래 표지로 묶지 않는다', () => {
    expect(judge([U('5'), U('8', { 조문참고자료: '[시행일: 2025.1.1] 제5조 [시행일: 2027.1.1] 제8조' })], {})).toBe('일치');
    expect(judge([U('5'), U('8', { 조문참고자료: '[시행일: 2025.1.1] 제8조 [시행일: 2027.1.1] 제5조' })], {})).toBe('확인 못 함');
    expect(judge([U('5'), U('8', { 조문참고자료: '[시행일: 2027.1.1] 제8조 [시행일: 2025.1.1] 제5조' })], {})).toBe('일치');
  });

  it('인용 300건 × 단위 3,000개 판정이 1초 안(미래 표지 색인)', () => {
    const units = Array.from({ length: 3000 }, (_, i) => U(String(i + 1), i >= 300 ? { 조문참고자료: `[시행일: 2025.1.1] 제${i + 1}조 [시행일: 2027.1.1] 제${i + 1}조` } : {}));
    const map = articleUnits(law(units));
    const t0 = performance.now();
    for (let n = 1; n <= 300; n++) judgeUnit(map, P({ artNo: n }), '20261210');
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
