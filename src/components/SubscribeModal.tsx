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
// 🔴 데일리 브리핑 글에서는 팝업을 끈다(#403 투트랙). 그 글에는 본문 중간 상자가 들어가므로
//    둘이 같은 화면에서 겹치면 자리별 숫자가 섞여 **어느 입구가 통했는지 못 가른다.**
//    「읽는 걸 가리지 않는 입구」를 재는 쪽이 이 글들이다.
const MUTED_PREFIX = ['/blog/daily-'];

/** 팝업이 **떴다**를 GA4 에 한 번 남긴다 — 분모가 없으면 전환을 영영 못 잰다(2026-12-14).
 *  가입(분자)은 DB 에 남지만 노출(분모)은 아무 데도 없었다. 1,000번 떠서 1명인지
 *  10번 떠서 1명인지 구분이 안 되던 자리다. GA4 는 이미 붙어 있어 새로 깔 것이 없다. */
function trackPromptShown(path: string): void {
  try {
    const gtag = (window as Window & { gtag?: (...a: unknown[]) => void }).gtag;
    if (typeof gtag === 'function') {
      gtag('event', 'subscribe_prompt_shown', { source: 'popup', page_path: path });
    }
  } catch {
    // 계측 실패가 팝업을 막지 않는다
  }
}

export default function SubscribeModal() {
  const pathname = usePathname();
  const [openFor, setOpenFor] = useState<{ pathname: string; mobile: boolean } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const muted = !pathname
    || MUTED.some((p) => pathname === p || pathname.startsWith(p + '/'))
    || MUTED_PREFIX.some((p) => pathname.startsWith(p));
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
      trackPromptShown(pathname);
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
  if (isMobile) return <SubscribeBanner onClose={close} sourceSlug={pathname ?? undefined} />;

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
        {/* 🔴 2026-12-15 재홍님 요청으로 `sourceSlug` 를 붙였다. 왜 —
            팝업으로 들어온 가입 2건이 `source_slug` 가 **비어 있어 어느 화면에서 눌렀는지 모른다.**
            글 하단·판정례 하단은 글 번호가 찍히는데 팝업만 안 찍혔다. 그래서 ChatGPT 에서
            유입된 첫 가입(12-14)이 **어느 글을 보고 왔는지 끝내 알 수 없다.**
            넣는 값은 글 번호가 아니라 **경로 그대로**다(`/blog/daily-20261215-01`, `/`).
            팝업은 글이 아닌 화면에서도 뜨므로 글 번호로는 다 담기지 않는다.
            앞의 `/` 가 「이건 경로지 글 번호가 아니다」를 스스로 말하게 한다 — 나중에 집계할 때
            article-footer 의 슬러그와 **같은 칸에서 섞이지 않는다.**
            쿼리스트링은 들어가지 않는다(`usePathname` 이 경로만 준다) — 남의 검색어·토큰이
            실려 오는 길을 열지 않는다. */}
        <SubscribeForm source="popup" sourceSlug={pathname ?? undefined} variant="compact" />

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
