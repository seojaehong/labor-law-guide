'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import SubscribeForm from './SubscribeForm';

export default function SubscribeBanner({ onClose }: { onClose: () => void }) {
  const [expanded, setExpanded] = useState(false);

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
        <div className="overflow-y-auto px-2 pb-2">
          <SubscribeForm source="popup" variant="compact" />
        </div>
      )}
    </section>
  );
}
