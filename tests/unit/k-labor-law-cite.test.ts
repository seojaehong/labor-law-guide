// verify_law_citations 의 인용 추출(parseLawCitations)·법령명 목록 — 네트워크 없음. G4 3인 재현 입력(261201)
import { describe, expect, it } from 'vitest';

import { parseLawCitations } from '../../tools/k-labor/lib/law-cite.mjs';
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
