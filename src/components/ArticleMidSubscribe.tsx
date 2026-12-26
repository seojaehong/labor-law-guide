import SubscribeForm from './SubscribeForm';
import SubscribeImpression from './SubscribeImpression';

/**
 * 글 본문 **중간**에 놓는 구독 상자(#403). 띄우는 게 아니라 동선에 둔다 —
 * 아무것도 가리지 않고, 읽다가 눈에 들어오면 누른다.
 *
 * 🔴 팝업과 같은 화면에 두지 않는다. SubscribeModal 의 MUTED_PREFIX 가 이 글들에서 팝업을 끈다.
 *    겹치면 자리별 숫자가 섞여 어느 입구가 통했는지 못 가른다.
 */
export default function ArticleMidSubscribe({ slug }: { slug: string }) {
  return (
    <aside
      className="article-mid-subscribe"
      aria-label="뉴스레터 구독"
      style={{
        margin: '2.5rem 0',
        padding: '1.25rem 1.25rem 1rem',
        border: '1px solid var(--color-border)',
        borderRadius: 12,
        background: 'var(--grey-50)',
      }}
    >
      <p style={{ margin: '0 0 .6rem', fontWeight: 600, color: 'var(--color-ink)' }}>
        이런 브리핑을 매일 아침 메일로 받아 보시겠습니까
      </p>
      <p style={{ margin: '0 0 .9rem', fontSize: '.92rem', color: 'var(--color-ink-muted)' }}>
        노동뉴스와 바뀐 법을 하루 한 번 정리해 보내 드립니다. 언제든 해지하실 수 있습니다.
      </p>
      <SubscribeForm source="article-mid" sourceSlug={slug} variant="compact" />
      {/* 🔴 이 상자가 실제로 보인 횟수를 센다 — 분모가 없으면 자리별 비교가 불가능하다.
          팝업은 뜨는 순간 세지만, 이 상자는 거기까지 읽은 사람만 보므로 분모가 다르다. */}
      <SubscribeImpression source="article-mid" slug={slug} />
    </aside>
  );
}
