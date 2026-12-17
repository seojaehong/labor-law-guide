'use client';

import { useState } from 'react';
import { Check, ChevronDown, ClipboardCopy } from 'lucide-react';
import { copyRich } from '@/lib/laws/format';
import {
  buildNewYearAiPrompt, presentationGuide, PROMPT_TARGETS,
  type CompanyInfo, type PromptSource, type PromptTarget,
} from '@/lib/laws/newyear-ai-prompt';
import { NEWYEAR_PROMO } from '@/lib/laws/newyear-promo';
import { useNewYearPromo } from '@/lib/laws/use-newyear-promo';

const fields = [
  { key: 'industry', label: '업종', example: '예) 제조업' },
  { key: 'headcount', label: '상시 근로자 수', example: '예) 35명' },
  { key: 'rules', label: '기존 규정·관행', example: '예) 시차 출퇴근제 운영' },
] as const;

export default function AiPromptPanel(source: PromptSource) {
  const active = useNewYearPromo();
  const [target, setTarget] = useState<PromptTarget>('client');
  const [client, setClient] = useState<CompanyInfo>({});
  const [internal, setInternal] = useState<CompanyInfo>({});
  const [result, setResult] = useState<'idle' | 'copying' | 'copied' | 'error'>('idle');

  if (!active || source.year !== NEWYEAR_PROMO.year || !source.model.items.length) return null;
  const guide = presentationGuide(target, source.year);
  const company = target === 'client' ? client : internal;
  const setCompany = target === 'client' ? setClient : setInternal;
  const summary = [company.industry?.trim(), company.headcount?.trim()].filter(Boolean).join(' · ')
    || (company.rules?.trim() ? '기존 규정·관행' : '');

  async function copy() {
    setResult('copying');
    const ok = await copyRich(buildNewYearAiPrompt(target, source, company));
    setResult(ok ? 'copied' : 'error');
  }

  return (
    <section aria-labelledby="ny-ai-title" className="ny-card mb-6">
      <h2 id="ny-ai-title">AI에게 맡기기</h2>
      <p className="mt-1 text-sm text-[var(--lr-body)]">
        프롬프트에 핵심 개정 {source.model.items.length}건과 출처가 담겨요.
      </p>
      <fieldset className="mt-4 grid min-w-0 grid-cols-2 gap-2 max-[370px]:grid-cols-1 md:grid-cols-4" disabled={result === 'copying'}>
        <legend className="sr-only">만들 파일</legend>
        {PROMPT_TARGETS.map(({ id, label, description }) => (
          <label key={id} className="min-h-11 cursor-pointer max-[370px]:flex max-[370px]:items-center max-[370px]:justify-between max-[370px]:gap-2 max-[370px]:p-2 rounded-xl border border-[var(--lr-hair)] p-3
            hover:bg-[var(--lr-soft)] has-checked:border-[var(--lr-link-deep)] has-checked:bg-[var(--lr-link-soft)]
            has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[var(--lr-link)]">
            <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold">
              <input type="radio" name="ny-ai-target" value={id} checked={target === id}
                className="size-4 shrink-0 accent-[var(--lr-link-deep)]"
                onChange={() => { setTarget(id); setResult('idle'); }} />
              {label}
            </span>
            <span className="mt-1 block text-xs max-[370px]:mt-0 max-[370px]:text-right text-[var(--grey-700)]">{description}</span>
          </label>
        ))}
      </fieldset>
      <details className="group my-2">
        <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-1.5 rounded text-sm font-medium">
          {target === 'client' ? '고객사' : '우리 회사'} 정보 입력
          <span className="text-[var(--lr-body)]">(선택)</span>
          <ChevronDown size={16} aria-hidden className="group-open:rotate-180" />
          {summary && <span className="wrap-anywhere text-[var(--lr-link-deep)] group-open:hidden">{summary} 입력됨</span>}
        </summary>
        <div className="grid gap-3 pb-3 sm:grid-cols-[1fr_1fr_1.5fr]">
          {fields.map(({ key, label, example }) => (
            <label key={key} className="text-sm font-medium">
              {label}
              <input type="text" value={company[key] ?? ''} placeholder={example} autoComplete="off"
                disabled={result === 'copying'} maxLength={key === 'rules' ? 200 : 60}
                className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-[var(--color-control-border)] px-3 text-base font-normal focus:border-[var(--lr-link)] focus:ring-2 focus:ring-[var(--lr-link)]/20"
                onChange={event => { setCompany({ ...company, [key]: event.target.value }); setResult('idle'); }} />
            </label>
          ))}
        </div>
      </details>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <button type="button" className="lr-btn justify-center disabled:cursor-wait! disabled:opacity-60" onClick={copy} disabled={result === 'copying'}>
          {result === 'copied' ? <Check size={16} aria-hidden /> : <ClipboardCopy size={16} aria-hidden />}
          {result === 'copying' ? '복사 중…' : '프롬프트 복사'}
        </button>
        <p role="status" className="text-sm">
          {result === 'copied' && <strong className="text-[var(--lr-link-deep)]">복사됨 · </strong>}
          {result === 'copying' && '프롬프트를 복사 중입니다.'}
          {result === 'error' && '자동 복사가 안 돼요. 아래 글을 직접 복사해 주세요.'}
          {(result === 'idle' || result === 'copied') && 'ChatGPT·Claude·Gemini에 붙여 넣으세요.'}
        </p>
      </div>
      {result === 'error' && (
        <textarea readOnly aria-label="직접 복사할 프롬프트" rows={5} onFocus={event => event.target.select()}
          className="mt-3 w-full rounded-lg border p-3 text-sm" value={buildNewYearAiPrompt(target, source, company)} />
      )}
      {guide && <p className="mt-3 text-sm text-[var(--lr-body)]">{guide}</p>}
    </section>
  );
}
