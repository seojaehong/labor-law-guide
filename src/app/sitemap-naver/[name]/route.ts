import { NextResponse } from 'next/server';
import { NAVER_SITEMAPS, buildNaverSitemap, type NaverSitemapName } from '@/lib/sitemap-naver';

// 캐시는 응답 헤더 s-maxage 가 한다(force-dynamic 이라 revalidate 는 두지 않는다).
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name: raw } = await params;
  const name = raw.replace(/\.xml$/, '');
  if (!(name in NAVER_SITEMAPS)) {
    return new NextResponse('Not Found', { status: 404 });
  }
  try {
    const xml = await buildNaverSitemap(name as NaverSitemapName);
    return new NextResponse(xml, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      },
    });
  } catch (e) {
    console.error('sitemap-naver 실패', name, e);
    return new NextResponse('sitemap unavailable', { status: 503 });
  }
}
