import type { Metadata } from 'next';
import Link from 'next/link';
import { publicMetadata } from '@/lib/public-metadata';
import { BRAND_NAME, SITE_URL } from '@/lib/constants';
import SubscribeForm from '@/components/SubscribeForm';

// 🔴 2026-12-09 신설. 재홍님 「사이트에 뉴스레터 신청은 조금더 가시성 있고 쉽게」(12/08).
//
// 왜 페이지를 따로 두나. 종전 입구는 셋 다 **화면 맨 아래**였다 —
// 홈 하단(home-bottom)·글 하단(article-footer)·판례 상세 하단(decision-footer).
// 그래서 「구독해 주세요」를 말할 때 **붙일 링크가 없었다.** 카톡·메일 서명·상담 답장에
// 넣을 주소가 없으면 입구는 사이트를 끝까지 내린 사람에게만 열린다.
// 이 페이지는 그 링크다. 가입 경로는 source='subscribe-page' 로 따로 쌓인다.
//
// 숫자를 적지 않는다 — 구독자 수(25명)는 적을수록 안 쓰는 쪽이 맞고,
// 「1만 명이 보는」 같은 문구는 사실이 아니다.
export const metadata: Metadata = publicMetadata({
  title: '「오늘의 일」 무료 뉴스레터 신청',
  description:
    '주요 노동 이슈와 법령·판례 동향을 메일로 보냅니다. 무료이며 언제든 해지할 수 있습니다.',
  alternates: { canonical: `${SITE_URL}/subscribe` },
  openGraph: {
    title: `「오늘의 일」 뉴스레터 신청 | ${BRAND_NAME}`,
    description: '주요 노동 이슈와 실무에 미치는 영향을 메일로 정리해 드립니다.',
    url: `${SITE_URL}/subscribe`,
    type: 'website',
    locale: 'ko_KR',
    images: [{ url: `${SITE_URL}/opengraph-image` }],
  },
});

const WHAT_YOU_GET = [
  {
    head: '최근 노동 이슈',
    body: '노동 관련 보도·고용노동부 발표·노동위원회 판정 중 실무에 닿는 것만 골라 정리합니다. 원문 링크를 그 문장 옆에 붙입니다.',
  },
  {
    head: '그래서 우리 회사는 무엇을 하나',
    body: '시행일이 정해진 개정은 날짜를, 아직 법안 단계인 것은 「발의됐다」고만 적습니다. 예고와 확정을 섞지 않습니다.',
  },
  {
    head: '주목할 판례·판정례',
    body: '주목할 판정과 판결을 사실관계, 법리, 적용으로 나눠 소개합니다.',
  },
];

export default function SubscribePage() {
  return (
    <div className="editorial-shell pt-8 pb-16 sm:pt-12 sm:pb-20">
      <div className="mx-auto max-w-[var(--layout-list-max)]">
        <h1 className="[word-break:keep-all] text-[28px] font-bold leading-tight sm:text-[34px]" style={{ color: 'var(--color-text-primary)' }}>
          노동뉴스 핵심을 메일로 받아보세요
        </h1>
        <p className="mt-3 max-w-[62ch] text-[15px] leading-relaxed sm:text-[16px]" style={{ color: 'var(--color-text-secondary)' }}>
          노무법인 위너스가 보내는 「오늘의 일」입니다. 이메일 주소를 입력하고 수신에 동의하면
          무료로 구독할 수 있습니다. 언제든 해지할 수 있습니다.
        </p>

        {/* 신청 상자를 먼저 둔다 — 설명을 읽은 뒤에야 입구가 나오면 또 「맨 아래」가 된다 */}
        <div className="mt-7">
          <SubscribeForm source="subscribe-page" />
        </div>

        <h2 className="mt-12 text-[20px] font-bold sm:text-[22px]" style={{ color: 'var(--color-text-primary)' }}>
          무엇이 오나
        </h2>
        <ul className="mt-4 border-t" style={{ borderColor: 'var(--color-text-primary)' }}>
          {WHAT_YOU_GET.map((it) => (
            <li key={it.head} className="border-b py-4" style={{ borderColor: 'var(--color-border)' }}>
              <p className="text-[16px] font-bold" style={{ color: 'var(--color-text-primary)' }}>{it.head}</p>
              <p className="mt-1 text-[14px] leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>{it.body}</p>
            </li>
          ))}
        </ul>

        <h2 className="mt-10 text-[20px] font-bold sm:text-[22px]" style={{ color: 'var(--color-text-primary)' }}>
          먼저 읽어보고 정하셔도 됩니다
        </h2>
        <p className="mt-2 text-[14px] leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
          사이트에서 지난 노동뉴스를 읽어볼 수 있습니다.{' '}
          <Link href="/blog" className="underline" style={{ color: 'var(--color-accent-ink)' }}>
            지난 글
          </Link>
          을 몇 편 보고 결정하셔도 됩니다.
        </p>

        <h2 className="mt-10 text-[20px] font-bold sm:text-[22px]" style={{ color: 'var(--color-text-primary)' }}>
          메일 주소는 이렇게 씁니다
        </h2>
        <ul className="mt-3 space-y-1.5 text-[14px] leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
          <li>· 이메일 주소는 뉴스레터 발송과 구독 관리에 사용합니다. 발송을 위해 메일 서비스 Resend에 이메일 주소를 전달합니다.</li>
          <li>· 해지하면 발송을 멈춥니다. 가입 기록(메일 주소와 해지 시각)은 남습니다 — 끊은 분께 다시 보내지 않기 위해서입니다.</li>
          <li>
            · 이름·전화번호·생년월일은 신청 양식에서 받지 않습니다. 자세한 내용은{' '}
            <Link href="/privacy" className="underline" style={{ color: 'var(--color-accent-ink)' }}>개인정보 처리방침</Link>
            을 확인해 주세요.
          </li>
        </ul>
      </div>
    </div>
  );
}
