import { copyNewYear, type NewYearCard, type NewYearModel } from './newyear';

export const PROMPT_TARGETS = [
  { id: 'client', label: '고객사 안내문', description: 'Word · 회사별 준비 사항' },
  { id: 'notice', label: '사내 공지문', description: 'Word · 직원용 한 쪽' },
  { id: 'education', label: '관리자 교육 원고', description: 'Word · 장별 발표 메모' },
  { id: 'checklist', label: '할 일 점검표', description: 'Excel · 기한과 담당자' },
] as const;

export type PromptTarget = typeof PROMPT_TARGETS[number]['id'];
export type CompanyInfo = { industry?: string; headcount?: string; rules?: string };
export type PromptSource = {
  year: number;
  checked: string;
  model: { rates: NewYearModel['rates']; items: NewYearCard[] };
};

function sourceUrl(year: number) {
  return `yellowenvelope.kr/laws/${year}`;
}

export function presentationGuide(target: PromptTarget, year: number) {
  return target === 'client' || target === 'education'
    ? `발표용 PPT는 ${sourceUrl(year)}의 PPT 내려받기를 쓰세요.`
    : '';
}

function slot(label: string, value?: string) {
  const text = value?.trim();
  return `- ${label}:${text ? ' ' + text : ''}`;
}

export function buildNewYearAiPrompt(target: PromptTarget, { year, checked, model }: PromptSource, company: CompanyInfo = {}) {
  const { items } = model;
  const rates = model.rates.filter(rate => rate.current);
  const instructions = {
    client: {
      make: `노무법인이 고객사에 보내는 「${year}년 달라지는 노동관계법령 안내」를 작성하세요. [우리 회사]는 안내를 받는 고객사입니다. 인사말 두 줄로 시작해 귀사에 해당하는 개정을 시행일 순으로 정리하고, 확인이 필요한 개정은 무엇을 확인해야 하는지 따로 적으세요. 문의처로 마무리하고 해당하지 않는 항목은 맨 끝 「참고」에 제목만 적으세요. 보내는 곳 정보가 비어 있으면 빈칸으로 남기세요.`,
      file: 'Word(.docx) 파일 한 부, A4 2~3쪽. 제목과 소제목을 구분하고 바뀌는 내용·해당 여부·할 일·기한·근거를 표로 정리하세요.',
    },
    notice: {
      make: '사내 공지문에 직원이 알아야 할 해당 항목을 시행일 순으로 8건 이내로 싣고 나머지는 「참고」에 제목 한 줄씩 적으세요. 직원이 할 일은 [확인된 사실]의 「할 일」 중 직원 몫만 옮기고 없으면 「없음」으로 쓰세요.',
      file: 'Word(.docx) A4 1쪽. 제목 아래 시행일·변화·직원이 할 일·근거를 간결하게 적으세요.',
    },
    education: {
      make: '관리자가 팀원에게 직접 설명할 수 있는 교육 원고를 10장 안팎으로 작성하세요. 각 장에서 달라지는 점과 현장에서 확인할 일을 설명하세요.',
      file: 'Word(.docx) 파일 한 부. 장마다 제목·핵심 3줄·발표 메모 순으로 구성하고, 발표 메모는 소리 내어 읽기 좋은 문장으로 쓰세요.',
    },
    checklist: {
      make: '회사 할 일 하나당 한 행. 의무가 둘 이상이면 의무마다 행을 나누세요. 같은 조문, 같은 할 일의 과태료 구간은 한 행에 모으세요. 의무는 지금 있고 과태료만 나중에 붙으면 「적용 여부」 칸에 「해당(과태료 시작 날짜)」로, 의무가 나중에 시작되면 「해당(적용 시작 날짜)」로 적으세요. 「적용 여부」 옆에 판단 이유 한 줄, 「근거」 열에는 「근거 조문」 값만 적으세요. 법정 기한은 날짜로 명시된 기한만 쓰고 없으면 빈칸입니다. 시행일로 대신하지 마세요. 원문 링크는 클릭 가능한 하이퍼링크로 만드세요.',
      file: 'Excel(.xlsx) 한 시트. 적용 여부·판단 이유·할 일·시행일·법정 기한·근거·원문 링크·담당·완료 열을 두고 시행일 순으로 정렬하세요. 담당·완료는 비우세요. 열은 여기 적은 것만 두고 원문이 둘이면 같은 칸에 줄을 바꿔 넣으세요.',
    },
  }[target];
  return [
    '★ 결과물은 파일입니다. 파일 만들기 기능을 사용해 [파일 형식]대로 만드세요. 코드 실행이 가능하면 반드시 먼저 시도하세요. 채팅은 다운로드 링크와 요약 3줄 이내로 제한하세요.',
    `[확인된 사실]은 일의무늬가 법제처 원문과 대조한 ${year}년 노동관계법령 개정입니다(${checked} 확인).`,
    '',
    ...(target === 'client' ? ['[보내는 곳]', '- 노무법인·사무소 이름:', '- 담당자·연락처:', ''] : []),
    '[우리 회사]',
    slot('업종', company.industry),
    slot('상시 근로자 수', company.headcount),
    slot('기존 규정·관행', company.rules),
    '',
    '[만들 것]',
    instructions.make,
    '',
    '[지켜 주세요]',
    '1. [확인된 사실] 밖의 법령·금액·시행일·기한·기준을 덧붙이지 말고 숫자는 그대로 옮기세요.',
    '2. 적용 여부는 해당 / 해당 아님 / 확인 필요로 구분하세요. 규모·기준별로 의무 시작일이 다르면 「해당(적용 시작 날짜)」, 의무는 지금 있고 과태료만 나중에 붙으면 「해당(과태료 시작 2028. 1. 1.)」처럼 적고 의무가 미뤄졌다고 쓰지 마세요. 시행일은 법 시행일 그대로 두세요. 회사 정보가 비어 있어도 「바뀌는 숫자」와 모든 사업주 대상 개정은 「해당」입니다.',
    '3. [우리 회사]에 없는 보험 가입·외국인 고용·도급 등은 가정하지 마세요. 피보험자 수·공사금액 등 기준을 상시 근로자 수로 판단할 수 없으면 「해당 아님」 대신 「확인 필요 — ○○ 기준 확인」으로 적으세요.',
    '4. 「확인 필요」는 하위법령 미확정이나 회사 정보 부족으로 판단이 어려울 때만 쓰세요. 모든 행에 「원문 확인 필요」를 붙이지 마세요.',
    '5. 본문 항목마다 「근거 조문」 값과 원문 링크를 그대로 붙이세요. 「바뀌는 숫자」는 적힌 근거만 쓰되 전년·올해 근거를 모두 적으세요.',
    '6. 법률 용어는 괄호로 풀어 쓰세요. 법을 어겼다고 단정하지 말고 전문가 확인 권고는 문서 머리말에 한 번만 적으세요.',
    '7. 파일 생성이 불가능할 때만 채팅 첫 줄에 「이 환경에서는 파일을 만들 수 없습니다」라고 밝히고 옮겨 붙일 본문을 주세요.',
    '',
    '[파일 형식]',
    instructions.file,
    '',
    '[확인된 사실]',
    ...(rates.length ? ['■ 바뀌는 숫자', ...rates.flatMap(rate => [
      `- ${rate.label}: ${rate.previous ? `${rate.previous} → ` : ''}${rate.current} · ${year}. 1. 1.부터${rate.note ? ` (${rate.note})` : ''}`,
      ...(rate.previousBasis ? [`  ${year - 1}년 근거: ${rate.previousBasis}`] : []),
      ...(rate.basis ? [`  ${year}년 근거: ${rate.basis}`] : []),
    ]), ''] : []),
    `■ 핵심 개정 ${items.length}건`,
    copyNewYear(items),
    '',
    `출처: 일의무늬 ${sourceUrl(year)} · 법적 효력은 관보와 국가법령정보센터 원문을 따릅니다.`,
  ].join('\n');
}
