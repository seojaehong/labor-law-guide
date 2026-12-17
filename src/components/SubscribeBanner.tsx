'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import SubscribeForm from './SubscribeForm';
import { captureFirstTouch } from '@/lib/first-touch';

// 🔴 2026-12-17 — `sourceSlug` 를 받는다. 왜 —
//   PC 팝업은 #430(`1031bf8e`)에서 「어느 화면에서 눌렀는지」를 남기게 고쳤는데 **모바일 띠는 빠져 있었다.**
//   팝업은 모바일에서 창이 아니라 이 띠로 뜨므로, 띠가 안 넘기면 모바일 가입은 `source_slug` 가 빈다.
//   실제로 팝업 가입 2건이 그렇게 비어 있어 ChatGPT 에서 온 첫 가입(12-14)이 어느 글을 보고 왔는지 끝내 모른다.
//   값은 글 번호가 아니라 **경로 그대로**다(`/blog/daily-20261218-01`, `/`) — 모달과 같은 규칙이라 같은 칸에서 섞이지 않는다.
export default function SubscribeBanner({ onClose, sourceSlug }: { onClose: () => void; sourceSlug?: string }) {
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
          <SubscribeForm source="popup" sourceSlug={sourceSlug} variant="compact" />
        </div>
      )}
    </section>
  );
}
