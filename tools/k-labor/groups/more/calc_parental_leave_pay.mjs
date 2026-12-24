// 출산전후휴가·유산·사산휴가·배우자 출산휴가·육아휴직 급여 — 정본 엔진(src/lib/calc/parental-leave-pay)을 그대로 불러 쓴다.
// 금액·날짜와 예/아니오 사실만 받는다. 파일·네트워크를 건드리지 않는다. 원격판에는 npm 게시 전까지 싣지 않는다(calc.mjs calcRemoteHeld).
// 사이트 화면은 아직 없다(261214 — 엔진·도구만 먼저).
import { z } from 'zod';
import { calcParentalLeavePay } from '@/lib/calc/parental-leave-pay';
import { text } from '../../lib/common.mjs';

export const name = 'calc_parental_leave_pay';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const DATE = 'YYYY-MM-DD';
const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const dot = (s) => s.replace(/^(\d{4})-0?(\d{1,2})-0?(\d{1,2})$/, '$1. $2. $3.');

function headline(r) {
  if (r.status === 'needs-input') return [`계산하려면 ${r.needs.map((n) => n.key).join('·')} 값이 더 필요합니다(needs 참고).`];
  const lines = [];
  const t = r.totals;
  const p = r.period;
  const span = r.kind === 'spouse' ? `${p.days}일(${dot(p.from)} 시작)` : `${dot(p.from)}~${dot(p.to)}(${p.days}일)`;
  lines.push(`${r.kindLabel} — ${span}.`);
  if (t.insurance === null) {
    lines.push('고용보험 급여 합계는 미확정입니다 — 상한 고시를 확인하지 못한 기간이 있습니다(unconfirmed 참고). 확인한 상한을 capOverride 로 넣으면 셉니다.');
  } else {
    lines.push(`고용보험 급여 합계 ${won(t.insurance)}${r.kind === 'parental' ? '' : ` · 회사가 줄 돈 합계 ${won(t.employerPay)} · 근로자가 받는 합계 ${won(t.worker)}`}.`);
  }
  if (r.base?.floored) lines.push(`통상임금이 시작일 당시 최저임금 월 환산액보다 낮아 하한 ${won(r.base.floorMonthly)}으로 셌습니다(시행령 제101조제2호).`);
  for (const b of r.blocks) {
    const ins = b.insurance === null ? '고용보험 미확정' : `고용보험 ${won(b.insurance)}`;
    const emp = r.kind === 'parental' ? '' : b.employerPay === null ? ' · 회사 미확정' : b.employerPaidDays ? ` · 회사 ${won(b.employerPay)}` : '';
    const ded = b.deduction ? ` (감액 ${won(b.deduction)})` : '';
    lines.push(r.kind === 'spouse' ? `${b.days}일: ${ins}${emp}.` : `${r.kind === 'parental' ? `${b.index}개월째` : `${b.index}번째 30일`} ${dot(b.from)}~${dot(b.to)}: ${ins}${ded}${emp}.`);
  }
  if (r.scenario?.status === 'estimate') {
    const e = r.scenario.estimatedTotals;
    lines.push(`${r.scenario.warning} 참고 추정 합계: 고용보험 ${won(e.insurance)} · 회사 ${won(e.employerPay)} · 근로자 ${won(e.worker)}. 가정 상한 ${won(r.scenario.assumedCap.cap)}.`);
  } else if (r.scenario?.status === 'unavailable') {
    lines.push(`${r.scenario.warning} ${r.scenario.reason}`);
  }
  if (r.unconfirmed.length) lines.push(`미확정: ${r.unconfirmed.join(' · ')}.`);
  const unmet = r.eligibility.filter((c) => c.status === 'unmet').length;
  const check = r.eligibility.filter((c) => c.status === 'check').length;
  lines.push(`요건 — 미충족 ${unmet}건 · 확인 필요 ${check}건(eligibility 참고). 규정 대조일 ${dot(r.rulesCheckedOn)}`);
  return lines;
}

export function register(server) {
  server.registerTool(
    name,
    {
      title: '출산·육아 휴가·휴직 급여 계산',
      description:
        '출산전후휴가·유산·사산휴가·배우자 출산휴가 급여(고용보험법 제75조·제76조, 시행령 제101조·제104조)와 육아휴직 급여(시행령 제95조·제95조의3·제98조)를 계산한다. ' +
        '출산전후·유산·사산휴가는 30일 단위로 고용보험 급여와 회사가 줄 차액(우선지원대상기업이 아니면 첫 60일·다태아 75일은 회사가 통상임금 전액)을 나눠 내고, ' +
        '고용보험 급여는 시작일 기준 통상임금(하한 = 시작일 당시 시간급 최저임금)에 그날이 속한 해의 상한을 붙인다. 해를 넘기면 바뀌는 날 앞뒤로 일할하고, 회사 몫은 그날 통상임금(최저임금 인상 반영)을 달력 월 일수로 일할한다. ' +
        '2027년 상한은 고시 원문을 확인하지 못해 미확정(null)으로 두고, 확인한 값을 capOverride 로 넣으면 그 값으로 센다. estimate2027=true 를 명시한 적격 입력에 한해 2026년 상한 유지 가정의 참고 추정을 별도 scenario 로 내며, 확정 합계·기간 금액의 미확정(null)은 유지한다. ' +
        '육아휴직은 1개월 단위로 1~3개월 250만원·4~6개월 200만원·7개월부터 80% 160만원(하한 70만원), 부모 함께 육아휴직(250~450만원)·한부모(첫 3개월 300만원)를 고른다. ' +
        '빠진 사실은 금액 없이 needs 로 묻고, 기본값은 assumptions 에 적는다. 이름·주민등록번호를 받지 않는다.',
      inputSchema: {
        kind: z.enum(['maternity', 'miscarriage', 'spouse', 'parental']).optional().describe('maternity = 출산전후휴가 · miscarriage = 유산·사산휴가 · spouse = 배우자 출산휴가 · parental = 육아휴직'),
        monthlyOrdinaryWage: z.number().optional().describe('휴가·휴직 시작일 기준 월 통상임금(원)'),
        startDate: z.string().optional().describe(`휴가·휴직 시작일 ${DATE}`),
        priorityFirm: z.boolean().optional().describe('회사가 휴가 시작일 기준 우선지원대상기업이면 true(출산전후·유산·사산·배우자 출산휴가)'),
        birthType: z.enum(['single', 'premature', 'multiple']).optional().describe('출산전후휴가 — single = 단태아 90일 · premature = 미숙아 100일 · multiple = 다태아 120일'),
        pregnancyWeeks: z.number().int().optional().describe('유산·사산휴가 — 유산·사산 당시 임신 주수(진단서 기준)'),
        leaveDays: z.number().int().optional().describe('배우자 출산휴가 — 이번에 쓴 일수(1~20, 비우면 20)'),
        dailyHours: z.number().optional().describe('배우자 출산휴가 — 1일 소정근로시간(비우면 8)'),
        monthlyPaidHours: z.number().optional().describe('월 통상임금 산정 기준시간(비우면 209) — 하한·배우자 1일 통상임금에 쓴다'),
        endDate: z.string().optional().describe(`육아휴직 끝나는 날 ${DATE}(그날 포함)`),
        parentalMode: z.enum(['normal', 'both-parents', 'single-parent']).optional().describe('육아휴직 — normal = 일반 · both-parents = 자녀 생후 18개월 안에 부모가 모두 육아휴직 · single-parent = 한부모'),
        otherParentMonths: z.number().int().optional().describe('부모 함께 육아휴직 — 다른 부모가 같은 자녀로 쓰는(쓴) 개월 수'),
        priorUsedMonths: z.number().int().optional().describe('같은 자녀로 앞서 급여를 받은 육아휴직 개월 수(처음이면 0)'),
        employerPaidMonthly: z.number().optional().describe('육아휴직 중 회사가 육아휴직을 이유로 매월 주는 금품(원) — 넣으면 감액(시행령 제98조)을 반영한다'),
        wageChanges: z.array(z.object({ from: z.string().describe(`바뀐 날 ${DATE}`), monthly: z.number().describe('바뀐 월 통상임금(원)') })).optional().describe('휴가 중 통상임금이 바뀐 날과 금액 — 회사 몫에만 반영한다'),
        capOverride: z.object({ from: z.string().describe(`시행일 ${DATE}`), cap: z.number().describe('상한(출산전후·유산·사산은 30일분, 배우자는 20일분, 원)') }).optional().describe('아직 표에 없는 해의 상한을 고시로 확인했을 때만'),
        estimate2027: z.boolean().optional().describe('2027년 고시 미확정 시 마지막 확인 상한 유지 가정의 참고 추정을 별도 요청한다. 실제 지급액이 아니며 확정 금액에는 반영하지 않는다.'),
        insuredDays180: z.boolean().optional().describe('고용보험 피보험 단위기간 180일 이상이면 true'),
      },
      annotations: READ_ONLY,
    },
    async (a) => {
      try {
        const r = calcParentalLeavePay(a);
        return text({
          ok: true,
          headline: headline(r),
          needs: r.needs,
          assumptions: r.assumptions,
          result: { status: r.status, kind: r.kind, base: r.base, period: r.period, blocks: r.blocks, totals: r.totals, scenario: r.scenario, unconfirmed: r.unconfirmed, eligibility: r.eligibility },
          basis: r.sources,
          rulesCheckedOn: r.rulesCheckedOn,
        });
      } catch (e) {
        return text({ ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    },
  );
}
