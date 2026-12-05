import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';
import { GET } from '@/app/api/markdown/route';

afterEach(() => vi.unstubAllGlobals());

it.each(['A%20B', '10%', 'A+B', '합성(병합), #?'])('preserves the HTML lookup URL for %s', async id => {
  const source = new URL('/cases/' + encodeURIComponent(id) + '?q=a%26b', 'http://example.invalid');
  const response = middleware(new NextRequest(source, { headers: { accept: 'text/markdown' } }));
  const rewrite = response.headers.get('x-middleware-rewrite')!;
  const upstream = vi.fn<typeof fetch>(async () => new Response('<main>fixture</main>'));
  vi.stubGlobal('fetch', upstream);
  const forwardedPath = response.headers.get('x-middleware-request-x-markdown-source-path');
  expect(forwardedPath).toBe(source.pathname + source.search);
  const headers = { host: source.host, 'x-forwarded-proto': 'http', 'x-markdown-source-path': forwardedPath! };
  const rendered = await GET(new NextRequest(rewrite, { headers }));
  expect(rendered.status).toBe(200);
  expect(upstream.mock.calls[0][0]).toBe(source.href);
});
