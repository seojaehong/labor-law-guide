'use client';

// 근로계약서 점검 — 4스텝 간이 폼 → Contract 객체 → normalize() → checkContract().
// 폼 입력·판정은 브라우저 내에서만 수행(서버 전송·저장 없음 — 실측: 4스텝 전 구간 네트워크 호출 0건).
// 단 사진 자동 입력(PhotoUploadCard)은 이미지를 서버로 POST 한다 — "전송 없음"으로 뭉뚱그리지 말 것.
// 모르는 항목은 건너뛰기 허용(needs_data).

import { recordBrowserToolUsage } from '@/lib/browser-tool-usage';
import { useId, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ChevronRight, Printer, ShieldCheck } from 'lucide-react';
import { checkContract } from '@/lib/contract-check/engine';
import { wageExamples } from '@/lib/contract-check/examples';
import { normalize } from '@/lib/contract-check/normalize';
import {
  RESULT_DISCLAIMER,
  STATUS_CHIP_ORDER,
  STATUS_LABEL,
  amendmentMap,
  countByStatus,
  detailText,
  ruleName,
  sortFindings,
} from '@/lib/contract-check/present';
import type { Finding, FindingStatus } from '@/lib/contract-check/types';
import { todayKST } from '@/lib/laws/format';
import PhotoUploadCard from './PhotoUploadCard';
import { REAL_FILE_INPUT } from '@/lib/real-file-gate';
import { applyExtracted, keepFormOnlyFields } from './extractMap';
import { CLAUSE_ITEMS, INITIAL, buildContract, daysPerWeekError, formatNumericInput, withPayType, type FormState } from './formState';

// 상태 이름·정렬·규칙 이름·수정 방향·면책 문구는 present.ts(오프라인판과 공용). 색만 여기 둔다.
// DESIGN.md §6.4 배지 4변형(위험·주의·성공·중립). 값이 아니라 이름을 붙이는 교체다 —
// #dc2626·#059669 같은 전경색으로 "정리"하면 틴트 위 대비가 후퇴한다.
// 단 risk 잉크만 #b45309 → --color-warn-ink(#92400e)로 바뀐다(§6.4 "주의 잉크만은 예외", 4.51→6.37:1).
const STATUS_STYLE: Record<FindingStatus, { bg: string; fg: string }> = {
  violation: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger-ink)' },
  risk: { bg: 'var(--color-warn-bg)', fg: 'var(--color-warn-ink)' },
  ok: { bg: 'var(--color-success-bg)', fg: 'var(--color-success-ink)' },
  needs_data: { bg: 'var(--grey-100)', fg: 'var(--grey-700)' },
};

// ── UI 조각 ──────────────────────────────────────────────────────────

const STEP_LABELS = ['기본', '근로시간', '임금·지급', '문제조항', '결과'];

function StepHeader({ current }: { current: number }) {
  return (
    <div
      className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
      style={{ color: 'var(--color-text-tertiary)' }}
    >
      {STEP_LABELS.map((label, i) => (
        <div key={label} className="flex items-center gap-2">
          <span
            className="flex h-6 w-6 items-center justify-center rounded-full font-semibold"
            style={
              i + 1 < current
                ? { backgroundColor: 'var(--color-brand-solid)', color: '#191f28' }
                : i + 1 === current
                  ? { backgroundColor: 'var(--color-text-primary)', color: 'var(--color-bg-primary)' }
                  : { backgroundColor: 'var(--color-border)', color: 'var(--color-text-primary)' }
            }
          >
            {i + 1}
          </span>
          <span
            style={
              i + 1 === current
                ? { fontWeight: 600, color: 'var(--color-text-primary)' }
                : { color: 'var(--color-text-secondary)', fontWeight: 500 }
            }
          >
            {label}
          </span>
          {i < STEP_LABELS.length - 1 && <ChevronRight className="h-3 w-3" />}
        </div>
      ))}
    </div>
  );
}

/** missing=true → 사진에서 못 읽은 항목. 직접 입력하도록 하이라이트한다. */
function Field({
  label,
  hint,
  missing,
  children,
}: {
  label: string;
  hint?: string;
  missing?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={missing ? 'rounded-lg border-l-4 border-amber-400 bg-amber-50/60 py-2 pl-3 dark:bg-amber-950/20' : undefined}
    >
      <span className="mb-1 block text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
        {label}
        {missing && (
          <span className="ml-2 rounded px-1.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--color-warn-bg)', color: 'var(--color-warn-ink)' }}>
            사진에서 못 읽음
          </span>
        )}
      </span>
      {hint && (
        <div className="mb-2 text-xs" style={{ color: 'var(--color-text-secondary)' }}>
          {hint}
        </div>
      )}
      {children}
    </div>
  );
}

const inputClass =
  'w-full rounded-lg border px-3 py-2 text-base focus:border-[var(--color-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/20';
const inputStyle: React.CSSProperties = {
  borderColor: 'var(--color-border)',
  backgroundColor: 'var(--color-bg-surface)',
  color: 'var(--color-text-primary)',
};

function TextInput({
  value,
  onChange,
  ariaLabel,
  placeholder,
  type = 'text',
  suffix,
  numeric,
  validate,
}: {
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
  placeholder?: string;
  type?: string;
  suffix?: string;
  numeric?: boolean;
  /** 주면 친 글자를 지우지 않고 그대로 보여 주며 틀린 까닭을 칸 아래에 쓴다. 틀린 값은 폼에 빈칸('')으로 싣는다 */
  validate?: (raw: string) => string | null;
}) {
  const [rejected, setRejected] = useState<string | null>(null);
  // 사진 자동 입력 등으로 폼 값이 채워지면 친 글자 대신 그 값을 보인다
  const shown = validate && rejected !== null && value === '' ? rejected : null;
  const error = shown === null ? null : validate!(shown);
  const display = shown ?? (numeric ? formatNumericInput(value, suffix) : value);
  const errId = useId();
  const row = (
    <div className="flex items-center gap-2">
      <input
        type={type}
        inputMode={numeric ? 'decimal' : undefined}
        aria-label={ariaLabel}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errId : undefined}
        value={display}
        onChange={(e) => {
          const raw = e.target.value;
          if (validate) {
            const bad = validate(raw);
            setRejected(bad ? raw : null);
            onChange(bad ? '' : raw.replace(/[^\d.,]/g, ''));
            return;
          }
          onChange(numeric ? raw.replace(/[^\d.,]/g, '') : raw);
        }}
        placeholder={placeholder}
        className={inputClass}
        style={inputStyle}
      />
      {suffix && (
        <span className="flex-shrink-0 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
          {suffix}
        </span>
      )}
    </div>
  );
  if (!validate) return row;
  return (
    <div>
      {row}
      {error && (
        <p id={errId} role="status" className="mt-1 text-xs" style={{ color: 'var(--color-danger-ink)' }}>
          {error}
        </p>
      )}
    </div>
  );
}

function Choice<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              active
                ? 'border-[var(--color-brand-border)] bg-[var(--color-brand-surface)]'
                : 'hover:border-[var(--grey-400)]'
            }`}
            style={
              active
                ? { color: 'var(--color-brand-ink)' }
                : { borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }
            }
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function CheckRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
        checked
          ? 'border-[var(--color-brand-border)] bg-[var(--color-brand-surface)]'
          : 'hover:border-[var(--grey-400)]'
      }`}
      style={checked ? undefined : { borderColor: 'var(--color-border)' }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-[var(--brand-500)]"
      />
      <span>
        <span className="block text-sm font-medium" style={{ color: 'var(--color-text-primary)' }}>
          {label}
        </span>
        {hint && (
          <span className="mt-0.5 block text-xs" style={{ color: 'var(--color-text-secondary)' }}>
            {hint}
          </span>
        )}
      </span>
    </label>
  );
}

function StatusBadge({ status }: { status: FindingStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span
      className="inline-block rounded-full px-2 py-0.5 text-[11px] font-bold"
      style={{ backgroundColor: s.bg, color: s.fg }}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

// ── 메인 컴포넌트 ─────────────────────────────────────────────────────

const noSubscribe = () => () => {};

export default function ContractCheckClient() {
  // 정적 화면이라 서버에서는 날짜를 모른다 — 보기 숫자는 브라우저에서 오늘 날짜로 채운다
  const today = useSyncExternalStore(noSubscribe, () => todayKST(), () => '');
  const examples = wageExamples(today);
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormState>(INITIAL);
  const [findings, setFindings] = useState<Finding[] | null>(null);
  const [amendMap, setAmendMap] = useState<Record<string, string>>({});
  // 사진 추출 결과: null이면 아직 업로드 안 함(하이라이트·배너 없음).
  const [extracted, setExtracted] = useState<{
    filled: Set<string>;
    notes: string[];
    warnings: string[];
  } | null>(null);

  const patch = (p: Partial<FormState>) => setForm((prev) => ({ ...prev, ...p }));

  /** 사진에서 못 읽은 항목인가 — 업로드한 뒤에만 하이라이트한다. */
  const miss = (key: string) => !!extracted && !extracted.filled.has(key);

  const onExtracted = (payload: unknown) => {
    const result = applyExtracted(payload);
    // 계약서에 없는 사업장 정보(상시 5인 이상)는 사진이 채우지 않으므로 이미 고른 값을 지킨다
    setForm((prev) => keepFormOnlyFields(prev, result.form));
    setExtracted({ filled: result.filled, notes: result.notes, warnings: result.warnings });
    setStep(1);
  };

  const runCheck = () => {
    try {
      const [contract] = normalize(buildContract(form));
      const sorted = sortFindings(checkContract(contract));
      setAmendMap(amendmentMap(contract, sorted));
      setFindings(sorted);
      setStep(5);
      recordBrowserToolUsage('contract-check', 'ok');
    } catch (error) {
      recordBrowserToolUsage('contract-check', 'error');
      throw error;
    }
  };

  const restart = () => {
    setFindings(null);
    setAmendMap({});
    setExtracted(null);
    setStep(1);
  };

  const counts = findings ? countByStatus(findings) : null;

  return (
    <div className="rounded-xl border border-[var(--color-border)] p-5">
      <div
        className="mb-5 flex items-start gap-2 rounded-lg bg-[var(--grey-100)] px-3 py-2 text-xs"
        style={{ color: 'var(--grey-700)' }}
      >
        <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-green-600" />
        <span className="leading-relaxed">
          입력하신 내용은 저장되지 않습니다. 이 화면에서 계산에만 쓰이고, 창을 닫으면 사라집니다.
          {/* 계약서 파일 자동 입력(외부 AI 전송)은 검토 전까지 닫는다 — @/lib/real-file-gate */}
          {REAL_FILE_INPUT && (
            <>
              <br />
              파일은 글자를 읽어내는 동안에만 서버를 거치고, 파일과 읽어낸 결과 모두 남기지 않습니다.
              <br />
              다만 파일은 통째로 전송되므로 <strong>이름·주민등록번호·주소는 가리고</strong> 올려 주세요.
            </>
          )}
        </span>
      </div>

      {REAL_FILE_INPUT && step < 5 && <PhotoUploadCard onExtracted={onExtracted} />}

      {extracted && step < 5 && (
        <div
          role="status"
          className="mb-5 rounded-lg px-3 py-2 text-xs leading-relaxed"
          style={{ backgroundColor: '#eff6ff', color: '#1e40af' }}
        >
          {extracted.filled.size === 0 ? (
            <span className="font-semibold">
              사진에서 인식된 항목이 없습니다. 더 밝고 선명한 사진으로 다시 시도하거나, 아래 폼에 직접
              입력해 주세요.
            </span>
          ) : (
            <span className="font-semibold">
              인식 결과를 확인·수정하세요 — 사진에서 읽은 값을 채워 두었습니다. 못 읽은 항목은
              「사진에서 못 읽음」으로 표시되니 직접 입력해 주세요.
            </span>
          )}
          {[...extracted.warnings, ...extracted.notes].map((m) => (
            <span key={m} className="mt-1 block">
              · {m}
            </span>
          ))}
        </div>
      )}

      <StepHeader current={step} />

      {step === 1 && (
        <div className="space-y-5">
          <Field missing={miss('periodType')} label="계약기간" hint="계약서에 적힌 기간 형태를 골라 주세요.">
            <Choice
              options={[
                { value: 'indefinite', label: '기간 정함 없음' },
                { value: 'fixed', label: '기간제(종료일 있음)' },
                { value: '', label: '모름·건너뛰기' },
              ]}
              value={form.periodType}
              onChange={(v) => patch({ periodType: v })}
            />
          </Field>
          <Field
            label="상시 근로자가 5명 이상인 사업장입니까?"
            hint="단시간 근로자의 초과근로 한도·가산 규정은 5명 이상 사업장에만 적용됩니다."
          >
            <Choice
              options={[
                { value: 'yes', label: '5명 이상' },
                { value: 'no', label: '4명 이하' },
                { value: '', label: '모름·건너뛰기' },
              ]}
              value={form.fivePlus}
              onChange={(v) => patch({ fivePlus: v })}
            />
          </Field>
          <Field
            label="근로자가 만 18세 미만입니까?"
            hint="만 18세 미만이면 근로시간 한도·야간근로 제한·친권자 동의서 같은 연소자 특칙을 함께 확인합니다."
          >
            <Choice
              options={[
                { value: 'no', label: '만 18세 이상' },
                { value: 'yes', label: '만 18세 미만' },
                { value: '', label: '모름·건너뛰기' },
              ]}
              value={form.minor}
              onChange={(v) => patch({ minor: v })}
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field missing={miss('startDate')} label="계약 시작일">
              <TextInput
                type="date"
                ariaLabel="계약 시작일"
                value={form.startDate}
                onChange={(v) => patch({ startDate: v })}
              />
            </Field>
            {form.periodType === 'fixed' && (
              <Field missing={miss('endDate')} label="계약 종료일">
                <TextInput
                  type="date"
                  ariaLabel="계약 종료일"
                  value={form.endDate}
                  onChange={(v) => patch({ endDate: v })}
                />
              </Field>
            )}
          </div>
          <Field missing={miss('probation')} label="수습 기간" hint="수습 중 임금을 깎는 약정이 있는지 확인합니다.">
            <Choice
              options={[
                { value: 'yes', label: '있음' },
                { value: 'no', label: '없음' },
                { value: '', label: '모름·건너뛰기' },
              ]}
              value={form.probation}
              onChange={(v) => patch({ probation: v })}
            />
          </Field>
          {form.probation === 'yes' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field missing={miss('probationMonths')} label="수습 개월 수">
                <TextInput
                  ariaLabel="수습 개월 수"
                  numeric
                  suffix="개월"
                  placeholder="예: 3"
                  value={form.probationMonths}
                  onChange={(v) => patch({ probationMonths: v })}
                />
              </Field>
              <Field missing={miss('probationRate')} label="수습 기간 임금 비율" hint="예: 90 (정상 임금의 90%를 지급)">
                <TextInput
                  ariaLabel="수습 기간 임금 비율"
                  numeric
                  suffix="%"
                  placeholder="예: 90"
                  value={form.probationRate}
                  onChange={(v) => patch({ probationRate: v })}
                />
              </Field>
            </div>
          )}
          <Field
            missing={miss('payType')}
            label="급여 형태"
            hint="시급 × 근로시간으로 정하는지, 월 고정급인지에 따라 최저임금 확인 방법이 다릅니다."
          >
            <Choice
              options={[
                { value: 'hourly', label: '시급제' },
                { value: 'monthly', label: '월급제' },
                { value: '', label: '모름·건너뛰기' },
              ]}
              value={form.payType}
              onChange={(v) => setForm((prev) => withPayType(prev, v))}
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field missing={miss('monthlyTotal')} label="월급여 총액" hint="세전 금액. 모르면 비워 두세요.">
              <TextInput
                ariaLabel="월급여 총액"
                numeric
                suffix="원"
                placeholder="예: 2,500,000"
                value={form.monthlyTotal}
                onChange={(v) => patch({ monthlyTotal: v })}
              />
            </Field>
            {form.payType === 'hourly' ? (
              <Field missing={miss('hourlyWage')} label="시급" hint="계약서에 적힌 1시간당 임금. 최저임금 확인에 씁니다.">
                <TextInput
                  ariaLabel="시급"
                  numeric
                  suffix="원"
                  placeholder={examples.hourly}
                  value={form.hourlyWage}
                  onChange={(v) => patch({ hourlyWage: v })}
                />
              </Field>
            ) : (
              <Field missing={miss('baseWage')} label="기본급" hint="수당을 뺀 기본급. 최저임금 확인에 씁니다.">
                <TextInput
                  ariaLabel="기본급"
                  numeric
                  suffix="원"
                  placeholder={examples.base}
                  value={form.baseWage}
                  onChange={(v) => patch({ baseWage: v })}
                />
              </Field>
            )}
            <Field
              missing={miss('basisHours')}
              label="월 산출시간 (선택)"
              hint={
                form.payType === 'hourly'
                  ? '「시급 × 월 87시간」처럼 적혀 있으면 그 시간. 없으면 비워 두세요.'
                  : '「통상시급 × 209시간」처럼 기본급 계산 시간이 적혀 있으면 입력. 없으면 비워 두세요.'
              }
            >
              <TextInput
                ariaLabel="월 산출시간"
                numeric
                suffix="시간"
                placeholder="예: 87"
                value={form.basisHours}
                onChange={(v) => patch({ basisHours: v })}
              />
            </Field>
          </div>
          {form.payType === 'hourly' && (
            <Field missing={miss('weeklyHolidayIncluded')} label="시급에 주휴수당이 포함돼 있다고 적혀 있습니까?">
              <Choice
                options={[
                  { value: 'yes', label: '포함' },
                  { value: 'no', label: '별도·미포함' },
                  { value: '', label: '표시 없음·모름' },
                ]}
                value={form.weeklyHolidayIncluded}
                onChange={(v) => patch({ weeklyHolidayIncluded: v })}
              />
            </Field>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field missing={miss('daysPerWeek')} label="주 근무일수">
              <TextInput
                ariaLabel="주 근무일수"
                numeric
                suffix="일"
                placeholder="예: 5"
                value={form.daysPerWeek}
                validate={daysPerWeekError}
                onChange={(v) => patch({ daysPerWeek: v })}
              />
            </Field>
            <Field missing={miss('workStart')} label="출근 시각">
              <TextInput
                type="time"
                ariaLabel="출근 시각"
                value={form.workStart}
                onChange={(v) => patch({ workStart: v })}
              />
            </Field>
            <Field missing={miss('workEnd')} label="퇴근 시각">
              <TextInput
                type="time"
                ariaLabel="퇴근 시각"
                value={form.workEnd}
                onChange={(v) => patch({ workEnd: v })}
              />
            </Field>
          </div>
          <CheckRow
            checked={form.hasVariants}
            onChange={(v) => patch({ hasVariants: v })}
            label="요일에 따라 근무시간이 다른 날이 있습니다"
            hint="예: 금요일만 단축 근무"
          />
          {form.hasVariants && (
            <div className="space-y-3 rounded-xl border border-dashed p-3" style={{ borderColor: 'var(--color-border)' }}>
              {form.variants.map((v, i) => (
                <div key={i} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <TextInput
                    ariaLabel={`다른 근무 주당 일수 ${i + 1}`}
                    numeric
                    suffix="일/주"
                    placeholder="주당 며칠"
                    value={v.perWeek}
                    onChange={(val) =>
                      patch({ variants: form.variants.map((x, j) => (j === i ? { ...x, perWeek: val } : x)) })
                    }
                  />
                  <TextInput
                    type="time"
                    ariaLabel={`다른 근무 출근 시각 ${i + 1}`}
                    value={v.start}
                    onChange={(val) =>
                      patch({ variants: form.variants.map((x, j) => (j === i ? { ...x, start: val } : x)) })
                    }
                  />
                  <TextInput
                    type="time"
                    ariaLabel={`다른 근무 퇴근 시각 ${i + 1}`}
                    value={v.end}
                    onChange={(val) =>
                      patch({ variants: form.variants.map((x, j) => (j === i ? { ...x, end: val } : x)) })
                    }
                  />
                </div>
              ))}
              <button
                type="button"
                className="text-sm font-semibold text-[var(--color-brand-ink)] hover:underline"
                onClick={() => patch({ variants: [...form.variants, { perWeek: '', start: '', end: '' }] })}
              >
                + 근무 형태 추가
              </button>
            </div>
          )}
          <Field missing={miss('breakMinutes')} label="하루 휴게시간" hint="점심시간 등 쉬는 시간의 하루 합계(분). 4시간 근무당 30분 이상이 법정 기준입니다.">
            <TextInput
              ariaLabel="하루 휴게시간"
              numeric
              suffix="분"
              placeholder="예: 60"
              value={form.breakMinutes}
              onChange={(v) => patch({ breakMinutes: v })}
            />
          </Field>
          <Field missing={miss('nightWork')} label="야간근무(22시~06시)가 있습니까?">
            <Choice
              options={[
                { value: 'yes', label: '있음' },
                { value: 'no', label: '없음' },
                { value: '', label: '모름·건너뛰기' },
              ]}
              value={form.nightWork}
              onChange={(v) => patch({ nightWork: v })}
            />
          </Field>
          <CheckRow
            checked={form.hasDaily}
            onChange={(v) => patch({ hasDaily: v })}
            label="주 40시간 미만 단시간 근로이고, 계약서에 요일별 근무시간이 따로 적혀 있습니다"
            hint="적혀 있는 요일별 시간을 그대로 입력하면 초과근로 확인에 씁니다."
          />
          {form.hasDaily && (
            <div className="space-y-3 rounded-xl border border-dashed p-3" style={{ borderColor: 'var(--color-border)' }}>
              {form.daily.map((d, i) => (
                <div key={i} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <TextInput
                    ariaLabel={`근로일 ${i + 1}`}
                    placeholder="요일 (예: 월)"
                    value={d.day}
                    onChange={(val) => patch({ daily: form.daily.map((x, j) => (j === i ? { ...x, day: val } : x)) })}
                  />
                  <TextInput
                    type="time"
                    ariaLabel={`근로일 ${i + 1} 시작`}
                    value={d.start}
                    onChange={(val) => patch({ daily: form.daily.map((x, j) => (j === i ? { ...x, start: val } : x)) })}
                  />
                  <TextInput
                    type="time"
                    ariaLabel={`근로일 ${i + 1} 종료`}
                    value={d.end}
                    onChange={(val) => patch({ daily: form.daily.map((x, j) => (j === i ? { ...x, end: val } : x)) })}
                  />
                </div>
              ))}
              <button
                type="button"
                className="text-sm font-semibold text-[var(--color-brand-ink)] hover:underline"
                onClick={() => patch({ daily: [...form.daily, { day: '', start: '', end: '' }] })}
              >
                + 근로일 추가
              </button>
            </div>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field missing={miss('otAmount')} label="연장수당 금액(월)" hint="계약서에 고정 연장수당이 있으면 입력. 없으면 비워 두세요.">
              <TextInput
                ariaLabel="연장수당 금액"
                numeric
                suffix="원"
                value={form.otAmount}
                onChange={(v) => patch({ otAmount: v })}
              />
            </Field>
            <Field missing={miss('otHours')} label="연장근로 환산시간(월)" hint="계약서에 적힌 시간 (예: 20). 모르면 비워 두세요.">
              <TextInput
                ariaLabel="연장근로 환산시간"
                numeric
                suffix="시간"
                value={form.otHours}
                onChange={(v) => patch({ otHours: v })}
              />
            </Field>
            <Field missing={miss('holidayExtra')} label="휴일·추가수당 금액(월)">
              <TextInput
                ariaLabel="휴일 추가수당 금액"
                numeric
                suffix="원"
                value={form.holidayExtra}
                onChange={(v) => patch({ holidayExtra: v })}
              />
            </Field>
            <Field missing={miss('annualLeavePay')} label="연차수당 금액(월)">
              <TextInput
                ariaLabel="연차수당 금액"
                numeric
                suffix="원"
                value={form.annualLeavePay}
                onChange={(v) => patch({ annualLeavePay: v })}
              />
            </Field>
            <Field
              missing={miss('weeklyHolidayPay')}
              label="주휴수당 금액(월)"
              hint="임금 항목에 주휴수당이 따로 적혀 있으면 입력. 없으면 비워 두세요."
            >
              <TextInput
                ariaLabel="주휴수당 금액"
                numeric
                suffix="원"
                value={form.weeklyHolidayPay}
                onChange={(v) => patch({ weeklyHolidayPay: v })}
              />
            </Field>
          </div>
          <CheckRow
            checked={form.basisWritten}
            onChange={(v) => patch({ basisWritten: v })}
            label="각 임금 항목의 계산방법(산출근거)이 계약서에 적혀 있습니다"
            hint='예: "기본급 = 시급 × 209시간" 같은 산식이 있는 경우'
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field missing={miss('payday')} label="임금 지급일" hint='예: "매월 10일"'>
              <TextInput
                ariaLabel="임금 지급일"
                placeholder="예: 매월 10일"
                value={form.payday}
                onChange={(v) => patch({ payday: v })}
              />
            </Field>
            <Field missing={miss('paymentMethod')} label="지급 방법">
              <Choice
                options={[
                  { value: '계좌이체', label: '계좌이체' },
                  { value: '현금', label: '현금' },
                  { value: '', label: '모름·건너뛰기' },
                ]}
                value={form.paymentMethod}
                onChange={(v) => patch({ paymentMethod: v })}
              />
            </Field>
          </div>
          <Field missing={miss('weeklyRest')} label="주휴일(유급 휴일)이 계약서에 어떻게 적혀 있습니까?">
            <Choice
              options={[
                { value: 'specified', label: '요일까지 특정됨 (예: 일요일)' },
                { value: 'unspecified', label: '조항은 있으나 요일 미특정' },
                { value: '', label: '없음·모름' },
              ]}
              value={form.weeklyRest}
              onChange={(v) => patch({ weeklyRest: v })}
            />
          </Field>
          <div className="space-y-3">
            <CheckRow
              checked={form.annualLeaveClause}
              onChange={(v) => patch({ annualLeaveClause: v })}
              label="연차유급휴가 조항이 계약서에 있습니다"
            />
            <CheckRow
              checked={form.jobWritten}
              onChange={(v) => patch({ jobWritten: v })}
              label="일하는 장소와 담당 업무가 계약서에 적혀 있습니다"
            />
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3">
          <p className="text-sm" style={{ color: 'var(--color-text-secondary)' }}>
            계약서에 아래와 같은 조항이 있으면 체크해 주세요. 하나도 없으면 그대로 결과를 확인하면 됩니다.
          </p>
          {CLAUSE_ITEMS.map((c) => (
            <CheckRow
              key={c.tag}
              checked={!!form.clauses[c.tag]}
              onChange={(v) => patch({ clauses: { ...form.clauses, [c.tag]: v } })}
              label={c.label}
              hint={c.hint}
            />
          ))}
        </div>
      )}

      {step === 5 && findings && counts && (
        <div id="cc-print-area">
          <style>{`@media print {
            body * { visibility: hidden; }
            #cc-print-area, #cc-print-area * { visibility: visible; }
            #cc-print-area { position: absolute; left: 0; top: 0; width: 100%; padding: 16px; }
            #cc-print-area .print-hide { display: none !important; }
          }`}</style>
          <h2 className="t-h4 mb-3" style={{ color: 'var(--color-text-primary)' }}>
            점검 결과
          </h2>
          <div className="mb-5 flex flex-wrap gap-2 text-sm font-semibold">
            {/* 집계 칩은 아래 항목별 StatusBadge와 같은 4변형이다 — 같은 표를 쓴다(같은 화면에서 색이 갈리면 안 된다) */}
            {STATUS_CHIP_ORDER.map((status) => (
              <span
                key={status}
                className="rounded-lg px-3 py-1.5"
                style={{ backgroundColor: STATUS_STYLE[status].bg, color: STATUS_STYLE[status].fg }}
              >
                {STATUS_LABEL[status]} {counts[status]}
              </span>
            ))}
          </div>
          <ul className="space-y-2">
            {findings.map((f) => (
              <li
                key={f.rule_code}
                className="rounded-xl border p-3"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <StatusBadge status={f.status} />
                  <span className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                    {ruleName(f.rule_code)}
                  </span>
                  {f.statute && (
                    <span className="text-xs" style={{ color: 'var(--color-text-tertiary)' }}>
                      {f.statute}
                    </span>
                  )}
                </div>
                {f.detail && (
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                    {detailText(f)}
                  </p>
                )}
                {amendMap[f.rule_code] && (
                  <p
                    className="mt-2 rounded-md bg-[var(--grey-100)] p-2 text-xs leading-relaxed"
                    style={{ color: 'var(--grey-700)' }}
                  >
                    <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                      수정 방향:{' '}
                    </span>
                    {amendMap[f.rule_code]}
                  </p>
                )}
              </li>
            ))}
          </ul>

          <div className="print-hide mt-6 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/contact"
              className="flex-1 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-5 py-2.5 text-[15px] font-semibold transition-[background-color,transform] hover:-translate-y-px bg-[var(--color-brand-solid)] text-[#191f28] hover:bg-[var(--brand-500)]"
            >
              전문가에게 계약서 검토 요청
            </Link>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-5 py-2.5 text-[15px] font-semibold transition-[background-color,transform] hover:-translate-y-px border border-[var(--color-border)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] hover:bg-[var(--grey-100)]"
              style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
            >
              <Printer className="h-4 w-4" />
              결과 인쇄
            </button>
          </div>

          <p className="mt-4 text-xs leading-relaxed" style={{ color: 'var(--color-text-tertiary)' }}>
            {RESULT_DISCLAIMER}
          </p>
        </div>
      )}

      <div className="mt-6 flex items-center justify-between">
        {step > 1 && step < 5 ? (
          <button
            type="button"
            onClick={() => setStep(step - 1)}
            className="rounded-lg border px-4 py-2 text-sm font-semibold hover:border-[var(--grey-400)]"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
          >
            이전
          </button>
        ) : (
          <span />
        )}
        {step < 4 && (
          <button
            type="button"
            onClick={() => setStep(step + 1)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-5 py-2.5 text-[15px] font-semibold transition-[background-color,transform] hover:-translate-y-px bg-[var(--color-brand-solid)] text-[#191f28] hover:bg-[var(--brand-500)]"
          >
            다음
          </button>
        )}
        {step === 4 && (
          <button
            type="button"
            onClick={runCheck}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-5 py-2.5 text-[15px] font-semibold transition-[background-color,transform] hover:-translate-y-px bg-[var(--color-brand-solid)] text-[#191f28] hover:bg-[var(--brand-500)]"
          >
            결과 보기
          </button>
        )}
        {step === 5 && (
          <button
            type="button"
            onClick={restart}
            className="rounded-lg border px-4 py-2 text-sm font-semibold hover:border-[var(--grey-400)]"
            style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
          >
            다시 입력하기
          </button>
        )}
      </div>
    </div>
  );
}
