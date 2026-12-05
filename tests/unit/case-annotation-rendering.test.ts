import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

vi.hoisted(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:1');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'synthetic');
});
import CaseDetailPage, { generateMetadata } from '@/app/cases/[id]/page';

const db = {
  item: {} as Record<string, unknown>,
  override: null as Response | null,
  queries: [] as string[],
};
const missing = () => Response.json({ code: 'PGRST116', details: 'The result contains 0 rows' }, { status: 406 });
beforeEach(() => {
  db.queries = [];
  db.override = null;
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input));
    if (url.origin !== 'http://127.0.0.1:1' || url.pathname !== '/rest/v1/cases') throw new Error('Unexpected fetch');
    const filter = url.searchParams.get('id')!;
    db.queries.push(filter);
    if (db.override) return db.override.clone();
    if (filter.startsWith('neq.')) return Response.json([]);
    return filter === 'eq.' + db.item.id ? Response.json(db.item) : missing();
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const wrap = (text: string) => `<law_cite ref="javascript:alert(1)" onclick="evil()">${text}</law_cite>`;
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

describe('case detail citation display boundaries', () => {
  it.each([wrap, (s: string) => escape(wrap(s)), (s: string) => escape(escape(wrap(s)))])('preserves references, summary and detail without exposing wrappers', async annotate => {
    db.item = Object.freeze({
      id: 'ilabor_annotation_fixture', case_number: '합성 사건', court: '합성 법원',
      title: '합성 회귀 검증', decision_date: '2026-10-01', case_type: null,
      verdict_type: null, keywords_matched: [], summary: annotate('요약 근로기준법 제23조'),
      holding_points: annotate('상세 근로기준법 제23조 제1항') + ' 그 법률관계가 위와 같이 <law_cite ref="파',
      law_references: annotate('근로기준법 제23조\r\n제1항') + '<script>evil()</script>',
      url: 'https://example.invalid/source', original_url: null,
    });
    const original = structuredClone(db.item);
    const params = Promise.resolve({ id: 'ilabor_annotation_fixture' });
    const html = renderToStaticMarkup(await CaseDetailPage({ params }));
    expect(html).not.toMatch(/law_cite/i);
    expect(html).toContain('근로기준법 제23조\r\n제1항');
    expect(html).toContain('요약 근로기준법 제23조');
    expect(html).toContain('상세 근로기준법 제23조 제1항');
    expect(html).toContain('그 법률관계가 위와 같이 [수집 중 끊긴 인용 표기]');
    expect(html).toContain('&lt;script&gt;evil()&lt;/script&gt;');
    expect(html).not.toMatch(/onclick=|href="javascript:|<script>evil/);
    const metadata = await generateMetadata({ params });
    expect(metadata.description).toBe('요약 근로기준법 제23조');
    expect(metadata.alternates?.canonical).toContain('/cases/ilabor_annotation_fixture');
    expect(db.item).toEqual(original);
  });
});

describe('case detail path', () => {
  const id = '합성법원_' + Array.from({ length: 8 }, (_, i) => `2099가합${9000 + i}(병합)`).join(',');
  const route = (segment: string) => ({ params: Promise.resolve({ id: segment }) });

  it('renders the complete encoded identifier and rejects a prefix', async () => {
    db.item = { id, title: '합성 병합 판결', case_number: '합성 사건', court: null };
    const full = route(encodeURIComponent(id));
    expect(renderToStaticMarkup(await CaseDetailPage(full))).toContain('합성 병합 판결');
    expect((await generateMetadata(full)).alternates?.canonical).toContain(encodeURIComponent(id));
    await expect(CaseDetailPage(route(encodeURIComponent(id.slice(0, -2))))).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    });
  });

  it('handles incomplete encoding in a route parameter before the database lookup', async () => {
    const truncated = route(encodeURIComponent(id) + '%EA%B0');
    await expect(CaseDetailPage(truncated)).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
    expect((await generateMetadata(truncated)).title).toBe('판례를 찾을 수 없습니다');
    expect(db.queries).toEqual([]);
  });

  it.each([
    ['empty 404', 404, '', null],
    ['array 404', 404, '[]', null],
    ['wrong id', 200, '{"id":"other"}', null],
    ['null', 200, 'null', null],
    ['multiple rows', 406, '{"code":"PGRST116","details":"The result contains 10 rows"}', 'PGRST116'],
    ['missing detail', 406, '{"code":"PGRST116"}', 'PGRST116'],
    ['wrong status', 503, '{"code":"PGRST116","details":"The result contains 0 rows"}', 'PGRST116'],
    ['statement timeout', 500, '{"code":"57014","message":"synthetic-private"}', '57014'],
    ['gateway', 414, 'synthetic-private', null],
  ] as const)('classifies %s as a lookup failure and logs only its context', async (_, status, body, code) => {
    const segment = encodeURIComponent(id);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.override = new Response(body, { status });
    await expect(CaseDetailPage(route(segment))).rejects.toThrow('Case lookup failed');
    expect(log).toHaveBeenCalledWith('Case lookup failed', {
      stage: 'case', pathBytes: Buffer.byteLength('/cases/' + segment), upstreamStatus: status, code,
    });
    await expect(generateMetadata(route(segment))).rejects.toThrow('Case lookup failed');
  }, 30_000);

  it('returns the article before starting the related query', async () => {
    db.item = { id, title: '합성 본문', case_type: null, court: '합성 법원' };
    const article = await CaseDetailPage(route(encodeURIComponent(id)));
    expect(db.queries).toEqual(['eq.' + id]);
    expect(renderToStaticMarkup(article)).toContain('합성 본문');
  });
});

it('records the original pathname byte length and Next failure phase without request content', async () => {
  const { onRequestError } = await import('@/instrumentation');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const path = '/cases/%41%2520B';
  await onRequestError(new Error('synthetic-private'), { path: path + '?q=private', method: 'GET', headers: {} }, {
    routerKind: 'App Router', routePath: '/cases/[id]', routeType: 'render', revalidateReason: undefined,
  });
  expect(log).toHaveBeenCalledWith('Case request failed',
    { name: 'Error', digest: undefined, stage: 'render', pathBytes: Buffer.byteLength(path) });
  expect(JSON.stringify(log.mock.calls)).not.toContain('synthetic-private');
});

it('records malformed encoding at route entry without logging the identifier', () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const path = '/cases/fixture%EA%B0';
  middleware(new NextRequest('http://example.invalid' + path));
  expect(log).toHaveBeenCalledWith('Invalid case path', { stage: 'route', pathBytes: Buffer.byteLength(path) });
  middleware(new NextRequest('http://example.invalid/cases/10%25'));
  expect(log).toHaveBeenCalledTimes(1);
});
