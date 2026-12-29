// calc 묶음 — 사이트 계산기 엔진(src/lib/calc·src/lib/headcount-plan)을 그대로 불러 쓰는 순수 계산 도구.
// 결과 문장은 사이트가 쓰는 문구 모듈(src/app/tools/*/copy.ts)이 있으면 그것을, 없으면 사이트 화면 문장을 옮겨 쓴다.
// ★ 전부 읽기 전용이다. 파일·네트워크를 건드리지 않고 주민등록번호를 받지 않는다 — 원격판에 그대로 실을 수 있다(calcRemoteSafe).
import { z } from 'zod';
import { rateOn, staleRateNotice } from '@/content/rates';
import { checkMinWage } from '@/lib/calc/min-wage';
import { calcWeeklyHoliday } from '@/lib/calc/weekly-holiday';
import {
  ENDED_BASIS as WHP_ENDED_BASIS, ENDED_VERDICT as WHP_ENDED, JOINED_BASIS as WHP_JOINED_BASIS, JOINED_NEXT as WHP_JOINED_NEXT,
  JOINED_VERDICT as WHP_JOINED,
} from '@/app/tools/weekly-holiday-pay/result';
import { calcTakeHomePay, grossForTakeHome, takeHomeRatesOn } from '@/lib/calc/take-home-pay';
import { WITHHOLDING_REVISION } from '@/lib/calc/wage-withholding-2026-02-27';
import { calcNoticePay } from '@/lib/calc/notice-pay';
import { calcLeavePay } from '@/lib/calc/leave-pay';
import { answerPlan, explainDate, explainLeave, parseIsoDate } from '@/lib/headcount-plan';
import { todayKst } from '@/lib/tool-kit';
import { headline as hcHeadline, whyLines as hcWhy, leaveLines as hcLeave, tenLine as hcTen, basisLine as hcBasis,
  leaveMonthsHead as hcLeaveHead, leaveMonthLine as hcLeaveMonth } from '@/app/tools/headcount/copy';
import { headline as thHeadline, reverseHeadline as thReverseHeadline, items as thItems, formulaLines as thFormula, NOTICE as TH_NOTICE } from '@/app/tools/take-home-pay/copy';
import { headline as lpHeadline, formulaLines as lpFormula, effectLines as lpEffect } from '@/app/tools/leave-pay/copy';
import { calcSeverance, HOURS_CHANGED_MESSAGE, WEEKLY_HOURS_NEED } from '@/lib/calc/severance';
import { calcHolidayPayChecked } from '@/lib/holiday-pay';
import { calcProration, calcAbsence } from '@/lib/calc/pay-proration';
import {
  headline as ppHeadline, effectLines as ppEffect, methodLines as ppMethods, formulaLines as ppFormula, referenceLines as ppReference,
  absenceHeadline, absenceEffectLines, absenceRowLines, NOT_COVERED as PP_NOT_COVERED,
} from '@/app/tools/pay-proration/copy';
import { calcShutdownAllowance } from '@/lib/calc/shutdown-allowance';
import { headline as saHeadline, formulaLines as saFormula, effectLines as saEffect, SCOPE_ITEMS as SA_SCOPE } from '@/app/tools/shutdown-allowance/copy';
import { text } from '../lib/common.mjs';
// 통상임금 점검·임금 체불 지연이자·근로자성 점검·월급 대조 — 도구마다 한 파일(groups/more). 이름·주민등록번호를 받지 않는다
import * as ordinaryWage from './more/check_ordinary_wage.mjs';
import * as wageDelay from './more/calc_wage_delay_interest.mjs';
import * as contractor from './more/check_contractor.mjs';
import * as monthlyPay from './more/check_monthly_pay.mjs';
import * as childcareReduction from './more/calc_childcare_reduction_pay.mjs';
import * as parentalLeavePay from './more/calc_parental_leave_pay.mjs';

const MORE = [ordinaryWage, wageDelay, contractor, monthlyPay, childcareReduction, parentalLeavePay];
export const calcTools = [
  'check_min_wage', 'calc_weekly_holiday_pay', 'count_regular_workers', 'calc_take_home_pay', 'calc_notice_pay', 'calc_leave_pay',
  'calc_severance', 'calc_holiday_pay', 'calc_pay_proration', 'calc_shutdown_allowance',
  ...MORE.map((m) => m.name),
];
/** npm 게시 전까지 원격판에 싣지 않는 도구 — 게시(0.3.3)할 때 이 목록에서 지운다(261127 결정: 병합만으로 원격 MCP 에 먼저 실리지 않게) */
export const calcRemoteHeld = ['calc_childcare_reduction_pay', 'calc_parental_leave_pay'];
/** 원격(HTTP)판에 실어도 되는 도구 — 게시 보류분을 뺀 전부 */
export const calcRemoteSafe = calcTools.filter((n) => !calcRemoteHeld.includes(n));

const SITE = 'https://yellowenvelope.kr';
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const hoursText = (n) => `${(Math.round(n * 100) / 100).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}시간`;

/** 엔진이 던진 입력 오류를 그대로 돌려준다(엔진 문구가 곧 사이트 화면의 오류 문구다) */
function run(fn) {
  try {
    return fn();
  } catch (e) {
    return text({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

const UNIT = z.enum(['hour', 'day', 'week', 'month']);
const UNIT_DESC = '임금 단위 — hour(시급)·day(일급)·week(주급)·month(월급)';

export function registerCalc(server) {
  for (const m of MORE) m.register(server);
  // ── 최저임금 ──
  const PER = { month: '한 달', week: '1주', day: '하루', hour: '1시간' };
  server.registerTool(
    'check_min_wage',
    {
      title: '최저임금 비교',
      description:
        '받는 임금을 시간급으로 바꿔 그해 시간급 최저임금과 비교한다(사이트 /tools/min-wage 와 같은 엔진). 월급 환산 시간 = (1주 소정근로시간 + 주휴 시간) × 365 ÷ 7 ÷ 12(반올림하면 시간이 늘어나는 경우만 반올림 — 주 40시간이면 208.57 → 209시간, 주 20시간이면 104.29시간 그대로). 주휴 시간 = 1주 소정근로시간 ÷ 같은 일 통상근로자의 1주 소정근로일 수(fullTimeDays, 기본 5), 8시간까지. 1주 40시간을 넘게 넣으면 warnings 로 알린다.' +
        'year 를 비우면 올해와 (고시가 있으면) 내년을 함께 본다. 정기상여금·현금 복리후생비(월급일 때)는 넣은 만큼 산입한다. 수습 90% 는 1년 이상 계약·수습 3개월 이내·단순노무 직종 아님을 모두 갖췄을 때만 쓴다.',
      inputSchema: {
        unit: UNIT.describe(UNIT_DESC),
        amount: z.number().describe('소정근로의 대가(기본급 등, 단위 기간 금액, 원). 연장·야간·휴일 가산분과 현물은 넣지 않는다'),
        monthlyBonus: z.number().optional().describe('월급일 때 매월 주는 정기상여금(원)'),
        monthlyWelfareCash: z.number().optional().describe('월급일 때 현금으로 매월 주는 식비·교통비 등(원)'),
        weeklyHours: z.number().optional().describe('1주 소정근로시간(주급·월급일 때 필요)'),
        dailyHours: z.number().optional().describe('1일 소정근로시간(일급일 때 필요)'),
        fullTimeDays: z.number().int().optional().describe('같은 일을 하는 통상근로자의 1주 소정근로일 수(주급·월급의 주휴 시간 분모, 기본 5)'),
        year: z.number().int().optional().describe('비교할 해(예: 2026). 비우면 올해와 내년'),
        probation: z.object({ oneYearContract: z.boolean(), withinThreeMonths: z.boolean(), simpleLabor: z.boolean() }).optional().describe('수습 감액 요건'),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        const today = todayKst();
        const y = Number(today.slice(0, 4));
        const years = a.year ? [a.year] : [y, y + 1];
        const rows = years.flatMap((year) => {
          const rate = rateOn('minWageHourly', `${year}-${year === y ? today.slice(5) : '01-01'}`);
          if (!rate) return [];
          const r = checkMinWage({ ...a, minHourly: rate.value });
          const base = r.applied === rate.value
            ? `${year}년 최저임금(시간당 ${won(rate.value)})`
            : `${year}년 수습 기준(최저임금 ${won(rate.value)}의 90%, 시간당 ${won(r.applied)})`;
          return [{
            year, minHourly: rate.value, notice: rate.basis,
            line: r.meets ? `${base} 이상입니다.` : `${base}보다 ${PER[a.unit]} ${won(r.shortfall)} 적습니다.`,
            ...r,
            warnings: undefined, // 해마다 같은 입력 경고 — 아래 한 번만 낸다
          }];
        });
        if (!rows.length) return text({ ok: false, error: `${years.join('·')}년 최저임금 고시가 이 도구에 없습니다.` });
        return text({
          ok: true,
          rows,
          warnings: checkMinWage({ ...a, minHourly: rows[0].minHourly }).warnings,
          fields: 'counted = 비교에 넣은 금액 · hours = 나눈 시간 수 · hourly = 시간급 환산 · applied = 적용한 시간급 최저임금 · required = 단위 기간 최저임금 · shortfall = 모자란 금액',
          basis: ['최저임금법 시행령 제5조제1항(시간급 환산)', '최저임금법 제6조제4항(산입 범위)', '최저임금법 제5조제2항·시행령 제3조(수습 90%)'],
          site: `${SITE}/tools/min-wage`,
        });
      }),
  );

  // ── 주휴수당 ──
  server.registerTool(
    'calc_weekly_holiday_pay',
    {
      title: '주휴수당 계산',
      description:
        '1주 주휴수당과 한 달 평균을 계산한다(사이트 /tools/weekly-holiday-pay 와 같은 엔진). 주휴수당 = 시급 × 1일 소정근로시간, 1일 소정근로시간 = 1주 소정근로시간 ÷ 통상근로자 1주 소정근로일 수(보통 5일, 8시간까지). 주 15시간 미만이면 없고, 그 주 소정근로일을 개근해야 생긴다. 퇴사하는 주는 1주(회사가 정한 연속 7일)의 마지막 날(7일째)까지 근로관계가 이어져야 생기므로(주휴일 요일과 상관없음), 퇴사일(근로관계 마지막 날, 마지막으로 출근한 날이 아니다. 인사기록·4대보험의 상실일은 그다음 날)이 7일째 전이면 없다(임금근로시간과-1736(2021. 8. 4.)). 그 주 첫날보다 늦게 입사한 주는 직접 다룬 행정해석을 찾지 못했고 입사일부터 7일을 채우면 생긴다고 보는 해석(임금근로시간과-1743 취지)도 있어 금액을 내지 않는다(status joined-unclear, amount null — 확인 필요, checkNote 에 확인할 것). 같은 주에 입사·퇴사했으면 둘 다 true 로 넣는다(7일째 전 퇴사가 앞서 0원). ' +
        'fullAttendance·joinedMidWeek·endsBeforeWeekEnd 는 사용자가 말한 값만 넣는다 — 평상 주면 joinedMidWeek·endsBeforeWeekEnd 를 false 로 넣는다. 비우면 금액을 내지 않고(status needs-input, amount null) needs 에 물을 질문이 온다(15시간 미만·7일째 전 퇴사·결근처럼 어느 답이든 0원이면 묻지 않는다). needs 의 question 을 사용자에게 묻고 답을 넣어 다시 부른다.',
      inputSchema: {
        hourlyWage: z.number().describe('시급(원)'),
        weeklyHours: z.number().describe('1주 소정근로시간(4주 평균, 연장근로 제외)'),
        fullAttendance: z.boolean().optional().describe('그 주 소정근로일을 모두 나왔나. 비우면 금액 없이 needs 로 묻는다(종전 기본 true 는 없앴다)'),
        fullTimeDays: z.number().int().optional().describe('같은 일을 하는 통상근로자의 1주 소정근로일 수(기본 5)'),
        joinedMidWeek: z.boolean().optional().describe('입사한 주에만: 입사일이 그 주(연속 7일)의 첫날보다 늦으면 true(예: 월~일 주에 수요일 입사). true 면 금액을 내지 않고 확인 필요(joined-unclear)로 멈춘다 — 0원이 아니다. 그 주 첫날 입사·평상 주는 false. 비우면 금액 없이 needs 로 묻는다'),
        endsBeforeWeekEnd: z.boolean().optional().describe('퇴사하는 주에만: 퇴사일(근로관계가 이어진 마지막 날 — 마지막으로 출근한 날이 아니고, 인사기록·4대보험의 상실일은 그다음 날이라 그 날짜도 아니다)이 그 주(연속 7일)의 마지막 날(7일째) 전이면 true(월~일 주에 금요일 퇴사, 주휴일이 수요일이어도 목요일 퇴사면 true), 7일째이거나 그 뒤면 false(일요일 퇴사). 퇴사하는 주가 아닌 평상 주도 false. 비우면 금액 없이 needs 로 묻는다'),
        // G4 R9(261127) — 옛 입력(주휴일 전 퇴사)을 스키마가 조용히 버리면 평상 주로 계산돼 금액이 나간다. 받아서 거절한다
        endsBeforeRestDay: z.unknown().optional().describe('없어진 입력 — 넣으면 계산하지 않고 거절한다. 퇴사하는 주는 endsBeforeWeekEnd 로 넣는다'),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        const { endsBeforeRestDay, ...input } = a;
        if (endsBeforeRestDay !== undefined) {
          throw new Error('endsBeforeRestDay(퇴사일이 주휴일 전인가)는 없어진 입력입니다. 퇴사일이 그 주(연속 7일)의 마지막 날(7일째) 전인지 endsBeforeWeekEnd(true/false)로 다시 넣어 주세요.');
        }
        // 261127 — 개근을 비우면 개근으로 보지 않는다(종전 ?? true). 엔진이 비운 사실을 needs 로 돌려준다
        const r = calcWeeklyHoliday(input);
        const headline =
          r.status === 'under15' ? [`1주 ${hoursText(a.weeklyHours)}이면 주휴수당이 없습니다.`, '4주를 평균한 1주 소정근로시간이 15시간 미만입니다.']
            : r.status === 'needs-input' ? ['이번 주 주휴수당은 금액을 내지 않습니다.', '금액을 정하려면 needs 의 사실을 알아야 합니다.']
            : r.status === 'joined-unclear' ? WHP_JOINED
            : r.status === 'ended' ? WHP_ENDED
            : r.status === 'absent' ? ['이번 주는 주휴수당이 없습니다.', '그 주 소정근로일을 모두 나와야 생깁니다.']
              : [`1주 주휴수당은 ${won(r.amount)}입니다.`, `시급 ${won(a.hourlyWage)} × 1일 소정근로시간 ${hoursText(r.dailyHours)}, 한 달 평균 ${won(r.monthly)}(× 365 ÷ 7 ÷ 12)`];
        // 퇴사 주 0원·입사 주 확인 필요 — 웹과 같은 근거 문장(G4 I2·D1·E1)
        const span = r.status === 'ended' ? WHP_ENDED_BASIS : r.status === 'joined-unclear' ? WHP_JOINED_BASIS : null;
        return text({
          ok: true, headline, ...r,
          ...(span ? { basisNote: span } : {}),
          // 입사 주 — 무엇을 확인할지(웹 nextNote 와 같은 공통 문장, G4 R4). 다시 계산하는 방법만 입력 이름으로
          ...(r.status === 'joined-unclear'
            ? { checkNote: `${WHP_JOINED_NEXT} 입사일이 그 주 첫날이었다면 joinedMidWeek 를 false 로 넣어 다시 계산합니다.` }
            : {}),
          basis: [
            '근로기준법 제55조제1항(유급휴일)', '근로기준법 시행령 별표2 제2호나목(1일 소정근로시간)', '근로기준법 제18조제3항(주 15시간 미만)', '근로기준법 시행령 제30조제1항(개근)',
            ...(span ? ['근로기준법 제2조제1항제7호(1주 = 휴일을 포함한 7일)'] : []),
            ...(r.status === 'ended'
              ? ['고용노동부 임금근로시간과-1736(2021. 8. 4.) — 1주 동안의 근로관계 존속을 전제(조문에는 없음)', '고용노동부 1350 답변(2025. 9. 15.) — 1주 7일째에 소속되어 있으면 1주간 근로관계 유지']
              : []),
            ...(r.status === 'joined-unclear'
              ? ['고용노동부 임금근로시간과-1743(2021. 8. 5.) — 기산 시점은 근로를 시작한 뒤 어느 시점에서 과거 1주(일용근로자 사안)']
              : []),
          ],
          site: `${SITE}/tools/weekly-holiday-pay`,
        });
      }),
  );

  // ── 상시 근로자 수 ──
  const ISO = z.string().describe('YYYY-MM-DD');
  server.registerTool(
    'count_regular_workers',
    {
      title: '상시 근로자 수 계산',
      description:
        '사업장이 상시 5명 이상(근로기준법 시행령 제7조의2)으로 보는 기간을 계산한다(사이트 /tools/headcount 와 같은 엔진). 기준일마다 그 전 1개월의 가동일 연인원 ÷ 가동일 수로 평균을 내고, 5명 미만인 날이 가동일의 절반에 이르는지로 정한다. ' +
        '「N명이 이 기간·이 요일에 일한다」는 묶음(crews)으로 넣는다. 날짜를 넣지 않은 묶음은 1년 넘게 일해 온 것으로 본다. 결과에 10명 이상 기간(취업규칙 제93조)과 1년 이상 근속자 연차(제60조제1항) 적용 여부도 붙는다. baseDate 를 주면 그날의 1개월 산정 근거도 돌려준다. ' +
        '연차는 연차를 볼 날과 그날에서 1~11개월 앞선 같은 날짜(그 달에 없으면 말일) 열두 날마다 센 1개월이 모두 5명 이상일 때다 — baseDate 를 주면 그날을 연차를 볼 날로 놓은 열두 달(annualLeaveMonths: 연차 판단이 실제로 센 구간·가동일·5명 미만인 날)도 돌려준다. 가장 이른 달은 1년 밖의 날을 빼고 세어 같은 날짜의 1개월 산정(baseDate)보다 짧을 수 있다.',
      inputSchema: {
        openDays: z.array(z.number().int().min(0).max(6)).optional().describe('문을 여는 요일(0=일 … 6=토, 기본 월~금 [1,2,3,4,5])'),
        closedDates: z.array(z.string()).optional().describe('문을 여는 요일 중 쉰 날(YYYY-MM-DD). 비우면 공휴일도 연 날로 센다'),
        businessStart: z.string().optional().describe('사업 시작일 YYYY-MM-DD(1개월이 안 됐을 때만 결과가 달라진다)'),
        crews: z.array(z.object({
          count: z.number().int().min(1).max(99).describe('인원'),
          from: z.string().optional().describe('첫 근무일 YYYY-MM-DD(비우면 원래부터 일하던 사람)'),
          to: z.string().optional().describe('마지막 근무일 YYYY-MM-DD(비우면 계속)'),
          days: z.array(z.number().int().min(0).max(6)).optional().describe('일하는 요일(비우면 문을 여는 날 모두)'),
          kind: z.enum(['regular', 'dispatched', 'family']).optional().describe('regular = 통상·기간제·단시간 등(기본) · dispatched = 파견(세지 않음) · family = 동거친족'),
        })).min(1).describe('같은 기간·같은 요일·같은 구분으로 일하는 N명 묶음 목록'),
        today: ISO.optional().describe('살펴보기 시작할 날(기본 오늘, KST)'),
        baseDate: ISO.optional().describe('이날의 1개월 산정 근거와, 이날을 연차를 볼 날로 놓은 열두 달(annualLeaveMonths)을 따로 볼 때'),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        const today = a.today ?? todayKst();
        if (!parseIsoDate(today)) throw new Error('today 를 YYYY-MM-DD 로 넣어 주세요');
        const bad = [a.businessStart, ...(a.closedDates ?? []), ...a.crews.flatMap((c) => [c.from, c.to]), a.baseDate].filter((d) => d !== undefined && d !== '' && !parseIsoDate(d));
        if (bad.length) throw new Error(`날짜를 YYYY-MM-DD 로 넣어 주세요: ${bad.join(', ')}`);
        const openDays = [...new Set(a.openDays ?? [1, 2, 3, 4, 5])].sort();
        if (!openDays.length) throw new Error('문을 여는 요일을 하나 이상 넣어 주세요');
        const plan = {
          site: { openDays, closedDates: a.closedDates ?? [], ...(a.businessStart ? { businessStart: a.businessStart } : {}) },
          crews: a.crews.map((c, i) => ({ id: `c${i + 1}`, count: c.count, from: c.from || undefined, to: c.to || undefined, days: c.days?.length ? c.days : 'site', kind: c.kind ?? 'regular' })),
        };
        const ans = answerPlan(plan, today);
        const ten = hcTen(ans, today);
        const notes = ans.notes.map((n) => {
          if (n.kind === 'staff-assumed') return `날짜를 넣지 않은 ${n.count}명은 1년 넘게 일해 온 것으로 보고 셉니다. 입사 1년이 안 됐으면 from 에 입사일을 넣습니다.`;
          if (n.kind === 'holidays-counted') return '공휴일도 문을 연 날로 셉니다. 쉰 날이 있으면 closedDates 에 넣습니다.';
          if (n.kind === 'period-reversed') return `crews[${Number(n.crewId.slice(1)) - 1}] 는 끝나는 날이 시작일보다 빨라 세지 않았습니다.`;
          return `오늘에서 1년 넘게 떨어진 날짜(${n.date})는 살펴보는 기간에서 뺐습니다. baseDate 로 그 날짜를 따로 봅니다.`;
        });
        const five = ans.five.kind === 'spans'
          ? {
            kind: 'spans',
            spans: ans.five.spans.map((s) => ({ from: s.start === 'open' ? null : s.start.date, to: s.end === 'open' ? null : s.end.date })),
            note: 'from 이 null 이면 살펴본 기간(window) 시작 전부터 이미, to 가 null 이면 기간 끝 뒤로도 계속 5인 이상입니다.',
          }
          : { kind: ans.five.kind };
        let explain;
        let leaveMonths;
        if (a.baseDate) {
          const r = explainDate(plan, a.baseDate);
          const { days: _days, ...rest } = r;
          explain = { ...rest, average: Math.round(r.average * 100) / 100, line: hcBasis(r) };
          // 그날을 연차를 볼 날로 놓은 열두 달 — 연차 판단이 실제로 센 구간 그대로(G4 R8, 웹 「연차의 열두 달」과 같은 문장)
          const lv = explainLeave(plan, a.baseDate);
          leaveMonths = {
            covered: lv.covered, head: hcLeaveHead(lv),
            months: lv.months.map((m) => ({ ...m, average: Math.round(m.average * 100) / 100, line: hcLeaveMonth(m) })),
          };
        }
        return text({
          ok: true,
          window: ans.window,
          headline: hcHeadline(ans, today),
          why: hcWhy(ans, today),
          fivePlus: five,
          tenPlus: { spans: ans.ten, ...(ten ? { line: ten } : {}) },
          annualLeave: { kind: ans.leave.kind, lines: hcLeave(ans, today) },
          notes,
          ...(explain ? { baseDate: explain } : {}),
          ...(leaveMonths ? { annualLeaveMonths: leaveMonths } : {}),
          basis: ['근로기준법 시행령 제7조의2(상시 사용하는 근로자 수의 산정)'],
          site: `${SITE}/tools/headcount`,
        });
      }),
  );

  // ── 실수령액 ──
  server.registerTool(
    'calc_take_home_pay',
    {
      title: '실수령액 계산',
      description:
        '월 급여에서 4대보험 근로자 몫(국민연금·건강보험·장기요양·고용보험)과 근로소득세(간이세액표)·지방소득세를 빼 예상 실수령액을 낸다(사이트 /tools/take-home-pay 와 같은 엔진). 거꾸로 「세후 얼마면 세전 얼마」는 pay 대신 targetTakeHome 을 넣으면 한 번에 원 단위로 찾는다(실수령액이 목표와 정확히 같아지는 가장 작은 월 급여, reverse.exact) — pay 를 바꿔 가며 여러 번 부르지 않는다. 요율은 date 에 적용되는 값을 쓴다. 월 과세 급여 1,000만원 초과분 소득세는 계산하지 않는다.',
      inputSchema: {
        pay: z.number().int().optional().describe('월 급여(세전, 비과세 포함 지급 총액, 원). targetTakeHome 과 둘 중 하나만 넣는다'),
        targetTakeHome: z.number().int().optional().describe('목표 실수령액(세후, 원). 넣으면 이 실수령액이 되는 월 급여(세전)를 찾는다 — pay 는 비운다. 식대·비과세·가족 등 다른 입력은 그대로 반영한다'),
        meal: z.number().int().optional().describe('식대(식사를 따로 제공받지 않는 경우, 월 20만원까지 비과세)'),
        otherNonTax: z.number().int().optional().describe('그 밖의 비과세 금액(한도 안의 금액)'),
        family: z.number().int().optional().describe('공제대상가족 수(본인 포함, 기본 1)'),
        children: z.number().int().optional().describe('공제대상가족 중 8세 이상 20세 이하 자녀 수'),
        ratio: z.union([z.literal(80), z.literal(100), z.literal(120)]).optional().describe('원천징수 비율(근로자가 신청하면 80·120, 기본 100)'),
        npsExempt: z.boolean().optional().describe('국민연금 공제 대상이 아님(만 60세 이상 등)'),
        employmentExempt: z.boolean().optional().describe('만 65세 이후 새로 고용됨(고용보험 실업급여 보험료 없음)'),
        date: z.string().optional().describe('요율 기준일 YYYY-MM-DD(기본 오늘)'),
      },
      annotations: READ_ONLY,
    },
    async ({ date, targetTakeHome, ...input }) =>
      run(() => {
        const on = date ?? todayKst();
        if ((input.pay === undefined) === (targetTakeHome === undefined)) {
          return text({ ok: false, error: 'pay(세전 월 급여)와 targetTakeHome(목표 실수령액) 가운데 하나만 넣어 주세요.' });
        }
        const rates = takeHomeRatesOn(on);
        if (!rates) return text({ ok: false, error: `${on} 기준 보험료율·간이세액표가 없어 계산할 수 없습니다.` });
        const opts = { ...input, family: input.family ?? 1 };
        // 역산 — 실수령액이 목표 이상이 되는 가장 작은 월 급여. 그 급여의 실수령액은 목표와 원 단위까지 같다(exact)
        const g = targetTakeHome === undefined ? null : grossForTakeHome(targetTakeHome, opts, rates);
        const r = g ? g.result : calcTakeHomePay({ ...opts, pay: input.pay }, rates);
        const rateKeys = ['npsEmployeePerMillion', 'healthEmployeePerMillion', 'ltcToHealthPerMillion', 'employmentEmployeePerMillion', 'mealNonTaxMonthly'];
        const rateNotice = staleRateNotice([...rateKeys, 'healthPremiumFloor', 'healthPremiumCap'], on);
        return text({
          ok: true, date: on,
          ...(rateNotice ? { rateNotice } : {}),
          ...(g ? { reverse: { targetTakeHome: g.target, pay: g.gross, exact: g.exact, takeHome: g.result.takeHome } } : {}),
          headline: g ? [...thReverseHeadline(g), ...thHeadline(r)] : thHeadline(r),
          items: thItems(r),
          formula: thFormula(r, rates),
          result: r,
          basis: [...new Set(rateKeys.map((k) => rateOn(k, on)?.basis).filter(Boolean)), `근로소득 간이세액표 — ${WITHHOLDING_REVISION}`],
          notice: TH_NOTICE,
          site: `${SITE}/tools/take-home-pay`,
        });
      }),
  );

  // ── 해고예고수당 ──
  server.registerTool(
    'calc_notice_pay',
    {
      title: '해고예고수당 계산',
      description:
        '30일 전에 해고를 예고하지 않았을 때의 해고예고수당(30일분 통상임금)을 계산한다(사이트 /tools/notice-pay 와 같은 엔진). 1일 통상임금 = 시간급 × 1일 소정근로시간, 월급은 (1주 소정 + 주휴) × 365 ÷ 7 ÷ 12 시간으로 나눈다. 30일이 안 되게 예고했어도 30일분 전액이다. 계속 근로 3개월 미만이면 적용하지 않는다.',
      inputSchema: {
        unit: UNIT.describe(UNIT_DESC),
        amount: z.number().describe('통상임금(단위 기간 금액, 원)'),
        weeklyHours: z.number().optional().describe('1주 소정근로시간(주급·월급일 때 필요)'),
        dailyHours: z.number().describe('1일 소정근로시간'),
        hireDate: z.string().describe('입사일 YYYY-MM-DD'),
        dismissalDate: z.string().describe('해고일(근로관계가 끝나는 날) YYYY-MM-DD'),
        noticeDate: z.string().optional().describe('해고를 알린 날 YYYY-MM-DD. noticed 를 주지 않고 이 값도 비우면 금액 없이 needs 로 묻는다(종전에는 예고하지 않은 것으로 봤다). 알리지 않았으면 noticed false 를 넣는다. 빈 문자열은 오류'),
        noticed: z.boolean().optional().describe('해고를 예고했는가. true 인데 noticeDate 가 없거나, false 인데 noticeDate 가 있으면 계산할 수 없어 오류를 낸다'),
        partTime: z.object({
          fullTimeWeeklyDays: z.number().optional().describe('같은 일을 하는 통상 근로자의 1주 소정근로일 수(1~7, 기본 5). 4주 평균이라 소수도 받는다 — 4주 교대 5·4·5·4일이면 4.5'),
          fullTimeWeeklyHours: z.number().optional().describe('같은 일을 하는 통상 근로자의 1주 소정근로시간(기본 40)'),
        }).optional().describe('단시간 근로자일 때 — 1일 소정근로시간 = 1주 소정근로시간 ÷ 통상 근로자 1주 소정근로일 수(근로기준법 시행령 별표 2 제2호나목). weeklyHours 가 필요하다. 빼면 단시간이 아닌 것으로 보고 dailyHours 그대로 계산하며, weeklyHours 가 40시간보다 짧으면 notice 로 알린다'),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        const r = calcNoticePay(a);
        const headline = {
          under3m: ['해고예고수당이 없습니다.', '계속 근로한 기간이 3개월이 되지 않았습니다.'],
          noticed: ['해고예고수당이 없습니다.', `해고일 ${r.noticeDays}일 전에 예고했습니다.`],
          short: [`해고예고수당은 ${won(r.amount)}입니다.`, `예고가 해고일 ${r.noticeDays}일 전이라 30일에 못 미쳐 30일분 전액입니다.`],
          pay: [`해고예고수당은 ${won(r.amount)}입니다.`, '30일 전에 예고하지 않았으면 30일분 통상임금입니다.'],
          // 261127 — 예고 여부를 비우면 「예고 안 함」으로 보지 않는다(종전에는 30일분을 냈다)
          'needs-input': ['해고예고수당은 금액을 내지 않습니다.', '금액을 정하려면 needs 의 사실(해고를 미리 알렸는지)을 알아야 합니다.'],
        }[r.status];
        // 261126 G4 I6 — partTime 을 빼면 단시간 산식을 쓰지 않는다. 주 소정이 40시간보다 짧거나 주 시간을 모르면 알린다(금액은 그대로)
        const paid = r.status === 'pay' || r.status === 'short';
        let notice;
        if (paid && r.partTimeCheck) {
          headline.push(`1주 소정근로시간 ${a.weeklyHours}시간이 40시간보다 짧습니다. 단시간 근로자이면 partTime 을 넣어 다시 계산합니다 — 지금은 1일 ${a.dailyHours}시간으로 계산했습니다.`);
          notice = '같은 일을 하는 통상 근로자보다 1주 소정근로시간이 짧은 단시간 근로자(근로기준법 제2조제1항제9호)는 1일 소정근로시간을 1주 소정근로시간 ÷ 통상 근로자 1주 소정근로일 수로 셉니다(시행령 별표 2 제2호나목). partTime 을 넣으면 그 식으로 계산합니다.';
        } else if (paid && !a.partTime && a.weeklyHours === undefined) {
          notice = '1주 소정근로시간을 넣지 않아 단시간 근로자인지 보지 않았습니다. 단시간 근로자이면 weeklyHours 와 partTime 을 넣어야 1일 소정근로시간을 시행령 별표 2 제2호나목으로 셉니다.';
        }
        return text({
          ok: true, headline, ...r, hourly: Math.round(r.hourly * 100) / 100, dailyOrdinary: Math.round(r.dailyOrdinary * 100) / 100,
          ...(notice ? { notice } : {}),
          basis: ['근로기준법 제26조(해고의 예고)', '근로기준법 시행령 제6조제2항·제3항(통상임금 시간급·1일 통상임금)',
            ...(r.status === 'under3m' ? ['근로기준법 제26조 단서 제1호(계속 근로 3개월 미만)'] : [])],
          site: `${SITE}/tools/notice-pay`,
        });
      }),
  );

  // ── 연차수당 ──
  server.registerTool(
    'calc_leave_pay',
    {
      title: '연차수당 계산',
      description:
        '쓰지 않은 연차유급휴가에 대한 수당을 계산한다(사이트 /tools/leave-pay 와 같은 엔진). 통상 근로자 = 남은 일수 × 1일 통상임금(시간급 × 1일 소정근로시간), 단시간 근로자 = 남은 시간 × 시간급. 퇴직이면 입사일·마지막 재직일로 발생 누계를 셀 수 있다. ' +
        '상시 4명 이하·주 15시간 미만이면 계산하지 않는다. 사용 촉진·소멸시효로 금액을 줄이지 않는다.',
      inputSchema: {
        timing: z.enum(['employed', 'termination']).describe('employed = 재직 중(쓸 수 있는 1년이 끝남) · termination = 퇴직'),
        fivePlus: z.boolean().describe('상시 근로자 5명 이상'),
        weeklyHours: z.number().describe('1주 소정근로시간'),
        dailyHours: z.number().describe('1일 소정근로시간'),
        rate: z.discriminatedUnion('basis', [
          z.object({ basis: z.literal('ordinary-wage'), unit: UNIT.describe(UNIT_DESC), amount: z.number().describe('통상임금(단위 기간 금액, 원)') }),
          z.object({ basis: z.literal('average-wage'), dailyRate: z.number().describe('취업규칙 등이 평균임금으로 정한 경우 1일 평균임금(원)') }),
        ]).describe('1일 단가 기준 — 보통 ordinary-wage(통상임금)'),
        days: z.discriminatedUnion('source', [
          z.object({ source: z.literal('unused'), unusedDays: z.number().describe('남은 연차 일수') }),
          z.object({ source: z.literal('ledger'), hireDate: z.string().describe('입사일 YYYY-MM-DD'), lastWorkDate: z.string().describe('마지막 재직일 YYYY-MM-DD'), usedDays: z.number().describe('이미 쓰거나 수당으로 받은 일수') }),
        ]).optional().describe('통상 근로자의 남은 일수 — 알면 unused, 퇴직이면 ledger 로 발생 누계를 센다'),
        partTime: z.object({
          fullTimeWeeklyHours: z.number().describe('같은 일을 하는 통상 근로자의 1주 소정근로시간'),
          fullTimeDays: z.number().describe('통상 근로자라면 생겼을 연차일수(한 번에 생기는 일수, 25일 이하)'),
          usedHours: z.number().describe('이미 쓴 연차 시간'),
          fullTimeWeeklyDays: z.number().int().optional().describe('같은 일을 하는 통상 근로자의 1주 소정근로일 수(1~7, 기본 5) — 주휴 시간 = 1주 소정근로시간 ÷ 이 값(8시간까지, 시행령 별표2 제2호나목). fullTimeDays(연차일수)와 다르다'),
        }).optional().describe('단시간 근로자일 때'),
        otherPaidHours: z.boolean().optional().describe('주휴 말고 소정근로시간 밖에 유급으로 정한 시간(토요일 유급 등)이 있다 — 월급·주급이면 계산하지 않는다'),
        promotion: z.enum(['none', 'claimed', 'unknown']).optional().describe('회사가 사용 촉진을 했다고 하는가(금액은 바뀌지 않는다)'),
        arisenBeforeTermination: z.boolean().optional().describe('퇴직: 퇴직 전에 이미 지급 사유가 생겨 있던 수당인가(퇴직금 평균임금 산입 표시)'),
        alreadyPaid: z.number().optional().describe('회사가 연차수당으로 지급했거나 지급하려는 금액(대조용). 급여명세서에 연차수당으로 따로 적힌 금액이 있으면 그 합계를 넣는다. 모르거나 구분되지 않으면 비운다 — 0 은 회사가 지급한 돈이 없을 때만 넣는다. 결과 difference 는 넣은 두 금액을 뺀 값이고 회사가 더 줄 돈을 정한 것이 아니다(같은 연차 일수·같은 기간의 돈인지는 보지 않는다)'),
        asOf: z.string().optional().describe('기준일 YYYY-MM-DD(기본 오늘, 조문 번호 표시)'),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        const r = calcLeavePay({ ...a, asOf: a.asOf ?? todayKst() });
        return text({
          ok: true,
          headline: lpHeadline(r),
          formula: lpFormula(r),
          effect: lpEffect(r),
          result: r,
          needs: r.needs, assumptions: r.assumptions,
          basis: [`근로기준법 ${r.payArticle}(통상임금 또는 평균임금 지급)`, '근로기준법 시행령 제6조(통상임금)', '대법원 2005. 5. 27. 선고 2003다48549 판결(근로관계가 끝나도 수당 청구권은 남는다)'],
          site: `${SITE}/tools/leave-pay`,
        });
      }),
  );

  // ── 퇴직금 ──
  const dec2 = (n) => n.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  server.registerTool(
    'calc_severance',
    {
      title: '퇴직금 계산',
      description:
        '퇴직금 = 1일 평균임금 × 30 × 재직일수 ÷ 365 를 계산한다(사이트 /tools/severance.html 과 같은 엔진). 평균임금 = 퇴직일(마지막 근무일 다음 날) 전 3개월 임금총액 + 1년 상여금·연차수당의 3/12, 그 기간 총일수로 나눈다. ' +
        '1일 평균임금은 소수 둘째 자리 올림, 퇴직금은 원 단위 반올림(고용노동부 퇴직금 계산기와 같은 끝수). 1일 통상임금을 넣으면 평균임금보다 높을 때 통상임금으로 계산한다. 지급 대상은 계속근로 1년 이상과 4주 평균 1주 소정근로시간 15시간 이상을 함께 본다(근로자퇴직급여 보장법 제4조제1항). ' +
        '산정기간에 평균임금에서 빼는 기간(근로기준법 시행령 제2조제1항의 수습·육아휴직 등, 남녀고용평등법 제19조의3제4항의 육아기 근로시간 단축 기간·제22조의4제4항의 가족돌봄 등을 위한 근로시간 단축 기간)이 있으면 excludedDays·excludedWage 로 그 일수와 그 기간 임금을 뺀다. ' +
        '1주 소정근로시간이 15시간 이상과 미만 사이에서 바뀐 적이 있으면 hoursChanged 로 알린다 — 그때는 계산하지 않는다.',
      inputSchema: {
        hireDate: z.string().describe('입사일 YYYY-MM-DD. 퇴직금 중간정산을 받았으면 정산 기준일의 다음 날(근로자퇴직급여 보장법 제8조제2항 — 그때부터 새로 센다)'),
        lastWorkDate: z.string().describe('마지막 근무일 YYYY-MM-DD(퇴직일은 그 다음 날)'),
        wageTotal: z.number().min(0).describe('퇴직일 전 3개월 동안 받은 임금 총액(상여금·연차수당은 빼고, 원)'),
        annualBonus: z.number().min(0).optional().describe('퇴직 전 1년 동안 받은 상여금 총액(원) — 3/12을 더한다'),
        annualLeavePay: z.number().min(0).optional().describe('퇴직 전 1년 연차수당 중 평균임금에 넣는 금액(원) — 3/12을 더한다'),
        dailyOrdinaryWage: z.number().min(0).optional().describe('1일 통상임금(원, 알면) — 평균임금보다 높으면 이 값으로 계산한다(근로기준법 제2조제2항)'),
        // 🔴 선택 입력이어야 한다. #298 에서 필수가 되며 기존 3필드 호출(hireDate·lastWorkDate·wageTotal)이
        //    핸들러에 닿기도 전에 거절됐다(#307). 엔진은 시간을 모르면 `hours-unknown` 으로 돌려주도록
        //    설계돼 있다(src/lib/calc/severance.ts: hours15 === null). 필수로 두면 그 분기가 영원히 안 쓰인다.
        weeklyHours: z.number().min(0).max(168).optional().describe('4주 평균 1주 소정근로시간 — 15시간 미만이면 지급 대상이 아니다(근로자퇴직급여 보장법 제4조제1항 단서). 비우면 지급 대상인지 따지지 않고 금액도 내지 않는다(status=hours-unknown, amount null) — needs 의 question 을 사용자에게 묻고 답을 넣어 다시 부른다. 미입력을 대상·비대상으로 단정하지 않는다'),
        excludedDays: z.number().int().min(0).optional().describe('산정기간 중 평균임금에서 빼는 기간의 일수 — 산정기간 일수에서 뺀다. 근로기준법 시행령 제2조제1항: 수습을 시작한 날부터 3개월 이내의 기간·사용자 귀책 휴업·출산전후휴가와 유산·사산 휴가·업무상 요양·육아휴직·쟁의행위·병역 등 의무 이행 기간(그 기간에 임금을 받았으면 빼지 않는다, 제7호 단서)·사용자 승인 휴업. 남녀고용평등법 제19조의3제4항: 육아기 근로시간 단축 기간. 남녀고용평등법 제22조의4제4항: 가족돌봄 등을 위한 근로시간 단축 기간'),
        excludedWage: z.number().min(0).optional().describe('그 제외기간에 받은 임금(원) — wageTotal 에 들어 있는 금액이라 임금총액에서 뺀다. excludedDays 가 0보다 크면 반드시 넣는다(받지 않았으면 0). 비우면 오류, 임금총액과 같으면(남은 기간 임금 0) 오류'),
        hoursChanged: z.boolean().optional().describe('재직 중 1주 소정근로시간이 15시간 이상과 미만 사이에서 바뀐 적이 있으면 true — 계산하지 않고 오류로 이 글을 돌려준다(weeklyHours 한 값으로 셀 수 없다): ' + HOURS_CHANGED_MESSAGE),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        const r = calcSeverance(a);
        const kind = r.applied === 'ordinary' ? '통상임금' : '평균임금';
        const formula = `1일 ${kind} ${dec2(r.dailyApplied)}원 × 30 × 재직 ${r.serviceDays.toLocaleString('ko-KR')}일 ÷ 365`;
        const headline = {
          eligible: [`퇴직금은 ${won(r.amount)}입니다.`, formula],
          'under-1y': ['계속근로 기간이 1년이 되지 않아 퇴직금 지급 대상이 아닙니다.', `퇴직일 ${r.retirementDate}까지 재직 ${r.serviceDays}일입니다(근로자퇴직급여 보장법 제4조제1항). 같은 식으로 세면 ${won(r.amount)}입니다.`],
          'under-15h': ['4주 평균 1주 소정근로시간이 15시간 미만이라 퇴직금 지급 대상이 아닙니다.', `1주 ${a.weeklyHours}시간입니다(근로자퇴직급여 보장법 제4조제1항 단서). 같은 식으로 세면 ${won(r.amount)}입니다.`],
          // 261127 — needs 가 남으면 「같은 식으로 세면」 금액도 내지 않는다(호출한 AI 가 뒤 문장만 옮기면 개별 금액이 된다). #308 로 weeklyHours 가 선택 입력이라 이 분기에 실제로 닿는다
          'hours-unknown': ['1주 소정근로시간을 몰라 금액을 내지 않습니다.', WEEKLY_HOURS_NEED.why],
        }[r.status];
        if (r.eligible && r.applied === 'ordinary') headline.push(`1일 평균임금 ${dec2(r.dailyAverage)}원이 1일 통상임금보다 낮아 통상임금으로 계산했습니다(근로기준법 제2조제2항).`);
        if (r.excludedDays > 0) headline.push(`산정기간 ${r.periodDays}일 중 제외기간 ${r.excludedDays}일을 빼고 ${r.averageDays}일로 나눴습니다(근로기준법 시행령 제2조제1항 등).`);
        return text({
          ok: true, headline, result: r,
          // 공통 형식(src/lib/calc/needs.ts) — needs 가 있으면 result.amount 는 null 이고 needs 의 question 을 사용자에게 묻는다
          needs: r.needs, assumptions: [],
          notice: '1주 소정근로시간이 15시간 이상과 미만 사이에서 바뀐 적이 있으면 hoursChanged: true 로 다시 부릅니다 — 이 계산은 시간 한 값으로 셉니다. 퇴직소득세는 calc_retirement_tax 로 계산합니다. 55세 전 퇴직이면 퇴직금은 IRP(개인형퇴직연금) 계정으로 옮겨 지급하는 것이 원칙이고(근로자퇴직급여 보장법 제9조제2항), 그때는 지급할 때 퇴직소득세를 떼지 않아 이전액이 퇴직금 전액입니다(소득세법 제146조제2항). calc_retirement_tax 의 받는 방법 기본값은 현금 수령이고, IRP 이전은 payout: irp 로 고릅니다.',
          basis: ['근로자퇴직급여 보장법 제8조제1항(30일분 이상의 평균임금 × 계속근로기간 1년)', '근로기준법 제2조제1항제6호(평균임금)·제2항(평균임금이 통상임금보다 적으면 통상임금)', '근로자퇴직급여 보장법 제4조제1항(계속근로기간 1년 이상·4주 평균 1주 15시간 이상)', '근로기준법 시행령 제2조제1항(평균임금 산정기간에서 빼는 기간)'],
          site: `${SITE}/tools/severance.html`,
        });
      }),
  );

  // ── 공휴일 근로 수당 ──
  const HOLIDAY_KIND = { labor_day: '노동절(5월 1일)', public_holiday: '관공서 공휴일' };
  // 엔진 입력 이름 → MCP 입력 이름(needs·assumptions 의 key 는 호출한 AI 가 다시 넣을 이름이어야 한다)
  const HOLIDAY_KEY = { weekly_hours: 'weeklyHours', paid_continuously: 'paidContinuously', monthly_hours: 'monthlyHours', daily_hours: 'dailyHours' };
  server.registerTool(
    'calc_holiday_pay',
    {
      title: '공휴일 근로 수당 계산',
      description:
        '노동절(5월 1일)·관공서 공휴일에 일했을 때 더 주는 임금을 계산한다(사이트 /tools/holiday-pay 와 같은 엔진). 상시 5명 이상이면 휴일근로 8시간까지 1.5배·8시간 넘는 부분 2배, 야간(22시~6시) 0.5배 가산. ' +
        'total 은 그날 일한 대가(휴일근로 임금 1.0배 + 가산)로 월급·일용·시급제가 같다 — 월급제는 월급 외에 더 줄 금액이다(월급에 들어 있는 것은 쉬어도 받는 유급휴일 1일분). ' +
        '일용·시급제의 유급휴일 1일분은 total 과 따로 result.paid_holiday_day 에 받는 조건과 함께 낸다. 4명 이하 사업장은 가산하지 않고, 관공서 공휴일은 유급휴일 의무도 없다(노동절은 규모와 상관없이 유급휴일). 야간 시간은 일한 시간을 넘을 수 없다. ' +
        '사용자가 말한 값만 넣는다 — 시급제 관공서 공휴일(또는 시급에 주휴 포함)의 weeklyHours, 일용직의 paidContinuously 를 비우면 금액을 내지 않고(status needs-input, result.total null) needs 에 물을 질문이 온다. needs 의 question 을 사용자에게 묻고 답을 넣어 다시 부른다. 넣지 않아 기본값을 쓴 것(월 209시간·1일 8시간)은 assumptions 에 온다.',
      inputSchema: {
        workerType: z.enum(['monthly', 'daily', 'hourly']).describe('monthly = 월급제 · daily = 일용직(일급) · hourly = 시급제'),
        fivePlus: z.boolean().describe('상시 근로자 5명 이상'),
        holidayKind: z.enum(['labor_day', 'public_holiday']).describe('labor_day = 노동절(5월 1일) · public_holiday = 관공서 공휴일'),
        workedHours: z.number().min(0).describe('그 공휴일에 실제로 일한 시간'),
        nightHours: z.number().min(0).optional().describe('그중 22시~6시 야간근로 시간(workedHours 이하)'),
        monthlyPay: z.number().optional().describe('월급제: 월 통상임금 항목 합계(기본급 + 고정수당, 원)'),
        monthlyHours: z.number().optional().describe('월급제: 월 소정근로시간(기본 209)'),
        dailyWage: z.number().optional().describe('일용직: 일급(원)'),
        dailyHours: z.number().optional().describe('일용직: 1일 근로시간(기본 8)'),
        paidContinuously: z.boolean().optional().describe('일용직: 같은 사업장에서 계속 일해 왔다. 비우면 금액 없이 needs 로 묻는다(종전 기본 true 는 없앴다). false = 하루만 일하고 끝난 경우라 휴일 가산은 보지 않고, 5명 이상이면 연장(1일 8시간 초과)·야간 가산만 계산한다'),
        hourlyWage: z.number().optional().describe('시급제: 시급(원)'),
        hourlyIncludesWeekly: z.boolean().optional().describe('시급제: 시급에 주휴수당이 들어 있다'),
        weeklyHours: z.number().optional().describe('시급제: 1주 소정근로시간(4주 평균, 연장근로 제외). 관공서 공휴일이거나 시급에 주휴가 들어 있으면 비울 때 금액 없이 needs 로 묻는다'),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        const common = { site_size: a.fivePlus ? 'large' : 'small', holiday_kind: a.holidayKind, worked_hours: Math.max(a.workedHours || 0, 0), night_hours: Math.max(a.nightHours || 0, 0) };
        let input;
        if (a.workerType === 'monthly') {
          if (!(a.monthlyPay > 0)) throw new Error('월 통상임금 항목 합계를 입력해주세요.');
          input = { ...common, worker_type: 'monthly', monthly_pay: a.monthlyPay, monthly_hours: a.monthlyHours };
        } else if (a.workerType === 'daily') {
          if (!(a.dailyWage > 0)) throw new Error('일급을 입력해주세요.');
          // 261127 — 계속 근로 여부를 비우면 계속 근로로 보지 않는다(종전 ?? true). 엔진이 needs 로 돌려준다
          input = { ...common, worker_type: 'daily', daily_wage: a.dailyWage, daily_hours: a.dailyHours, paid_continuously: a.paidContinuously };
        } else {
          if (!(a.hourlyWage > 0)) throw new Error('시급을 입력해주세요.');
          // 261127 — 주 시간을 비우면 0 으로 보지 않는다(종전 || 0 은 15시간 미만 검사를 건너뛰었다)
          input = { ...common, worker_type: 'hourly', hourly_wage: a.hourlyWage, hourly_includes_weekly: !!a.hourlyIncludesWeekly, weekly_hours: a.weeklyHours };
        }
        const checked = calcHolidayPayChecked(input);
        const needs = checked.needs.map((n) => ({ ...n, key: HOLIDAY_KEY[n.key] ?? n.key }));
        const assumptions = checked.assumptions.map((x) => ({ ...x, key: HOLIDAY_KEY[x.key] ?? x.key }));
        const day = HOLIDAY_KIND[a.holidayKind];
        if (checked.status === 'needs-input') {
          return text({
            ok: true, status: 'needs-input', needs, assumptions,
            headline: [`${day}에 일한 대가는 금액을 내지 않습니다.`, '금액을 정하려면 needs 의 사실을 알아야 합니다.'],
            result: { total: null },
            site: `${SITE}/tools/holiday-pay`,
          });
        }
        const { status: _s, needs: _n, assumptions: _x, ...r } = checked;
        const premium = r.total - r.regular_pay_equivalent;
        // 통상시급은 끝수 그대로 온다 — 소수 둘째 자리까지 보인다(사이트와 같은 표시)
        const hourly = `${(Math.round(r.base_hourly * 100) / 100).toLocaleString('ko-KR')}원`;
        // 휴일근로로 보지 않는 경우(하루만 일한 일용직·주 15시간 미만의 관공서 공휴일) 엔진 첫 줄이 「근로 임금」이다
        const baseLabel = r.breakdown[0]?.label.startsWith('근로 임금') ? '근로 임금' : '휴일근로 임금';
        const parts = `통상시급 ${hourly} 기준 ${baseLabel}(1.0배) ${won(r.regular_pay_equivalent)}${premium > 0 ? ` + 가산분 ${won(premium)}` : '(가산 없음)'}`;
        const headline = r.already_in_monthly_pay
          ? [`${day}에 ${hoursText(common.worked_hours)} 일했을 때 월급 외에 더 줄 금액은 ${won(r.total)}입니다.`, r.paid_holiday_day.status === 'in_monthly_pay' ? `${parts}. 쉬어도 받는 유급휴일 1일분은 월급에 들어 있습니다.` : r.paid_holiday_day.note]
          : [`${day}에 ${hoursText(common.worked_hours)} 일한 대가는 ${won(r.total)}입니다.`, `${parts}.`, r.paid_holiday_day.note];
        return text({
          ok: true, status: 'ok', needs, assumptions, headline, result: { ...r, base_hourly: Math.round(r.base_hourly * 100) / 100 },
          basis: r.legal_basis,
          site: `${SITE}/tools/holiday-pay`,
        });
      }),
  );

  // ── 급여 일할계산 ──
  const ROUNDING = z.object({ how: z.enum(['FLOOR', 'ROUND', 'CEIL']).describe('FLOOR = 버림 · ROUND = 반올림 · CEIL = 올림'), unit: z.union([z.literal(1), z.literal(10), z.literal(100)]).describe('끝수 처리 단위(원)') });
  server.registerTool(
    'calc_pay_proration',
    {
      title: '급여 일할계산',
      description:
        '월급제 근로자가 그달 중간에 입사·퇴사한 달의 일할 급여(mode=prorate), 그달 내내 재직하며 결근·지각·조퇴한 달의 공제액(mode=absence)을 계산한다(사이트 /tools/pay-proration 과 같은 엔진). ' +
        '법은 일할 방식을 정하지 않아 30일 기준(지급식·공제식)·그달 달력 일수·소정근로일·시간 기준·전액 지급 값을 나란히 낸다. 회사 기준(method)을 알면 그 값을 앞에 둔다. 원 미만이 남으면 끝수 기준(rounding)이 없을 때 금액을 정하지 않는다(null). ' +
        '주 40시간(월~금 8시간)·주휴일 일요일 월급제, 급여기간 그달 1일~말일만 다룬다. 공휴일은 넣은 날만 센다.',
      inputSchema: {
        mode: z.enum(['prorate', 'absence']).describe('prorate = 중간 입사·퇴사한 달 · absence = 결근·지각 공제'),
        month: z.string().describe('급여 달 YYYY-MM'),
        monthlyPay: z.number().int().describe('일할하는 월급(기본급과 매달 고정으로 주는 수당, 원)'),
        fivePlus: z.boolean().describe('상시 근로자 5명 이상(관공서 공휴일 유급 적용)'),
        holidays: z.array(z.string()).optional().describe('그달 평일 중 쉬는 공휴일 YYYY-MM-DD'),
        rounding: ROUNDING.optional().describe('회사의 원 미만 끝수 처리(모르면 비운다)'),
        start: z.string().optional().describe('prorate: 그달 중간 입사일 YYYY-MM-DD'),
        end: z.string().optional().describe('prorate: 그달 중간 퇴사일(근로관계 마지막 날, 포함) YYYY-MM-DD'),
        method: z.enum(['DAY_30', 'DAY_30_DEDUCT', 'CALENDAR', 'WORKDAY', 'HOUR_ACTUAL', 'FULL']).optional()
          .describe('prorate: 회사가 정한 일할 방식(모르면 비운다) — DAY_30 = 30일 기준 지급식 · DAY_30_DEDUCT = 30일 기준 공제식 · CALENDAR = 그달 달력 일수 · WORKDAY = 소정근로일 · HOUR_ACTUAL = 시간 기준 · FULL = 전액 지급'),
        payslip: z.number().optional().describe('prorate: 대조할 명세서 금액(원)'),
        absences: z.array(z.string()).optional().describe('absence: 무급 결근일 YYYY-MM-DD(소정근로일)'),
        lateHours: z.number().optional().describe('absence: 지각·조퇴 합계 시간'),
        companyDeduction: z.number().optional().describe('absence: 대조할 회사 공제액(원)'),
        avgDailyWage: z.number().optional().describe('absence: 평균임금 1일분(감급 한도를 볼 때, 원)'),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        if (!/^\d{4}-\d{2}$/.test(a.month)) throw new Error('급여 달을 넣어 주세요.');
        const common = { month: a.month, monthlyPay: a.monthlyPay, fivePlus: a.fivePlus, holidays: a.holidays ?? [], rounding: a.rounding ?? null };
        if (a.mode === 'prorate') {
          if (!a.start && !a.end) throw new Error('그달 중간에 입사했으면 입사일을, 퇴사했으면 퇴사일을 넣어 주세요.');
          const r = calcProration({ ...common, start: a.start || undefined, end: a.end || undefined, payslip: a.payslip });
          const basis = a.method ?? 'unknown';
          const methods = ppMethods(r).map((m) => ({ ...m, amounts: r.rows.find((x) => x.id === m.id).variants.map((v) => v.amount) }));
          return text({
            ok: true, mode: 'prorate',
            headline: ppHeadline(r, basis),
            effect: ppEffect(r, basis),
            methods,
            formula: ppFormula(r),
            reference: ppReference(r),
            result: r,
            notCovered: PP_NOT_COVERED,
            site: `${SITE}/tools/pay-proration`,
          });
        }
        const r = calcAbsence({ ...common, absences: a.absences ?? [], lateHours: a.lateHours, companyDeduction: a.companyDeduction, avgDailyWage: a.avgDailyWage });
        return text({
          ok: true, mode: 'absence',
          headline: absenceHeadline(r),
          effect: absenceEffectLines(r),
          rows: absenceRowLines(r),
          result: r,
          notCovered: PP_NOT_COVERED,
          site: `${SITE}/tools/pay-proration`,
        });
      }),
  );

  // ── 휴업수당 ──
  server.registerTool(
    'calc_shutdown_allowance',
    {
      title: '휴업수당 계산',
      description:
        '회사 사정(사용자의 귀책사유)으로 휴업한 기간의 휴업수당 = 평균임금의 70% 이상을 계산한다(사이트 /tools/shutdown-allowance 와 같은 엔진, 근로기준법 제46조). 평균임금의 70%가 통상임금보다 많으면 통상임금 기준 금액을 나란히 낸다(제46조제1항 단서 — 회사가 고른다). ' +
        '휴업 중 일부 임금을 받았으면 (평균임금 × 휴업일수 − 받은 임금) × 70%(시행령 제26조). 평균임금은 휴업 시작일 전 3개월로 산정하거나 1일 금액을 넣는다. 상시 4명 이하·불가항력·노동위원회 승인은 금액을 내지 않는다. 귀책사유가 있는지는 정하지 않는다.',
      inputSchema: {
        fivePlus: z.boolean().describe('상시 근로자 5명 이상'),
        cause: z.enum(['employer', 'force-majeure', 'commission']).describe('employer = 회사 사정 휴업 · force-majeure = 천재지변 등 불가항력 · commission = 노동위원회 승인(제46조제2항)'),
        average: z.discriminatedUnion('source', [
          z.object({
            source: z.literal('period'),
            hireDate: z.string().describe('입사일 YYYY-MM-DD'),
            startDate: z.string().describe('휴업을 시작한 날 YYYY-MM-DD'),
            wageTotal: z.number().describe('휴업 시작일 전 3개월 동안 받은 임금 총액(상여금 빼고, 원)'),
            excludedDays: z.number().optional().describe('그 3개월 안에 빼는 기간(시행령 제2조제1항 — 앞선 휴업·출산전후휴가·요양 등)의 일수'),
            excludedWages: z.number().optional().describe('그 빼는 기간에 받은 임금(원)'),
            annualBonus: z.number().optional().describe('휴업 시작일 전 12개월 동안 받은 상여금 합계(원) — 3/12을 더한다'),
          }),
          z.object({ source: z.literal('direct'), daily: z.number().describe('1일 평균임금(원)') }),
        ]).describe('평균임금 — period = 3개월 임금으로 산정 · direct = 1일 금액을 안다'),
        ordinary: z.object({
          unit: UNIT.describe(UNIT_DESC),
          amount: z.number().describe('통상임금(단위 기간 금액, 원)'),
          weeklyHours: z.number().optional().describe('1주 소정근로시간(주급·월급일 때)'),
          dailyHours: z.number().describe('1일 소정근로시간(8시간 이하)'),
        }).describe('통상임금'),
        days: z.number().int().describe('휴업일수 — 휴업기간 안의 유급휴일 포함, 무급 휴무일 제외'),
        paidDuring: z.number().optional().describe('휴업한 기간에 받은 임금 합계(원)'),
      },
      annotations: READ_ONLY,
    },
    async (a) =>
      run(() => {
        const r = calcShutdownAllowance(a);
        return text({
          ok: true,
          headline: saHeadline(r),
          effect: saEffect(r),
          formula: saFormula(r),
          result: r,
          notCovered: SA_SCOPE,
          basis: ['근로기준법 제46조(휴업수당)', '근로기준법 시행령 제26조(휴업기간 중 임금 일부를 받은 경우)', '근로기준법 제2조제1항제6호·제2항(평균임금)'],
          site: `${SITE}/tools/shutdown-allowance`,
        });
      }),
  );
}
