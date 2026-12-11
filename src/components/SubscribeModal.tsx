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
import SubscribeForm from './SubscribeForm';

const KEY = 'nl_modal_v1';
const SUBSCRIBED = 'subscribed';
const QUIET_DAYS = 14;

const DELAY_MS = 20_000;     // 20초
const SCROLL_AT = 0.4;       // 40%

// 🔴 여기서는 뜨지 않는다.
//   해지하러 온 사람에게 구독을 권하지 않는다(해지·해지완료). 관리자 화면은 업무 도구다.
//   구독 전용 페이지에는 이미 폼이 본문으로 있으므로 창이 겹친다.
const MUTED = ['/newsletter', '/admin', '/hwp-editor'];

function shouldShow(): boolean {
  try {
    const v = window.localStorage.getItem(KEY);
    if (!v) return true;
    if (v === SUBSCRIBED) return false;
    const t = Date.parse(v);
    if (Number.isNaN(t)) return true;                     // 못 읽는 값이면 처음으로 본다
    return Date.now() - t > QUIET_DAYS * 86_400_000;
  } catch {
    return false;                                          // localStorage 가 막혀 있으면 띄우지 않는다
  }
}

function remember(value: string) {
  try {
    window.localStorage.setItem(KEY, value);
  } catch {
    /* 사생활 보호 모드 — 기억하지 못해도 동작은 계속한다 */
  }
}

export default function SubscribeModal() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const restoreTo = useRef<Element | null>(null);

  const muted = !pathname || MUTED.some((p) => pathname === p || pathname.startsWith(p + '/'));

  const close = useCallback((permanent = false) => {
    setOpen(false);
    remember(permanent ? SUBSCRIBED : new Date().toISOString());
  }, []);

  // 뜨는 조건 — 20초 또는 40% 스크롤. 먼저 오는 쪽이 이긴다.
  useEffect(() => {
    if (muted || !shouldShow()) return;

    let done = false;
    const fire = () => {
      if (done) return;
      done = true;
      setOpen(true);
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

  // 열렸을 때 — Esc 로 닫고, 초점을 창 안으로 옮기고, 닫으면 제자리로 돌려준다.
  useEffect(() => {
    if (!open) return;
    restoreTo.current = document.activeElement;
    panel.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      (restoreTo.current as HTMLElement | null)?.focus?.();
    };
  }, [open, close]);

  if (!open) return null;

  return (
    <div
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: '16px',
        background: 'rgba(15, 23, 42, 0.45)',
        backdropFilter: 'blur(2px)',
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="nl-modal-title"
        tabIndex={-1}
        className="nl-modal-panel"
        style={{
          position: 'relative',
          width: '100%',
          maxWidth: '440px',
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
          onClick={() => close()}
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
        <SubscribeForm source="popup" variant="compact" onSuccess={() => remember(SUBSCRIBED)} />

        <button
          type="button"
          onClick={() => close()}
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
          다음에 받기
        </button>
      </div>

      <style jsx>{`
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
    </div>
  );
}
