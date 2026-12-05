'use client';

import { useCalculationUsage } from '@/lib/use-calculation-usage';
import { useMemo, useState } from 'react';
import { calcNoticePay, type NoticePayInput } from '@/lib/calc/notice-pay';
import FoldedDetail from '@/components/tool/FoldedDetail';
import ResultBlock from '@/components/tool-result/ResultBlock';
import { card, choiceLabel, inputCls, ink, monthlyMinWage, muted, small, todayKst } from '@/lib/tool-kit';
import { noticePayView } from './result';

type Unit = NoticePayInput['unit'];
const UNIT_LABEL: Record<Unit, string> = { month: '월급', week: '주급', day: '일급', hour: '시급' };

const num = (s: string) => Number(s.replace(/,/g, '').trim() || '0');

export default function NoticePayClient() {
  const today = todayKst();
  const [unit, setUnit] = useState<Unit>('month');
  const [amount, setAmount] = useState(String(monthlyMinWage(today) ?? ''));
  const [weekly, setWeekly] = useState('40');
  const [daily, setDaily] = useState('8');
  const [hire, setHire] = useState('');
  const [dismissal, setDismissal] = useState(today);
  const [noticed, setNoticed] = useState(false);
  const [notice, setNotice] = useState('');
  // 단시간 근로자인지는 미리 고르지 않는다 — 기본값 「아니다」면 주 24시간 근로자도 1일 8시간으로 계산됐다(261126 G4 I6)
  const [partTime, setPartTime] = useState<boolean | null>(null);
  const [fullDays, setFullDays] = useState('5');
  // 1주 소정근로시간 칸은 월급·주급이거나 단시간일 때만 보인다 — 숨은 칸 값은 넘기지 않는다
  const weeklyShown = unit === 'month' || unit === 'week' || partTime === true;

  const out = useMemo(() => {
    if (!hire) return { error: '입사일을 넣어 주세요.' };
    if (partTime === null) return { error: '단시간 근로자인지 골라 주세요. 1주 소정근로시간이 같은 일을 하는 통상 근로자보다 짧으면 1일 소정근로시간을 다르게 셉니다.' };
    try {
      return {
        r: calcNoticePay({
          unit, amount: num(amount), weeklyHours: weeklyShown ? num(weekly) : undefined, dailyHours: num(daily),
          hireDate: hire, dismissalDate: dismissal, noticed, noticeDate: noticed && notice ? notice : undefined,
          partTime: partTime ? { fullTimeWeeklyDays: num(fullDays) } : undefined,
        }),
      };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [unit, amount, weekly, daily, hire, dismissal, noticed, notice, partTime, fullDays, weeklyShown]);

  const markEdited = useCalculationUsage('notice-pay', 'r' in out);
  return (
    <div onChangeCapture={markEdited} className="space-y-4">
      <section className={`${card} grid gap-4 sm:grid-cols-2`}>
        <label className={small} style={muted}>
          입사일
          <input type="date" className={inputCls} value={hire} onChange={(e) => setHire(e.target.value)} />
        </label>
        <label className={small} style={muted}>
          해고일(근로관계가 끝나는 날)
          <input type="date" className={inputCls} value={dismissal} onChange={(e) => setDismissal(e.target.value)} />
        </label>
        <fieldset className={`${small} sm:col-span-2`} style={muted}>
          <legend className="mb-1">해고를 미리 알렸습니까</legend>
          <div className="flex flex-wrap gap-4">
            <label className={choiceLabel}><input type="radio" name="notice" checked={!noticed} onChange={() => setNoticed(false)} /> 알리지 않았다</label>
            <label className={choiceLabel}><input type="radio" name="notice" checked={noticed} onChange={() => setNoticed(true)} /> 알렸다</label>
          </div>
        </fieldset>
        {noticed && (
          <label className={small} style={muted}>
            알린 날
            <input type="date" className={inputCls} value={notice} onChange={(e) => setNotice(e.target.value)} />
          </label>
        )}
        <fieldset className={`${small} sm:col-span-2`} style={muted}>
          <legend className="mb-1">임금을 어떤 단위로 정했습니까</legend>
          <div className="flex flex-wrap gap-4">
            {(Object.keys(UNIT_LABEL) as Unit[]).map((u) => (
              <label key={u} className={choiceLabel}>
                <input type="radio" name="unit" checked={unit === u} onChange={() => setUnit(u)} /> {UNIT_LABEL[u]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={small} style={muted}>
          {UNIT_LABEL[unit]}(기본급과 매달 정해서 주는 수당)
          <input inputMode="numeric" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label className={small} style={muted}>
          1일 소정근로시간
          <input inputMode="decimal" className={inputCls} value={daily} onChange={(e) => setDaily(e.target.value)} />
        </label>
        <fieldset className={`${small} sm:col-span-2`} style={muted}>
          <legend className="mb-1">1주 소정근로시간이 같은 일을 하는 통상 근로자보다 짧습니까(단시간 근로자)</legend>
          <div className="flex flex-wrap gap-4">
            <label className={choiceLabel}><input type="radio" name="parttime" checked={partTime === false} onChange={() => setPartTime(false)} /> 아니다</label>
            <label className={choiceLabel}><input type="radio" name="parttime" checked={partTime === true} onChange={() => setPartTime(true)} /> 그렇다</label>
          </div>
        </fieldset>
        {weeklyShown && (
          <label className={small} style={muted}>
            1주 소정근로시간
            <input inputMode="decimal" className={inputCls} value={weekly} onChange={(e) => setWeekly(e.target.value)} />
          </label>
        )}
        {partTime === true && (
          <label className={small} style={muted}>
            통상 근로자의 1주 소정근로일 수(4주 평균 — 5·4·5·4일이면 4.5)
            <input inputMode="decimal" className={inputCls} value={fullDays} onChange={(e) => setFullDays(e.target.value)} />
          </label>
        )}
      </section>

      {'error' in out ? (
        <section className={card} aria-live="polite"><p className={small} style={ink}>{out.error}</p></section>
      ) : (
        <ResultBlock view={noticePayView({ r: out.r!, partTime: partTime === true, hire, dismissal })} />
      )}

      <FoldedDetail summary="수당을 주지 않아도 되는 경우">
        <ul className={`${small} list-disc space-y-1 pl-5`} style={muted}>
          <li>계속 근로한 기간이 3개월 미만인 경우 — 날짜로 위에서 계산합니다.</li>
          <li>천재·사변, 그 밖의 부득이한 사유로 사업을 계속할 수 없는 경우</li>
          <li>근로자가 고의로 사업에 막대한 지장을 주거나 재산상 손해를 끼친 경우로서 고용노동부령(근로기준법 시행규칙 별표)이 정한 사유에 해당하는 경우</li>
          <li>뒤의 두 경우는 사실관계에 따라 달라 이 도구가 계산에 넣지 않습니다.</li>
        </ul>
      </FoldedDetail>
    </div>
  );
}
