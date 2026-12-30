import Link from 'next/link';
import type { ReactNode } from 'react';

// 계산·점검 도구 페이지의 공통 틀 — 뒤로 가기 · 제목 · 한 줄 설명 · 본문 · 계산 기준 상자.
// Tools that remember preferences can supply their own storage notice.

export interface ToolFaq {
  q: string;
  a: string;
}

export default function ToolShell({ title, lead, basis, basisNote, basisTitle, disclaimer, faq, children }: {
  title: string;
  lead: ReactNode;
  /** 계산 기준 — 조문·판례 한 줄씩 */
  basis: ReactNode[];
  /** 계산 기준 아래 덧붙임(관련 도구 링크 등) */
  basisNote?: ReactNode;
  basisTitle?: string;
  disclaimer?: string;
  /** 자주 묻는 질문 — 검색 수요 질문에 화면에서 바로 답한다(261219 마케팅). 같은 문장으로 FAQPage 를 단다 */
  faq?: ToolFaq[];
  children: ReactNode;
}) {
  return (
    <div className="layout-tool">
      <div className="mb-6">
        {/* 261112 터치 영역 — 글자 줄(약 20px)만 눌렸다. 상자를 44px 로 키우고 위아래 -12px 로 자리는 종전대로 둔다 */}
        <Link href="/tools" className="-my-3 inline-flex min-h-[44px] items-center text-sm text-[var(--grey-700)] hover:text-[var(--color-text-primary)]">
          ← 계산·점검 도구
        </Link>
      </div>
      <h1 className="t-h2 mb-2" style={{ color: 'var(--color-text-primary)' }}>
        {title}
      </h1>
      <p className="mb-6 text-sm leading-relaxed" style={{ color: 'var(--grey-700)' }}>
        {lead}
      </p>

      {children}

      {faq && faq.length > 0 && (
        <section className="mt-10" aria-labelledby="tool-faq-title">
          <h2 id="tool-faq-title" className="t-h3 mb-4" style={{ color: 'var(--color-text-primary)' }}>
            자주 묻는 질문
          </h2>
          <div className="space-y-5">
            {faq.map((f) => (
              <div key={f.q}>
                <h3 className="mb-1 text-[15px] font-semibold" style={{ color: 'var(--color-text-primary)' }}>{f.q}</h3>
                <p className="text-sm leading-relaxed" style={{ color: 'var(--grey-700)' }}>{f.a}</p>
              </div>
            ))}
          </div>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify({
                '@context': 'https://schema.org',
                '@type': 'FAQPage',
                mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
              }).replace(/</g, '\\u003c'),
            }}
          />
        </section>
      )}

      <div className="mt-10 rounded-xl bg-[var(--grey-100)] p-5 text-sm leading-relaxed" style={{ color: 'var(--grey-700)' }}>
        <div className="mb-2 font-semibold text-[var(--color-text-primary)]">{basisTitle ?? '계산 기준'}</div>
        <ul className="list-disc space-y-1 pl-5">
          {basis.map((b, i) => <li key={i}>{b}</li>)}
        </ul>
        <p className="mt-3">
          {basisNote}
          {basisNote ? ' ' : ''}{disclaimer ?? '입력값으로 계산한 참고 결과이며 입력한 내용은 저장되지 않습니다.'}
        </p>
      </div>
    </div>
  );
}
