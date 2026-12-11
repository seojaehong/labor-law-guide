'use client';

import { useEffect, useState } from 'react';
import { Mail, Check, AlertCircle } from 'lucide-react';
import { captureFirstTouch, readFirstTouch } from '@/lib/first-touch';
import type { SubscribeSource } from '@/lib/subscribe-sources';

interface SubscribeFormProps {
  source: SubscribeSource;
  sourceSlug?: string;
  variant?: 'compact' | 'full';
  /** 성공했을 때 한 번 불린다. 안내 창이 「이 사람은 구독했다」를 기억하는 데 쓴다. */
  onSuccess?: () => void;
}

const CONSENT_TEXT =
  '일의 무늬가 보내는 「오늘의 일」(매일 아침 9시 발송) 수신에 동의합니다. 메일 하단의 해지 버튼을 한 번만 눌러도 즉시 해지돼요.';

export default function SubscribeForm({ source, sourceSlug, variant = 'full', onSuccess }: SubscribeFormProps) {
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
      setError('수신 동의에 체크해야 신청할 수 있습니다.');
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
      setStatus('success');
      setEmail('');
      setConsent(false);
      onSuccess?.();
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
          {isCompact ? '노동법 인사이트 뉴스레터' : '매일 아침, 노동뉴스 핵심만 받아보세요'}
        </h3>
      </div>
      <p
        className={`${isCompact ? 'text-[12px] mb-3' : 'text-[13px] sm:text-[14px] mb-4 leading-relaxed'}`}
        style={{ color: 'var(--color-text-secondary)' }}
      >
        {isCompact
          ? '매일 아침 9시 — 어제 노동 뉴스와 실무 영향을 5분 안에.'
          : '평일 매일 KST 09:00 — 어제 발생한 노동 이슈, 새 행정해석, 핵심 판례 1건을 5분 안에 파악할 수 있게 정리해서 보내드립니다. 언제든 1초 해지.'}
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

      <label className="mt-3 flex min-h-[44px] items-center gap-2 text-[11px] cursor-pointer" style={{ color: 'var(--color-text-secondary)' }}>
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-0.5 cursor-pointer"
        />
        <span>{CONSENT_TEXT}</span>
      </label>

      {error && (
        <div className="mt-2 flex items-start gap-1.5 text-[11px]" style={{ color: '#dc2626' }}>
          <AlertCircle size={12} style={{ marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}
    </form>
  );
}
