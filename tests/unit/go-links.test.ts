import fs from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET, HEAD } from '@/app/go/[key]/route';

const io = vi.hoisted(() => ({ record: vi.fn() }));
vi.mock('next/server', () => ({ after: (run: () => unknown) => run() }));
vi.mock('@/lib/usage/server', () => ({ recordBrowserUsage: io.record }));

const call = (key: string, agent = 'Mozilla/5.0 KAKAOTALK 11.0', method = GET) =>
  method(new Request(`https://yellowenvelope.kr/go/${key}`, { headers: { 'user-agent': agent } }), { params: Promise.resolve({ key }) });

beforeEach(() => { io.record.mockReset(); vi.stubEnv('VERCEL_ENV', 'production'); });
afterEach(() => { vi.unstubAllEnvs(); });

it.each([
  ['start', '/howto/start', 'public/howto/start/index.html'],
  ['a-login', '/howto/gov-login', 'public/howto/gov-login/index.html'],
  ['a-forms', '/tools/mandate-forms', 'src/app/tools/mandate-forms/page.tsx'],
  ['b', '/howto/k-labor', 'public/howto/k-labor/index.html'],
])('%s 를 세고 있는 페이지로 넘긴다', async (key, target, file) => {
  const res = await call(key);
  expect([res.status, res.headers.get('location'), res.headers.get('cache-control')]).toEqual([302, target, 'no-store']);
  expect(io.record.mock.calls).toEqual([[`go-${key}`]]);
  expect(`go-${key}`).toMatch(/^[a-z][a-z0-9_-]{0,79}$/); // 표의 tool_id 제약
  expect(fs.existsSync(file)).toBe(true);
});

it('미리보기 수집기·주소 확인·운영 밖은 넘기기만 하고 세지 않는다', async () => {
  for (const agent of ['facebookexternalhit/1.1; kakaotalk-scrap/1.0', 'Googlebot/2.1', 'Yeti/1.1']) expect((await call('b', agent)).status).toBe(302);
  expect((await call('b', undefined, HEAD)).status).toBe(302);
  const early = new Request('https://yellowenvelope.kr/go/b', { headers: { 'user-agent': 'Mozilla/5.0', 'sec-purpose': 'prefetch;prerender' } });
  expect((await GET(early, { params: Promise.resolve({ key: 'b' }) })).status).toBe(302);
  vi.stubEnv('VERCEL_ENV', 'preview');
  expect((await call('b')).status).toBe(302);
  expect(io.record).not.toHaveBeenCalled();
});

it('소개 페이지는 세 도구를 모두 세는 주소로 건다', () => {
  const links = [...fs.readFileSync('public/howto/start/index.html', 'utf8').matchAll(/href="(\/go\/[^"]+)"/g)].map((m) => m[1]);
  expect(links).toEqual(['/go/a-forms', '/go/a-login', '/go/b']);
});

it('모르는 주소는 404 다', async () => {
  for (const key of ['c', 'constructor']) expect((await call(key)).status).toBe(404);
  expect(io.record).not.toHaveBeenCalled();
});
