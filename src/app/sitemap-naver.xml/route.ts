import { NextResponse } from 'next/server';
import { SITE_URL } from '@/lib/constants';
import { NAVER_SITEMAPS } from '@/lib/sitemap-naver';

/**
 * 네이버에만 내는 판정례·판례 사이트맵의 색인 파일. 자세한 이유는 src/lib/sitemap-naver.ts 머리말.
 * 네이버가 색인 파일을 못 읽으면 아래 두 주소를 각각 제출하면 된다.
 */
export const dynamic = 'force-dynamic';

export async function GET() {
  const entries = Object.keys(NAVER_SITEMAPS)
    .map((name) => `  <sitemap><loc>${SITE_URL}/sitemap-naver/${name}.xml</loc></sitemap>`)
    .join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</sitemapindex>`;
  return new NextResponse(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
