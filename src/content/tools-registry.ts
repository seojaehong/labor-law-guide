// 계산·점검 도구 등록부. /tools 목록과 사이트맵이 여기서 읽는다.
// 메타데이터만 둔다 — 페이지·컴포넌트를 import 하지 않는다(사이트맵 라우트가 가볍게 읽도록).
// 새 도구는 여기 한 줄을 더한다. 빠뜨리면 tests/unit/tools-registry.test.ts 가 막는다.

export type ToolIcon = 'calculator' | 'coins' | 'file-check';

export interface ToolEntry {
  href: string;
  title: string;
  desc: string;
  badge: string;
  icon: ToolIcon;
  /** public/ 의 정적 HTML — Link 대신 a 로 연다 */
  external?: boolean;
  /** 사이트맵에 싣는 값. 없으면 싣지 않는다(목록에만 보인다) */
  sitemap?: { lastModified: string; changeFrequency: 'daily' | 'weekly' | 'monthly'; priority: number };
}

/**
 * 게시 대기 도구 — 페이지는 있지만 아직 공개하지 않는다. 등록부(TOOLS)·/tools 목록·사이트맵에 싣지 않고,
 * 운영 배포에서는 페이지가 404 다(미리보기·로컬에서만 연다). 공개할 때 여기서 빼고 TOOLS 에 한 줄을 더한다.
 * tests/unit/tools-registry.test.ts 가 이 상태(목록·사이트맵 제외, 접근 제한, noindex)를 확인한다.
 */
export const PENDING_TOOLS: Record<string, string> = {
  '/tools/retirement-plan': '#312 정년 시뮬레이터 — #352(사내 정년 따로 받기)와 화면·CSV 검수 뒤 공개 여부를 다시 정한다',
};

export const TOOLS: ToolEntry[] = [
  { href: '/duties', title: '사업장 규모별 사업주 의무', desc: '상시 근로자 수(5인 미만~50인 이상)를 고르면 지켜야 할 노동법 의무와 법정 의무교육, 위반 시 제재를 조문 기준으로 보여줍니다. 규모가 커질 때 새로 생기는 의무도 함께 봅니다.', badge: '기준 정리', icon: 'file-check',
    sitemap: { lastModified: '2026-10-21', changeFrequency: 'monthly', priority: 0.9 } },
  { href: '/tools/headcount', title: '상시 근로자 수 계산기', desc: '지금 직원 수와 더 쓸 사람의 기간을 넣으면 언제부터 언제까지 5인 이상 사업장인지, 연차가 생기는지 바로 보여줍니다. 계산은 시행령 제7조의2 방식(전 1개월 연인원 ÷ 가동 일수)입니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-10-28', changeFrequency: 'monthly', priority: 0.9 } },
  { href: '/tools/branch-directory', title: '4대보험 관할 지사·담당자 번호 찾기', desc: '사업장 주소나 사업자등록번호로 근로복지공단·건강보험·국민연금의 관할 지사와 업무별 담당 전화·팩스를 한 번에 찾습니다. 각 공단 홈페이지 지사 안내를 모았습니다.', badge: '공단 공개 정보', icon: 'file-check',
    sitemap: { lastModified: '2026-11-02', changeFrequency: 'monthly', priority: 0.85 } },
  { href: '/tools/mandate-forms', title: '사무대행 위임 서류 만들기', desc: '근로복지공단 사무위탁서, 건강보험 EDI 업무대행 위임장, 국민연금 웹 EDI 업무대행 신청서를 한 번에 채워 공단별 PDF로 내려받습니다.', badge: '브라우저 작성', icon: 'file-check',
    sitemap: { lastModified: '2026-12-30', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/nhis-report-form', title: '건강보험 자격 취득·상실 신고서 작성', desc: '기한을 넘긴 건강보험 취득·상실 신고서의 건강보험 칸을 공식 서식에 채우고, 늦어진 이유를 적은 사업주확인서를 붙여 PDF 한 파일로 내려받습니다. 주민등록번호는 브라우저 밖으로 나가지 않습니다.', badge: '브라우저 작성', icon: 'file-check',
    sitemap: { lastModified: '2026-11-02', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/hr-forms', title: '모성보호 서식 작성', desc: '출산전후휴가ㆍ육아휴직 통합 신청서(법정 서식), 출산전후휴가·육아휴직·단기 육아휴직·배우자 출산전후휴가·난임치료휴가 신청서, 임신기·육아기 근로시간 단축 신청서, 육아기 근로시간 단축 근로조건 서면, 가족돌봄휴직·가족돌봄휴가 신청서와 육아휴직 허용·단기 육아휴직 시기변경 통지서를 칸에 맞춰 채우고 한글(hwpx) 파일로 내려받습니다. 입력한 날짜를 신청 기한과 견주어 알려 줍니다.', badge: '브라우저 작성', icon: 'file-check',
    sitemap: { lastModified: '2026-11-21', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/weekly-holiday-pay', title: '주휴수당 계산기', desc: '시급과 1주 근무시간을 넣으면 1주·한 달 평균 주휴수당을 계산합니다. 주 15시간 미만·결근한 주를 구분하고, 단시간 근로자는 시행령 별표2 방식으로 하루 시간을 셉니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-10-28', changeFrequency: 'monthly', priority: 0.9 } },
  { href: '/tools/min-wage', title: '최저임금 확인 계산기', desc: '월급·주급·일급·시급을 시간급으로 바꿔 올해와 내년 최저임금과 비교합니다. 매달 주는 상여금·현금 식비 산입, 주 15시간 미만, 수습 90%까지 봅니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-10-28', changeFrequency: 'monthly', priority: 0.9 } },
  { href: '/tools/notice-pay', title: '해고예고수당 계산기', desc: '입사일·해고일·미리 알린 날과 임금을 넣으면 해고예고수당이 있는지와 금액을 보여줍니다. 1일 통상임금 × 30일, 계속 근로 3개월 미만은 제외합니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-10-28', changeFrequency: 'monthly', priority: 0.85 } },
  { href: '/tools/leave', title: '연차휴가 계산기', desc: '입사일 기준 발생일수를 계산하고 대장과 대조합니다. 명단 붙여넣기 입력과 결과 내려받기를 지원합니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-09-01', changeFrequency: 'monthly', priority: 0.85 } },
  // 연차 도구의 하위 둘은 제목과 쓰임이 따로다 — 묶어서 /tools/leave 하나로만 올리면 그 말로 찾는 사람이 못 온다.
  { href: '/tools/leave/advanced', title: '연차 사용촉진', desc: '1년 이상·미만 연차의 촉구·통보 기간을 구분해 확인합니다. 실제 기록과 날짜만 대조합니다. 절차를 제대로 밟았는지는 다루지 않습니다.', badge: '일정 대조', icon: 'file-check',
    sitemap: { lastModified: '2026-09-01', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/leave/settlement', title: '퇴직 연차 정산', desc: '회계연도 실제 부여 누계와 입사일 기준 누계를 비교합니다. 발생일수·사용분·수당 지급분을 구분해 입력합니다.', badge: '참고 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-09-01', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/pay-check', title: '월급 대조', desc: '중도입사·중도퇴사·결근 공제·시급제 주휴 중 예외 하나를 골라, 확인한 값과 회사 문서의 계산 기준으로 명세서 금액을 대조합니다. 기준이 없으면 회사에 물어볼 문장을 정리합니다.', badge: '브라우저 대조', icon: 'calculator',
    sitemap: { lastModified: '2026-09-01', changeFrequency: 'monthly', priority: 0.85 } },
  { href: '/tools/hwp', title: '한글 문서 열기·고치기', desc: '한글 프로그램 없이 hwp·hwpx 파일을 브라우저에서 열어 쪽 모양으로 보고, 글자를 찾아 바꾼 뒤 hwp 또는 hwpx 로 내려받습니다.', badge: '브라우저 처리', icon: 'file-check',
    sitemap: { lastModified: '2026-10-21', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/hwp-editor', title: '한글 문서 편집기', desc: 'hwp·hwpx 문서를 브라우저에서 열어 쪽 모양 그대로 글자를 고치고 hwpx 또는 hwp 로 내려받습니다. 원본 파일은 바뀌지 않습니다.', badge: '브라우저 편집', icon: 'file-check',
    sitemap: { lastModified: '2026-10-21', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/work-rules', title: '취업규칙 점검', desc: '취업규칙 텍스트를 입력해 법령 개정 관련 항목을 확인합니다. 법령 검수 전 참고 자료입니다.', badge: '참고 점검', icon: 'file-check',
    sitemap: { lastModified: '2026-10-21', changeFrequency: 'weekly', priority: 0.9 } },
  { href: '/tools/rules-review', title: '규정 정비 점검', desc: '기관 규정 묶음(zip)을 올리면 규정끼리 인용·위임·별표·조문 번호·용어를 맞춰 보고, 담당자가 확인한 항목으로 신·구조문대비표와 반영본을 만듭니다.', badge: '브라우저 대조', icon: 'file-check',
    sitemap: { lastModified: '2026-10-25', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/council-graph', title: '노사협의회 회의록 그래프', desc: '노사협의회 기록 폴더(회의록·이행 기록·고충 대장)를 열면 회의·안건·이월·이행·고충이 어떻게 이어지는지 그래프로 보여줍니다. 기한이 지난 이행과 고충만 골라 볼 수 있습니다. 파일은 브라우저 안에서만 읽습니다.', badge: '브라우저 처리', icon: 'file-check',
    sitemap: { lastModified: '2026-11-10', changeFrequency: 'monthly', priority: 0.7 } },
  { href: '/tools/toego', title: '퇴고 — 업무 문서 문체·맞춤법 점검', desc: '의견서·보고서·강의안·공문을 붙여 넣으면 문체 상투어(im-not-ai 공개 사전), 띄어쓰기·문장 부호(한글 맞춤법), 연결어미 뒤 쉼표를 줄과 칸 단위로 찾아 원문에 표시합니다. 점검은 브라우저 안에서만 돌고 글은 서버로 보내지 않습니다.', badge: '브라우저 점검', icon: 'file-check',
    sitemap: { lastModified: '2026-11-24', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/contract-check', title: '근로계약서 점검', desc: '계약서 내용을 폼에 입력하면 필수 명시사항·최저임금·위약금 등 25개 항목을 점검하고, 확인이 필요한 항목과 근거 조문을 정리합니다. 입력한 내용은 저장되지 않습니다.', badge: '참고 도구', icon: 'file-check',
    sitemap: { lastModified: '2026-07-31', changeFrequency: 'monthly', priority: 0.9 } },
  { href: '/tools/contract-write', title: '근로계약서 작성', desc: '월급(총액·실수령액)이나 시급과 근무형태를 넣으면 기본급·주휴·연장·야간·휴일·연차 항목별 시간과 금액을 나누고, 근로계약서 점검 규칙으로 다시 확인한 뒤 엑셀·한글·PDF로 내려받습니다. 입력한 내용은 브라우저 밖으로 나가지 않습니다.', badge: '브라우저 작성', icon: 'file-check',
    sitemap: { lastModified: '2026-11-03', changeFrequency: 'monthly', priority: 0.85 } },
  { href: '/tools/holiday-pay', title: '공휴일 수당 계산기', desc: '노동절(5/1)·관공서 공휴일 근무 시 추가 지급액 계산. 5인 이상/미만 × 월급·일용·시급 6분기. 시급 주휴포함 케이스 자동 분리.', badge: '참고 도구', icon: 'calculator',
    sitemap: { lastModified: '2026-04-29', changeFrequency: 'monthly', priority: 0.9 } },
  { href: '/tools/severance.html', title: '퇴직금 계산기', desc: '평균임금·통상임금 자동 비교 + 재직일수 ÷ 365(고용노동부 계산기와 같은 끝수) + 퇴직소득세 산정. 산정서 PDF 출력 가능.', badge: '참고 계산', icon: 'coins', external: true,
    sitemap: { lastModified: '2026-03-15', changeFrequency: 'monthly', priority: 0.85 } },
  // 퇴사 점검표 둘은 /tools 밖 주소다. 사이트맵에는 sitemap/[id]/route.ts 의 정적 목록에 이미 있어
  // 여기서 sitemap 값을 주면 두 번 실린다 — 목록에만 올린다(261112).
  { href: '/exit', title: '퇴사 점검표', desc: '마지막 근무일을 넣으면 퇴사 전 연차·사직서 확인부터 14일 안 금품 청산, 4대보험 상실 신고 기한, 이직확인서, 실업급여 수급기간까지 날짜순으로 정리합니다. 퇴직금 요건과 확인용 추정 금액도 함께 보여줍니다.', badge: '날짜 정리', icon: 'file-check' },
  { href: '/exit-employer', title: '직원 퇴사 처리 점검', desc: '마지막 근무일·입사일·사업장 규모·퇴사 사유를 고르면 금품 청산 14일, 4대보험 상실 신고, 이직확인서, 원천징수영수증, 서류 보존까지 날짜순 점검표를 조문 기준으로 보여줍니다.', badge: '날짜 정리', icon: 'file-check' },
  { href: '/tools/take-home-pay', title: '실수령액 계산기', desc: '월 급여와 비과세 식대, 공제대상 가족 수를 넣으면 국민연금·건강보험·장기요양·고용보험 근로자 몫과 간이세액표 소득세·지방소득세를 빼 한 달 실수령액을 예상합니다.', badge: '브라우저 계산', icon: 'coins',
    sitemap: { lastModified: '2026-10-28', changeFrequency: 'monthly', priority: 0.9 } },
  { href: '/tools/retirement-tax', title: '퇴직소득세 계산기', desc: '퇴직급여와 입사일·퇴사일(마지막 근무일)을 넣으면 예상 퇴직소득세와 지방소득세를 계산합니다. 근속연수공제·환산급여공제·기본세율을 국세청 퇴직소득 세액계산 프로그램과 같은 순서로 보여줍니다.', badge: '브라우저 계산', icon: 'coins',
    sitemap: { lastModified: '2026-10-28', changeFrequency: 'monthly', priority: 0.85 } },
  { href: '/tools/ordinary-wage-check', title: '통상임금 점검', desc: '기본급·수당·상여금 항목마다 정기성·일률성·소정근로 대가성을 물어 새 기준(대법원 2024. 12. 19. 전원합의체)으로 통상임금에 들어가는 쪽인지 빠지는 쪽인지 판결 원문과 함께 보여줍니다. 2024. 12. 18.까지 제공분의 종전 기준과 시간급(참고)도 봅니다.', badge: '참고 점검', icon: 'file-check',
    sitemap: { lastModified: '2026-10-28', changeFrequency: 'monthly', priority: 0.85 } },
  { href: '/tools/midyear-settlement', title: '중도퇴사 연말정산 계산기', desc: '퇴사한 해 받은 급여·비과세·4대보험료·이미 낸 소득세를 넣으면 퇴직월에 돌려받거나 더 낼 소득세·지방소득세 예상액을 계산합니다. 본인 기본공제·국민연금 공제에 보험료 소득공제나 표준세액공제 중 하나만 더하는 고정형이라 부양가족·종전 근무지·감면은 다루지 않습니다.', badge: '참고 계산', icon: 'coins',
    sitemap: { lastModified: '2026-10-28', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/wage-delay-interest', title: '임금 지연이자 계산기', desc: '늦게 지급한 퇴직금·임금을 항목별로 넣으면 근로기준법 제37조의 연 20% 지연이자를 일할 계산합니다. 퇴직 때 임금·퇴직금은 마지막 근무일 + 14일, 재직 중 임금은 정기지급일(2025년 10월 23일 시행) 다음 날부터 세고, 적용 제외 기간은 뺍니다.', badge: '브라우저 계산', icon: 'coins',
    sitemap: { lastModified: '2026-10-29', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/leave-pay', title: '연차수당 계산기', desc: '남은 연차 일수와 임금을 넣으면 미사용 연차수당(1일 통상임금 × 일수)을 계산합니다. 재직 중과 퇴직 시를 나누고, 퇴직하면 입사일 기준 발생 누계를 세며, 단시간 근로자는 남은 시간 × 시간급으로 봅니다. 회사가 지급한 금액과 차이도 보여줍니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-10-29', changeFrequency: 'monthly', priority: 0.85 } },
  { href: '/tools/daily-worker-tax', title: '일용근로소득 원천징수 계산기', desc: '일용근로자의 일급과 일수를 넣으면 지급할 때 떼는 소득세와 지방소득세를 예상합니다. 날마다 1일 15만원을 공제하고 6% 세율과 55% 세액공제를 적용하며, 1,000원 미만 소액부징수는 한 번에 지급한 날들의 합계로 봅니다. 따로 지급한 건은 나눠 넣습니다.', badge: '브라우저 계산', icon: 'coins',
    sitemap: { lastModified: '2026-10-29', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/shutdown-allowance', title: '휴업수당 계산기', desc: '회사 사정으로 쉰 기간의 휴업수당을 계산합니다. 휴업 전 3개월 임금으로 1일 평균임금을 구해 70% × 휴업일수로 셈하고, 평균임금 70%가 통상임금보다 많으면 통상임금 기준 금액도 나란히 보여줍니다. 일부 시간만 쉰 날(시행령 제26조), 상시 4명 이하, 노동위원회 승인도 구분합니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-10-29', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/childcare-reduction', title: '육아기 근로시간 단축 급여·장려금 계산기', desc: '월 통상임금과 단축 전·후 1주 소정근로시간, 단축 기간을 넣으면 고용보험 육아기 근로시간 단축 급여 월액과 기간 합계를 계산합니다. 줄어든 시간 중 10시간까지와 나머지 시간의 상한·하한, 회사 지급액에 따른 감액, 우선지원대상기업 사업주 장려금과 업무분담 지원금도 함께 보고, 넣지 않은 요건은 확인 필요로 남깁니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-11-28', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/attendance-rate', title: '출근율 계산기', desc: '1년 소정근로일수와 출근으로 보는 날·소정근로일수에서 빼는 날·결근을 넣으면 연차휴가가 생기는 출근율 80%를 채웠는지 계산합니다. 80%에 못 미쳐도 빼는 날을 뺀 출근율이 80% 이상이면 비례 일수를, 아니면 1개월 개근마다 1일을 보여주고, 해석이 갈리는 기간은 두 값을 나란히 냅니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-10-29', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/contractor-check', title: '3.3% 계약 점검', desc: '프리랜서(사업소득 3.3%)로 계약했더라도 실제로 일한 모습을 대법원 2004다29736 판결의 근로자성 기준(업무 지시·근무시간과 장소·비품·제3자 고용·보수의 성격 등)과 항목마다 대조합니다. 같은 보수를 3.3%로 뗄 때와 근로소득으로 뗄 때의 예상 실수령도 나란히 보여줍니다.', badge: '참고 점검', icon: 'file-check',
    sitemap: { lastModified: '2026-10-29', changeFrequency: 'monthly', priority: 0.8 } },
  { href: '/tools/pay-proration', title: '급여 일할계산기', desc: '월급제 근로자가 그달 중간에 입사·퇴사하거나 결근·지각한 달의 급여를 30일 기준·그달 날수·소정근로일·시간 기준으로 나란히 계산합니다. 법은 일할 방식을 정하지 않아 회사 기준을 고르게 하고, 결근 공제는 결근일분과 그 주 주휴분을 나눠 보여줍니다.', badge: '브라우저 계산', icon: 'calculator',
    sitemap: { lastModified: '2026-10-29', changeFrequency: 'monthly', priority: 0.8 } },
];
