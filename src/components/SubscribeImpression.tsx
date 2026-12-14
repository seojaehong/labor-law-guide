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
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || sent) continue;
          sent = true;
          observer.disconnect();
          try {
            const gtag = (window as Window & { gtag?: (...a: unknown[]) => void }).gtag;
            if (typeof gtag === 'function') {
              gtag('event', 'subscribe_prompt_shown', { source, page_path: slug ?? '' });
            }
          } catch {
            // 계측 실패가 화면을 막지 않는다
          }
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [source, slug]);

  return <span ref={box} aria-hidden="true" />;
}
