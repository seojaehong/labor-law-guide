import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.hoisted(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:1');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'synthetic');
});
import InterpretationDetailPage, { generateMetadata } from '@/app/interpretations/[id]/page';

const f2 = {"id": "근로개선지도1과-977", "title": "파업시 약정 유급휴일의 임금지급 여부 질의", "doc_number": "근로개선지도1과-977", "decision_date": "2010-07-21", "keywords_matched": null, "summary": "서울지방고용노동청 서울남부지청\n\n수신자 고용노동부장관(근로기준과장)\n\n제목 파업시 약정유급휴일의 임금지급 여부 질의\n\n------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------\n\nA사업장 단체협약 및 취업규칙은 토요일을 유급휴일로 정하고 있으면서도 파업 시 임금지급 여부, 조건 등 별도의 구체적 지급조건의 정함이 없는 상황에서, A사업장 노조가 파업에 돌입하여 조합원 개인별로 파업에 전일참여, 부분참여 등의 현상이 혼재되어 진행된 경우, 사용자에게 약정 유급휴일로 정한 토요일에 대한 유급수당 지급 의무가 있는지 여부(이러한 약정유급휴일에 대한 급여 지급이 파업의 적버성 여부에 따라 달라지는 것인지 여부 포함)에 대하여 질의 하오니 회신하여 주시기 바랍니다.\n\n가. 1설 : 단체협약이나 취업규칙에 적법 및 불법 파업시 유급휴일 임금 지급 제한 조건이 없으므로 임금을 지급해야 한다는 견해\n\n나. 2설 : 적법 파업의 경우, 주휴일 임금을 지급하듯이 약정휴일도 임금을 지급하지만, 불법 파업의 경우, 해당주의 주휴일 임금을 지급할 필요가 없으므로 약정휴일도 소정근로일수 개근여부에 따라 임금지급 여부를 결정해야 한다는 견해\n\n다. 3설 : 사례별로 검토하여 아래 &quot;사례1&quot;은 적법 및 불법 파업 모두, 임금을 지급할 필요가 없으나 나머지의 경우는 임금을 지급해야 한다는 견해\n\n라. 4설 : 사례별로 검토하여 &quot;3설&quot;을 지지하되, &quot;사례2&quot;의 경우, 불법 파업은 파업에 연속적 참여 의사가 있다고 볼 수 있어 임금을 지급하기 어렵다는 견해\n\n마. 5설 : 적법 및 불법 파업여부와 관계없이 임금지급계산기간의 출근률에 따라 일할 계산하여 임금을 지급해야 한다는 견해\n\n바. 6설 : 단협 체결시의 당사자의 의사에 따라 노사가 결정해야 하고 최종적으로는 법원의 판결에 따라야 한다는 견해\n\n사. 지청의견 : 1설\n\n------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------\n\n※사례 예시\n\n구분\n\n7.5(월)\n\n7.6(화)\n\n7.7(수)\n\n7.8(목)\n\n7.9(금)\n\n7.10(토)\n\n7.11(일)\n\n7.12(월)\n\n사례1\n\n전일\n\n전일\n\n전일\n\n전일\n\n전일\n\n?\n\n공제\n\n전일\n\n사례2\n\n-\n\n-\n\n-\n\n-\n\n전일\n\n?\n\n공제\n\n전일\n\n사례3\n\n전일\n\n부분\n\n부분\n\n전일\n\n부분\n\n?\n\n공제\n\n전일\n\n사례4\n", "holding_points": "【질 의】\n서울지방고용노동청 서울남부지청\n\n수신자 고용노동부장관(근로기준과장)\n\n제목 파업시 약정유급휴일의 임금지급 여부 질의\n\n------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------\n\nA사업장 단체협약 및 취업규칙은 토요일을 유급휴일로 정하고 있으면서도 파업 시 임금지급 여부, 조건 등 별도의 구체적 지급조건의 정함이 없는 상황에서, A사업장 노조가 파업에 돌입하여 조합원 개인별로 파업에 전일참여, 부분참여 등의 현상이 혼재되어 진행된 경우, 사용자에게 약정 유급휴일로 정한 토요일에 대한 유급수당 지급 의무가 있는지 여부(이러한 약정유급휴일에 대한 급여 지급이 파업의 적버성 여부에 따라 달라지는 것인지 여부 포함)에 대하여 질의 하오니 회신하여 주시기 바랍니다.\n\n가. 1설 : 단체협약이나 취업규칙에 적법 및 불법 파업시 유급휴일 임금 지급 제한 조건이 없으므로 임금을 지급해야 한다는 견해\n\n나. 2설 : 적법 파업의 경우, 주휴일 임금을 지급하듯이 약정휴일도 임금을 지급하지만, 불법 파업의 경우, 해당주의 주휴일 임금을 지급할 필요가 없으므로 약정휴일도 소정근로일수 개근여부에 따라 임금지급 여부를 결정해야 한다는 견해\n\n다. 3설 : 사례별로 검토하여 아래 &quot;사례1&quot;은 적법 및 불법 파업 모두, 임금을 지급할 필요가 없으나 나머지의 경우는 임금을 지급해야 한다는 견해\n\n라. 4설 : 사례별로 검토하여 &quot;3설&quot;을 지지하되, &quot;사례2&quot;의 경우, 불법 파업은 파업에 연속적 참여 의사가 있다고 볼 수 있어 임금을 지급하기 어렵다는 견해\n\n마. 5설 : 적법 및 불법 파업여부와 관계없이 임금지급계산기간의 출근률에 따라 일할 계산하여 임금을 지급해야 한다는 견해\n\n바. 6설 : 단협 체결시의 당사자의 의사에 따라 노사가 결정해야 하고 최종적으로는 법원의 판결에 따라야 한다는 견해\n\n사. 지청의견 : 1설\n\n------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------\n\n※사례 예시\n\n구분\n\n7.5(월)\n\n7.6(화)\n\n7.7(수)\n\n7.8(목)\n\n7.9(금)\n\n7.10(토)\n\n7.11(일)\n\n7.12(월)\n\n사례1\n\n전일\n\n전일\n\n전일\n\n전일\n\n전일\n\n?\n\n공제\n\n전일\n\n사례2\n\n-\n\n-\n\n-\n\n-\n\n전일\n\n?\n\n공제\n\n전일\n\n사례3\n\n전일\n\n부분\n\n부분\n\n전일\n\n부분\n\n?\n\n공제\n\n전일\n\n사례4\n\n전일\n\n-\n\n-\n\n전일\n\n-\n\n?\n\n공제\n\n전일\n\n사례5\n\n전일\n\n전일\n\n전일\n\n전일\n\n-\n\n?\n\n공제\n\n전일\n\n사례6\n\n-\n\n부분\n\n-\n\n-\n\n부분\n\n?\n\n불가\n\n부분\n\n※ 보수 규정\n\n제5조(보수계산기간) 보수의 계산기간은 당해월 초일부터 말일까지의 1개월로 한다. 다만, 근태에 관련된 보수의 계산은 전월 초일부터 전월 말일까지로 한다.\n\n제7조(보수의 일할계산기준) 보수의 원액을 일수로 계산하는 경우에는 보수의 해당월 일수분의 1을 기준으로 한다.\n\n제14조(전근기간중의 보수)\n① 유계결근 기간중에는 기본급만 지급한다.\n② 무계결근 기간과 연중 15일을 초과한 유계결근 기간 중에는 보수를 지급하지 아니한다.\n\n제14조의2(지참 및 무단조퇴의 영향) 취업규칙 제19조의 규정에 따라 지참과 무단 조퇴의 월간 누계가 3회 이상일 경우에는 매3회를 단위로 기본급의 해당월 원력일수분의 1을 감액한다.\n\n※ 단협 및 취업규칙\n\n단협 제57조(휴일) 공사는 다음과 같이 유급휴일을 정한다.\n1. 주휴일·토요일, 2. 법정공휴일, 3. 임시공휴일, 4. 노조창립일, 5. 회사창립일\n\n취업규칙 제20조(휴일) 공사의 휴일은 다음 각호와 같이 정하고 이를 유급으로 한다.\n1. 주휴일 및 토요일\n2. 국경일 중 3·1절, 광복절, 개천절\n3. 공휴일(신정, 설날연휴, 근로자의 날, 석가탄신일, 언린이날, 현충일, 추석절 연휴, 성탄절)\n4. 기념일(회사창립일, 노동조합창립일)\n\n【회 시】\n서울 지방 고용노동청 서울 남부 지청\n\n수신자 고용노동부장관(근로기준과장)\n\n제목 파업시 약정유급휴일의 임금지급 여부 질의\n\n단체협약이나 취업규칙에 적법 및 불법 파업시 유급휴일 임금 지급제한 조건이 없으므로 임금을 지급해야 함.\n\n근로시간면제자로 지정되지 않은 비전임 상집간부 및 대의원에게 고정적, 주기적으로 매주 근무시간 중 3시간씩의 노조활동을 유급으로 부여하는 것은 법에 위반된다\n\n노사협의회는 그 조직과 운영에 관한 규정을 제정하고, 협의회를 설치한 날로부터 15일 이내에 관할 지방고용노동관서의 장에게 제출하여야 한다\n\n.txt12 {\nfont-family: Dotum;\nfont-size: 11px;\ncolor: #444444;\nline-height: 16px;\n}\n.txt13 {\nfont-family: Dotum;\nfont-size: 11px;\ncolor: #898989;\nline-height: 16px;\n}\n\n이용약관\n\n개인정보취급방침\n\n이메일주소 무단수집금지\n\n한국공인노무사회 사업자등록번호 : 107-82-04526 ｜ 분쟁조정기관표시 : 전자거래분쟁조정위원회\n\n(우 : 07222) 서울특별시 영등포구 선유로54길 17 (영등포구 당산동6가 344-9) 5층, 6층\n전화 : 02-6293-6101(代), 02-6293-6119(전산팀) ｜ 팩스 : 02-786-6113", "url": null, "original_url": null};
const f1 = {"id": "근로복지과-2485", "title": "임금이 아닌 경영성과금의 경우 퇴직연금제도 부담금 납부가능 여부 등", "doc_number": "근로복지과-2485", "decision_date": "2013-07-17", "keywords_matched": ["행정해석", "임금", "임금"], "summary": "1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 경영성과금(인센티브)을 확정기여형(DC형)의 사용자 부담금으로 추가 납부 가능하다는 행정해석(퇴직급여보장팀-3846, 2006.10.12.)이 있는데\n - 확정급여형(DB형)과 확정기여형(DC형)을 모두 도입하여 임직원들에게 선택할 수 있도록 제도를 운영하는 경우에도 동 행정해석을 적용할 수 있는지 아니면 DC형 제도를 도입한 경우에만 적용되는 것인지\n 2. 확정급여형(DB형), 확정기여형(DC형) 및 혼합형 퇴직연금제도를 모두 설정한 사업장에서 DB형과 DC형 규약에서 정한 급여수준을 혼합형 퇴직연금 규약에서 달리 정할 수 있는지\n 3. 확정기여형(DC형)에서 한명의 근로자가 복수의 퇴직연금사업자에게 DC형으로 가입할 수 있는지", "holding_points": "【질 의】\n 1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 경영성과금(인센티브)을 확정기여형(DC형)의 사용자 부담금으로 추가 납부 가능하다는 행정해석(퇴직급여보장팀-3846, 2006.10.12.)이 있는데\n - 확정급여형(DB형)과 확정기여형(DC형)을 모두 도입하여 임직원들에게 선택할 수 있도록 제도를 운영하는 경우에도 동 행정해석을 적용할 수 있는지 아니면 DC형 제도를 도입한 경우에만 적용되는 것인지\n 2. 확정급여형(DB형), 확정기여형(DC형) 및 혼합형 퇴직연금제도를 모두 설정한 사업장에서 DB형과 DC형 규약에서 정한 급여수준을 혼합형 퇴직연금 규약에서 달리 정할 수 있는지\n 3. 확정기여형(DC형)에서 한명의 근로자가 복수의 퇴직연금사업자에게 DC형으로 가입할 수 있는지\n 【회 시】\n 1. 회사의 경영성과에 따라 지급여부 및 지급액이 결정되는 소위 경영성과금은 근로자에게 직접 지급하더라도 특별한 사정이 없는 한 임금으로 보기 어려우므로, 이를 근로자에게 직접 지급하든(DB형) 부담금 형태로 납부하든(DC형) 근로자 수급권 측면에서는 문제가 없을 것입니다.\n - 그러므로 확정급여형(DB형) 및 확정기여형(DC형) 제도 중 어느 하나를 가입자가 자유로이 선택할 수 있도록 설정되어 있고, 정기적으로 납부해야 하는 부담금 이외에 별도로 경영성과금 등을 부담금으로 추가 납부할 수 있다는 사항을 퇴직연금규약에 명시한 경우라면\n - 퇴직급여 제도를 선택하는 것과 함께 경영성과금의 지급방법도 선택하는 것으로 볼 수 있으므로 상기 행정해석은 확정기여형(DC형) 제도를 도입한 경우에만 적용되는 것은 아닙니다.\n 2. 근로자퇴직급여 보장법 제6조에 따라 가입자에 대해 둘 이상의 퇴직연금제도를 설정코자 하는 경우에는 DB형 및 DC형에 동시에 가입하면서 각각의 규약에서 정한 급여수준에 혼합비율을 정하는 것에 불과하므로\n - 혼합형의 급여와 부담금 수준은 DB형 및 DC형에서 설정하고 있는 급여 및 부담금 수준과 동일하게 정하여야 할 것입니다.\n 3. 퇴직급여의 안정적인 축적(연간 임금총액의 12분의 1 이상 납부여부 확인) 및 원천징수 의무자(퇴직연금사업자)의 업무처리 등을 고려할 때 가입자별로 하나의 퇴직연금사업자를 선택하는 것이 바람직함을 알려드립니다.\n 육아기 근로시간 단축 근로자의 연차유급휴가 부여 \n 어린이급식관리지원센터의 운영을 위탁하는 경우, 위탁계약기간에 맞추어 3년의 기간을 정하여 근로계약을 한 경우라면 2년을 초과하여 기간제근로자로 사용할 수 있다\n---\n> [원문 링크](https://ilabor.co.kr/main/sub04_02_01.php?sid=16345)", "url": null, "original_url": null};
const f4 = {"id": "실업68430-64", "title": "해고의 효력을 다투는 자에 대한 실업급여 수급자격인정시 서약서 징구여부 등은 인정된다.", "doc_number": "실업68430-64", "decision_date": "1996-09-16", "keywords_matched": ["행정해석", "해고", "임금", "4대보험", "해고", "복직", "부당해고", "급여", "실업급여"], "summary": "노동관서에 부당해고로 인한 복직처분을 원하는 진정서를 낸 경우에도 해고가 무효로 되어 원직복귀되면 지급받은 기본급여를 반환한다는 서약서를 징구해야 하는지 여부", "holding_points": "실업급여관련업무처리요령(고운 68430-320, \"96.6.29) 및 고용보험업무편람에서 『노동위원회, 법원 등에 해고의 효력을 다투는 경우』는 해고의 효력을 다투는 방법에 대한 예시이므로 지방노동관서에 부당해고로 인한 복직처분을 원하는 진정서를 제출하는 방법으로 해고의 부당성을 주장하는 경우에도 복직될 경우 지급받은 실업급여액을 반환한다는 서약서의 징구, 구직활동의무의 특례, 지급정지의 특례 등을 인정할 수 있을 것임.\n \n\n \n다만 서약서의 양식 등은 해고의 효력을 다투는 방법 등을 고려하여 일부 수정하여 사용할 수 있을 것이며, 진정서를 처리하는 근로감독과 등과의 유기적인 협조를 통하여 해고의 효력을 다투는 상황, 복직여부, 복직가능성 등을 계속 점검하여야 할 것임.", "url": null, "original_url": null};
const f3 = {"id": "안정68301-204", "title": "선로 유지보수의 적용 업종(산업안전보건관리비 계상 관련)", "doc_number": "안정68301-204", "decision_date": "2003-03-18", "keywords_matched": ["행정해석", "임금", "보수"], "summary": "[질의] 선로의 유지보수 업무를 행하는 시설관리사무소의 업종을 운송지원 서비스가 아닌 건설업으로 분류하여 산업안전보건관리비를 계상해야 하는지\n[회답] 한국표준산업분류표에 의하면 철도터미널에서의 철도차량에 대한 일상적 유지및 수리는 “운송지원 서비스”로, 철도 등의 건설은 “토목시설물 건설업”으로 분류 하고 있음. 따라서 귀사무소가 행하는 주된 업무가 철도 건설이 아닌 선로의 단순한 유지 및 보수업무라면 운수업 중 철도운송지원서비스업에 해당될 것으로 사료됨. 또한 당해 선로의 유지·보수 업무가 건설공사에 해당하지 아니 하거나 공사금액 총액이 4천만원 미만의 건설공사인 경우에는 산업안전보건법 제30조의 규정에 의한 산업안전보건관리비계상 등의 의무는 발행하지 않을 것임", "holding_points": "---\n> [원문 링크](https://ilabor.co.kr/main/sub04_02_01.php?sid=17558)", "url": null, "original_url": null};
const f5 = {"id": "ml_0ca9be16", "title": "114안내 재택근무요원이 근로자인지 여부", "case_number": "근기 68207-1940", "decision_date": "2000-06-27", "keywords_matched": [], "inquiry_summary": "○ ○○공사에서 114안내업무를 재택근무로 아웃소싱하고, 재택근무에 필요한 시설 및 장비.물품을 제공하고 일정한 근무시간대를 지정하여 재택근무를 하게 함.○ 근무조건- 지휘명령을 하지 않으나 기본임금을 매 시간급으로 산정 지급하고, 심야시간대에 50%의 가산급을 지급함.- 귀책사유로 근무를 하지 못하거나 예정된 업무를 처리하지 못한 시간은 임금을 지급하지 않음.- 재택근무자에게 월정급여에 공간사용료, 전기사용료, 통신요금을 지급함.- 근무시간대는 임의적으로 변경할 수 없음.- 주6일간 재택근무를 하며, 1일 5시간을 원칙으로 근무시간을 정해 근무함.", "answer_summary": "○ 근로기준법상 근로자라 함은 직업의 종류를 불문하고 사업 또는 사업장에 임금을 목적으로 근로를 제공하는 자를 말함.○ 당해 사안의 경우 구체적인 사실관계가 확인되지 아니하여 정확한 답변이 곤란하나, 귀 질의내용 및 계약서 내용 중 다음과 같은 점으로 보아 근로기준법상의 근로자로 봄이 타당하다고 사료됨.- 근무장소를 자택으로 지정하는 근로계약을 체결하여 출.퇴근 의무는 없으나 사용자에 의하여 근무시간이 지정되고 이에 구속되는 점- 업무수행에 필요한 시설과 장비를 제공받고 소정근로시간에 대한 기본급을 시간급 임금으로 지급하는 점- 근무를 소홀히 하는 경우 경고처분 등 징계조치 및 근로계약을 즉시 해지하는 점- 회사의 인사규정을 적용하고, 필요한 경우 근무형태의 변경이 가능한 점", "full_text": "[질의요지]\n○ ○○공사에서 114안내업무를 재택근무로 아웃소싱하고, 재택근무에 필요한 시설 및 장비.물품을 제공하고 일정한 근무시간대를 지정하여 재택근무를 하게 함.○ 근무조건- 지휘명령을 하지 않으나 기본임금을 매 시간급으로 산정 지급하고, 심야시간대에 50%의 가산급을 지급함.- 귀책사유로 근무를 하지 못하거나 예정된 업무를 처리하지 못한 시간은 임금을 지급하지 않음.- 재택근무자에게 월정급여에 공간사용료, 전기사용료, 통신요금을 지급함.- 근무시간대는 임의적으로 변경할 수 없음.- 주6일간 재택근무를 하며, 1일 5시간을 원칙으로 근무시간을 정해 근무함.\n\n[회답]\n○ 근로기준법상 근로자라 함은 직업의 종류를 불문하고 사업 또는 사업장에 임금을 목적으로 근로를 제공하는 자를 말함.○ 당해 사안의 경우 구체적인 사실관계가 확인되지 아니하여 정확한 답변이 곤란하나, 귀 질의내용 및 계약서 내용 중 다음과 같은 점으로 보아 근로기준법상의 근로자로 봄이 타당하다고 사료됨.- 근무장소를 자택으로 지정하는 근로계약을 체결하여 출.퇴근 의무는 없으나 사용자에 의하여 근무시간이 지정되고 이에 구속되는 점- 업무수행에 필요한 시설과 장비를 제공받고 소정근로시간에 대한 기본급을 시간급 임금으로 지급하는 점- 근무를 소홀히 하는 경우 경고처분 등 징계조치 및 근로계약을 즉시 해지하는 점- 회사의 인사규정을 적용하고, 필요한 경우 근무형태의 변경이 가능한 점", "url": "https://www.law.go.kr/LSW/cgmExpcInfoP.do?cgmExpcDatSeq=12844&ofiClsCd=350101"};
const bonus = {"id": "ml_1fb7581a", "title": "자산운영에 따라 목표수익금을 초과할 경우 초과수익금의 일정부분을 지급받기로 한 약정에 의한 성과급이 임금에 해당하는지", "case_number": "임금 68207-78", "decision_date": "2002-02-05", "keywords_matched": ["취업규칙"], "inquiry_summary": "○ 진정인은 회사의 자산운용팀장으로 회사와 자산운용에 따른 성과급약정을 체결하였음- 동 약정의 내용은 회사의 자산(100억원)을 운용하여 평균수익률인 13%를 초과하여 수익을 올린 경우에는 그 초과분에 대해 10%를 평가가 완료된 익월 급여지급시 지급키로 하는 것임(위 약정은 진정인과 사장이 구두합의후 회사측에서 내부결재함)○ 이 경우 위 약정에 의한 성과급이 근로기준법에 의한 임금에 해당하는지", "answer_summary": "○ 근로기준법 제18조 규정에 의거 임금이라 함은 사용자가 \"근로의 대상\"으로 근로자에게 임금, 봉급, 기타 어떠한 명칭으로든지 지급하는 일체의 금품을 말하는 것으로서, 성과급 등이 취업규칙 등에 지급조건, 금액, 지급시기가 정해져 있거나, 전 근로자에게 관례적으로 지급하여 사회통념상 근로자가 당연히 지급받을 수 있다는 기대를 갖게 되는 경우라면 임금성을 인정할 수 있을 것임○ 그러나, 취업규칙 등에 이와 같이 근로조건 등으로 미리 명시함이 없이 노사합의 등의 방법을 통해 일정목표를 정해놓고, 이 목표에 도달할 경우 일정액 또는 일정비율의 성과급 등을 일정시기에 지급하기로 정한 경우라면 그 지급사유의 발생이 불확정적이고 일시적이므로 이를 임금으로 볼 수는 없을 것임○ 귀 질의내용과 같이 자산운용결과 평균수익률을 초과하는 경우 그 초과이익의 일정비율을 성과급 형태로 지급하기로 정한 경우에 있어서 동 금품의 성격을 살펴보면- 이는 개별 근로자의 업무성과를 높이기 위하여 본연의 업무와 관련된 특정업무를 부여한 후 그 결과에 따라 성과급을 지급하기로 내부적 기준을 정한 것에 불과한 것으로서, 그 형식이 사용자와 근로자간에 임금 등 근로조건을 정한 근로계약이나 또는 사용자가 근로자와의 개개의 근로계약을 정형화하여 일반적인 규정으로 제정한 취업규칙의 형태라고는 볼 수 없고 - 성과급 지급조건의 충족여부가 일정액의 자산을 운용한 결과 평균수익률을 초과하여야 하는 등 별도의 평가기준에 따라 비로소 결정되어지고- 그 평가결과에 따라서는 금액을 달리하게 되거나 또는 지급하지 않을 수도 있게 되는 등 그 지급사유의 발생이 불확정적이고 일시적인 것으로 보임○ 따라서, 이와 같은 지급조건과 목적 등에 비추어볼 때에 자산운용 결과 초과수익의 발생여부에 따라 지급이 결정되는 성과급을 기왕의 근로로 그 지급이 확정되어 사용자에게 지급의무가 부과되는 근로기준법 제18조의 규정에 의한 임금으로 볼 수는 없는 것으로 봄이 타당하다고 사료됨", "full_text": "[질의요지]\n○ 진정인은 회사의 자산운용팀장으로 회사와 자산운용에 따른 성과급약정을 체결하였음- 동 약정의 내용은 회사의 자산(100억원)을 운용하여 평균수익률인 13%를 초과하여 수익을 올린 경우에는 그 초과분에 대해 10%를 평가가 완료된 익월 급여지급시 지급키로 하는 것임(위 약정은 진정인과 사장이 구두합의후 회사측에서 내부결재함)○ 이 경우 위 약정에 의한 성과급이 근로기준법에 의한 임금에 해당하는지\n\n[회답]\n○ 근로기준법 제18조 규정에 의거 임금이라 함은 사용자가 \"근로의 대상\"으로 근로자에게 임금, 봉급, 기타 어떠한 명칭으로든지 지급하는 일체의 금품을 말하는 것으로서, 성과급 등이 취업규칙 등에 지급조건, 금액, 지급시기가 정해져 있거나, 전 근로자에게 관례적으로 지급하여 사회통념상 근로자가 당연히 지급받을 수 있다는 기대를 갖게 되는 경우라면 임금성을 인정할 수 있을 것임○ 그러나, 취업규칙 등에 이와 같이 근로조건 등으로 미리 명시함이 없이 노사합의 등의 방법을 통해 일정목표를 정해놓고, 이 목표에 도달할 경우 일정액 또는 일정비율의 성과급 등을 일정시기에 지급하기로 정한 경우라면 그 지급사유의 발생이 불확정적이고 일시적이므로 이를 임금으로 볼 수는 없을 것임○ 귀 질의내용과 같이 자산운용결과 평균수익률을 초과하는 경우 그 초과이익의 일정비율을 성과급 형태로 지급하기로 정한 경우에 있어서 동 금품의 성격을 살펴보면- 이는 개별 근로자의 업무성과를 높이기 위하여 본연의 업무와 관련된 특정업무를 부여한 후 그 결과에 따라 성과급을 지급하기로 내부적 기준을 정한 것에 불과한 것으로서, 그 형식이 사용자와 근로자간에 임금 등 근로조건을 정한 근로계약이나 또는 사용자가 근로자와의 개개의 근로계약을 정형화하여 일반적인 규정으로 제정한 취업규칙의 형태라고는 볼 수 없고 - 성과급 지급조건의 충족여부가 일정액의 자산을 운용한 결과 평균수익률을 초과하여야 하는 등 별도의 평가기준에 따라 비로소 결정되어지고- 그 평가결과에 따라서는 금액을 달리하게 되거나 또는 지급하지 않을 수도 있게 되는 등 그 지급사유의 발생이 불확정적이고 일시적인 것으로 보임○ 따라서, 이와 같은 지급조건과 목적 등에 비추어볼 때에 자산운용 결과 초과수익의 발생여부에 따라 지급이 결정되는 성과급을 기왕의 근로로 그 지급이 확정되어 사용자에게 지급의무가 부과되는 근로기준법 제18조의 규정에 의한 임금으로 볼 수는 없는 것으로 봄이 타당하다고 사료됨", "url": "https://www.law.go.kr/LSW/cgmExpcInfoP.do?cgmExpcDatSeq=314900&ofiClsCd=350101"};
const numbered = {"id": "고용차별개선과-458", "title": "대학에서 근무 후 공개경쟁을 통해 산학협력단에 채용된 기간제근로자의 계속근로기간 산정, 사용기간 제한의 예외에 해당하는지 및 무기계약 간주 여부 등", "doc_number": "고용차별개선과-458", "decision_date": "2015-04-01", "keywords_matched": ["행정해석", "근로관계", "근로자", "기간제"], "summary": "【질의1】\n ❑ 대학에서 2년간 근무 후 퇴직한 기간제근로자 중 일부가 공개경쟁을 통해 산학협력단에 채용되어 국고 보조로 수행 중인 각종 사업에 종사하는 경우\n - “사업의 완료 또는 특정한 업무의 완성에 필요한 기간을 정한 경우”에 해당되어 무기계약으로 간주되지 않는지?\n - 산학협력단에서 퇴직 후 공개채용을 통해 대학에 기간제근로자로 다시 채용되는 경우에도 역시 무기계약으로 간주되지 않는지?\n 【회시1】\n ❑ 「기간제 및 단시간근로자 보호 등에 관한 법률」(이하 “기간제법”이라 함) 제4조제1항 본문에 따르면 사용자는 2년을 초과하지 아니하는 범위 안에서(기간제근로계약의 반복갱신 등의 경우에는 그 계속근로한 총기간이 2년을 초과하지 아니하는 범위 안에서) 기간제근로자를 사용할 수 있고, 같은 항 단서 각 호의 어느 하나에 해당하는 경우에는 2년을 초과하여 기간제근로자로 사용할 수 있는 예외규정을 두고 있습니다.\n - 「기간제법」 제4조에서의 “사용자”는 법률상 독립한 권리·의무의 귀속주체일 것을 요하고, 계속근로기간의 산정, 사용기간 제한(2년) 및 무기계약 간주 규정은 ‘사업 또는 사업장’을 단위로 적용하는 것으로 보아야 할 것입니다.\n ❑ 여기서 “사업 또는 사업장”이란 경영상의 일체를 이루면서 유기적으로 운영되고 전체로서 독립성을 갖춘 권리·의무의 주체를 의미합니다.\n - 대학과 산학협력단이 각 법인격을 갖춘 독립 법인이라면 특별한 사정이 없는 한 각 사용자와 근로계약을 체결한 시점에 계속근로기간은 새로 기산된다고 보아야 할 것이나,\n - 독립 법인이라 하더라도 인사·노무·재정 및 회계가 분리되어 있지 않아 실질적으로 대학에서 산학협력단 사업 경영을 한다거나 산학협력단이 독립적으로 운영되는 별도의 법인이 아니고 대학 부속시설 등 하부 기관에 불과하다면 각 근로계약 간에 계속성이 인정되는지에 따라 계속근로기간이 달리 산정되어져야 할 것입니다.\n ❑ 한편, 「기간제법」 제4조제1항 단서 제1호에 따른 “사업의 완료 또는 특정한 업무의 완성에 필요한 기간을 정한 경우”라 함은 건설공사 등 유기사업, 특정 프로그램 개발 또는 프로젝트 완수를 위한 사업 등과 같이 원칙적으로 한시적이거나 일회성 사업의 특성을 갖는 경우를 말하는데, 산학협력단의 국고 보조 사업이 이에 해당하는지는 개별 사업별로 구체적인 사실관계를 토대로 판단하여야 할 것입니다.", "holding_points": "【질의1】\n ❑ 대학에서 2년간 근무 후 퇴직한 기간제근로자 중 일부가 공개경쟁을 통해 산학협력단에 채용되어 국고 보조로 수행 중인 각종 사업에 종사하는 경우\n - “사업의 완료 또는 특정한 업무의 완성에 필요한 기간을 정한 경우”에 해당되어 무기계약으로 간주되지 않는지?\n - 산학협력단에서 퇴직 후 공개채용을 통해 대학에 기간제근로자로 다시 채용되는 경우에도 역시 무기계약으로 간주되지 않는지?\n 【회시1】\n ❑ 「기간제 및 단시간근로자 보호 등에 관한 법률」(이하 “기간제법”이라 함) 제4조제1항 본문에 따르면 사용자는 2년을 초과하지 아니하는 범위 안에서(기간제근로계약의 반복갱신 등의 경우에는 그 계속근로한 총기간이 2년을 초과하지 아니하는 범위 안에서) 기간제근로자를 사용할 수 있고, 같은 항 단서 각 호의 어느 하나에 해당하는 경우에는 2년을 초과하여 기간제근로자로 사용할 수 있는 예외규정을 두고 있습니다.\n - 「기간제법」 제4조에서의 “사용자”는 법률상 독립한 권리·의무의 귀속주체일 것을 요하고, 계속근로기간의 산정, 사용기간 제한(2년) 및 무기계약 간주 규정은 ‘사업 또는 사업장’을 단위로 적용하는 것으로 보아야 할 것입니다.\n ❑ 여기서 “사업 또는 사업장”이란 경영상의 일체를 이루면서 유기적으로 운영되고 전체로서 독립성을 갖춘 권리·의무의 주체를 의미합니다.\n - 대학과 산학협력단이 각 법인격을 갖춘 독립 법인이라면 특별한 사정이 없는 한 각 사용자와 근로계약을 체결한 시점에 계속근로기간은 새로 기산된다고 보아야 할 것이나,\n - 독립 법인이라 하더라도 인사·노무·재정 및 회계가 분리되어 있지 않아 실질적으로 대학에서 산학협력단 사업 경영을 한다거나 산학협력단이 독립적으로 운영되는 별도의 법인이 아니고 대학 부속시설 등 하부 기관에 불과하다면 각 근로계약 간에 계속성이 인정되는지에 따라 계속근로기간이 달리 산정되어져야 할 것입니다.\n ❑ 한편, 「기간제법」 제4조제1항 단서 제1호에 따른 “사업의 완료 또는 특정한 업무의 완성에 필요한 기간을 정한 경우”라 함은 건설공사 등 유기사업, 특정 프로그램 개발 또는 프로젝트 완수를 위한 사업 등과 같이 원칙적으로 한시적이거나 일회성 사업의 특성을 갖는 경우를 말하는데, 산학협력단의 국고 보조 사업이 이에 해당하는지는 개별 사업별로 구체적인 사실관계를 토대로 판단하여야 할 것입니다.\n ❑ 아울러 「기간제법」 제4조제2항에 따라 계속근로기간 중에 예외 사유가 있는 기간과 그렇지 않은 기간이 혼재되어 있는 경우에는 예외에 해당하지 아니하는 기간을 합산하여 2년을 초과하는 때에 무기계약으로 간주됩니다.\n 【질의2】\n ❑ 산학협력단의 특정 프로젝트 업무수행을 위해 고용된 기간제근로자가 타 프로젝트업무를 중복 수행하는 경우 사용기간 제한의 예외에 해당하는지?\n 【회시2】\n ❑ 귀 질의의 각 프로젝트가 “사업의 완료 또는 특정한 업무의 완성에 필요한 기간을 정한 경우”에 해당하는지는 사업별로 별도 판단하여야 하나,\n - 기간제근로자가 프로젝트를 중복하여 수행하는 경우에 각 프로젝트가 사업의 완료 또는 특정한 업무의 완성에 필요한 기간을 정한 경우에 해당하고, 해당 근로자가 그 업무의 완성을 위하여 각 프로젝트에 전속적으로 종사하고 있는 경우라면 「기간제법」 제4조제1항제1호의 예외로 볼 수 있을 것이나,\n - 프로젝트 업무 외 일반적인 업무를 수행하거나, 일반적인 기간제근로계약을 체결한 후 각 유기사업에 배치·업무분장한 경우라면 이러한 경우까지 ‘사업의 완료 또는 특정한 업무의 완성에 필요한 기간을 정한 경우’에 해당한다고 볼 수는 없을 것입니다.\n 【질의3】\n ❑ 산학협력단에서 수행하는 사업 중 일부는 총장 직속사업(교육부 LINC 사업 등)으로 최종 결재자가 총장일 경우가 있는데, 이 때 산학협력단에서 채용한 기간제근로자의 사용자를 누구로 보아야 하는지, 계속근로기간의 산정은 어떻게 되는지?\n 【회시3】\n ❑ 「기간제법」 상 ‘사용자’ 및 ‘계속근로기간 산정’은 을 참고하시기 바랍니다.\n - 다만, 자세한 사정을 알 수는 없으나, 법상의 사용자란 사업에 대한 최종 결재권자 또는 근로계약을 체결한 자가 아니라 법률상 독립한 권리·의무의 귀속주체인 사업주를 의미합니다.\n 시운전 선박(시험선)은 선원법 적용대상 선박 범위 요건을 충족하지 못하며, 동 선박에 승선한 재해자는 선원법이 아니라 산업재해보상보험법을 적용함이 타당하다 \n 간병사를 별도 채용해 실제 간병을 받고 그에 대한 실제 지출금액이 있다면 간병급여 고시금액 한도 내에서 실제 지출한 금액을 지급해야 한다\n---\n> [원문 링크](https://ilabor.co.kr/main/sub04_02_01.php?sid=18164)", "url": null, "original_url": null};

const notices = [
  '수집 내용입니다. 전문 여부와 구획·문단·표의 원형 보존은 확인되지 않았으며, 앞뒤 누락이나 단어 공백 손상이 있을 수 있습니다. 원문 출처와 대조하세요.',
  '저장된 요약입니다. HTML 형식은 안전하게 표시하지만 잘린 내용을 복구하거나 전문임을 보증하지 않습니다. 별도 수집 본문이 있으면 아래에서 확인하세요.',
  '위 요약과 별도로 저장된 본문입니다. 원본 완전성·구획 보존은 미확인입니다. HTML의 실행 요소는 표시하지 않습니다.',
];

type Row = typeof f1 | typeof f2 | typeof f5 | typeof bonus;
const rows: Row[] = [f1, f2, f3, f4, f5, bonus, numbered];
let active: Row;

const missing = () => Response.json(
  { code: 'PGRST116', details: 'The result contains 0 rows' },
  { status: 406 },
);

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const molab = url.pathname === '/rest/v1/molab_interpretations';

    if (request.method !== 'GET' ||
        url.origin !== 'http://127.0.0.1:1' ||
        (!molab && url.pathname !== '/rest/v1/admin_interpretations')) {
      throw new Error('Unexpected fetch ' + url);
    }

    if (molab && url.searchParams.get('keywords_matched')?.startsWith('cs.')) {
      return Response.json([]);
    }

    const filter = url.searchParams.get('id');
    if (!filter?.startsWith('eq.')) {
      throw new Error('Missing id filter ' + url);
    }

    const single = request.headers.get('accept')
      ?.includes('application/vnd.pgrst.object+json');

    if (filter !== 'eq.' + active.id ||
        molab !== ('case_number' in active)) {
      return single ? missing() : Response.json([]);
    }

    return Response.json(single ? active : [active]);
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function render(row: Row) {
  active = row;
  const { id } = row;
  return renderToStaticMarkup(
    await InterpretationDetailPage({
      params: Promise.resolve({ id }),
    }),
  );
}

const space = (s: string) => s.replace(/\s+/gu, ' ').trim();

const entities: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"',
  apos: "'", nbsp: ' ', hellip: '…',
};

const decode = (s: string) => s.replace(
  /&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|hellip);/gi,
  (all: string, key: string) => key.startsWith('#')
    ? String.fromCodePoint(
        key[1]?.toLowerCase() === 'x'
          ? parseInt(key.slice(2), 16)
          : Number(key.slice(1)),
      )
    : entities[key.toLowerCase()] ?? all,
);

const body = (html: string) => html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
  .replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/gi, '');

const visible = (html: string) =>
  space(decode(body(html).replace(/<[^>]+>/g, ' ')));

const once = (s: string, part: string) =>
  expect(s.split(space(part)).length - 1, part).toBe(1);

type Block = {
  tag: string;
  start: number;
  end: number;
  open: string;
  closed: boolean;
};

function blocks(html: string) {
  const stack: Block[] = [];
  const found: Block[] = [];

  for (const m of html.matchAll(/<(\/?)([a-z][\w:-]*)\b[^>]*>/gi)) {
    const tag = m[2]!.toLowerCase();

    if (m[1]) {
      const last = stack.pop();
      if (!last || last.tag !== tag) {
        throw new Error('Unbalanced ' + m[0]);
      }
      last.end = m.index! + m[0].length;
      continue;
    }

    if (/\/>$/.test(m[0]) ||
        /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag)) {
      continue;
    }

    const closed = Boolean(stack.at(-1)?.closed) ||
      (tag === 'details' && !/\sopen(?=[\s=>])/i.test(m[0]));

    const block = {
      tag,
      start: m.index!,
      end: -1,
      open: m[0],
      closed,
    };

    stack.push(block);

    if (/\sdata-(?:testid="interp-lead"|export(?=[\s=>]))/.test(m[0])) {
      found.push(block);
    }
  }
  return found;
}

function view(html: string) {
  const source = body(html);
  const parts = blocks(source);
  const leads = parts.filter(p =>
    p.open.includes('data-testid="interp-lead"'),
  );
  const content = (p: Block) => visible(source.slice(p.start, p.end));
  const lead = leads[0];
  const before = lead ? source.slice(0, lead.start) : '';
  const after = lead ? source.slice(lead.end) : source;

  return {
    text: visible(source),
    before: visible(before),
    rest: visible(before + ' ' + after),
    lead: leads.map(content),

    exported(title: string) {
      return parts.filter(p =>
        !p.closed &&
        /\sdata-export(?=[\s=>])/.test(p.open) &&
        (p.open.match(/\sdata-export-title="([^"]*)"/)?.[1] ?? '')
          .includes(title),
      ).map(content).join(' ');
    },
  };
}

const first = (s: string) => s.split('\n')[0]!.trim();

const a1 = first(
  f1.holding_points.split('【회 시】')[1]!.trim(),
).slice(3);

const a2 = f2.holding_points.split('【회 시】')[1]!.trim();
const a3 = f3.summary.split('[회답] ')[1]!;
const a5 = f5.answer_summary.slice(2).split('○')[0]!;
const bonusFirst = bonus.answer_summary.slice(2).split('○')[0]!;

const q1 = first(f1.summary).slice(3);
const q2 = f2.summary.split('\n').find(s => s.startsWith('A사업장'))!;
const q5 = f5.inquiry_summary.slice(2).split('함.○')[0]! + '함.';

const clipped = (s: string) => s.slice(0, 160) + '…';

const cases = [
  [
    f1, q1, a1,
    '그러므로 확정급여형(DB형)',
  ],
  [
    f2, q2, space(a2.split('함.')[0]! + '함.'),
    '근로시간면제자로 지정되지 않은 비전임',
  ],
  [
    f3, first(f3.summary).slice(5),
    a3.split('있음.')[0]! + '있음.',
    '따라서 귀사무소가 행하는',
  ],
  [
    f4, f4.summary, clipped(f4.holding_points),
    '다만 서약서의 양식 등은',
  ],
  [
    f5, q5, a5,
    '당해 사안의 경우 구체적인 사실관계가',
  ],
  [
    bonus,
    bonus.inquiry_summary.slice(2).split('○')[0]!,
    clipped(bonusFirst),
    '그러나, 취업규칙 등에 이와 같이',
  ],
] as const;

function lines(row: Row) {
  const fields = 'summary' in row
    ? [row.summary, row.holding_points]
    : [row.inquiry_summary, row.answer_summary, row.full_text];

  return fields.flatMap(s => s.split(/\r?\n/))
    .map(s => s.trim().replace(
      /^(?:【|\[)\s*(?:질\s*의(?:\s*요\s*지)?|회\s*[시답]|이\s*유)\s*\d*\s*(?:】|\])\s*/,
      '',
    ))
    .filter(s =>
      s.length >= 10 &&
      !/^(?:---|>\s*\[원문 링크\]\(.+\))$/.test(s),
    );
}

function inOrder(s: string, ...parts: string[]) {
  let previous = -1;
  for (const part of parts) {
    expect(s.indexOf(part), part).toBeGreaterThan(previous);
    previous = s.indexOf(part);
  }
}

describe('행정해석 상세 · 답 먼저', () => {
  it('A1 형식별 회시 첫 문장을 먼저 표시한다', async () => {
    for (const [row, , expected] of cases) {
      expect.soft(view(await render(row)).lead, row.id)
        .toEqual([expected]);
    }

    for (const [prefix, end] of [
      ['가.', '됩니다.'],
      ['-', '확인됨.'],
      ['①', '확인해요.'],
    ]) {
      const sentence = '본문에서 ' + end;
      const row = {
        ...f4,
        holding_points: prefix + ' ' + sentence + ' 다음 문장입니다.',
      };
      expect.soft(view(await render(row)).lead).toEqual([sentence]);
    }
  });

  it('A2 답 다음에 질의와 회시가 오고 전문 복사도 답 아래에 있다', async () => {
    for (const [row, q, expected, second] of cases) {
      const v = view(await render(row));
      expect(v.lead, row.id).toEqual([expected]);
      inOrder(v.text, expected, q, second);
      inOrder(v.text, expected, '전문 복사');
      expect(v.before).not.toContain(q);
      expect(v.before).not.toContain('전문 복사');
    }
  });

  it('A3 질의와 본문 회시가 중복되지 않는다', async () => {
    for (const [row, q] of cases) {
      if (row === f3 || row === f4) continue;
      const v = view(await render(row));
      once(v.text, q);
      if (row === f5 || row === bonus) {
        once(v.rest, row === f5 ? a5 : bonusFirst);
      }
    }
  });

  it('A4 답 위에는 기술 문구와 내려받기가 없다', async () => {
    for (const row of rows) {
      const v = view(await render(row));
      expect(v.lead, row.id).toHaveLength(1);
      expect(v.lead[0]).toBeTruthy();
      expect(v.before).not.toMatch(/수집 내용|HTML|구획|\.jsonl|내려받기/);
    }
  });

  it('A5 행별로 기존에 표시되던 주의문 원문을 회시 아래 보존한다', async () => {

    for (const [row, last] of [

      [f1, '2년을 초과하여 기간제근로자로 사용할 수 있다'],

      [f2, '유급휴일 임금 지급제한 조건이 없으므로 임금을 지급해야 함.'],

      [f3, '산업안전보건관리비계상 등의 의무는 발행하지 않을 것임'],

      [f4, '복직가능성 등을 계속 점검하여야 할 것임.'],

      [f5, '근무형태의 변경이 가능한 점'],

      [bonus, '임금으로 볼 수는 없는 것으로 봄이 타당하다고 사료됨'],

      [numbered, '법률상 독립한 권리·의무의 귀속주체인 사업주를 의미합니다.'],

    ] as const) {

      const html = body(await render(row));

      const text = visible(html);

      const summary = 'summary' in row ? row.summary : row.inquiry_summary;

      const answer = 'holding_points' in row

        ? row.holding_points

        : row.answer_summary;

      const required = [notices[0]!];


      if (answer && answer !== summary) required.push(notices[1]!);

      if ('full_text' in row && row.full_text) required.push(notices[2]!);


      expect.soft(text.indexOf(last), row.id).toBeGreaterThanOrEqual(0);

      for (const notice of required) {

        expect.soft(html, row.id).toContain(notice);

        expect.soft(text.indexOf(notice), row.id)

          .toBeGreaterThan(text.indexOf(last));

      }

    }

  });
  it('A6 모든 원본 필드에서 10자 이상인 본문 줄을 보존한다', async () => {
    for (const row of rows) {
      const text = visible(await render(row));

      for (const line of new Set(lines(row))) {
        if (!/[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9]/.test(line)) continue;
        const literal = space(line.replace(/^\s*(\d+[.)]|[-*•])\s+/, ''));
        expect.soft(
          text.includes(literal) || text.includes(decode(literal)),
          row.id + ' ' + line,
        ).toBe(true);
      }
    }
  });



  it('A7 질의와 회시 본문을 닫힌 details 밖에서 내보낼 수 있다', async () => {
    for (const [row, q, expected, second] of cases) {
      const v = view(await render(row));
      expect.soft(v.exported('질의'), row.id).toContain(q);

      const answer = v.exported('회시');
      expect.soft(answer, row.id)
        .toContain(expected.replace(/…$/, '').trim());
      expect.soft(answer, row.id).toContain(second);
    }
  });

  it('A8 회시가 비면 질의만 표시한다', async () => {
    const v = view(await render({ ...f1, holding_points: '' }));
    expect(v.lead).toEqual([]);
    expect(v.text).toContain(space(f1.summary));
    expect(v.text).not.toContain(a1);
  });

  it('A9 메타데이터와 JSON-LD가 해당 문서를 가리킨다', async () => {
    for (const row of [f1, f2, f3, f4, numbered]) {
      active = row;
      const { id, doc_number, title, summary } = row;
      const metadata = await generateMetadata({
        params: Promise.resolve({ id }),
      });

      const canonical =
        `https://yellowenvelope.kr/interpretations/${encodeURIComponent(id)}`;

      expect(metadata.title)
        .toBe(`${doc_number ?? '행정해석'} | ${title}`);
      expect(metadata.description)
        .toBe(summary ? summary.slice(0, 160) : `${doc_number} ${title}`);
      expect(metadata.alternates?.canonical).toBe(canonical);

      const scripts = [...(await render(row)).matchAll(
        /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
      )];

      expect(scripts.length).toBeGreaterThan(0);

      const documents = scripts.map(m => JSON.parse(m[1]!) as unknown);

      expect(documents.some(doc => {
        const json = JSON.stringify(doc);
        return json.includes('"@type"') && (
          json.includes(JSON.stringify(title).slice(1, -1)) ||
          json.includes(canonical) ||
          json.includes(doc_number)
        );
      }), id).toBe(true);
    }
  });

  it('A10 본문에 마크다운 원문 링크가 없다', async () => {
    for (const row of [f1, f3, numbered]) {
      const text = visible(await render(row));
      expect(text).not.toMatch(/\[\s*원문 링크\s*\]\s*\(/);
      expect(text).not.toContain(
        row.holding_points.match(/\[원문 링크\]\(([^)]+)\)/)![1]!,
      );
    }
  });

  it('E1 molab 요약과 전문이 같은 경우 각각 한 번만 보인다', async () => {
    for (const row of [f5, bonus]) {
      const v = view(await render(row));
      once(v.text, row.inquiry_summary);
      once(v.rest, row.answer_summary);
    }
  });

  it('E2 1500자 요약을 중복하지 않고 잘린 뒤의 질의도 보인다', async () => {
    expect(f2.summary).toHaveLength(1500);
    const text = visible(await render(f2));

    once(text, '서울지방고용노동청 서울남부지청');
    once(text, '사례4');
    once(text, '제14조의2(지참 및 무단조퇴의 영향)');
    inOrder(text, q2, '사례4', '사례6', '4. 기념일(회사창립일, 노동조합창립일)');
  });

  it('E3 summary 안의 회답에서 첫 문장을 찾는다', async () => {
    const v = view(await render(f3));
    expect(v.lead).toEqual([a3.split(' 따라서')[0]]);
    expect(v.rest).toContain(first(f3.summary).slice(5));
    expect(v.rest).toContain(a3);
  });

  it('E4 번호를 유지하고 질의와 회시를 각각 묶는다', async () => {
    const v = view(await render(numbered));
    const start = first(
      numbered.holding_points.split('【회시1】')[1]!.trim(),
    );

    expect(v.lead).toHaveLength(1);
    expect([
      clipped(start),
      clipped(start.replace(/^❑\s*/, '')),
    ]).toContain(v.lead[0]);

    const markers = v.rest.match(/【(?:질의|회시)\d+】/g);
    expect(markers).toEqual([
      '【질의1】', '【질의2】', '【질의3】',
      '【회시1】', '【회시2】', '【회시3】',
    ]);

    for (const title of ['질의', '회시']) {
      const group = v.exported(title);
      for (const n of [1, 2, 3]) {
        const label = '【' + title + n + '】';
        const line = first(
          numbered.holding_points.split(label)[1]!.trim(),
        );
        inOrder(group, label, line);
      }
    }
  });

  it('E5 마침표가 없으면 다음 동그라미 직전에서 끊는다', async () => {
    const short = '임금성을 인정할 수 있을 것임';
    const answer_summary = bonus.answer_summary.replace(bonusFirst, short);
    const full_text = bonus.full_text.replace(bonusFirst, short);

    const v = view(await render({
      ...bonus, answer_summary, full_text,
    }));

    expect(v.lead).toEqual([short]);
    expect(v.rest).toContain('○ 그러나, 취업규칙');
    expect(view(await render(bonus)).lead).toEqual([clipped(bonusFirst)]);
  });

  it('E6 선두 번호는 답 요약에서만 제거한다', async () => {
    const v = view(await render(f1));
    expect(v.lead).toEqual([a1]);
    expect(v.rest).toContain('1. ' + a1);
  });

  it('E7 회시가 없는 행도 정상 렌더링된다', async () => {
    const v = view(await render({ ...f4, holding_points: '' }));
    expect(v.lead).toEqual([]);
    once(v.text, f4.summary);
    expect(v.text).not.toContain(first(f4.holding_points));
  });

  it('E8 갑설 을설 별표는 구획을 나누지 않는다', async () => {
    const summary = f4.summary +
      '\n【갑설】 첫 번째 의견입니다.\n[을설] 두 번째 의견입니다.';
    const holding_points =
      '회시에서 [별표1] 내용을 확인합니다.\n' + f4.holding_points;

    const v = view(await render({ ...f4, summary, holding_points }));

    expect(v.exported('질의')).toContain(space(summary));
    expect(v.exported('회시')).toContain(space(holding_points));
    expect(v.lead).toEqual([first(holding_points)]);
  });

  it('E9 160자를 초과한 첫 문장에만 말줄임표가 붙는다', async () => {
    expect(first(f4.holding_points).length).toBeGreaterThan(160);
    expect(view(await render(f4)).lead)
      .toEqual([clipped(f4.holding_points)]);

    for (const length of [160, 161]) {
      const sentence = '가'.repeat(length - 2) + '다.';
      const v = view(await render({
        ...f4,
        holding_points: sentence + ' 다음 문장입니다.',
      }));

      expect(v.lead).toEqual([
        length === 160 ? sentence : clipped(sentence),
      ]);
      expect(v.rest).toContain(sentence);
    }
  });

  it('E10 원문 링크 앞 구분선과 인용 줄을 숨긴다', async () => {
    for (const row of [f1, f3, numbered]) {
      const text = visible(await render(row));
      expect(text).not.toContain('---');
      expect(text).not.toMatch(/>\s*\[?원문 링크|\[원문 링크\]\s*\(/);
      expect(text).toContain(
        first(row.summary).replace(/^\[질의\] /, ''),
      );
    }
  });
});
