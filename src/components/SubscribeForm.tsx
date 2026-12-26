'use client';

import { useEffect, useRef, useState } from 'react';
import { Mail, Check, AlertCircle } from 'lucide-react';
import { captureFirstTouch, readFirstTouch } from '@/lib/first-touch';
import { rememberSubscribePrompt, SUBSCRIBED_EVENT } from '@/lib/subscribe-prompt';
import type { SubscribeSource } from '@/lib/subscribe-sources';

interface SubscribeFormProps {
  source: SubscribeSource;
  sourceSlug?: string;
  variant?: 'compact' | 'full';
}

// 🔴 2026-12-09. 재홍님 「조금더 가시성 있고 쉽게」(12/08).
//   종전 동의 문구는 11px 한 덩이에 동의 + 해지 안내가 같이 들어 있었다 — 상자 안에서
//   **가장 작은 글씨가 유일한 필수 행동**이었다. 체크를 안 하면 버튼을 눌러도 거절되는데
//   거절 이유도 같은 크기로 그 아래 붙었다. 동의는 한 줄로 끊어 크기를 올리고
//   해지 안내는 보조줄로 내린다. **동의 자체는 그대로 받는다** — 수신 동의를 없애는 것은
//   법률 판단(광고성 정보 여부)이 필요해 재홍님 몫으로 올렸다.
// 🔴 DB `subscribers.consent_text` 에 이 문자열이 그대로 쌓인다. 바꾸면 그 뒤 가입분만
//   새 문구로 남는다 — **과거분은 고치지 않는다.** 받은 문구를 사후에 바꾸면 증거가 아니다.
// 🔴 「한 번 누르면 즉시」라고 쓰지 않는다. 메일 클라이언트의 해지 버튼은
//   List-Unsubscribe-Post 로 한 번에 끊기지만 **본문 링크는 확인 페이지를 한 번 거친다**
//   (GET 은 /newsletter/unsubscribe 로 보내고 POST 에서만 해지한다 — 보안 스캐너가
//   링크를 미리 열어 해지시키는 것을 막는 설계다). 둘 다 맞는 문장으로 적는다.
const CONSENT_TEXT =
  '일의 무늬가 보내는 「오늘의 일」 뉴스레터를 이메일로 받는 데 동의합니다.';
const CONSENT_NOTE = '메일 하단의 해지 링크로 언제든 구독을 해지할 수 있습니다.';

export default function SubscribeForm({ source, sourceSlug, variant = 'full' }: SubscribeFormProps) {
  const consentRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [error, setError] = useState('');

  // 세션의 첫 유입 경로를 잡아 둔다. 이미 잡혀 있으면 아무 일도 하지 않는다.
  // 폼이 떠 있는 페이지가 첫 페이지가 아니어도, 그 세션에서 한 번은 여기를 지난다.
  useEffect(() => {
    captureFirstTouch();
  }, []);

  const isCompact = variant === 'compact';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!consent) {
      setError('수신 동의에 체크한 뒤 구독 버튼을 눌러 주세요.');
      consentRef.current?.focus();   // 거절만 하고 어디를 고쳐야 하는지 안 보여주면 사람이 떠난다
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('이메일 형식이 올바르지 않습니다.');
      return;
    }

    setStatus('loading');
    try {
      const r = await fetch('/api/subscribers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          source,
          source_slug: sourceSlug || null,
          consent_text: CONSENT_TEXT,
          ...readFirstTouch(),
        }),
      });
      const data = await r.json();
      if (!r.ok) {
        setStatus('error');
        setError(data.error || '신청에 실패했습니다.');
        return;
      }
      rememberSubscribePrompt(true);
      window.dispatchEvent(new CustomEvent(SUBSCRIBED_EVENT, { detail: source }));
      setStatus('success');
      setEmail('');
      setConsent(false);
    } catch {
      setStatus('error');
      setError('네트워크 오류가 발생했습니다.');
    }
  }

  if (status === 'success') {
    return (
      <div
        className="flex items-start gap-3 rounded-xl border p-4"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }}
      >
        <Check size={20} style={{ color: '#16a34a', marginTop: 2 }} />
        <div>
          <p className="text-[14px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            구독 신청이 완료됐습니다.
          </p>
          <p className="mt-1 text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
            받은편지함이나 스팸함에서 확인해 주세요.
          </p>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`rounded-xl border ${isCompact ? 'p-5' : 'p-6 sm:p-7'}`}
      style={{
        borderColor: isCompact ? 'var(--color-border)' : 'var(--color-accent)',
        borderWidth: '1px', // §5.3 카드 보더는 1px 단일 — 강조는 굵기가 아니라 색(--color-accent)으로
        backgroundColor: isCompact ? 'var(--color-bg-surface)' : 'var(--color-accent-soft, #fff8e6)',
      }}
    >
      <div className={`flex items-center gap-2 ${isCompact ? 'mb-2' : 'mb-3'}`}>
        <Mail size={isCompact ? 16 : 20} style={{ color: 'var(--color-accent)' }} />
        <h3
          className={`font-bold ${isCompact ? 'text-[14px]' : 'text-[17px] sm:text-[18px]'}`}
          style={{ color: 'var(--color-text-primary)' }}
        >
          {isCompact ? '「오늘의 일」 뉴스레터' : '노동뉴스 핵심만 메일로 받아보세요'}
        </h3>
      </div>
      <p
        className={`${isCompact ? 'text-[12px] mb-3' : 'text-[13px] sm:text-[14px] mb-4 leading-relaxed'}`}
        style={{ color: 'var(--color-text-secondary)' }}
      >
        {isCompact
          ? '주요 노동 이슈와 실무에 미치는 영향을 정리해 드립니다.'
          : '주요 노동 이슈와 법령·판례 동향을 정리해 드립니다. 무료이며 언제든 해지할 수 있습니다.'}
      </p>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="example@email.com"
          aria-label="이메일 주소"
          required
          disabled={status === 'loading'}
          className={`flex-1 rounded-lg border outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] focus-visible:outline-offset-2 focus:border-[var(--color-accent)] ${
            isCompact ? 'px-3 py-2 text-[13px]' : 'px-4 py-3 text-[14px]'
          }`}
          style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
        />
        <button
          type="submit"
          disabled={status === 'loading'}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-5 py-2.5 text-[15px] font-semibold transition-[background-color,transform] hover:-translate-y-px bg-[var(--color-accent-ink)] text-[var(--color-on-accent-ink)] hover:bg-[var(--color-accent-ink-hover)] disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {status === 'loading' ? '전송 중...' : isCompact ? '구독하기' : '무료 구독하기'}
        </button>
      </div>

      <label className="mt-3 flex min-h-[44px] cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          ref={consentRef}
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-[3px] h-[18px] w-[18px] shrink-0 cursor-pointer accent-[var(--color-accent-ink)]"
        />
        <span className="leading-snug">
          <span className="block text-[13px] font-medium" style={{ color: 'var(--color-text-primary)' }}>
            {CONSENT_TEXT}
          </span>
          <span className="mt-0.5 block text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
            {CONSENT_NOTE}
          </span>
        </span>
      </label>

      {error && (
        <div className="mt-2 flex items-start gap-1.5 text-[13px] font-medium" role="alert" style={{ color: '#dc2626' }}>
          <AlertCircle size={14} style={{ marginTop: 2 }} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
    </form>
  );
}
