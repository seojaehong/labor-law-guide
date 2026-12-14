import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseFragment, type DefaultTreeAdapterMap } from 'parse5';

vi.hoisted(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:1');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'synthetic');
});

import InterpretationDetailPage, { generateMetadata } from '@/app/interpretations/[id]/page';
import { blockMarkdown } from '@/lib/interpretation-block-copy';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildSummaryText,
  collectNodeText,
  splitExportBlocks,
  toJsonl,
  toMarkdown,
  type ExportMeta,
  type ExportNode,
} from '@/lib/decision-export';
import { blockCopyText } from '@/lib/interpretation-block-copy';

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
] as const;

const shortNotice =
  '수집한 글이라 원문과 다를 수 있어요. 원문과 대조하세요.';

type Admin = typeof f1 | typeof f2;
type Molab = typeof f5 | typeof bonus;
type Row = Admin | Molab;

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

    if (
      request.method !== 'GET' ||
      url.origin !== 'http://127.0.0.1:1' ||
      (!molab && url.pathname !== '/rest/v1/admin_interpretations')
    ) {
      throw new Error('Unexpected fetch ' + url);
    }

    if (
      molab &&
      url.searchParams.get('keywords_matched')?.startsWith('cs.')
    ) {
      return Response.json([]);
    }

    const filter = url.searchParams.get('id');

    if (!filter?.startsWith('eq.')) {
      throw new Error('Missing id filter ' + url);
    }

    const single = request.headers.get('accept')
      ?.includes('application/vnd.pgrst.object+json');

    if (
      filter !== 'eq.' + active.id ||
      molab !== ('case_number' in active)
    ) {
      return single ? missing() : Response.json([]);
    }

    return Response.json(single ? active : [active]);
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function render(row: Row): Promise<string> {
  active = row;

  return renderToStaticMarkup(
    await InterpretationDetailPage({
      params: Promise.resolve({ id: row.id }),
    }),
  );
}

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];

const space = (s: string) => s.replace(/\s+/gu, ' ').trim();

const attr = (e: Element, key: string) =>
  e.attrs.find(a => a.name === key)?.value;

const role = (e: Element) => attr(e, 'data-export');
const heading = (e: Element) => attr(e, 'data-export-title');
const start = (e: Element) => e.sourceCodeLocation!.startOffset;
const end = (e: Element) => e.sourceCodeLocation!.endOffset;

const contains = (outer: Element, inner: Element) =>
  start(outer) <= start(inner) && end(inner) <= end(outer);

function raw(n: Node): string {
  if ('value' in n) return n.value;
  if (n.nodeName === 'script' || !('childNodes' in n)) return '';
  return n.childNodes.map(raw).join(' ');
}

const content = (n: Node) => space(raw(n));
const visible = (html: string) => content(parseFragment(html));

function view(html: string) {
  const doc = parseFragment(html, { sourceCodeLocationInfo: true });
  const elements: Element[] = [];

  function collect(n: Node): void {
    if ('tagName' in n && n.sourceCodeLocation) elements.push(n);
    if ('childNodes' in n) n.childNodes.forEach(collect);
  }

  collect(doc);

  const tag = (name: string) =>
    elements.filter(e => e.tagName === name);

  const details = tag('details');

  const closed = (e: Element) => details.some(d =>
    attr(d, 'open') === undefined && contains(d, e),
  );

  const leads = elements.filter(e =>
    attr(e, 'data-testid') === 'interp-lead',
  );

  const quotes = elements.filter(e => role(e) === 'quote');

  const sections = elements.filter(e =>
    role(e)?.split(/\s+/).includes('section'),
  );

  const body = sections.map(content).join(' ');

  const range = (from: number, to: number) =>
    visible(html.slice(from, to));

  const lead = leads[0];

  return {
    html,
    tag,
    elements,
    details,
    closed,
    leads,
    quotes,
    sections,
    body,
    range,
    text: content(doc),
    before: lead ? range(0, start(lead)) : '',
    rest: lead
      ? visible(html.slice(0, start(lead)) + ' ' + html.slice(end(lead)))
      : content(doc),
  };
}

type View = ReturnType<typeof view>;

async function inspect(row: Row): Promise<View> {
  return view(await render(row));
}

function once(s: string, part: string): void {
  const needle = space(part);
  expect(needle.length).toBeGreaterThan(0);
  expect(s.split(needle).length - 1, needle).toBe(1);
}

function inOrder(s: string, ...parts: string[]): void {
  let cursor = 0;

  for (const part of parts) {
    const needle = space(part);
    const index = s.indexOf(needle, cursor);

    expect(index, needle).toBeGreaterThanOrEqual(cursor);
    cursor = index + needle.length;
  }
}

function expectLead(v: View, expected: string): void {
  expect(v.leads).toHaveLength(1);

  const lead = v.leads[0]!;
  const quotes = v.quotes.filter(q =>
    contains(lead, q) || contains(q, lead),
  );

  expect(quotes).toHaveLength(1);

  const quote = quotes[0]!;

  expect(v.closed(lead)).toBe(false);
  expect(v.closed(quote)).toBe(false);
  expect(content(quote)).toBe(space(expected));

  expect(v.sections.some(section =>
    contains(section, quote) || contains(quote, section),
  )).toBe(false);

  expect(v.range(0, end(lead))).toContain('회시 첫 문장');
}

function expectNoLead(v: View): void {
  expect(v.leads).toHaveLength(0);
  expect(v.quotes).toHaveLength(0);
  expect(v.text).not.toContain('회시 첫 문장');
  expect(v.tag('button').some(button =>
    attr(button, 'aria-label') === '회시 첫 문장 복사',
  )).toBe(false);
}

function sourceLines(row: Row): string[] {
  const fields = 'summary' in row
    ? [row.summary, row.holding_points]
    : [row.inquiry_summary, row.answer_summary, row.full_text];

  return fields
    .flatMap(field => field.split(/\r?\n/))
    .map(line => line.trim())
    .filter(line =>
      !/^>\s*\[원문 링크\]\([^)]+\)\s*$/u.test(line),
    )
    .filter(line => line.length >= 10 && /[가-힣A-Za-z0-9]/u.test(line))
    .map(line => line.replace(/^\s*(?:\d+[.)]|[-*•])\s+/u, ''))
    .map(space);
}

function expectSourceLines(row: Row, text: string): void {
  for (const line of new Set(sourceLines(row))) {
    const decoded = visible(line);

    expect.soft(
      text.includes(line) || text.includes(decoded),
      row.id + ' ' + line,
    ).toBe(true);
  }
}

function expectSections(
  v: View,
  expected: readonly (readonly [string, string])[],
): void {
  expect(v.sections.map(e => [role(e), heading(e)])).toEqual(expected);

  for (const section of v.sections) {
    expect(v.closed(section), heading(section)).toBe(false);
    expect(content(section).length).toBeGreaterThan(0);
  }
}

function blockButtons(v: View): Element[] {
  return v.tag('button').filter(button => {
    const label = attr(button, 'aria-label');
    return label !== undefined && label.endsWith(' 복사');
  });
}

function expectCopyButtons(
  v: View,
  expectedSectionCount: number,
  hasLead: boolean,
): void {
  const buttons = blockButtons(v);
  const expectedCount = expectedSectionCount + Number(hasLead);

  expect(v.sections).toHaveLength(expectedSectionCount);
  expect(v.leads).toHaveLength(Number(hasLead));
  expect(buttons).toHaveLength(expectedCount);

  const labels = buttons.map(button => attr(button, 'aria-label')!);

  expect(new Set(labels).size).toBe(expectedCount);

  for (const button of buttons) {
    expect(content(button)).toBe('복사');
    expect(v.closed(button)).toBe(false);
  }

  expect(labels.filter(label => label === '회시 첫 문장 복사'))
    .toHaveLength(Number(hasLead));

  for (const [i, section] of v.sections.entries()) {
    const previous = i > 0 ? end(v.sections[i - 1]!) : 0;
    const candidates = buttons.filter(button =>
      attr(button, 'aria-label') !== '회시 첫 문장 복사' &&
      start(button) >= previous &&
      end(button) <= start(section),
    );

    expect(candidates, heading(section)).toHaveLength(1);

    const button = candidates[0]!;
    const label = attr(button, 'aria-label')!;
    const labelHeading = label.slice(0, -' 복사'.length);

    expect(labelHeading.length).toBeGreaterThan(0);

    const header = v.range(previous, start(section));

    expect(
      header.includes(labelHeading) || heading(section) === labelHeading,
      label,
    ).toBe(true);
  }
}

function expectedSearch(row: Row) {
  const base = 'https://yellowenvelope.kr';
  const canonical = base + '/interpretations/' + encodeURIComponent(row.id);
  const number = 'case_number' in row ? row.case_number : row.doc_number;
  const summary = 'case_number' in row ? row.inquiry_summary : row.summary;
  const title = (number ?? '행정해석') + ' | ' + row.title;
  const description = summary ? summary.slice(0, 160) : number + ' ' + row.title;
  const clean = space(description);
  const short = clean.length > 95 ? clean.slice(0, 94).trimEnd() + '…' : clean;

  const url = base + '/og/page?title=' + encodeURIComponent(title)
    + '&description=' + encodeURIComponent(short);

  const social = {
    title,
    description: short,
    images: [{ url, width: 1200, height: 630, alt: title }],
  };

  return {
    metadata: {
      title,
      description,
      alternates: { canonical },
      openGraph: {
        ...social,
        url: canonical,
        siteName: '일의 무늬',
        type: 'article',
        publishedTime: row.decision_date,
        locale: 'ko_KR',
      },
      twitter: {
        ...social,
        card: 'summary_large_image',
      },
    },
    ld: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              name: '홈',
              item: base,
            },
            {
              '@type': 'ListItem',
              position: 2,
              name: '행정해석 검색',
              item: base + '/decisions?type=admin',
            },
            {
              '@type': 'ListItem',
              position: 3,
              name: number,
              item: canonical,
            },
          ],
        },
        {
          '@type': 'Article',
          '@id': canonical,
          headline: row.title,
          description: summary || row.title,
          datePublished: row.decision_date,
          author: {
            '@type': 'Organization',
            name: '고용노동부',
          },
          publisher: {
            '@id': base + '/#organization',
          },
          mainEntityOfPage: canonical,
          inLanguage: 'ko',
          keywords: (row.keywords_matched ?? []).join(', '),
        },
      ],
    },
  };
}

const first = (s: string) => s.split('\n')[0]!.trim();

const firstF1 = first(
  f1.holding_points.split('【회 시】')[1]!.trim(),
).slice(3);

const firstF2 = space(
  f2.holding_points.split('【회 시】')[1]!.trim().split('함.')[0]! + '함.',
);

const firstF3 = f3.summary.split('[회답] ')[1]!.split('있음.')[0]! + '있음.';
const firstF4 = first(f4.holding_points);

const questionF1 = first(f1.summary).slice(3);
const questionF2 = f2.summary.split('\n').find(s => s.startsWith('A사업장'))!;

const questionRole = ['section summary', '질의 요지'] as const;
const answerRole = ['section summary', '회시 요지'] as const;
const fullRole = ['section', '본문'] as const;

describe('행정해석 상세 · 답 먼저 + 블록 복사 v2', () => {
  it('B1 확실한 첫 문장만 원문 그대로 인용 가능한 lead로 표시한다', async () => {
    for (const [row, expected] of [
      [f1, firstF1],
      [f2, firstF2],
      [f3, firstF3],
      [f4, firstF4],
    ] as const) {
      expectLead(await inspect(row), expected);
    }

    const answer = '해당 근로자에게는 약정한 유급휴일의 임금을 지급합니다.';

    for (const marker of [
      '【회 시】',
      '【회시】',
      '【회 답】',
      '[회답]',
      '[ 회 시 ]',
      '【회시1】',
    ]) {
      const row = {
        ...f1,
        summary: '별도로 확인할 질의 내용입니다.',
        holding_points: `【질의】\n질의 원문을 보존합니다.\n  ${marker}\n${answer} 다음 문장입니다.`,
      };

      expectLead(await inspect(row), answer);
    }

    for (const suffix of ['다.', '음.', '임.', '함.', '됨.', '요.']) {
      const sentence = '이번 요청에 대한 회시의 결론을 충분히 설명한' + suffix;

      const row = {
        ...f5,
        answer_summary: `${sentence} 둘째 문장은 포함하지 않습니다.`,
        full_text: '',
      };

      expectLead(await inspect(row), sentence);
    }

    for (const marker of ['1.', '가.', '○', '-', '①']) {
      const row = {
        ...f5,
        answer_summary: `${marker} ${answer}\n둘째 문장입니다.`,
        full_text: '',
      };

      expectLead(await inspect(row), answer);
    }

    const nineteen = '가'.repeat(17) + '다.';
    const twenty = '가'.repeat(18) + '다.';

    expect(nineteen).toHaveLength(19);
    expect(twenty).toHaveLength(20);

    expectNoLead(await inspect({
      ...f4,
      holding_points: nineteen,
    }));

    expectLead(await inspect({
      ...f4,
      holding_points: twenty,
    }), twenty);

    for (const answer_summary of [
      '',
      '마침표 없이 계속 이어지는 회시 원문의 불완전한 문장',
      '짧습니다.',
      '해당 근로자의 근무 조건 및 임금에 대하여',
      '해당 근로자의 계약 변경 절차 및 임금 관련',
    ]) {
      expectNoLead(await inspect({
        ...f5,
        answer_summary,
        full_text: '',
      }));
    }

    const withoutBoundary = {
      ...f5,
      answer_summary: '이 사업장에 적용하는 별도의 기준이 있습니다.다음',
      full_text: '',
    };

    expectNoLead(await inspect(withoutBoundary));
  });

  it('B2 제목 아래 lead가 전문 복사 단추와 본문보다 먼저 나온다', async () => {
    const molab = {
      ...f5,
      answer_summary: '해당 근로자는 실제로 제공한 근로에 대한 임금을 받습니다.',
      full_text: '',
    };

    for (const row of [f1, f3, f4, molab]) {
      const v = await inspect(row);

      expect(v.tag('h1')).toHaveLength(1);
      expect(v.leads).toHaveLength(1);
      expect(v.sections.length).toBeGreaterThan(0);

      const title = v.tag('h1')[0]!;
      const lead = v.leads[0]!;
      const copy = v.tag('button').find(button =>
        content(button).includes('전문 복사'),
      );

      expect(content(title)).toContain(row.title);
      expect(copy).toBeDefined();
      expect(end(title)).toBeLessThanOrEqual(start(lead));
      expect(end(lead)).toBeLessThanOrEqual(start(copy!));
      expect(end(lead)).toBeLessThanOrEqual(start(v.sections[0]!));

      const intervening = v.elements.filter(e =>
        start(e) >= end(title) &&
        end(e) <= start(lead) &&
        (e.tagName === 'details' || role(e)?.includes('section')),
      );

      expect(intervening).toHaveLength(0);
    }
  });

  it('B3 정규화 후 통째로 포함되는 칸만 숨기고 긴 칸에 원문을 보존한다', async () => {
    const admin = await inspect(f1);

    expectSections(admin, [answerRole]);
    once(admin.rest, questionF1);
    expect(admin.body).toContain(questionF1);
    expect(admin.body).toContain(firstF1);
    expect(admin.body).toContain('【질 의】');
    expect(admin.body).toContain('【회 시】');

    const molab = await inspect(f5);

    expectSections(molab, [fullRole]);
    expect(molab.text).toContain('질의·회시 원문');
    expect(molab.body).toContain(space(f5.inquiry_summary));
    expect(molab.body).toContain(space(f5.answer_summary));

    const shared = '회사의 별도 지급 기준에 따른 임금의 처리 여부';
    const tail = '\n---\n> [원문 링크](https://example.org/source)';

    for (const row of [
      {
        ...f4,
        summary: shared + tail,
        holding_points: `앞 문단\n${shared.replace('별도 지급', '별도   지급')}\n뒷 문단`,
      },
      {
        ...f4,
        summary: `앞 문단\n${shared}\n뒷 문단`,
        holding_points: shared + tail,
      },
    ]) {
      const v = await inspect(row);

      expect(v.sections).toHaveLength(1);
      expect(v.body).toContain(shared);
      expect(v.body).toContain('앞 문단');
      expect(v.body).toContain('뒷 문단');
      once(v.rest, shared);
    }

    const partial = {
      ...f5,
      inquiry_summary: '질의 내용은 이 본문의 첫 부분과 완전히 같습니다.',
      answer_summary: '회시 내용은 전문의 해당 부분과 한 글자가 다릅니다.',
      full_text: '[질의요지]\n질의 내용은 이 본문의 첫 부분과 완전히 같습니다.\n'
        + '[회답]\n회시 내용은 전문의 해당 부분과 한 글자가 다릅니다!',
    };

    const v = await inspect(partial);

    expectSections(v, [answerRole, fullRole]);
    expect(v.body).toContain(partial.answer_summary);
    expect(v.body).toContain(space(partial.full_text));
  });

  it('B4 모든 원천 칸의 글자 있는 10자 이상 줄을 보존하고 역슬래시를 새로 넣지 않는다', async () => {
    for (const row of rows) {
      const v = await inspect(row);

      expect(v.sections.length, row.id).toBeGreaterThan(0);

      expectSourceLines(row, v.text);
      expectSourceLines(row, v.body);

      expect.soft(v.body, row.id).not.toMatch(/\d+\\\.|\\-/u);
    }

    const synthetic = {
      ...f4,
      summary: '첫 번째 원문 줄에는 질의 문장이 있습니다.',
      holding_points: [
        '1. 첫 항목의 글자를 모두 확인합니다.',
        '- 두 번째 항목의 글자도 모두 확인합니다.',
        '본문에서 [별표1] 표지를 그대로 유지합니다.',
        '1234567890',
      ].join('\n'),
    };

    const v = await inspect(synthetic);

    expectSourceLines(synthetic, v.body);
    expect(v.body).toContain('1234567890');
    expect(v.body).not.toContain('1\\.');
    expect(v.body).not.toContain('\\-');
  });

  it('B5 보이는 칸의 내보내기 역할과 제목을 유지하고 닫힌 details에 넣지 않는다', async () => {
    const distinctMolab = {
      ...f5,
      inquiry_summary: '해당 근로계약의 적용 범위에 관하여 질의합니다.',
      answer_summary: '해당 계약은 실제 근무 조건을 확인하여 판단합니다.',
      full_text: '별도 수집한 전문에는 원천 자료의 추가 내용이 있습니다.',
    };

    const cases = [
      [f1, [answerRole]],
      [f3, [questionRole]],
      [f4, [questionRole, answerRole]],
      [f5, [fullRole]],
      [distinctMolab, [questionRole, answerRole, fullRole]],
    ] as const;

    for (const [row, expected] of cases) {
      const v = await inspect(row);

      expectSections(v, expected);

      for (const section of v.sections) {
        expect(attr(section, 'data-export-ai')).toBe('false');
      }

      for (const quote of v.quotes) {
        expect(role(quote)).toBe('quote');
        expect(v.closed(quote)).toBe(false);
        expect(v.sections.some(section =>
          contains(section, quote) || contains(quote, section),
        )).toBe(false);
      }
    }

    const v = await inspect(distinctMolab);
    const full = v.sections.find(e => heading(e) === '본문');

    expect(full).toBeDefined();
    expect(role(full!)).toBe('section');
    expect(content(full!)).toContain(distinctMolab.full_text);
  });

  it('B6 쉬운 주의문과 조건별 원문을 lead 아래 본문 위에 보존한다', async () => {
    const questionOnly = {
      ...f4,
      holding_points: '',
    };

    const same = {
      ...f4,
      holding_points: f4.summary,
    };

    const molabWithoutFullText = {
      ...f5,
      answer_summary: '이번 질의의 경우에는 별도의 계약 조건을 확인합니다.',
      full_text: '',
    };

    for (const row of [
      ...rows,
      questionOnly,
      same,
      molabWithoutFullText,
    ]) {
      const v = await inspect(row);
      const summary = 'summary' in row ? row.summary : row.inquiry_summary;
      const answer = 'holding_points' in row
        ? row.holding_points
        : row.answer_summary;

      const required: string[] = [notices[0]];

      if (answer && answer !== summary) required.push(notices[1]);
      if ('full_text' in row && row.full_text) required.push(notices[2]);

      expect(v.sections.length, row.id).toBeGreaterThan(0);

      const firstSection = v.sections[0]!;
      const afterLead = v.leads[0] ? end(v.leads[0]) : 0;
      const area = v.range(afterLead, start(firstSection));

      expect(area, row.id).toContain(shortNotice);
      once(v.text, shortNotice);

      for (const notice of required) {
        const locations = v.details.filter(d =>
          content(d).includes(notice),
        );

        expect(locations.length, row.id + ' ' + notice)
          .toBeGreaterThan(0);

        expect(locations.some(d =>
          start(d) >= afterLead &&
          end(d) <= start(firstSection),
        ), row.id + ' ' + notice).toBe(true);

        expect(v.html, row.id).toContain(notice);
      }

      if (v.leads.length > 0) {
        expect(v.before, row.id)
          .not.toMatch(/수집 내용|HTML|구획|\.jsonl|내려받기/u);
      }

      if (!answer || answer === summary) {
        expect(v.text).not.toContain(notices[1]);
      }

      if (!('full_text' in row) || !row.full_text) {
        expect(v.text).not.toContain(notices[2]);
      }
    }
  });

  it('B7 blockMarkdown의 모든 형식 글자와 보이는 블록별 복사 단추를 검사한다', async () => {
    expect(blockMarkdown({
      heading: '회시 첫 문장',
      text: ' \n  회시의 첫 문장입니다. \t\n ',
      docNumber: '근로복지과-2485',
      date: '2013-07-17',
      url: 'https://example.org/source?id=1&kind=admin',
    })).toBe(
      '### 회시 첫 문장\n\n'
      + '회시의 첫 문장입니다.\n\n'
      + '> 출처: 근로복지과-2485 (2013-07-17) · https://example.org/source?id=1&kind=admin',
    );

    expect(blockMarkdown({
      heading: '본문',
      text: '\n첫 줄\n\n  둘째 줄  그대로\n마지막 줄\n',
      docNumber: null,
      date: null,
      url: 'https://example.org/original',
    })).toBe(
      '### 본문\n\n'
      + '첫 줄\n\n  둘째 줄  그대로\n마지막 줄\n\n'
      + '> 출처: 행정해석 · https://example.org/original',
    );

    expect(blockMarkdown({
      heading: '질의 요지',
      text: '  [질의] 원문 *표시* 및 # 기호  ',
      docNumber: null,
      date: '2024-02-29',
      url: 'https://example.org/q',
    })).toBe(
      '### 질의 요지\n\n'
      + '[질의] 원문 *표시* 및 # 기호\n\n'
      + '> 출처: 행정해석 (2024-02-29) · https://example.org/q',
    );

    expect(blockMarkdown({
      heading: '회시 요지',
      text: '  -5도 이하일 때만 적용합니다.  ',
      docNumber: '법제처12-0698',
      date: null,
      url: 'https://example.org/a',
    })).toBe(
      '### 회시 요지\n\n'
      + '-5도 이하일 때만 적용합니다.\n\n'
      + '> 출처: 법제처12-0698 · https://example.org/a',
    );

    expect(blockMarkdown({
      heading: '질의·회시 원문',
      text: ' \t\n ',
      docNumber: '',
      date: '',
      url: 'https://example.org/empty',
    })).toBe(
      '### 질의·회시 원문\n\n\n\n> 출처:  · https://example.org/empty',
    );

    const distinct = {
      ...f5,
      inquiry_summary: '첫 번째 질의에 대한 원문을 확인합니다.',
      answer_summary: '이 질의는 근로계약의 조건에 따라 판단합니다.',
      full_text: '원문에는 별도로 확보한 추가 문장이 존재합니다.',
    };

    const noAnswer = {
      ...f4,
      holding_points: '',
    };

    expectCopyButtons(await inspect(f1), 1, true);
    expectCopyButtons(await inspect(f4), 2, true);
    expectCopyButtons(await inspect(distinct), 3, true);
    expectCopyButtons(await inspect(noAnswer), 1, false);

    const duplicate = await inspect(f5);

    expectCopyButtons(duplicate, 1, false);

    expect(blockButtons(duplicate).map(button =>
      attr(button, 'aria-label'),
    )).toEqual(['질의·회시 원문 복사']);
  });

  it('B8 admin과 molab의 메타데이터 및 JSON-LD 객체 전체를 기준판과 동일하게 유지한다', async () => {
    const adminWithoutSummary = {
      ...f1,
      summary: '',
    };

    const molabWithoutSummary = {
      ...f5,
      inquiry_summary: '',
    };

    for (const row of [
      ...rows,
      adminWithoutSummary,
      molabWithoutSummary,
    ]) {
      active = row;

      const expected = expectedSearch(row);
      const metadata = await generateMetadata({
        params: Promise.resolve({ id: row.id }),
      });

      expect.soft(metadata, row.id).toStrictEqual(expected.metadata);

      const html = await render(row);

      const scripts = [...html.matchAll(
        /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
      )];

      expect(scripts, row.id).toHaveLength(1);

      const document: unknown = JSON.parse(scripts[0]![1]!);

      expect.soft(document, row.id).toStrictEqual(expected.ld);
    }
  });

  it('E1 molab의 동일 질의와 회시를 각각 본문에 한 번만 표시한다', async () => {
    const v = await inspect(f5);

    expectSections(v, [fullRole]);

    once(v.rest, f5.inquiry_summary);
    once(v.rest, f5.answer_summary);
    once(v.body, f5.inquiry_summary);
    once(v.body, f5.answer_summary);

    expect(v.body).toContain('[질의요지]');
    expect(v.body).toContain('[회답]');
    expect(v.text).toContain('질의·회시 원문');
  });
  it('E2 1500자에서 잘린 질의 요약을 숨기고 잘린 뒤 원문까지 보존한다', async () => {
    expect(space(f2.holding_points.split('【질 의】')[1]!).startsWith(space(f2.summary))).toBe(true);

    const v = await inspect(f2);

    expectSections(v, [answerRole]);

    once(v.rest, questionF2);

    expect(v.body).toContain('사례5');
    expect(v.body).toContain('사례6');
    expect(v.body).toContain('제14조의2(지참 및 무단조퇴의 영향)');
    expect(v.body).toContain('근로시간면제자로 지정되지 않은 비전임');
    expect(v.body).toContain('【회 시】');

    expectLead(v, firstF2);
  });


  it('E3 summary 안의 회답을 찾아 원래 한 칸을 그대로 유지한다', async () => {
    const v = await inspect(f3);

    expectLead(v, firstF3);
    expectSections(v, [questionRole]);

    expect(v.body).toContain(space(f3.summary));

    inOrder(
      v.body,
      '[질의]',
      '선로의 유지보수 업무를 행하는',
      '[회답]',
      firstF3,
      '따라서 귀사무소가 행하는',
    );

    expect(v.body).not.toContain('원문 링크');
  });

  it('E4 번호 붙은 질의와 회시의 원래 순서를 유지하고 첫 회시만 lead로 표시한다', async () => {
    const v = await inspect(numbered);

    expect(v.sections).toHaveLength(1);

    inOrder(
      v.body,
      '【질의1】',
      '【회시1】',
      '【질의2】',
      '【회시2】',
      '【질의3】',
      '【회시3】',
    );

    for (const marker of [
      '【질의1】',
      '【회시1】',
      '【질의2】',
      '【회시2】',
      '【질의3】',
      '【회시3】',
    ]) {
      once(v.body, marker);
    }

    const answer = '첫 번째 질의에 대해서는 지급할 의무가 있습니다.';

    const row = {
      ...f4,
      summary: '번호가 있는 질의 원문을 확인합니다.',
      holding_points: [
        '【질의1】',
        '첫 번째 질의에 해당하는 문장을 유지합니다.',
        '【회시1】',
        answer,
        '【질의2】',
        '두 번째 질의에 해당하는 문장을 유지합니다.',
        '【회시2】',
        '두 번째 질의에는 지급할 의무가 없습니다.',
      ].join('\n'),
    };

    const synthetic = await inspect(row);

    expectLead(synthetic, answer);

    const answerBlock = synthetic.sections.find(e =>
      content(e).includes('【회시1】'),
    );

    expect(answerBlock).toBeDefined();
    expect(content(answerBlock!)).toContain(space(row.holding_points));
  });

  it('E5 마침표 없는 문장과 다음 동그라미를 임의의 문장 끝으로 인정하지 않는다', async () => {
    const v = await inspect(bonus);

    expectNoLead(v);

    expect(v.body).toContain('임금성을 인정할 수 있을 것임○ 그러나');
    expect(v.body).toContain('임금으로 볼 수는 없는 것으로 봄이 타당하다고 사료됨');

    const row = {
      ...f5,
      answer_summary: '○ 해당 근로자에게 적용할 수 있을 것임○ 그러나 별도 검토 필요',
      full_text: '',
    };

    expectNoLead(await inspect(row));

    const noSpace = {
      ...f5,
      answer_summary: '○ 해당 근로자에게 이 규정을 적용할 수 있음.○ 다음 설명',
      full_text: '',
    };

    expectNoLead(await inspect(noSpace));
    expectNoLead(await inspect(f5));
  });

  it('E6 첫 번호는 lead에서만 제거하고 회시 본문 내용은 유지한다', async () => {
    const sentence = '근로자의 근무 조건에 따라 지급 여부를 판단합니다.';

    const row = {
      ...f4,
      holding_points: `1. ${sentence}\n2. 추가 판단 기준은 별도로 확인합니다.`,
    };

    const v = await inspect(row);

    expectLead(v, sentence);

    expect(content(v.quotes[0]!)).not.toMatch(/^1\./u);
    expect(v.body).toContain(sentence);
    expect(v.body).toContain('추가 판단 기준은 별도로 확인합니다.');
    expect(v.body).not.toContain('1\\.');
  });

  it('E7 회시가 비면 오류 없이 질의만 표시하고 lead를 만들지 않는다', async () => {
    const cases = [
      {
        ...f4,
        holding_points: '',
      },
      {
        ...f5,
        answer_summary: '',
        full_text: '',
      },
    ];

    for (const row of cases) {
      const v = await inspect(row);

      expectNoLead(v);
      expectSections(v, [questionRole]);

      const inquiry = 'summary' in row ? row.summary : row.inquiry_summary;

      expect(v.body).toContain(space(inquiry));
      expect(v.text).toContain(row.title);
      expect(v.text).toContain(shortNotice);
    }
  });

  it('E8 갑설 을설 별표와 괄호가 포함된 본문을 나누거나 삭제하지 않는다', async () => {
    const inquiry = [
      '갑설에 따르면 지급 의무가 발생한다는 의견입니다.',
      '을설에 따르면 별도로 합의하여야 한다는 의견입니다.',
      '[별표1]에서 정한 조건과 (적용 제외 기준)을 확인합니다.',
    ].join('\n');

    const answer = [
      '당사자 간에 합의한 근로조건을 먼저 검토해야 합니다.',
      '본문에는 갑설·을설 및 [별표1]을 함께 기록합니다.',
    ].join('\n');

    const row = {
      ...f4,
      summary: inquiry,
      holding_points: answer,
    };

    const v = await inspect(row);

    expectSections(v, [questionRole, answerRole]);

    expect(content(v.sections[0]!)).toContain(space(inquiry));
    expect(content(v.sections[1]!)).toContain(space(answer));

    expectLead(v, first(answer));
  });

  it('E9 160자를 넘고 300자 이하인 첫 문장을 말줄임 없이 전부 보여 준다', async () => {
    const sentence = '가'.repeat(198) + '다.';

    expect(sentence).toHaveLength(200);

    const row = {
      ...f4,
      holding_points: `${sentence} 다음 문장은 별도로 남겨 둡니다.`,
    };

    const v = await inspect(row);

    expectLead(v, sentence);
    expect(content(v.quotes[0]!)).not.toContain('…');
    expect(v.body).toContain('다음 문장은 별도로 남겨 둡니다.');

    expect(firstF4.length).toBeGreaterThan(160);
    expect(firstF4.length).toBeLessThanOrEqual(300);

    expectLead(await inspect(f4), firstF4);
  });

  it('E10 맨 끝의 원문 링크 전용 줄과 구분선을 본문에서 제거한다', async () => {
    for (const row of [f1, f3, numbered]) {
      const v = await inspect(row);

      expect(v.body, row.id).not.toContain('원문 링크');
      expect(v.body, row.id).not.toContain('https://ilabor.co.kr/');
      expect(v.body, row.id).not.toContain('---');

      for (const section of v.sections) {
        const html = v.html.slice(start(section), end(section));

        expect(html, row.id).not.toMatch(/<hr\b/i);
        expect(html, row.id).not.toContain('https://ilabor.co.kr/');
      }
    }

    const row = {
      ...f4,
      holding_points: [
        '회시 원문의 마지막 문장은 반드시 보존합니다.',
        '---',
        '> [원문 링크](https://example.org/original)',
      ].join('\n'),
    };

    const v = await inspect(row);

    expect(v.body).toContain('회시 원문의 마지막 문장은 반드시 보존합니다.');
    expect(v.body).not.toContain('원문 링크');
    expect(v.body).not.toContain('---');
  });

  it('E11 질의 문장 중간의 [회답]을 머리표로 오인하지 않는다', async () => {
    const inquiry = '신청서의 [회답] 지급 가능합니다. 문구가 맞나요?';

    const row = {
      ...f4,
      summary: inquiry,
      holding_points: '',
    };

    const v = await inspect(row);

    expectNoLead(v);
    expectSections(v, [questionRole]);
    expect(content(v.sections[0]!)).toBe(inquiry);
    once(v.body, '[회답]');
  });

  it('E12 회시 문장 중간의 [질의]를 원래 회시 칸에 보존한다', async () => {
    const answer = '서식의 [질의] 항목은 비워 둡니다.';

    const row = {
      ...f4,
      summary: '제출 서식의 작성 방법을 문의합니다.',
      holding_points: `${answer} 나머지 사항은 별도 양식에 작성합니다.`,
    };

    const v = await inspect(row);

    expectLead(v, answer);
    expectSections(v, [questionRole, answerRole]);

    expect(content(v.sections[0]!)).toBe(row.summary);
    expect(content(v.sections[1]!)).toContain(row.holding_points);
    expect(content(v.sections[0]!)).not.toContain('[질의]');
    once(v.body, '[질의]');
  });

  it('E13 일자 뒤 문장 중간 머리표와 줄 맨 앞 회시 머리표를 구분한다', async () => {
    const prefix = '일자 2010-08-17 보험적용부-1820';
    const inquiry = '산재보험요율표의 업종 분류 적용 여부를 문의합니다.';
    const answer = '산재보험요율표에 따른 사업의 종류를 확인해야 합니다.';

    const inline = {
      ...f4,
      id: '보험적용부-1820',
      doc_number: '보험적용부-1820',
      summary: `${prefix} [질의] ${inquiry} [회시] ${answer}`,
      holding_points: '',
    };

    const v = await inspect(inline);

    expectNoLead(v);
    expect(v.body).toContain(inline.summary);

    const multiline = {
      ...inline,
      summary: `${prefix}\n[질의] ${inquiry}\n   [회시]\n${answer}`,
    };

    const w = await inspect(multiline);

    expectLead(w, answer);
    expect(content(w.quotes[0]!)).not.toContain('일자');
    expect(w.body).toContain(space(multiline.summary));
  });

  it('E14 인용부호와 괄호 속 마침표에서 결론을 잘못 끊지 않는다', async () => {
    const examples = [
      '기존 “가능할 것임.”이라는 해석은 폐기됨.',
      '기존 "가능할 것임."이라는 해석은 폐기됨.',
      '기존 ‘가능할 것임.’이라는 해석은 폐기됨.',
      '기존 「가능할 것임.」이라는 해석은 폐기됨.',
      '기존 설명(지급이 가능함. 다만 조건이 있음.)은 폐기됨.',
      '기존 “해당 조건을 충족함. 지급할 수 있음.”이라는 해석은 폐기됨.',
      '기존 「적용할 수 있음.」이라는 설명을 변경합니다.',
    ];

    for (const sentence of examples) {
      const row = {
        ...f4,
        holding_points: `${sentence} 다음 설명은 포함하지 않습니다.`,
      };

      const v = await inspect(row);

      expectLead(v, sentence);
      expect(v.body).toContain(sentence);
    }
  });

  it('E15 띄어 쓴 날짜와 음수 기호를 목록 표지로 제거하지 않는다', async () => {
    const date = '2006. 10. 12.부터 인정함.';
    const negative = '-5도 이하일 때만 적용합니다.';
    const extended = '-5도 이하일 때만 이 근무 기준을 적용합니다.';

    expect(date).toHaveLength(20);
    expect(negative.length).toBeLessThan(20);

    expectLead(await inspect({
      ...f4,
      holding_points: `${date} 추가 설명입니다.`,
    }), date);

    const short = await inspect({
      ...f4,
      holding_points: negative,
    });

    expectNoLead(short);
    expect(short.body).toContain(negative);

    const long = await inspect({
      ...f4,
      holding_points: `${extended} 추가 설명입니다.`,
    });

    expectLead(long, extended);
    expect(content(long.quotes[0]!)).toMatch(/^-5도/u);
    expect(long.body).toContain(extended);
  });

  it('E16 도입구만 있거나 끝을 찾지 못한 경우 lead를 생략한다', async () => {
    for (const answer of [
      '가. 귀 질의1)에 대하여○ 둘 이상의 근로계약을 체결한 경우',
      '가. 해당 사업장의 근로조건 변경에 대하여',
      '가. 해당 사업장의 근로조건 변경과 관련',
      '○ 근로계약의 효력에 대한 아래의 검토 내용',
    ]) {
      const row = {
        ...f4,
        holding_points: answer,
      };

      const v = await inspect(row);

      expectNoLead(v);
      expect(v.body).toContain(answer);
    }
  });

  it('E17 HTML 태그를 제거하고 이름 있는 엔터티를 실제 글자로 복원한다', async () => {
    const answer = '<div>기존 &quot;특별한 사정&quot;과 &hellip; 및 &acute; 기호를 확인합니다.</div>';
    const expected = '기존 "특별한 사정"과 … 및 ´ 기호를 확인합니다.';

    const row = {
      ...f5,
      answer_summary: answer,
      full_text: '',
    };

    const v = await inspect(row);

    expectLead(v, expected);

    const quote = content(v.quotes[0]!);

    expect(quote).not.toMatch(/&(?:quot|hellip|acute);/u);
    expect(quote).not.toContain('<div>');
    expect(quote).not.toContain('</div>');
    expect(quote).toContain('"특별한 사정"');
    expect(quote).toContain('…');
    expect(quote).toContain('´');
  });

  it('E18 공백 정규화 뒤에도 글자 사이 공백이 다르면 두 칸을 모두 남긴다', async () => {
    const row = {
      ...f4,
      summary: '근무한 시간에 해당하는 임금을 지급합니다.',
      holding_points: '근무한 시간에 해당하는 임금을 지급 합니다.',
    };

    const v = await inspect(row);

    expectSections(v, [questionRole, answerRole]);
    expect(content(v.sections[0]!)).toBe(row.summary);
    expect(content(v.sections[1]!)).toBe(row.holding_points);

    const onlyWhitespace = {
      ...f4,
      summary: '근무한 시간에 해당하는 임금을 지급합니다.',
      holding_points: '근무한   시간에\n해당하는 임금을 지급합니다.',
    };

    const normalized = await inspect(onlyWhitespace);

    expect(normalized.sections).toHaveLength(1);
    expect(normalized.body).toContain(onlyWhitespace.summary);
    once(normalized.rest, onlyWhitespace.summary);
  });

  it('E19 동일한 원문 링크까지 들어 있는 두 칸을 한 칸으로 표시한다', async () => {
    const original = '근로계약이 종료된 뒤의 신청 절차를 안내합니다.';
    const text = `${original}\n---\n> [원문 링크](https://example.org/same)`;

    const row = {
      ...f4,
      id: '고용지원실업급여과-607',
      doc_number: '고용지원실업급여과-607',
      summary: text,
      holding_points: text,
    };

    const v = await inspect(row);

    expectNoLead(v);
    expect(v.sections).toHaveLength(1);
    expect(v.closed(v.sections[0]!)).toBe(false);

    once(v.rest, original);
    once(v.body, original);

    expect(v.body).not.toContain('원문 링크');
    expect(v.body).not.toContain('https://example.org/same');
    expect(v.body).not.toContain('---');
  });

  it('E20 원문 링크 옆에 다른 글이 있는 줄은 삭제하지 않는다', async () => {
    const original = '폐지되기 전의 적용 기준을 별도로 확인해야 합니다.';
    const annotation = '(단, 2024년 이후 폐지)';

    const row = {
      ...f4,
      summary: original,
      holding_points: [
        original,
        '---',
        `> [원문 링크](https://example.org) ${annotation}`,
      ].join('\n'),
    };

    const v = await inspect(row);

    expect(v.body).toContain(original);
    expect(v.body).toContain(annotation);
    expect(v.body).toContain('원문 링크');

    const section = v.sections.find(e =>
      content(e).includes(annotation),
    );

    expect(section).toBeDefined();
    expect(v.closed(section!)).toBe(false);

    inOrder(content(section!), original, '원문 링크', annotation);
  });

  it('E21 HTML 안의 목록 표지에 보이는 역슬래시를 추가하지 않는다', async () => {
    const row = {
      ...f4,
      holding_points: [
        '<div>1. 첫째입니다.</div>',
        '<div>- 둘째 항목의 내용을 표시합니다.</div>',
        '<div>목록 뒤의 원래 문장을 보존합니다.</div>',
      ].join('\n'),
    };

    const v = await inspect(row);

    expect(v.body).toContain('첫째입니다.');
    expect(v.body).toContain('둘째 항목의 내용을 표시합니다.');
    expect(v.body).toContain('목록 뒤의 원래 문장을 보존합니다.');

    expect(v.text).not.toContain('1\\.');
    expect(v.text).not.toContain('\\-');
    expect(v.body).not.toMatch(/\d+\\\.|\\-/u);
  });

  it('E22 법제처 해석에도 기관명을 붙이지 않고 회시 첫 문장으로 표시한다', async () => {
    const answer = '이 경우에는 해당 법률에서 정한 적용 요건을 확인해야 합니다.';

    const row = {
      ...f4,
      id: '법제처12-0698',
      doc_number: '법제처12-0698',
      title: '관련 법령의 적용 범위에 관한 해석',
      summary: '[질의] 해당 법령에 따른 적용 대상인지 문의합니다.',
      holding_points: `【회 답】\n${answer}`,
    };

    const v = await inspect(row);

    expectLead(v, answer);

    const lead = v.leads[0]!;
    const title = v.tag('h1')[0]!;

    const area = v.range(end(title), end(lead));

    expect(area).toContain('회시 첫 문장');
    expect(area).not.toContain('노동부');
    expect(area).not.toContain('노동부 답변 요지');

    expect(blockButtons(v).filter(button =>
      attr(button, 'aria-label') === '회시 첫 문장 복사',
    )).toHaveLength(1);
  });

  it('E23 300자 첫 문장은 전부 표시하고 301자 첫 문장은 생략한다', async () => {
    const atLimit = '가'.repeat(298) + '다.';
    const overLimit = '나'.repeat(299) + '다.';
    const next = '다음 문장은 별도로 본문에 남아 있어야 합니다.';

    expect(atLimit).toHaveLength(300);
    expect(overLimit).toHaveLength(301);

    const included = await inspect({
      ...f4,
      holding_points: `1. ${atLimit} ${next}`,
    });

    expectLead(included, atLimit);

    const quote = content(included.quotes[0]!);

    expect(quote).toHaveLength(300);
    expect(quote).not.toContain('…');
    expect(quote).not.toContain(next);
    expect(included.body).toContain(atLimit);
    expect(included.body).toContain(next);

    const excluded = await inspect({
      ...f4,
      holding_points: `1. ${overLimit} ${next}`,
    });

    expectNoLead(excluded);
    expect(excluded.body).toContain(overLimit);
    expect(excluded.body).toContain(next);
    expect(excluded.body).not.toContain('…');
  });
});

describe('행정해석 상세 · v3 보정', () => {
  let master: typeof InterpretationDetailPage | undefined;

  async function loadMaster() {
    const dir = 'app/interpretations/[id]';
    const name = `${dir}/qa-master-${randomUUID()}.tsx`;
    const file = resolve('src', name);
    const source = execFileSync('git', [
      'show',
      `bdd38fdd:src/${dir}/page.tsx`,
    ]);

    writeFileSync(file, source, { flag: 'wx' });

    try {
      return (await vi.importActual<{
        default: typeof InterpretationDetailPage;
      }>(`@/${name}`)).default;
    } finally {
      unlinkSync(file);
    }
  }

  function node(n: Node): ExportNode {
    if ('value' in n) {
      return {
        nodeType: 3,
        nodeName: '#text',
        nodeValue: n.value,
        childNodes: [],
      };
    }

    if (!('tagName' in n)) {
      return {
        nodeType: 8,
        nodeName: '#comment',
        nodeValue: null,
        childNodes: [],
      };
    }

    return {
      nodeType: 1,
      nodeName: n.tagName.toUpperCase(),
      nodeValue: null,
      childNodes: n.childNodes.map(node),
      getAttribute: key => attr(n, key) ?? null,
    };
  }

  function blocks(v: View, omit?: Element) {
    return v.elements
      .filter(e => e !== omit && role(e) !== undefined && !v.closed(e))
      .map(e => ({
        title: heading(e) ?? '',
        roles: role(e)!.split(/\s+/u),
        isAi: attr(e, 'data-export-ai') === 'true',
        text: collectNodeText(node(e)),
      }));
  }

  function output(row: Row, parts: ReturnType<typeof blocks>) {
    const meta: ExportMeta = {
      id: row.id,
      kind: 'interpretation',
      title: row.title,
      court: '고용노동부',
      date: row.decision_date,
      sourceUrl: row.url,
      caseNumber: 'case_number' in row
        ? row.case_number
        : row.doc_number,
      pageUrl: expectedSearch(row).metadata.alternates.canonical,
      textKind: '원문',
    };

    const split = splitExportBlocks(parts);
    const { sections, summary, summaryOnly } = split;

    const md = toMarkdown(
      meta,
      sections,
      summaryOnly,
      new Date('2026-12-14T00:00:00Z'),
    );

    const jsonl = toJsonl(meta, sections, summary);
    const copy = summary ? buildSummaryText(meta, summary) : null;

    return { parts, split, md, jsonl, copy };
  }

  async function* pairs() {
    master ??= await loadMaster();

    for (const row of rows) {
      active = row;

      const base = view(renderToStaticMarkup(await master({
        params: Promise.resolve({ id: row.id }),
      })));

      const current = await inspect(row);

      const q = base.sections.find(e => heading(e) === questionRole[1]);
      const a = base.sections.find(e => heading(e) === answerRole[1]);
      const kept = current.sections.find(e => heading(e) === answerRole[1]);

      // B5'(a): omit only a genuinely redundant admin question.
      const omit =
        'summary' in row &&
        q && a && kept &&
        content(q) &&
        content(a).includes(content(q)) &&
        content(kept).includes(content(q)) &&
        !current.sections.some(e => heading(e) === questionRole[1]) &&
        !current.range(0, start(kept)).includes(content(q)) &&
        !current.range(end(kept), current.html.length).includes(content(q))
          ? q
          : undefined;

      yield {
        row,
        current,
        expected: output(row, blocks(base, omit)),
        actual: output(row, blocks(current)),
      };
    }
  }

  it('V1 일곱 행의 내보내기 칸과 요지 구성이 기준판과 같다', async () => {
    for await (const { row, current, expected, actual } of pairs()) {
      for (const q of current.quotes) {
        expect.soft(
          current.leads.some(l => contains(l, q) || contains(q, l)),
          row.id,
        ).toBe(true);
      }

      // B5'(b): only the lead quote may be an additional block.
      const parts = actual.parts.filter(
        p => p.roles.join(' ') !== 'quote',
      );

      expect.soft(parts, row.id).toStrictEqual(expected.parts);

      // Pass quotes through the real splitter to detect export leakage.
      expect.soft(actual.split, row.id).toStrictEqual(expected.split);
    }
  });

  it('V2 일곱 행의 Markdown과 JSONL 전체가 기준판과 같다', async () => {
    for await (const { row, expected, actual } of pairs()) {
      expect.soft(actual.md, row.id).toBe(expected.md);
      expect.soft(actual.jsonl, row.id).toBe(expected.jsonl);
    }
  });

  it('V3 요지 복사 글을 유지하고 두 molab 행의 JSONL 요지도 보존한다', async () => {
    for await (const { row, current, expected, actual } of pairs()) {
      expect.soft(actual.copy, row.id).toBe(expected.copy);

      if (row !== f5 && row !== bonus) continue;

      const a: { summary: unknown } = JSON.parse(actual.jsonl);
      const b: { summary: unknown } = JSON.parse(expected.jsonl);

      expect.soft(
        current.tag('button').some(e => content(e).includes('요지 복사')),
        row.id,
      ).toBe(true);

      expect.soft(actual.copy?.trim(), row.id).toBeTruthy();
      expect.soft(a.summary, row.id).toBeTruthy();
      expect.soft(a.summary, row.id).toStrictEqual(b.summary);
    }
  });

  it('V4 블록 복사는 목록 번호를 살리고 복사 제외 글과 화면낭독기용 글을 뺀다', () => {
    const v = view(
      '<div data-export="section summary"><ol start="3">'
      + '<li>첫째<span data-export-skip>복사</span></li>'
      + '<li><span class="sr-only">설명</span>둘째</li></ol></div>',
    );

    const el = node(v.sections[0]!);
    const expected = collectNodeText(el);

    expect(expected).toBe('3. 첫째\n4. 둘째');
    expect(blockCopyText(el)).toBe(expected);
  });

  it('V5 질의나 본문이 회시를 통째로 포함해도 회시 칸과 내보내기를 유지한다', async () => {
    const answer =
      '해당 기간의 실제 근무 기록을 확인하여 지급 여부를 판단합니다.';

    const longer =
      `먼저 아래 문장을 확인합니다.\n${answer}\n추가 자료도 확인합니다.`;

    for (const row of [
      {
        ...f4,
        summary: longer,
        holding_points: answer,
      },
      {
        ...f5,
        inquiry_summary: '적용 기준을 알려 주세요.',
        answer_summary: answer,
        full_text: longer,
      },
    ]) {
      const v = await inspect(row);

      const cells = v.sections.filter(e =>
        heading(e) === answerRole[1] && !v.closed(e),
      );

      expect.soft(cells.map(content), row.id).toEqual([answer]);
      expect.soft(cells.map(role), row.id).toEqual([answerRole[0]]);

      const { sections, summary } = splitExportBlocks(blocks(v));

      expect.soft(
        sections.filter(s => s.title === answerRole[1]).map(s => s.text),
        row.id,
      ).toEqual([answer]);

      expect.soft(summary?.text, row.id).toContain(answer);
    }
  });

  it('V6 위험한 후보 여섯 개는 억제하고 F1·F5의 lead는 보이는 회시 안에 있다', async () => {
    const phrase =
      '해당 사업장의 근로자에게는 정해진 수당을 지급합니다.';

    const other =
      '구체적인 근무 기록을 별도로 확인한 뒤 개별적으로 판단할 사항임';

    const molab = (answer_summary: string): Row => ({
      ...f5,
      answer_summary,
      full_text: '',
    });

    const cases: [string, Row][] = [
      [
        '주석',
        {
          ...f4,
          summary: '수당 지급 기준은 무엇인가요?',
          holding_points: `<!--\n[회시]\n${phrase}\n-->\n${other}`,
        },
      ],
      [
        '질의 속 인용',
        {
          ...f4,
          summary: `[질의]\n종전 답변을 인용합니다. “\n[회답] ${phrase}\n”`,
          holding_points: other,
        },
      ],
      [
        '작은따옴표',
        molab("이 경우 '통상 지급하는 수당'의 범위를 다시 확인합니다."),
      ],
      [
        '꺾쇠',
        molab('근로계약에 따라 <A사> 소속 근로자에게 수당을 지급합니다.'),
      ],
      [
        '항목',
        molab('지급 여부는 해당 규정에 첨부된 별표 다. 항의 기준으로 판단합니다.'),
      ],
      [
        '질의 반복',
        {
          ...f5,
          inquiry_summary: `종전 안내입니다. ${phrase} 맞나요?`,
          answer_summary: `${phrase} 둘째 문장입니다.`,
          full_text: '',
        },
      ],
    ];

    for (const [label, row] of cases) {
      const v = await inspect(row);

      expect.soft(v.leads.length, label).toBe(0);
      expect.soft(v.quotes.length, label).toBe(0);
      expect.soft(v.text, label).not.toContain('회시 첫 문장');
    }

    for (const row of [f1, f5]) {
      const v = await inspect(row);

      const answers = v.sections.filter(e =>
        heading(e) === answerRole[1] && !v.closed(e),
      );

      expect.soft(answers.length, row.id).toBe(1);
      expect.soft(v.leads.length, row.id).toBe(1);
      expect.soft(v.quotes.length, row.id).toBe(1);

      for (const q of v.quotes) {
        const text = content(q);

        expect.soft(text, row.id).toBeTruthy();
        expect.soft(v.closed(q), row.id).toBe(false);

        expect.soft(
          v.leads.some(l => contains(l, q) || contains(q, l)),
          row.id,
        ).toBe(true);

        expect.soft(
          answers.some(a => content(a).includes(text)),
          row.id,
        ).toBe(true);
      }
    }
  });
});
