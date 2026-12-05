'use client';

import { useCalculationUsage } from '@/lib/use-calculation-usage';
import { useMemo, useState } from 'react';
import { calcWageDelayInterest, type DelayKind, type WageDelayInput } from '@/lib/calc/wage-delay-interest';
import ResultBlock from '@/components/tool-result/ResultBlock';
import FoldedDetail from '@/components/tool/FoldedDetail';
import { card, choiceLabel, inputCls, ink, muted, small, todayKst } from '@/lib/tool-kit';
import { CONSEQUENCES, EXCLUSION_HINT, EXCLUSION_REASONS, FORMULA, IN_SERVICE_HINT, LAST_DAY_HINT, NOT_COVERED } from './copy';
import { wageDelayView } from './result';

/** excl — 적용 제외 사유가 이 항목에 있는가(항목이 둘 이상일 때만 고른다, 기본 있음) */
interface Row { kind: DelayKind; amount: string; periodicPayDate: string; paidDate: string; excl: boolean }

const num = (s: string) => Number(s.replace(/,/g, '').trim() || '0');
// 재직 중이면 퇴직 때 정산하는 임금은 아직 없다 — 모든 항목을 정기지급일이 있는 임금으로 본다
const kindOf = (r: Row, retired: boolean): DelayKind => (retired ? r.kind : 'periodic');

export default function WageDelayInterestClient() {
  const today = todayKst();
  const [retired, setRetired] = useState(true);
  const [lastWorkDay, setLastWorkDay] = useState('');
  const [rows, setRows] = useState<Row[]>([{ kind: 'retirement', amount: '', periodicPayDate: '', paidDate: today, excl: true }]);
  const [hasExcl, setHasExcl] = useState(false);
  const [exFrom, setExFrom] = useState('');
  const [exTo, setExTo] = useState('');

  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const out = useMemo(() => {
    if (retired && !lastWorkDay) return { error: '마지막 근무일(또는 사망일)을 넣어 주세요.' };
    for (const [i, r] of rows.entries()) {
      if (!r.amount.trim()) return { error: `항목 ${i + 1}의 금액을 넣어 주세요.` };
      if (kindOf(r, retired) === 'periodic' && !r.periodicPayDate) return { error: `항목 ${i + 1}의 정기지급일을 넣어 주세요.` };
      if (!r.paidDate) return { error: `항목 ${i + 1}의 지급한 날을 넣어 주세요.` };
    }
    if (hasExcl && (!exFrom || !exTo)) return { error: '적용 제외 기간의 시작일과 끝나는 날을 넣어 주세요.' };
    // 항목이 하나면 고르는 칸이 없으므로 그 항목에 사유가 있는 것으로 본다
    const exclOn = (r: Row) => rows.length === 1 || r.excl;
    if (hasExcl && !rows.some(exclOn)) return { error: '적용 제외 사유가 있는 항목을 하나 이상 골라 주세요.' };
    try {
      const base: WageDelayInput = {
        lastWorkDay: retired ? lastWorkDay : undefined,
        items: rows.map((r) => ({
          kind: kindOf(r, retired),
          amount: num(r.amount),
          periodicPayDate: kindOf(r, retired) === 'periodic' ? r.periodicPayDate : undefined,
          paidDate: r.paidDate,
        })),
      };
      const full = calcWageDelayInterest(base);
      // full 은 적용 제외 기간을 넣었을 때만 답 문장에 넘긴다 — 「빼지 않으면」 값과 「겹치지 않아 뺀 날이 없습니다」
      if (!hasExcl) return { r: full };
      // 적용 제외 기간은 사유가 있는 항목에만 뺀다(항목마다 사유가 다를 수 있다)
      const ex = [{ from: exFrom, to: exTo }];
      return { r: calcWageDelayInterest({ ...base, items: base.items.map((it, i) => (exclOn(rows[i]!) ? { ...it, exclusions: ex } : it)) }), full };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [retired, lastWorkDay, rows, hasExcl, exFrom, exTo]);

  const r = 'r' in out ? out.r : undefined;

  const markEdited = useCalculationUsage('wage-delay-interest', Boolean(r));
  return (
    <div onChangeCapture={markEdited} className="space-y-4">
      <section className={`${card} grid gap-4 sm:grid-cols-2`}>
        <fieldset className={`${small} sm:col-span-2`} style={muted}>
          <legend className="mb-1">지금 일하고 있습니까?</legend>
          <div className="flex flex-wrap gap-4">
            <label className={choiceLabel}><input type="radio" name="retired" checked={retired} onChange={() => setRetired(true)} /> 퇴직했다(또는 사망)</label>
            <label className={choiceLabel}><input type="radio" name="retired" checked={!retired} onChange={() => setRetired(false)} /> 재직 중이다</label>
          </div>
        </fieldset>
        {retired ? (
          <>
            <label className={small} style={muted}>
              마지막 근무일(사망이면 사망일)
              <input type="date" className={inputCls} value={lastWorkDay} onChange={(e) => setLastWorkDay(e.target.value)} />
            </label>
            <p className={small} style={muted}>{LAST_DAY_HINT}</p>
          </>
        ) : (
          <p className={`${small} sm:col-span-2`} style={muted}>{IN_SERVICE_HINT}</p>
        )}
      </section>

      {rows.map((row, i) => (
        <section key={i} aria-label={`항목 ${i + 1}`} className={`${card} grid gap-4 sm:grid-cols-2`}>
          <div className="flex items-center justify-between sm:col-span-2">
            <span className="text-base font-semibold" style={ink}>항목 {i + 1}</span>
            {rows.length > 1 && (
              <button type="button" className={`${small} underline underline-offset-2`} style={muted} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                항목 빼기
              </button>
            )}
          </div>
          {retired && (
            <fieldset className={`${small} sm:col-span-2`} style={muted}>
              <legend className="mb-1">어떤 돈입니까?</legend>
              <div className="flex flex-wrap gap-4">
                <label className={choiceLabel}>
                  <input type="radio" name={`kind-${i}`} checked={row.kind === 'retirement'} onChange={() => set(i, { kind: 'retirement' })} /> 퇴직금(일시금)·퇴직 때 정산하는 임금
                </label>
                <label className={choiceLabel}>
                  <input type="radio" name={`kind-${i}`} checked={row.kind === 'periodic'} onChange={() => set(i, { kind: 'periodic' })} /> 정기지급일이 정해진 임금(월급 등)
                </label>
              </div>
            </fieldset>
          )}
          <label className={small} style={muted}>
            금액(원)
            <input inputMode="numeric" className={inputCls} value={row.amount} onChange={(e) => set(i, { amount: e.target.value })} placeholder="예: 3000000" />
          </label>
          {kindOf(row, retired) === 'periodic' && (
            <label className={small} style={muted}>
              정기지급일(취업규칙·계약에서 정한 날)
              <input type="date" className={inputCls} value={row.periodicPayDate} onChange={(e) => set(i, { periodicPayDate: e.target.value })} />
            </label>
          )}
          <label className={small} style={muted}>
            지급한 날(아직이면 계산할 날)
            <input type="date" className={inputCls} value={row.paidDate} onChange={(e) => set(i, { paidDate: e.target.value })} />
          </label>
        </section>
      ))}
      <button
        type="button"
        className={`${small} rounded-lg border border-[var(--color-border)] px-3 py-2`}
        style={ink}
        onClick={() => setRows((rs) => [...rs, { kind: rs[rs.length - 1]?.kind ?? 'retirement', amount: '', periodicPayDate: '', paidDate: today, excl: true }])}
      >
        항목 더하기
      </button>
      <p className={small} style={muted}>일부만 늦게 지급했으면 지급한 금액과 날을 항목으로 나눠 넣습니다.</p>

      <section className={card}>
        <label className={`${small} ${choiceLabel}`} style={ink}>
          <input type="checkbox" checked={hasExcl} onChange={(e) => setHasExcl(e.target.checked)} /> 적용 제외 사유가 있었던 기간을 뺀다
        </label>
        {hasExcl && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <p className={`${small} sm:col-span-2`} style={ink}>{EXCLUSION_HINT}</p>
            <ul className={`${small} list-disc space-y-1 pl-5 sm:col-span-2`} style={muted}>
              {EXCLUSION_REASONS.map((l) => <li key={l}>{l}</li>)}
            </ul>
            <label className={small} style={muted}>
              적용 제외 시작일
              <input type="date" className={inputCls} value={exFrom} onChange={(e) => setExFrom(e.target.value)} />
            </label>
            <label className={small} style={muted}>
              적용 제외 끝나는 날
              <input type="date" className={inputCls} value={exTo} onChange={(e) => setExTo(e.target.value)} />
            </label>
            {rows.length > 1 && (
              <fieldset className={`${small} sm:col-span-2`} style={muted}>
                <legend className="mb-1">이 기간을 뺄 항목(사유가 있는 항목만)</legend>
                <div className="flex flex-wrap gap-4">
                  {rows.map((row, i) => (
                    <label key={i} className={choiceLabel}>
                      <input type="checkbox" checked={row.excl} onChange={(e) => set(i, { excl: e.target.checked })} /> 항목 {i + 1}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
        )}
      </section>

      {!r ? (
        <section className={card} aria-live="polite"><p className={small} style={ink}>{'error' in out ? out.error : ''}</p></section>
      ) : (
        <ResultBlock view={wageDelayView({ r, full: 'full' in out ? out.full : undefined, today, lastWorkDay: retired ? lastWorkDay : undefined })} />
      )}

      <FoldedDetail summary="계산 방법">
        <ul className={`${small} list-disc space-y-1 pl-5`} style={muted}>
          {FORMULA.map((l) => <li key={l}>{l}</li>)}
        </ul>
      </FoldedDetail>

      <FoldedDetail summary="그래서 생기는 일">
        <ul className={`${small} list-disc space-y-1 pl-5`} style={muted}>
          {CONSEQUENCES.map((l) => <li key={l}>{l}</li>)}
        </ul>
      </FoldedDetail>

      <FoldedDetail summary="이 계산기가 다루지 않는 것">
        <ul className={`${small} list-disc space-y-1 pl-5`} style={muted}>
          {NOT_COVERED.map((l) => <li key={l}>{l}</li>)}
        </ul>
      </FoldedDetail>
    </div>
  );
}
