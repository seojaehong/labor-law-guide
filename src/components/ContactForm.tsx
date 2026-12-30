'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Send, CheckCircle } from 'lucide-react';
import { RETENTION } from '@/lib/privacy-retention';

/** 처리방침 2절 「문의 메일」 보유기간 — 한쪽만 고치지 않게 같은 표에서 읽는다 */
const INQUIRY_RETENTION = RETENTION.find((r) => r.item === '문의 메일')!.period;

export default function ContactForm() {
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [acknowledgement, setAcknowledgement] = useState('not_requested');
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError('');

    const form = e.currentTarget;
    const data = Object.fromEntries(new FormData(form));

    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });

      if (res.ok) {
        const result = await res.json().catch(() => null);
        setAcknowledgement(result?.acknowledgement ?? 'unknown');
        setSubmitted(true);
      } else {
        const result = await res.json();
        setError(result.error || '전송에 실패했습니다.');
      }
    } catch {
      setError('네트워크 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <CheckCircle size={48} style={{ color: 'var(--color-accent)' }} />
        <h2 className="t-h3">문의가 접수되었습니다</h2>
        <p style={{ color: 'var(--color-text-secondary)' }}>빠른 시일 내에 연락드리겠습니다.</p>
        {acknowledgement === 'accepted' && <p className="text-sm" style={{ color: 'var(--grey-400)' }}>접수 확인 메일 발송이 요청되었습니다. 수신함 또는 스팸함을 확인해주세요.</p>}
        {acknowledgement === 'failed' && <p className="text-sm" style={{ color: 'var(--grey-400)' }}>문의는 접수되었으나 확인 메일을 보내지 못했습니다. 다시 접수할 필요는 없습니다.</p>}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="contact-name" className="mb-1 block text-sm font-medium" style={{ color: 'var(--grey-700)' }}>이름 *</label>
          <input id="contact-name" name="name" required autoComplete="name" placeholder="이름" className="min-h-[44px] w-full rounded-lg border px-4 py-2.5 text-[16px] outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] focus-visible:outline-offset-2 focus:border-[var(--color-accent)]" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }} />
        </div>
        <div>
          <label htmlFor="contact-phone" className="mb-1 block text-sm font-medium" style={{ color: 'var(--grey-700)' }}>연락처 *</label>
          <input id="contact-phone" name="phone" type="tel" required autoComplete="tel" placeholder="휴대전화 또는 유선번호" className="min-h-[44px] w-full rounded-lg border px-4 py-2.5 text-[16px] outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] focus-visible:outline-offset-2 focus:border-[var(--color-accent)]" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }} />
        </div>
      </div>
      <div>
        <label htmlFor="contact-email" className="mb-1 block text-sm font-medium" style={{ color: 'var(--grey-700)' }}>이메일 (자동 회신용)</label>
        <input id="contact-email" name="email" type="email" autoComplete="email" className="min-h-[44px] w-full rounded-lg border px-4 py-2.5 text-[16px] outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] focus-visible:outline-offset-2 focus:border-[var(--color-accent)]" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }} placeholder="입력하시면 접수 확인 메일을 보내드립니다" />
      </div>
      <div>
        <label htmlFor="contact-type" className="mb-1 block text-sm font-medium" style={{ color: 'var(--grey-700)' }}>문의 유형</label>
        <select id="contact-type" name="type" className="min-h-[44px] w-full rounded-lg border px-4 py-2.5 text-[16px] outline-none focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] focus-visible:outline-offset-2" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }}>
          <option>오류 제보</option>
          <option>기능 제안</option>
          <option>기타</option>
        </select>
      </div>
      <div>
        <label htmlFor="contact-message" className="mb-1 block text-sm font-medium" style={{ color: 'var(--grey-700)' }}>문의 내용 *</label>
        <textarea id="contact-message" name="message" required rows={6} className="min-h-[44px] w-full rounded-lg border px-4 py-2.5 text-[16px] outline-none transition-colors focus-visible:outline-2 focus-visible:outline-[var(--color-accent)] focus-visible:outline-offset-2 focus:border-[var(--color-accent)]" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }} placeholder="문제가 생긴 페이지 주소, 입력한 값과 화면에 나온 결과, 제안하고 싶은 기능이나 제휴 내용을 적어 주세요." />
      </div>

      {error && <p className="text-sm" style={{ color: '#dc2626' }}>{error}</p>}

      {/* 개인정보 수집·이용 안내 — 값은 처리방침(/privacy) 1·2절과 같다. 처리방침이 동의 체크를 두지 않으므로 체크칸은 없다 */}
      <p id="contact-privacy" className="text-xs leading-relaxed" style={{ color: 'var(--grey-700)' }}>
        수집 항목: 이름, 연락처, 이메일, 문의 내용 · 목적: 문의 회신 · 보유기간: {INQUIRY_RETENTION} ·{' '}
        <Link href="/privacy" className="underline underline-offset-2">개인정보 처리방침</Link>
      </p>

      <button
        type="submit"
        aria-describedby="contact-privacy"
        disabled={loading}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-5 py-2.5 text-[15px] font-semibold text-[var(--color-on-accent-ink)] transition-transform hover:-translate-y-px"
        style={{ backgroundColor: loading ? 'var(--grey-400)' : 'var(--color-accent-ink)' }}
      >
        <Send size={16} />
        {loading ? '전송 중...' : '문의하기'}
      </button>
    </form>
  );
}
