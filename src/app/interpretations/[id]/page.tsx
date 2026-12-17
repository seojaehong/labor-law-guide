import CollectedSourceBody from "@/components/CollectedSourceBody";
import OfficialSourceLink from "@/components/OfficialSourceLink";
import { serializeJsonLd } from "@/lib/safe-json-ld";
import { publicMetadata } from '@/lib/public-metadata';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseServer } from '@/lib/supabase-server';
import { SITE_URL } from '@/lib/constants';
import { formatDecisionDate } from '@/components/decision-detail/utils';
import { decisionDate } from '@/lib/decision-date';
import TagRow from '@/components/decision-detail/TagRow';
import BlockCopyButton from '@/components/decision-detail/BlockCopyButton';
import DecisionExportBar from '@/components/decision-detail/DecisionExportBar';
import { exportAttrs, type ExportMeta } from '@/lib/decision-export';
import { publicSourceUrl } from '@/lib/public-source-url';
import { interpretationSections } from '@/lib/interpretation-sections';
import { datasetAttribution, MOEL_QNA_DATASET } from '@/lib/same-question/moel-qna-dataset';
import {
  ArrowLeft,
  Calendar,
  FileText,
  MessageSquare,
  Search,
} from 'lucide-react';

export const dynamicParams = true;
export const revalidate = 86400;

interface AdminDetail {
  collected_body?: string | null;
  id: string;
  title: string;
  doc_number: string | null;
  decision_date: string | null;
  keywords_matched: string[] | null;
  summary: string | null;
  holding_points: string | null;
  url: string | null;
  original_url: string | null;
}

interface RelatedAdmin {
  id: string;
  title: string;
  doc_number: string | null;
  decision_date: string | null;
}

async function getInterpretation(id: string): Promise<AdminDetail | null> {
  // 1차: molab_interpretations (Phase 2.2 메인 테이블, 9573건)
  const ml = await supabaseServer
    .from('molab_interpretations')
    .select('id, title, case_number, decision_date, keywords_matched, inquiry_summary, answer_summary, full_text, url')
    .eq('id', id)
    .maybeSingle();
  if (ml.data) {
    const r = ml.data as {
      id: string;
      title: string;
      case_number: string | null;
      decision_date: string | null;
      keywords_matched: string[] | null;
      inquiry_summary: string | null;
      answer_summary: string | null;
      full_text: string | null;
      url: string | null;
    };
    return {
      id: r.id,
      title: r.title,
      doc_number: r.case_number,
      decision_date: decisionDate(r.decision_date),
      keywords_matched: r.keywords_matched,
      summary: r.inquiry_summary,
      holding_points: r.answer_summary,
      collected_body: r.full_text,
      url: r.url,
      original_url: r.url,
    };
  }
  // 2차: admin_interpretations (이전 import)
  const { data, error } = await supabaseServer
    .from('admin_interpretations')
    .select('id, title, doc_number, decision_date, keywords_matched, summary, holding_points, url, original_url')
    .eq('id', id)
    .single();
  if (error || !data) return null;
  return {...data,decision_date:decisionDate(data.decision_date)} as AdminDetail;
}

async function getRelatedInterpretations(currentId: string, keywords: string[] | null): Promise<RelatedAdmin[]> {
  if (!keywords || keywords.length === 0) return [];

  const { data } = await supabaseServer
    .from('molab_interpretations')
    .select('id, title, case_number, decision_date')
    .neq('id', currentId)
    .contains('keywords_matched', [keywords[0]])
    .order('decision_date', { ascending: false })
    .limit(4);

  return ((data || []) as Array<{ id: string; title: string; case_number: string | null; decision_date: string | null }>).map((r) => ({
    id: r.id,
    title: r.title,
    doc_number: r.case_number,
    decision_date: r.decision_date,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const item = await getInterpretation(decodeURIComponent(id));

  if (!item) {
    return publicMetadata({ title: '행정해석을 찾을 수 없습니다' });
  }

  const dateStr = formatDecisionDate(item.decision_date) || '';
  const title = `${item.doc_number || '행정해석'} | ${item.title}`;
  const description = item.summary
    ? item.summary.slice(0, 160)
    : `${item.doc_number || ''} ${item.title}`;

  const pageUrl = `${SITE_URL}/interpretations/${encodeURIComponent(item.id)}`;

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
    twitter: { card: 'summary', title, description },
  });
}

export default async function InterpretationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const item = await getInterpretation(decodeURIComponent(id));

  if (!item) {
    notFound();
  }

  const related = await getRelatedInterpretations(item.id, item.keywords_matched);
  // 수집 글자에 남은 law_cite 주석을 걷어 낸 글자를 화면과 복사·내려받기에 함께 쓴다.
  const { inquiry, answer, body, answerFirst, answerExportTitle, showDetailNotice } = interpretationSections('collected_body' in item
    ? { inquiry_summary: item.summary, answer_summary: item.holding_points, full_text: item.collected_body }
    : item);
  // 법제처 원문을 받은 행정해석(molab)은 줄바꿈이 문단 구조라 그대로 보여 준다.
  const sourceLines = 'collected_body' in item;
  const dateStr = formatDecisionDate(item.decision_date);
  const pageUrl = `${SITE_URL}/interpretations/${encodeURIComponent(item.id)}`;
  // 질의·회시 요약은 화면이 「수집 내용」「저장된 요약」으로 밝힌 글자다(AI 정리라는 표시가 없다).
  // 요약이라 원문으로는 내보내지 않고, 별도 수집 본문이 있을 때만 text_kind 를 원문으로 둔다.
  const exportMeta: ExportMeta = {
    id: item.id,
    kind: 'interpretation',
    title: item.title || '',
    court: '고용노동부',
    date: item.decision_date,
    caseNumber: item.doc_number || null,
    sourceUrl: publicSourceUrl(item.original_url) ?? publicSourceUrl(item.url),
    pageUrl,
    textKind: item.collected_body ? '원문' : '정리본',
  };

  const copySource = {
    docNumber: exportMeta.caseNumber,
    date: item.decision_date,
    url: exportMeta.sourceUrl ?? pageUrl,
  };
  const inquiryHeading = '질의·요약 (수집 내용)';
  const answerHeading = answerExportTitle === '질의 요지' ? '질의·회시 요약 (수집 내용)' : '회시·판단 요약 (수집 내용)';
  const bodyHeading = '별도로 확보한 수집 본문';

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '홈', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: '행정해석 검색', item: `${SITE_URL}/decisions?type=admin` },
          { '@type': 'ListItem', position: 3, name: item.doc_number || item.title, item: pageUrl },
        ],
      },
      {
        '@type': 'Article',
        '@id': pageUrl,
        headline: item.title,
        description: item.summary || item.title,
        ...(item.decision_date && { datePublished: item.decision_date }),
        author: { '@type': 'Organization', name: '고용노동부' },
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
          <article className="reading-main">
            <Link
              href="/decisions?type=admin"
              className="mb-6 inline-flex items-center gap-1.5 text-[13px] transition-colors hover:opacity-70"
              style={{ color: 'var(--color-text-secondary)' }}
            >
              <ArrowLeft size={14} />
              행정해석 검색
            </Link>

            <header className="editorial-reading-header">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium"
                  style={{ backgroundColor: 'var(--color-accent-light)', color: 'var(--color-accent)' }}
                >
                  <FileText size={11} />
                  행정해석
                </span>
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

              {item.doc_number && (
                <div className="flex items-center gap-2 mb-2">
                  <FileText size={14} style={{ color: 'var(--grey-700)' }} />
                  <span className="text-[13px]" style={{ color: 'var(--grey-700)' }}>
                    {item.doc_number}
                  </span>
                </div>
              )}

              <h1
                className="t-h2 mb-3"
                style={{ color: 'var(--color-text-primary)' }}
              >
                {item.title}
              </h1>

              <TagRow keywordsMatched={item.keywords_matched} />
            </header>

            <div className="editorial-source"><OfficialSourceLink urls={[item.original_url,item.url]} /></div>
            {datasetAttribution(item.original_url) && (
              <p className="mb-2 text-sm" style={{ color: 'var(--grey-700)' }}>
                출처: <a href={MOEL_QNA_DATASET.pageUrl} target="_blank" rel="noopener noreferrer" className="underline">{datasetAttribution(item.original_url)}</a>.
                제공기관이 비식별 처리한 자료라 원문과 다를 수 있다고 밝혔습니다.
              </p>
            )}

            <details className="mb-4 space-y-3 text-sm" style={{ color: 'var(--color-text-secondary)' }}>
              <summary className="cursor-pointer">수집한 글이라 원문과 다를 수 있어요. 원문과 대조하세요.</summary>
              <p>수집 내용입니다. 전문 여부와 구획·문단·표의 원형 보존은 확인되지 않았으며, 앞뒤 누락이나 단어 공백 손상이 있을 수 있습니다. 원문 출처와 대조하세요.</p>
              {showDetailNotice && <p>저장된 요약입니다. HTML 형식은 안전하게 표시하지만 잘린 내용을 복구하거나 전문임을 보증하지 않습니다. 별도 수집 본문이 있으면 아래에서 확인하세요.</p>}
              {item.collected_body && <p>위 요약과 별도로 저장된 본문입니다. 원본 완전성·구획 보존은 미확인입니다. HTML의 실행 요소는 표시하지 않습니다.</p>}
            </details>

            <DecisionExportBar
              compact
              meta={exportMeta}
              hasSections={Boolean(inquiry || answer || body)}
              hasSummary={Boolean(inquiry || answer)}
            />

            {/* 질의·회시가 따로 저장된 글만 — 순서·복사 결과는 그대로 두고 회시로 건너뛰는 길만 준다 */}
            {answerFirst && (
              <a
                href="#interpretation-answer"
                className="mb-6 inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-semibold"
                style={{ color: 'var(--color-text-primary)', borderColor: 'var(--color-border)' }}
              >
                회시 바로 보기
              </a>
            )}

            {inquiry && (
              <section className="editorial-evidence">
                <div className="mb-3 flex items-start justify-between gap-2">
                  <h2 className="min-w-0 text-[15px] font-bold" style={{ color: 'var(--color-text-primary)' }}>{inquiryHeading}</h2>
                  <BlockCopyButton heading={inquiryHeading} {...copySource} />
                </div>
                <div
                  className="editorial-evidence-body"
                  {...exportAttrs('section summary', '질의 요지', false)}
                >
                  <CollectedSourceBody text={inquiry} anchorScope="interpretation-inquiry" sourceLines={sourceLines} />
                </div>
              </section>
            )}

            {answer && (
              <section className="editorial-evidence" id="interpretation-answer" tabIndex={-1} aria-labelledby="interpretation-answer-heading" style={{ scrollMarginTop: 'var(--reading-anchor-offset)' }}>
                <div className="mb-3 flex items-start justify-between gap-2">
                  <h2 id="interpretation-answer-heading" className="min-w-0 text-[15px] font-bold" style={{ color: 'var(--color-text-primary)' }}>{answerHeading}</h2>
                  <BlockCopyButton heading={answerHeading} {...copySource} />
                </div>
                <div
                  className="editorial-evidence-body"
                  {...(answerExportTitle
                    ? exportAttrs('section summary', answerExportTitle, false)
                    : exportAttrs('quote', answerHeading, false))}
                >
                  <CollectedSourceBody text={answer} anchorScope="interpretation-answer" sourceLines={sourceLines} />
                </div>
              </section>
            )}

            {body && <section className="editorial-evidence" id="collected-source-body">
              <div className="mb-3 flex items-start justify-between gap-2">
                <h2 className="min-w-0 text-[15px] font-bold">{bodyHeading}</h2>
                <BlockCopyButton heading={bodyHeading} {...copySource} />
              </div>
              <div {...exportAttrs('section', '본문', false)}>
                <CollectedSourceBody text={body} anchorScope="interpretation-body"/>
              </div>
            </section>}

            {related.length > 0 && (
              <section className="mt-10 pt-8" style={{ borderTop: '1px solid var(--color-border)' }}>
                <h2 className="flex items-center gap-2 text-[17px] font-bold mb-5" style={{ color: 'var(--color-text-primary)' }}>
                  <FileText size={18} style={{ color: 'var(--color-accent)' }} />
                  관련 행정해석
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  {related.map((r) => (
                    <Link
                      key={r.id}
                      href={`/interpretations/${encodeURIComponent(r.id)}`}
                      className="rounded-xl border p-4 transition-shadow hover:shadow-md"
                      style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg-surface)' }}
                    >
                      <div className="text-[12px] mb-1" style={{ color: 'var(--grey-700)' }}>
                        {r.doc_number}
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
            )}

            <section className="mt-10 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Link
                  href={`/decisions?type=admin&q=${encodeURIComponent(item.keywords_matched?.[0] || item.title.split(' ')[0])}`}
                  className="flex items-center gap-3 rounded-xl border p-5 transition-shadow hover:shadow-md"
                  style={{ borderColor: 'var(--color-accent)', backgroundColor: 'var(--blue-50)' }}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--color-accent)' }}>
                    <Search size={18} style={{ color: 'white' }} />
                  </div>
                  <div>
                    <p className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>관련 해석 검색</p>
                    <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>같은 주제의 다른 행정해석 확인</p>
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

          <aside className="reading-sidebar">
            <div className="reading-sidebar-content space-y-6">
              <div
                className="editorial-rail-panel"
              >
                <h3 className="text-[14px] font-bold mb-3" style={{ color: 'var(--color-text-primary)' }}>
                  문서 정보
                </h3>
                <dl className="space-y-2 text-[13px]">
                  {item.doc_number && (
                    <div>
                      <dt style={{ color: 'var(--grey-700)' }}>문서번호</dt>
                      <dd className="font-medium" style={{ color: 'var(--color-text-primary)' }}>{item.doc_number}</dd>
                    </div>
                  )}
                  {dateStr && (
                    <div>
                      <dt style={{ color: 'var(--grey-700)' }}>회신일</dt>
                      <dd className="font-medium" style={{ color: 'var(--color-text-primary)' }}>{dateStr}</dd>
                    </div>
                  )}
                  {item.keywords_matched && item.keywords_matched.length > 0 && (
                    <div>
                      <dt style={{ color: 'var(--grey-700)' }}>키워드</dt>
                      <dd className="font-medium" style={{ color: 'var(--color-text-primary)' }}>
                        {item.keywords_matched.join(', ')}
                      </dd>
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
