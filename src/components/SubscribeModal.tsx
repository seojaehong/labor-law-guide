'use client';

// 뉴스레터 안내 창 — **어느 경로로 들어오든 한 번은 뜬다.**
//
// 🔴 2026-12-11 재홍님 지시(「어느 경로로 들어가든 안내 창이 뜨게」). 왜 필요했나 —
//   구독자 25명이 전부 confirmed 인데 **최종 가입이 11-23 이고 그 뒤 18일간 신규가 0명**이었다.
//   구독 폼은 홈 하단·글 하단·판례 하단·검색 결과에 있는데, 전부 **스크롤을 끝까지 내려야**
//   보이는 자리다. 글만 읽고 나가는 사람에게는 폼이 존재하지 않는 것과 같았다.
//
// ⚠ 안내 창은 쉽게 미움받는 장치다. 그래서 선을 셋 그었다.
//   ① **읽기를 먼저 방해하지 않는다** — 20초 경과 또는 40% 스크롤 중 먼저 오는 쪽에 뜬다.
//      첫 화면에서 즉시 뜨면 본문을 가리고, 이탈을 만든다.
//   ② **닫으면 14일간 다시 뜨지 않는다.** 구독하면 **영구히** 뜨지 않는다.
//   ③ **뜨면 안 되는 자리에서는 뜨지 않는다** — 해지 페이지에서 구독을 권하는 건 모욕이다.
//
// localStorage 를 쓰므로 브라우저를 바꾸거나 비우면 다시 뜬다. 그건 받아들인다 —
// 서버에 방문자 식별자를 심지 않는 쪽을 택했다.

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import SubscribeBanner from './SubscribeBanner';
import SubscribeForm from './SubscribeForm';
import { MOBILE_QUERY, rememberSubscribePrompt, shouldShowSubscribePrompt, SUBSCRIBED_EVENT } from '@/lib/subscribe-prompt';

const DELAY_MS = 20_000;
const SCROLL_AT = 0.4;
const MUTED = ['/newsletter', '/subscribe', '/admin', '/hwp-editor'];

export default function SubscribeModal() {
  const pathname = usePathname();
  const [openFor, setOpenFor] = useState<{ pathname: string; mobile: boolean } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const muted = !pathname || MUTED.some((p) => pathname === p || pathname.startsWith(p + '/'));
  if (openFor && openFor.pathname !== pathname) setOpenFor(null);
  const open = !muted && openFor?.pathname === pathname;
  const isMobile = openFor?.mobile;

  const close = useCallback(() => {
    rememberSubscribePrompt(false);
    setOpenFor(null);
  }, []);

  // 뜨는 조건 — 20초 또는 40% 스크롤. 먼저 오는 쪽이 이긴다.
  useEffect(() => {
    if (muted || !pathname || !shouldShowSubscribePrompt()) return;

    let done = false;
    const fire = () => {
      if (done || !shouldShowSubscribePrompt()) return;
      done = true;
      setOpenFor({ pathname, mobile: window.matchMedia(MOBILE_QUERY).matches });
    };

    const timer = window.setTimeout(fire, DELAY_MS);
    const onScroll = () => {
      const h = document.documentElement.scrollHeight - window.innerHeight;
      if (h > 0 && window.scrollY / h >= SCROLL_AT) fire();
    };
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
    };
  }, [muted, pathname]);

  // 다른 폼(홈·글 하단 등)에서 구독하면 떠 있는 모바일 띠를 거둔다. 안내 자신의 폼은 성공 문구를 보여야 하므로 남긴다.
  useEffect(() => {
    const onSubscribed = (e: Event) => {
      // 모바일 띠만 거둔다 — PC 창은 master 처럼 열린 채 둔다.
      if ((e as CustomEvent<string>).detail !== 'popup') setOpenFor((prev) => (prev?.mobile ? null : prev));
    };
    window.addEventListener(SUBSCRIBED_EVENT, onSubscribed);
    return () => window.removeEventListener(SUBSCRIBED_EVENT, onSubscribed);
  }, []);

  // 네이티브 dialog가 뒷 화면을 비활성화하고 키보드 초점을 창 안에 둔다.
  useEffect(() => {
    const element = dialog.current;
    if (!open || isMobile || !element) return;
    const previous = document.activeElement;
    if (typeof element.showModal !== 'function') return;
    element.showModal();
    closeButton.current?.focus();
    return () => {
      element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [open, isMobile]);

  if (!open) return null;
  if (isMobile) return <SubscribeBanner onClose={close} />;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="nl-modal-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        margin: 0,
        width: '100%',
        height: '100%',
        maxWidth: 'none',
        maxHeight: 'none',
        border: 'none',
        color: 'inherit',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: '16px',
        background: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(2px)',
      }}
      className="nl-modal">
      <div
        className="nl-modal-panel"
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '440px',
          maxHeight: 'calc(100dvh - 32px)',
          overflowY: 'auto',
          borderRadius: '16px',
          border: '1px solid var(--color-border)',
          background: 'var(--color-bg-elevated, var(--color-bg-surface))',
          boxShadow: '0 20px 48px rgba(15, 23, 42, 0.28)',
          padding: '20px 18px 18px',
          outline: 'none',
        }}
      >
        <button
          type="button"
          ref={closeButton}
          onClick={close}
          aria-label="안내 창 닫기"
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 44,
            height: 44,
            borderRadius: 10,
            border: 'none',
            background: 'transparent',
            color: 'var(--color-text-secondary)',
            cursor: 'pointer',
          }}
        >
          <X size={18} />
        </button>

        <h2 id="nl-modal-title" className="sr-only">
          오늘의 일 뉴스레터 안내
        </h2>

        {/* 폼은 기존 것을 그대로 쓴다 — 동의 문구·검증·first-touch 수집이 이미 들어 있다. */}
        <SubscribeForm source="popup" variant="compact" />

        <button
          type="button"
          onClick={close}
          style={{
            display: 'block',
            width: '100%',
            marginTop: 10,
            padding: '10px 0',
            minHeight: 44,
            border: 'none',
            background: 'transparent',
            color: 'var(--color-text-secondary)',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          나중에
        </button>
      </div>

      <style jsx>{`
        .nl-modal[open] { display: flex; }
        .nl-modal::backdrop { background: transparent; }
        .nl-modal-panel {
          animation: nl-rise 220ms ease-out;
        }
        @keyframes nl-rise {
          from {
            transform: translateY(12px);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }
        @media (min-width: 640px) {
          .nl-modal-panel {
            margin-bottom: 6vh;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .nl-modal-panel {
            animation: none;
          }
        }
      `}</style>
    </dialog>
  );
}
