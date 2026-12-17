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
      make: '직원에게 보낼 사내 공지문을 작성하세요. 우리 회사에 해당하는 내용 중 직원이 알아야 할 변화와 할 일을 시행일 순으로 적으세요. 회사 정보가 부족하면 공통 사항을 중심으로 쓰세요.',
      file: 'Word(.docx) 파일 한 부, A4 1쪽. 제목 아래에 시행일·바뀌는 내용·직원이 할 일·근거를 간결하게 정리하세요.',
    },
    education: {
      make: '관리자가 팀원에게 직접 설명할 수 있는 교육 원고를 10장 안팎으로 작성하세요. 각 장에서 달라지는 점과 현장에서 확인할 일을 설명하세요.',
      file: 'Word(.docx) 파일 한 부. 장마다 제목·핵심 3줄·발표 메모 순으로 구성하고, 발표 메모는 소리 내어 읽기 좋은 문장으로 쓰세요.',
    },
    checklist: {
      make: '우리 회사가 할 일을 한 행에 하나씩 적은 점검표를 만드세요. 시행일을 임의로 기한으로 쓰지 마세요. [확인된 사실]에 법정 기한이 명시되지 않으면 해당 칸은 빈칸으로 두세요. 「근거」 열에는 「근거 조문」 값만 적으세요. 담당과 완료 칸도 비워 두세요.',
      file: 'Excel(.xlsx) 파일 한 부. 시트 한 장에 적용 여부·할 일·시행일·법정 기한·근거·원문 링크·담당·완료 열을 만들고 시행일 순으로 정렬하세요.',
    },
  }[target];
  return [
    '★ 결과물은 파일입니다. 파일 만들기(코드 실행·파일 생성) 기능을 사용해 [파일 형식]대로 내려받을 수 있는 파일을 먼저 만드세요. 채팅에는 파일 링크와 3줄 요약만 적으세요.',
    '당신은 회사의 인사·노무 업무를 돕는 비서입니다.',
    `[확인된 사실]은 일의무늬(${sourceUrl(year)})가 법제처 원문과 대조해 정리한 ${year}년 시행 노동관계법령 개정입니다(${checked} 확인).`,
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
    '1. [확인된 사실]에 없는 법령 내용·금액·시행일·기한·적용 기준을 덧붙이지 마세요. 빈칸으로 두도록 한 항목 외에 모르는 것은 「원문 확인 필요」라고 쓰고 해당 원문 링크를 안내하세요.',
    '2. 업종·인원·공사금액 등에 따라 적용이 달라지면 「해당 / 해당 아님 / 확인 필요」로 구분하고 근거를 한 줄 적으세요. 판단에 필요한 회사 정보가 비어 있거나 세부 기준이 확정 전이면 「확인 필요」로 두세요.',
    '3. 본문 항목마다 「근거 조문」 값과 원문 링크를 [확인된 사실]에 적힌 그대로 붙이세요. 법률 용어는 괄호 안에 쉬운 뜻을 적으세요.',
    '4. 회사가 법을 어겼는지 단정하지 말고 전문가 확인을 권하세요.',
    '5. 시행일·금액·인원 기준 숫자는 [확인된 사실]과 한 글자도 다르지 않게 옮기세요.',
    '6. 「바뀌는 숫자」에는 적힌 근거 문구만 붙이세요. 링크가 없다는 이유로 「원문 확인 필요」라고 표시하지 마세요.',
    '7. 파일 만들기 기능이 없는 환경에서만 첫 줄에 「이 환경에서는 파일을 만들 수 없습니다」라고 밝히고, [파일 형식] 그대로 옮겨 붙일 수 있는 본문을 주세요.',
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
