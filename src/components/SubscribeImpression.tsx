'use client';

import { useEffect, useRef } from 'react';

/**
 * 구독 입구가 **화면에 들어왔다**를 GA4 에 한 번만 남긴다(2026-12-14).
 *
 * 🔴 왜 필요한가 — 가입(분자)은 DB 에 남지만 **노출(분모)은 아무 데도 없었다.**
 * 그러면 「팝업이 1,000번 떠서 1명」인지 「10번 떠서 1명」인지 영영 구분이 안 된다.
 * 자리마다 분모가 다르다는 것이 더 큰 문제다 — 팝업은 모든 방문자에게 뜨고,
 * 본문 중간 상자는 거기까지 읽은 사람만 본다. 분모 없이 자리를 비교하면 틀린 결론이 난다.
 *
 * 스크롤해서 **실제로 보인 때**만 센다. DOM 에 있다는 것과 사람이 봤다는 것은 다르다.
 */
export default function SubscribeImpression({
  source,
  slug,
}: {
  source: string;
  slug?: string;
}) {
  const box = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    let sent = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    /**
     * 🔴 GA4 가 아직 안 떴으면 보냈다고 치지 않는다.
     * layout.tsx 의 gtag 은 strategy="lazyOnload" 라 window load 뒤에야 붙는다.
     * 종전 코드는 gtag 확인 **전에** sent=true 와 disconnect() 를 해서, 상자가 먼저 보이면
     * 그 노출이 **영구히 유실**됐다. 한 번뿐인 기회를 로딩 순서에 걸면 분모가 조용히 샌다.
     * 떠 있지 않으면 잠시 뒤 다시 본다 — 10번(약 5초)까지만, 그 뒤엔 조용히 포기한다.
     */
    const fire = (slugPath: string, tries = 0) => {
      try {
        const gtag = (window as Window & { gtag?: (...a: unknown[]) => void }).gtag;
        if (typeof gtag === 'function') {
          gtag('event', 'subscribe_prompt_shown', { source, page_path: slugPath });
          sent = true;
          return;
        }
      } catch {
        return; // 계측 실패가 화면을 막지 않는다
      }
      if (tries < 10) timer = setTimeout(() => fire(slugPath, tries + 1), 500);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || sent) continue;
          observer.disconnect();
          fire(slug ?? '');
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [source, slug]);

  return <span ref={box} aria-hidden="true" />;
}
