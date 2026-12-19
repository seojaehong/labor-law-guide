import { SITE_URL } from '@/lib/constants';
import { supabaseServer } from '@/lib/supabase-server';
import { NLRC_SITEMAP_VIEW } from '@/lib/sitemap-config';

/**
 * 네이버 서치어드바이저에만 따로 내는 판정례·판례 사이트맵 (261219 마케팅).
 *
 * /sitemap.xml 은 2026-09-11 부터 사람이 쓴 글만 싣는다(구글 색인 0건 대응, sitemap-config.ts 머리말).
 * 그 결정은 그대로 둔다 — 이 파일들은 robots.txt 에도, /sitemap.xml 색인에도 걸지 않는다.
 *
 * 표마다 파일을 나눈다. 한 파일 상한(5만 건)을 넘기면 **자르지 않고 실패한다** —
 * 잘린 사이트맵을 조용히 내보내는 것보다 503 이 낫다(sitemap-config 2026-09-07 사고).
 * 서버1 검수(PR #480): 한 파일에 합쳐 slice 하던 첫 판은 cases 775건을 말없이 버렸다.
 */

export const SITEMAP_NAVER_LIMIT = 50_000;

export const NAVER_SITEMAPS = {
  decisions: { table: NLRC_SITEMAP_VIEW, path: '/decisions/' },
  cases: { table: 'cases', path: '/cases/' },
} as const;

export type NaverSitemapName = keyof typeof NAVER_SITEMAPS;

type Row = { id: string; decision_date: string | null };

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

/**
 * id 기준으로 끝까지 넘겨 받는다(keyset). 오프셋(range)은 깊어지면 시간 초과가 나고,
 * fetchAllRows 는 오류를 만나면 조용히 멈춰 잘린 목록을 돌려준다(미리보기에서 7,000건에서 멈춤).
 * 오류든 상한 초과든 던진다.
 */
async function fetchAllByKey(table: string): Promise<Row[]> {
  const out: Row[] = [];
  let last: string | null = null;
  for (;;) {
    let q = supabaseServer.from(table).select('id, decision_date').order('id', { ascending: true }).limit(1000);
    if (last !== null) q = q.gt('id', last);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data || []) as Row[];
    out.push(...rows);
    if (out.length > SITEMAP_NAVER_LIMIT) {
      throw new Error(`${table}: ${SITEMAP_NAVER_LIMIT}건 초과 — 파일을 더 나눠야 한다`);
    }
    if (rows.length < 1000) return out;
    last = rows[rows.length - 1].id;
  }
}

export async function buildNaverSitemap(name: NaverSitemapName): Promise<string> {
  const { table, path } = NAVER_SITEMAPS[name];
  const rows = await fetchAllByKey(table);
  const body = rows
    .map((r) => {
      const lastmod = isoDate(r.decision_date);
      return `  <url><loc>${xmlEscape(`${SITE_URL}${path}${encodeURIComponent(r.id)}`)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}</url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>`;
}
