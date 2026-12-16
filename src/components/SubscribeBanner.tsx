'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import SubscribeForm from './SubscribeForm';
import { captureFirstTouch } from '@/lib/first-touch';

export default function SubscribeBanner({ onClose }: { onClose: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const formBox = useRef<HTMLDivElement>(null);

  // 접힌 띠에는 폼이 아직 없으므로 첫 유입 경로는 띠가 뜰 때 잡아 둔다(다른 쪽으로 옮겨 가도 남게).
  useEffect(() => {
    captureFirstTouch();
  }, []);

  // 「구독하기」 단추가 사라지므로 초점을 펼쳐진 이메일 칸으로 옮긴다.
  useEffect(() => {
    if (expanded) formBox.current?.querySelector<HTMLInputElement>('input[type="email"]')?.focus();
  }, [expanded]);

  return (
    <section
      role="region"
      aria-label="뉴스레터 안내"
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 flex max-h-[60dvh] flex-col rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-elevated)] text-[var(--color-text-primary)] shadow-lg"
    >
      <div className="flex min-h-[70px] shrink-0 items-center gap-1 pl-4 pr-1">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">매일 아침 노동법 소식</p>
        {!expanded && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="min-h-11 shrink-0 rounded-lg bg-[var(--color-accent-ink)] px-3 text-sm font-semibold text-[var(--color-on-accent-ink)]"
          >
            구독하기
          </button>
        )}
        <button
          type="button"
          aria-label="뉴스레터 안내 닫기"
          onClick={onClose}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)]"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {expanded && (
        <div ref={formBox} className="overflow-y-auto px-2 pb-2">
          <SubscribeForm source="popup" variant="compact" />
        </div>
      )}
    </section>
  );
}
