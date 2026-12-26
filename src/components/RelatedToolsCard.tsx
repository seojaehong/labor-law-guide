import Link from 'next/link';
import { Calculator, ArrowRight } from 'lucide-react';
import type { RelatedTool } from '@/lib/related-tools';

/**
 * 글 위·아래에 붙는 「이 글에 맞는 계산기」. 도구가 없으면 아무것도 그리지 않는다.
 * severance.html 은 정적 파일이라 <a> 로 연다(Link 는 앱 라우트 전용).
 */
export default function RelatedToolsCard({
  tools,
  place,
  heading,
  actionLabel = '계산하기',
}: {
  tools: RelatedTool[];
  place: 'top' | 'bottom';
  /** 기본 제목 대신 쓸 말. 계산기가 아닌 점검 도구도 붙는 화면(판정례)에서 쓴다. */
  heading?: string;
  actionLabel?: string;
}) {
  if (tools.length === 0) return null;
  const title = heading ?? (place === 'top' ? '내 경우로 바로 계산해 보기' : '이 글에 맞는 계산기');
  return (
    <aside
      aria-label={heading ?? '이 글에 맞는 계산기'}
      data-related-tools={place}
      className={place === 'top' ? 'mb-8 rounded-xl border p-4' : 'mt-10 rounded-xl border p-5'}
      style={{ borderColor: 'var(--color-accent)', backgroundColor: 'var(--blue-50)' }}
    >
      <p className="mb-3 flex items-center gap-2 text-[14px] font-bold" style={{ color: 'var(--color-text-primary)' }}>
        <Calculator size={16} style={{ color: 'var(--color-accent)' }} aria-hidden />
        {title}
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {tools.map((t) => {
          const body = (
            <>
              <span className="block text-[14px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                {t.title}
              </span>
              {t.summary && (
                <span className="mt-0.5 block text-[12px]" style={{ color: 'var(--color-text-secondary)' }}>
                  {t.summary}
                </span>
              )}
              <span className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium" style={{ color: 'var(--color-accent)' }}>
                {actionLabel} <ArrowRight size={12} aria-hidden />
              </span>
            </>
          );
          const cls = 'block min-h-[44px] rounded-lg border p-3 transition-shadow hover:shadow-md';
          const style = { borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' };
          return (
            <li key={t.href}>
              {t.href.endsWith('.html') ? (
                <a href={t.href} className={cls} style={style}>{body}</a>
              ) : (
                <Link href={t.href} className={cls} style={style}>{body}</Link>
              )}
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
