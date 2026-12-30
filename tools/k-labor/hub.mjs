// 원격(HTTP)판 「상위 진입점」 보기 — 공개 도구 37개를 진입점 3개 뒤로 묶는다(설계: 2026-12-14 AutoRAG 컨퍼런스 류승인 발표, 86개 도구가 Claude Pro 주간 한도를 질문 3번에 다 쓴 사례).
//
//   labor_calc    급여·퇴직·연차·세금 계산
//   labor_check   근로계약·근로자성·사업장 규모·노사협의회 점검
//   labor_office  서식 목록 · 엑셀·워드·파워포인트(base64)
//
// 부르는 법: { tool: '<원래 도구 이름>', args: { …원래 입력… } }. args 를 빼면 그 도구의 설명과 입력 칸(JSON Schema)만 돌려준다.
// 실제 실행은 요청마다 메모리 안에 만든 「원래 도구 서버」에 그대로 넘긴다 — 입력 검사·결과 모양·실패 분류가 낱개 도구와 같다.
// ★ 낱개 도구 목록(/api/mcp/mcp 기본 보기)은 그대로 둔다. 이 보기는 ?view=hub 나 /api/mcp/hub 로만 켠다.
// ★ 문서 작업대(doc_*)와 양정 사례는 묶지 않는다 — doc_preview 의 대화 안 뷰어가 도구 자체의 _meta 에 매달려 있어 진입점 뒤로 숨기면 뷰어가 안 뜬다.
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { REMOTE_TOOLS, observeRemoteResults, registerRemote } from './remote.mjs';
import { toolFailure } from './lib/common.mjs';
import { calcRemoteSafe } from './groups/calc.mjs';
import { leaveRemoteSafe } from './groups/leave.mjs';
import { taxRemoteSafe } from './groups/tax.mjs';
import { contractRemoteSafe } from './groups/contract.mjs';
import { dutiesRemoteSafe } from './groups/duties.mjs';
import { nosaRemoteSafe } from './groups/nosa.mjs';
import { formsRemoteSafe } from './groups/forms.mjs';
import { officeRemoteSafe } from './groups/office.mjs';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** 진입점마다 한 줄 안내 — 「언제 쓰나 / 쓰지 않을 때」. 여기 없는 새 도구는 원래 title 로 들어간다(시험이 빠진 줄을 알린다) */
export const HUB_LINES = {
  // ── labor_calc ──
  calc_take_home_pay: '월급에서 4대보험·소득세를 뺀 실수령액. 연봉 협상·월급 비교용, 연말정산은 아님',
  calc_severance: '퇴직금(평균임금×30×재직일수/365). 1년 미만 재직·퇴직연금(DC) 적립분은 다루지 않음',
  calc_retirement_tax: '퇴직금에 붙는 퇴직소득세·지방소득세. 퇴직금 자체는 calc_severance',
  calc_notice_pay: '30일 전에 해고 예고를 안 했을 때의 해고예고수당',
  calc_weekly_holiday_pay: '시급제의 주휴수당(1주·월 평균). 주 15시간 미만이면 없음',
  check_min_wage: '받는 임금이 그해 최저임금 이상인지(시급 환산)',
  check_ordinary_wage: '임금 항목이 통상임금에 들어가는지 판례 기준으로 가리기. 금액 계산은 아님',
  check_monthly_pay: '한 달 명세서의 중도입사·퇴사·결근 공제·주휴 금액이 맞는지 대조',
  calc_pay_proration: '월 중간 입사·퇴사 일할 급여(prorate) 또는 결근·지각 공제(absence)',
  calc_holiday_pay: '노동절·관공서 공휴일에 일한 날의 가산 임금',
  calc_shutdown_allowance: '회사 사정으로 쉰 기간의 휴업수당(평균임금 70%)',
  calc_wage_delay_interest: '늦게 준 임금·퇴직금의 연 20% 지연이자',
  calc_annual_leave: '입사일 기준으로 생긴 연차 일수. 남은 일수·회계연도 기준 정산은 아님',
  calc_attendance_rate: '연차가 생기는 출근율 80%를 채웠는지(결근·특수 출결 반영)',
  settle_leave_on_exit: '회계연도 기준 회사의 퇴직자 연차 재정산(입사일 기준과 비교)',
  calc_leave_pay: '쓰지 않은 연차의 수당. 남은 일수를 알 때',
  calc_midyear_settlement: '중도 퇴사자의 퇴직 달 연말정산 예상 환급·추가 납부',
  calc_daily_worker_tax: '일용근로자 일급의 원천징수 소득세·지방소득세',
  // ── labor_check ──
  check_contract: '근로계약서 내용 점검(빠진 항목·법 위반 소지). HWP 원문은 먼저 글자로 바꿔서 넣기',
  design_contract_wage: '계약서에 적을 임금 구성(기본급·주휴·연장·야간) 설계. 점검은 check_contract',
  check_contractor: '3.3% 프리랜서 계약이 실제로는 근로자인지 판례 요소로 대조',
  count_regular_workers: '사업장 상시 근로자 수(5명 이상 기간) 계산. 의무 목록은 list_employer_duties',
  list_employer_duties: '상시 근로자 수 규모별 사업주 의무·법정교육·제재 목록',
  assess_labor_council: '노사협의회 설치의무·근로자위원 선출방식·위원 수 확인',
  check_council_meeting: '노사협의회 회의 하나의 통보 기한·정기회의 간격·의결 확인',
  // ── labor_office ──
  list_hr_forms: '모성보호·일가정 양립 서식 13종 목록(만들기는 PC 설치판)',
  make_docx_from_markdown_bytes: '마크다운 원고 → 워드(docx). 결과는 base64',
  extract_docx_bytes: '워드(docx) 문단·표 글자 읽기(base64 입력)',
  inspect_xlsx_bytes: '엑셀(xlsx) 서식 구조(병합·수식·인쇄) 보기',
  extract_xlsx_rows_bytes: '엑셀 표 행을 칸 주소와 함께 읽기',
  fill_xlsx_template_bytes: '엑셀 원본 서식은 그대로 두고 칸만 채우기',
  make_xlsx_from_spec_bytes: '사양(JSON)으로 새 엑셀 서식 만들기',
  extract_pptx_bytes: '파워포인트(pptx) 장별 글자·표·메모 읽기',
  make_meeting_pptx_bytes: '위험성평가 회의 덱(pptx) 만들기',
  make_tbm_pptx_bytes: '작업 전 안전점검(TBM) 카드 덱 만들기',
  make_broadcast_pptx_bytes: '확정된 회의 결과를 근로자에게 알리는 전파본 만들기',
  make_education_pptx_bytes: '위험성평가 결과로 안전보건교육 교안 만들기',
};

/** 묶음(원래 group 파일) → 진입점. 새 도구는 자기 group 의 진입점으로 자동으로 들어간다 */
const BY_SOURCE = [
  [calcRemoteSafe, 'labor_calc'],
  [leaveRemoteSafe, 'labor_calc'],
  [taxRemoteSafe, 'labor_calc'],
  [contractRemoteSafe, 'labor_check'],
  [dutiesRemoteSafe, 'labor_check'],
  [nosaRemoteSafe, 'labor_check'],
  [formsRemoteSafe, 'labor_office'],
  [officeRemoteSafe, 'labor_office'],
];
/** 묶음과 다른 진입점에 두는 도구 — 질문 흐름(「상시 몇 명 → 지킬 의무」, 「프리랜서 계약 → 근로자성」)을 따른다 */
const OVERRIDE = { count_regular_workers: 'labor_check', check_contractor: 'labor_check' };

export const HUB_ENTRIES = {
  labor_calc: {
    title: '노동 계산(급여·퇴직·연차·세금)',
    lead: '돈·일수를 계산할 때 쓴다: 실수령액, 퇴직금·퇴직소득세, 주휴·연차·휴일·휴업수당, 최저임금·통상임금, 일할 계산, 지연이자, 연말정산·일용직 세금. 계약서·사업장 점검은 labor_check, 파일 만들기는 labor_office.',
  },
  labor_check: {
    title: '노동 점검(계약·근로자성·사업장·노사협의회)',
    lead: '문서나 사업장이 법 기준에 맞는지 볼 때 쓴다: 근로계약서 점검·임금 설계, 3.3% 근로자성, 상시 근로자 수와 규모별 의무, 노사협의회 설치·회의. 금액 계산은 labor_calc.',
  },
  labor_office: {
    title: '서식·오피스 문서(엑셀·워드·파워포인트)',
    lead: '공개 원격판은 합성 표본·작은 서식 시험용이다. 파일은 base64 로 서버에 전송되며 고객 문서·개인정보는 보내지 않는다. 실제 업무 파일은 PC 설치판을 쓴다: 모성보호 서식 목록, 워드·엑셀·파워포인트 읽기와 만들기, 위험성평가 회의·TBM·교육 덱. 판단·계산은 labor_check·labor_calc.',
  },
};
export const HUB_TOOLS = Object.keys(HUB_ENTRIES);

/** 원래 도구 이름 → 진입점 이름(원격 공개 도구가 아니면 undefined) */
export function hubEntryOf(name) {
  if (!REMOTE_TOOLS.includes(name)) return undefined;
  if (OVERRIDE[name]) return OVERRIDE[name];
  for (const [names, entry] of BY_SOURCE) if (names.includes(name)) return entry;
  return undefined;
}

/** 진입점마다 묶인 원래 도구 이름(REMOTE_TOOLS 순서) */
export function hubMembers() {
  const out = Object.fromEntries(HUB_TOOLS.map((k) => [k, []]));
  for (const n of REMOTE_TOOLS) {
    const e = hubEntryOf(n);
    if (e) out[e].push(n);
  }
  return out;
}

function describeEntry(entry, members, titles) {
  return [
    HUB_ENTRIES[entry].lead,
    '부르는 법: tool 에 아래 도구 이름, args 에 그 도구의 입력. args 를 빼고 부르면 그 도구의 설명과 입력 칸을 돌려주니, 입력 모양을 모르면 먼저 그렇게 부른다. 입력이 틀리면 오류와 함께 입력 칸을 돌려준다.',
    ...members.map((n) => `- ${n}: ${HUB_LINES[n] ?? titles[n] ?? n}`),
  ].join('\n');
}

const json = (obj, failure) => ({
  ...(failure ? { [toolFailure]: failure } : {}),
  content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }],
});

/** 요청마다 원래 도구 서버를 메모리 안에 띄워 한 번 부르고 닫는다(라우트가 요청마다 서버를 새로 만드는 것과 같은 수명) */
async function withInner(run) {
  let failure = null;
  let handled = false;
  const inner = new McpServer({ name: 'k-labor-inner', version: '0' });
  registerRemote(observeRemoteResults(inner, (code) => { handled = true; failure = code; }));
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await inner.connect(st);
  const client = new Client({ name: 'k-labor-hub', version: '0' });
  await client.connect(ct);
  try {
    return await run(client, () => ({ handled, failure }));
  } finally {
    await client.close();
    await inner.close();
  }
}

/** 원래 도구의 title·description·inputSchema(JSON Schema). 목록 그리기는 SDK 에 맡긴다 */
async function toolInfo(client, name) {
  const { tools } = await client.listTools();
  const t = tools.find((x) => x.name === name);
  return t ? { tool: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema } : null;
}

/**
 * 진입점 3개를 등록한다. 등록 함수에는 I/O 가 없다(원래 도구 서버는 부를 때 만든다).
 * @param {{ registerTool: Function }} server McpServer 또는 observeRemoteResults 중계
 */
export function registerRemoteHub(server) {
  const titles = {};
  registerRemote({ registerTool(name, cfg) { titles[name] = cfg?.title; } });
  const members = hubMembers();
  for (const entry of HUB_TOOLS) {
    const names = members[entry];
    server.registerTool(
      entry,
      {
        title: HUB_ENTRIES[entry].title,
        description: describeEntry(entry, names, titles),
        inputSchema: {
          tool: z.enum(names).describe('부를 도구 이름'),
          args: z.record(z.string(), z.unknown()).optional().describe('그 도구의 입력. 빼면 입력 칸 설명만 돌려준다'),
        },
        annotations: READ_ONLY,
      },
      async ({ tool, args }) =>
        withInner(async (client, seen) => {
          if (args === undefined) {
            const info = await toolInfo(client, tool);
            return json({ ok: true, ...info, next: `${entry} 를 tool: "${tool}", args: {…} 로 다시 부르세요.` });
          }
          const r = await client.callTool({ name: tool, arguments: args });
          const { handled, failure } = seen();
          if (!handled) {
            // SDK 가 처리기 앞에서 입력을 거절했다(입력 칸 불일치) — 고칠 수 있게 입력 칸을 같이 준다
            const error = (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n') || '입력이 도구의 입력 칸과 맞지 않습니다.';
            return json({ ok: false, error, ...(await toolInfo(client, tool)) }, 'invalid_request');
          }
          return { ...r, ...(failure ? { [toolFailure]: failure } : {}) };
        }),
    );
  }
}

/**
 * 낱개 이름으로 온 tools/call 을 진입점 호출로 바꾼다 — 상위 진입점 보기에서도 예전 이름을 기억하는 클라이언트가 그대로 돈다.
 * 바꿀 게 없으면 null.
 */
export function rewriteLegacyCall(params) {
  const name = params?.name;
  const entry = typeof name === 'string' ? hubEntryOf(name) : undefined;
  if (!entry) return null;
  const args = params.arguments;
  return { ...params, name: entry, arguments: { tool: name, args: args && typeof args === 'object' ? args : {} } };
}
