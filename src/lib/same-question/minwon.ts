/**
 * 고용노동부 민원마당은 자동 수집을 막아 두었고(robots.txt), 민원 질문 글은 민원인의 것이다.
 * 그래서 수집하지 않고, 사람이 직접 찾아볼 수 있게 빠른인터넷상담 목록으로 보내는 링크만 둔다.
 * 검색 주소의 매개변수는 확인하지 않았으므로(확인하려면 사이트를 읽어야 한다) 목록 주소만 쓰고,
 * 검색창에 넣을 주제어를 화면에 함께 적는다.
 */
export const MINWON_FASTCOUNSEL_URL = 'https://www.moel.go.kr/minwon/fastcounsel/fastcounselList.do';

// 긴 말을 먼저 본다(「연차수당」이 「연차」보다 먼저).
const TOPICS = [
  '직장 내 괴롭힘', '연차수당', '연차휴가', '주휴수당', '퇴직금', '해고예고수당', '부당해고', '해고',
  '최저임금', '육아휴직', '출산전후휴가', '출산휴가', '배우자 출산휴가', '육아기 근로시간 단축', '실업급여',
  '임금체불', '체불', '연장근로', '야간근로', '휴일근로', '통상임금', '평균임금', '포괄임금', '산재', '산업재해',
  '근로계약서', '수습', '휴게시간', '권고사직', '징계', '취업규칙', '4대보험', '주52시간', '연차',
].sort((a, b) => b.length - a.length);

export function minwonSearchHint(question: string): string | null {
  const q = String(question ?? '');
  return TOPICS.find((t) => q.includes(t)) ?? null;
}
