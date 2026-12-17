/**
 * 「나랑 같은 질문을 한 사람들」 — 질문 묶음에 남길 앞부분에서 사람·회사를 알아볼 수 있는 것을 지운다.
 *
 * 묶음 앞부분은 화면에 내보내지 않는다(운영자가 어떤 질문이 모였는지 보는 용도).
 * 그래도 저장 전에 지운다 — 연락처·이메일·주민번호·긴 번호·링크·호칭 붙은 이름·회사명.
 * 금액·기간·날짜는 질문 뜻에 필요해 남긴다. 애매하면 더 지우는 쪽으로 둔다.
 */
export const QUESTION_LABEL_MAX = 120;

// 흔한 성씨. 「사」「우」「정」처럼 보통 낱말 첫 글자로 자주 오는 것은 뺐다(「사장님」「우리」「정규직」).
const SURNAMES = '김이박최강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주구민류나진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국은편용예봉경';
const TITLES = '씨|님|과장|대리|부장|차장|팀장|실장|주임|사원|사장|대표|원장|이사|상무|전무|본부장|선생님|선생|매니저|점장|소장|반장|조장|주무관|노무사|변호사';
// 성씨 글자로 시작하지만 사람 이름이 아닌, 호칭 앞에 자주 오는 말
const NOT_NAMES = new Set(['고용주', '고객', '원청', '하청', '상사', '직장', '본부', '공장', '선배', '후배', '동료', '이번', '이전', '주간', '야간', '현장', '지점', '본사', '지사', '협력', '전임', '신임', '후임', '전직', '최고', '부서', '경리', '총무', '인사', '영업', '관리', '매장', '하루', '연차', '근무']);
const JOSA = /(에서|에게|으로|로|에|은|는|이|가|을|를|의|과|와|도|만)$/;

const NAME = new RegExp(`(?<![가-힣])[${SURNAMES}][가-힣]{1,2}(?=\\s?(?:${TITLES}))`, 'g');
const COMPANY_AFTER = /\(주\)\s?[가-힣A-Za-z0-9]+|주식회사\s?[가-힣A-Za-z0-9]+/g;
const COMPANY_BEFORE = /[가-힣A-Za-z0-9]+\(주\)/g;
const DATE = /^(19|20)\d{2}-\d{1,2}-\d{1,2}$/;

const keepJosa = (m: string) => {
  const j = m.match(JOSA)?.[0] ?? '';
  return `[회사명]${j}`;
};

export function redactQuestion(text: string): string {
  let out = String(text ?? '');
  out = out.replace(/https?:\/\/\S+|www\.\S+/gi, '[링크]');
  out = out.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[이메일]');
  out = out.replace(/(?<!\d)\d{6}\s?-\s?[1-8]\d{6}(?!\d)/g, '[주민번호]');
  out = out.replace(/(?<!\d)0\d{1,2}[\s.-]?\d{3,4}[\s.-]?\d{4}(?!\d)/g, '[연락처]');
  out = out.replace(/(?<!\d)\d{2,6}-\d{2,6}-\d{2,8}(?!\d)/g, (m) => (DATE.test(m) ? m : '[번호]'));
  out = out.replace(/(?<!\d)\d{10,}(?!\d)/g, '[번호]');
  out = out.replace(COMPANY_BEFORE, '[회사명]');
  out = out.replace(COMPANY_AFTER, keepJosa);
  out = out.replace(NAME, (m) => (NOT_NAMES.has(m) ? m : 'OOO'));
  out = out.replace(/\s+/g, ' ').trim();
  return out.length > QUESTION_LABEL_MAX ? out.slice(0, QUESTION_LABEL_MAX) : out;
}
