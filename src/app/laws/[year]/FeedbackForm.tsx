'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Send } from 'lucide-react';
import { FEEDBACK_MAX, PAGE_FEEDBACK } from '@/lib/laws/feedback';
import { RETENTION } from '@/lib/privacy-retention';

/** 처리방침 2절 「문의 메일」 보유기간 — 의견도 같은 메일함으로 간다 */
const KEEP = RETENTION.find(r => r.item === '문의 메일')!.period;

type Props = {
  year: number;
  items: { id: string; title: string }[];
  item: string;
  onItem: (id: string) => void;
};

export default function FeedbackForm({ year, items, item, onItem }: Props) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setState('sending');
    setError('');
    try {
      const response = await fetch('/api/laws/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, item, message: data.get('message'), email: data.get('email') }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setError(result?.error ?? '의견을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.');
        setState('idle');
        return;
      }
      form.reset();
      setState('sent');
    } catch {
      setError('네트워크 오류로 의견을 보내지 못했습니다.');
      setState('idle');
    }
  }

  return (
    <section id="feedback" className="ny-feedback" aria-labelledby="ny-feedback-title">
      <h2 id="ny-feedback-title">틀리거나 빠진 내용 알려 주기</h2>
      <p>내용만 적으면 보낼 수 있습니다. 이름, 전화번호, 사건 당사자 정보는 적지 마세요.</p>
      {/* 스크립트가 뜨기 전에 눌러도 내용이 주소창에 붙지 않게 post 로 둔다 */}
      <form method="post" onSubmit={submit} onChange={() => { if (state === 'sent') setState('idle'); }}>
        <label htmlFor="ny-feedback-item">항목</label>
        <select id="ny-feedback-item" value={item} onChange={event => onItem(event.target.value)}>
          <option value="">{PAGE_FEEDBACK}</option>
          {items.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
        <label htmlFor="ny-feedback-message">의견 내용(필수)</label>
        <textarea id="ny-feedback-message" name="message" required maxLength={FEEDBACK_MAX} rows={4}
          placeholder="예: 과태료 금액이 시행령과 다릅니다. 빠진 개정이 있습니다." />
        <label htmlFor="ny-feedback-email">이메일(답을 받고 싶을 때만)</label>
        <input id="ny-feedback-email" name="email" type="email" maxLength={254} autoComplete="email" />
        <p id="ny-feedback-privacy" className="ny-feedback-note">
          수집 항목: 의견 내용, 적은 경우 이메일 · 목적: 내용 확인과 답변 · 보유기간: {KEEP} ·{' '}
          <Link href="/privacy">개인정보 처리방침</Link>
        </p>
        {error && <p role="alert" className="ny-feedback-error">{error}</p>}
        {state === 'sent' && <p role="status" className="ny-feedback-sent">의견을 보냈습니다. 원문과 맞춰 보고 고치겠습니다.</p>}
        <button type="submit" className="lr-btn" disabled={state === 'sending'} aria-describedby="ny-feedback-privacy">
          <Send size={16} aria-hidden />{state === 'sending' ? '보내는 중…' : '의견 보내기'}
        </button>
      </form>
    </section>
  );
}
