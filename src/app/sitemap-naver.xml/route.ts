import { NextResponse } from 'next/server';
import { SITE_URL } from '@/lib/constants';
import { supabaseServer } from '@/lib/supabase-server';
import { NLRC_SITEMAP_VIEW } from '@/lib/sitemap-config';

/**
 * 네이버 서치어드바이저에만 따로 내는 판정례·판례 사이트맵 (261219 마케팅).
 *
 * /sitemap.xml 은 2026-09-11 부터 사람이 쓴 글만 싣는다(구글 색인 0건 대응, sitemap-config.ts 머리말).
 * 그 결정은 그대로 둔다 — 이 파일은 robots.txt 에도, /sitemap.xml 색인에도 걸지 않는다.
 * 네이버는 지금 유일하게 일하는 검색 채널이고 /decisions·/cases 를 이미 노출하고 있어
 * (robots.ts 주석, Vercel 리퍼러 12/14~18 판정례 방문 192명) 발견 속도만 올리려는 것이다.
 *
 * 조건은 sitemap 과 같다: 판정례는 nlrc_sitemap_rows 뷰(= 페이지 noindex 조건과 같은 정본).
 * 사이트맵 한 파일 상한 5만 건을 넘기지 않게 자른다.
 */

export const revalidate = 86400;
export const dynamic = 'force-dynamic';

const MAX_URLS = 50_000;

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000 || d.getTime() > Date.now()) return null;
  return d.toISOString();
}

type Row = { id: string; decision_date: string | null };

/**
 * id 기준으로 끝까지 넘겨 받는다(keyset). 오프셋(range)은 뷰가 깊어지면 시간 초과가 나고,
 * fetchAllRows 는 오류를 만나면 조용히 멈춰 잘린 목록을 돌려준다(미리보기에서 7,000건에서 멈춤).
 * 여기서는 오류를 만나면 던진다 — 잘린 사이트맵보다 503 이 낫다.
 */
async function fetchAllByKey(table: string): Promise<Row[]> {
  const out: Row[] = [];
  let last: string | null = null;
  for (let p = 0; p < 60; p++) {
    let q = supabaseServer.from(table).select('id, decision_date').order('id', { ascending: true }).limit(1000);
    if (last !== null) q = q.gt('id', last);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data || []) as Row[];
    out.push(...rows);
    if (rows.length < 1000) return out;
    last = rows[rows.length - 1].id;
  }
  return out;
}

export async function GET() {
  let decisions: Row[] = [];
  let cases: Row[] = [];
  try {
    decisions = await fetchAllByKey(NLRC_SITEMAP_VIEW);
    cases = await fetchAllByKey('cases');
  } catch (e) {
    console.error('sitemap-naver 읽기 실패', e);
    // 못 읽었으면 빈 파일 대신 실패를 돌려준다 — 잘린 사이트맵이 캐시에 박히지 않게(sitemap-config 2026-09-07 사고)
    return new NextResponse('sitemap unavailable', { status: 503 });
  }

  const urls = [
    ...decisions.map((r) => ({ loc: `${SITE_URL}/decisions/${encodeURIComponent(r.id)}`, lastmod: isoDate(r.decision_date) })),
    ...cases.map((r) => ({ loc: `${SITE_URL}/cases/${encodeURIComponent(r.id)}`, lastmod: isoDate(r.decision_date) })),
  ].slice(0, MAX_URLS);

  const body = urls
    .map((u) => `  <url><loc>${xmlEscape(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`)
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>`;

  return new NextResponse(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=86400',
    },
  });
}
