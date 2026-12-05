import { cache, Suspense } from 'react';
import { unwrapSourceAnnotations } from "@/lib/legal-display-text";
import OfficialSourceLink from "@/components/OfficialSourceLink";
import { serializeJsonLd } from "@/lib/safe-json-ld";
import { publicMetadata } from '@/lib/public-metadata';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase-server';
import { SITE_URL } from '@/lib/constants';
import { formatDecisionDate, getPreferredSummary, getPreferredDetail } from '@/components/decision-detail/utils';
import { decisionDate } from '@/lib/decision-date';
import TagRow from '@/components/decision-detail/TagRow';
import MarkdownSnippet from '@/components/decision-detail/MarkdownSnippet';
import DecisionExportBar from '@/components/decision-detail/DecisionExportBar';
import { exportAttrs, type ExportMeta } from '@/lib/decision-export';
import { publicSourceUrl } from '@/lib/public-source-url';
import {
  ArrowLeft,
  Calendar,
  Scale,
  Landmark,
  MessageSquare,
  Search,
} from 'lucide-react';

export const dynamicParams = true;
export const revalidate = 86400;

interface CaseDetail {
  id: string;
  case_number: string;
  court: string;
  title: string;
  decision_date: string | null;
  case_type: string | null;
  verdict_type: string | null;
  keywords_matched: string[] | null;
  summary: string | null;
  holding_points: string | null;
  law_references: string | null;
  url: string | null;
  original_url: string | null;
}

interface RelatedCase {
  id: string;
  case_number: string;
  court: string;
  title: string;
  decision_date: string | null;
  verdict_type: string | null;
}

function caseQuery(segment: string, stage: 'case' | 'related') {
  // schema() creates a fresh REST client while retaining the authenticated transport.
  // Capture the wire status before postgrest-js maps some 404 responses to success.
  const client = supabaseServer.schema('public');
  const send = client.fetch ?? fetch;
  let upstreamStatus: number | null = null;
  client.fetch = async (input, init) => {
    upstreamStatus = null;
    const response = await send(input, init);
    upstreamStatus = response.status;
    return response;
  };
  return {
    table: client.from('cases'),
    status: () => upstreamStatus,
    logFailure(code?: string) {
      console.error('Case lookup failed', {
        stage, pathBytes: Buffer.byteLength('/cases/' + segment), upstreamStatus,
        code: code && /^(?:[A-Z0-9]{5}|PGRST[0-9]{3})$/.test(code) ? code : null,
      });
    },
  };
}

const getCase = cache(async (segment: string): Promise<CaseDetail | null> => {
  let id: string;
  try {
    id = decodeURIComponent(segment);
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
    console.warn('Invalid case path', { stage: 'decode', pathBytes: Buffer.byteLength('/cases/' + segment) });
    return null;
  }
  const lookup = caseQuery(segment, 'case');
  const { data, error, status } = await lookup.table
    .select('id, case_number, court, title, decision_date, case_type, verdict_type, keywords_matched, summary, holding_points, law_references, url, original_url')
    .eq('id', id)
    .single();
  if (status === 406 && error?.code === 'PGRST116' &&
      /^(?:The result contains 0 rows|Results contain 0 rows, application\/vnd\.pgrst\.object\+json requires 1 row)$/.test(error.details)) {
    return null;
  }
  if (error || status !== 200 || !data || typeof data !== 'object' || Array.isArray(data) || data.id !== id) {
    lookup.logFailure(error?.code);
    throw new Error('Case lookup failed');
  }
  return { ...data, decision_date: decisionDate(data.decision_date) } as CaseDetail;
});

async function getRelatedCases(segment: string, currentId: string, caseType: string | null, court: string | null): Promise<RelatedCase[]> {
  if (!caseType && !court) return [];

  const lookup = caseQuery(segment, 'related');
  const query = lookup.table
    .select('id, case_number, court, title, decision_date, verdict_type')
    .neq('id', currentId)
    .order('decision_date', { ascending: false })
    .limit(4);

  if (caseType) {
    query.eq('case_type', caseType);
  }

  const { data, error } = await query;
  if (error || lookup.status() !== 200 || !Array.isArray(data)) {
    lookup.logFailure(error?.code);
    return [];
  }
  return data as RelatedCase[];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const item = await getCase(id);

  if (!item) {
    return publicMetadata({ title: '판례를 찾을 수 없습니다', robots: { index: false } });
  }

  const dateStr = formatDecisionDate(item.decision_date) || '';
  const title = `${item.case_number} | ${item.court} ${dateStr} 판결`;
  const description = item.summary
    ? unwrapSourceAnnotations(item.summary, { markTruncatedReference: true }).slice(0, 160)
    : `${item.court} ${item.case_number} ${item.title}`;

  const pageUrl = `${SITE_URL}/cases/${encodeURIComponent(item.id)}`;

  return publicMetadata({
    title,
    description,
    alternates: { canonical: pageUrl },
    openGraph: {
      title,
      description,
      url: pageUrl,
      type: 'article',
      ...(item.decision_date && { publishedTime: item.decision_date }),
      locale: 'ko_KR',
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
  });
}

function VerdictBadge({ type }: { type: string | null }) {
  if (!type) return null;
  const colors: Record<string, { bg: string; text: string }> = {
    '원고승': { bg: 'var(--blue-50)', text: 'var(--blue-600)' },
    '원고패': { bg: 'var(--grey-100)', text: 'var(--grey-600)' },
    '원고일부승': { bg: 'var(--color-warn-bg)', text: 'var(--color-warn-ink)' },
    '파기환송': { bg: '#fce4ec', text: '#b71c1c' },
    '상고기각': { bg: 'var(--grey-100)', text: 'var(--grey-600)' },
  };
  const c = colors[type] || { bg: 'var(--grey-100)', text: 'var(--grey-600)' };
  return (
    <span className="rounded-full px-2.5 py-0.5 text-[12px] font-medium" style={{ backgroundColor: c.bg, color: c.text }}>
      {type}
    </span>
  );
}

async function RelatedCases({ segment, item }: { segment: string; item: CaseDetail }) {
  const related = await getRelatedCases(segment, item.id, item.case_type, item.court);
  if (related.length === 0) return null;
  return (
    <section className="mt-10 pt-8" style={{ borderTop: '1px solid var(--color-border)' }}>
      <h2 className="flex items-center gap-2 text-[17px] font-bold mb-5" style={{ color: 'var(--color-text-primary)' }}>
        <Scale size={18} style={{ color: 'var(--color-accent)' }} />
        관련 판례
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {related.map((r) => (
          <Link
            key={r.id}
            href={`/cases/${encodeURIComponent(r.id)}`}
            className="rounded-xl border p-4 transition-shadow hover:shadow-md"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }}
          >
            <div className="flex items-center gap-2 text-[12px] mb-1" style={{ color: 'var(--grey-700)' }}>
              <span>{r.court}</span>
              <span>{r.case_number}</span>
              {r.verdict_type && <VerdictBadge type={r.verdict_type} />}
            </div>
            <p className="text-[13px] font-medium leading-snug" style={{ color: 'var(--color-text-primary)' }}>
              {r.title}
            </p>
            {r.decision_date && (
              <p className="mt-1 text-[12px]" style={{ color: 'var(--grey-700)' }}>
                {formatDecisionDate(r.decision_date)}
              </p>
            )}
          </Link>
        ))}
      </div>
    </section>
  );
}

export default async function CaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const item = await getCase(id);

  if (!item) {
    notFound();
  }

  const summary = unwrapSourceAnnotations(getPreferredSummary(item), { markTruncatedReference: true });
  const detail = unwrapSourceAnnotations(getPreferredDetail(item), { markTruncatedReference: true });
  const dateStr = formatDecisionDate(item.decision_date);
  const pageUrl = `${SITE_URL}/cases/${encodeURIComponent(item.id)}`;
  const showDetail = Boolean(detail && detail !== summary);
  // cases 의 summary·holding_points 는 판례 상세(/decisions bc 갈래)가 「원문이 아닌 정리본」「AI가 정리한 요약본」으로
  // 밝히는 같은 열이다. 원문으로 내보내지 않도록 AI 정리 표시를 단다.
  const exportMeta: ExportMeta = {
    id: item.id,
    kind: 'court',
    title: item.title || '',
    court: item.court || null,
    date: item.decision_date,
    caseNumber: item.case_number || null,
    sourceUrl: publicSourceUrl(item.original_url) ?? publicSourceUrl(item.url),
    pageUrl,
    textKind: '정리본',
  };

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '홈', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: '판례 검색', item: `${SITE_URL}/decisions` },
          { '@type': 'ListItem', position: 3, name: item.case_number, item: pageUrl },
        ],
      },
      {
        '@type': 'Article',
        '@id': pageUrl,
        headline: `${item.case_number} ${item.title}`,
        description: unwrapSourceAnnotations(item.summary || item.title, { markTruncatedReference: true }),
        ...(item.decision_date && { datePublished: item.decision_date }),
        author: { '@type': 'Organization', name: item.court },
        publisher: { '@id': `${SITE_URL}/#organization` },
        mainEntityOfPage: pageUrl,
        inLanguage: 'ko',
        keywords: item.keywords_matched?.join(', ') || '',
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />

      <div className="layout-reading layout-reading--with-rail editorial-document">
        <div className="reading-layout">
          {/* Main Content */}
          <article className="reading-main">
            {/* Back link */}
            <Link
              href="/decisions"
              className="mb-6 inline-flex items-center gap-1.5 text-[13px] transition-colors hover:opacity-70"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              <ArrowLeft size={14} />
              판례 검색
            </Link>

            {/* Header */}
            <header className="editorial-reading-header">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium"
                  style={{ backgroundColor: 'var(--blue-50)', color: 'var(--color-accent-ink)' }}
                >
                  <Scale size={11} />
                  {item.case_type || '판례'}
                </span>
                <VerdictBadge type={item.verdict_type} />
                {dateStr && (
                  <span
                    className="flex items-center gap-1 text-[12px]"
                    style={{ color: 'var(--grey-700)' }}
                  >
                    <Calendar size={12} />
                    {dateStr}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 mb-2">
                <Landmark size={14} style={{ color: 'var(--grey-700)' }} />
                <span className="text-[13px] font-medium" style={{ color: 'var(--color-text-secondary)' }}>
                  {item.court}
                </span>
                <span className="text-[13px]" style={{ color: 'var(--grey-700)' }}>
                  {item.case_number}
                </span>
              </div>

              <h1
                className="t-h2 mb-3"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {item.title}
              </h1>

              <TagRow keywordsMatched={item.keywords_matched} />
            </header>

            <div className="editorial-source"><OfficialSourceLink urls={[item.original_url,item.url]} /></div>

            {/* Summary */}
            <p className="mb-4 text-sm" style={{ color: 'var(--grey-700)' }}>수집 내용입니다. 전문 여부와 구획·문단·표의 원형 보존은 확인되지 않았으며, 앞뒤 누락이나 단어 공백 손상이 있을 수 있습니다. 원문 출처와 대조하세요.</p>

            <DecisionExportBar
              meta={exportMeta}
              hasSections={Boolean(summary || showDetail || item.law_references)}
              hasSummary={Boolean(summary)}
            />

            {summary && (
              <section className="editorial-evidence">
                <h2 className="text-[15px] font-bold mb-3" style={{ color: 'var(--color-text-primary)' }}>
                  수집 요약 · 구획 미확인
                </h2>
                <div
                  className="editorial-evidence-body"
                  {...exportAttrs('section summary', '요약', true)}
                >
                  <MarkdownSnippet variant="reading" value={summary} />
                </div>
              </section>
            )}

            {/* Holding Points / Detail */}
            {showDetail && (
              <section className="editorial-evidence">
                <h2 className="text-[15px] font-bold mb-3" style={{ color: 'var(--color-text-primary)' }}>
                  수집 상세 · 구획 미확인
                </h2>
                <div
                  className="editorial-evidence-body"
                  {...exportAttrs('section', '상세', true)}
                >
                  <MarkdownSnippet variant="reading" value={detail} />
                </div>
              </section>
            )}

            {/* Law References */}
            {item.law_references && (
              <section className="editorial-evidence">
                <h2 className="text-[15px] font-bold mb-3" style={{ color: 'var(--color-text-primary)' }}>
                  참조 법령
                </h2>
                <div
                  className="rounded-xl border p-4 text-[13px] leading-6"
                  style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-secondary)' }}
                  {...exportAttrs('section', '참조 법령', false)}
                >
                  {unwrapSourceAnnotations(item.law_references, { markTruncatedReference: true })}
                </div>
              </section>
            )}

            <Suspense fallback={null}>
              <RelatedCases segment={id} item={item} />
            </Suspense>
            {/* CTA Section */}
            <section className="mt-10 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Link
                  href={`/decisions?type=court&q=${encodeURIComponent(item.keywords_matched?.[0] || item.case_number)}`}
                  className="flex items-center gap-3 rounded-xl border p-5 transition-shadow hover:shadow-md"
                  style={{ borderColor: 'var(--color-accent)', backgroundColor: 'var(--blue-50)' }}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--color-accent)' }}>
                    <Search size={18} style={{ color: 'white' }} />
                  </div>
                  <div>
                    <p className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>유사 판례 검색</p>
                    <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>같은 쟁점의 다른 판결 확인하기</p>
                  </div>
                </Link>
                <Link
                  href="/ai"
                  className="flex items-center gap-3 rounded-xl border p-5 transition-shadow hover:shadow-md"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: '#059669' }}>
                    <MessageSquare size={18} style={{ color: 'white' }} />
                  </div>
                  <div>
                    <p className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>근거 자료 찾기</p>
                    <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>질문으로 관련 조문·FAQ·판례·행정해석 찾기</p>
                  </div>
                </Link>
              </div>
            </section>
          </article>

          {/* Sidebar */}
          <aside className="reading-sidebar">
            <div className="reading-sidebar-content space-y-6">
              {/* Case Info Card */}
              <div
                className="editorial-rail-panel"
              >
                <h3 className="text-[14px] font-bold mb-3" style={{ color: 'var(--color-text-primary)' }}>
                  사건 정보
                </h3>
                <dl className="space-y-2 text-[13px]">
                  <div>
                    <dt style={{ color: 'var(--grey-700)' }}>법원</dt>
                    <dd className="font-medium" style={{ color: 'var(--color-text-primary)' }}>{item.court}</dd>
                  </div>
                  <div>
                    <dt style={{ color: 'var(--grey-700)' }}>사건번호</dt>
                    <dd className="font-medium" style={{ color: 'var(--color-text-primary)' }}>{item.case_number}</dd>
                  </div>
                  {dateStr && (
                    <div>
                      <dt style={{ color: 'var(--grey-700)' }}>선고일</dt>
                      <dd className="font-medium" style={{ color: 'var(--color-text-primary)' }}>{dateStr}</dd>
                    </div>
                  )}
                  {item.case_type && (
                    <div>
                      <dt style={{ color: 'var(--grey-700)' }}>사건유형</dt>
                      <dd className="font-medium" style={{ color: 'var(--color-text-primary)' }}>{item.case_type}</dd>
                    </div>
                  )}
                  {item.verdict_type && (
                    <div>
                      <dt style={{ color: 'var(--grey-700)' }}>판결결과</dt>
                      <dd className="font-medium" style={{ color: 'var(--color-text-primary)' }}>{item.verdict_type}</dd>
                    </div>
                  )}
                </dl>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
