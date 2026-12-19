// /api/tools/toego — 설정이 없으면 404, 하루 한도·카운터 고장은 닫힌 쪽으로, 응답은 no-store 와 brief 결과만.
import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adoptPackSet, GENERIC_PACK } from '../../tools/k-labor/lib/prose/check.mjs';

const state = vi.hoisted(() => ({ cfg: null as unknown, set: null as unknown, limit: { allowed: true, remaining: 19 } as Record<string, unknown>, keys: [] as string[] }));

vi.mock('@/lib/usage/server', () => ({
  withToolUsage: (_id: string, _path: string, run: (u: unknown) => Promise<Response>) => run({ setTool() {}, setOutcome() {} }),
}));
vi.mock('@/lib/rate-limit', () => ({
  extractIp: (r: Request) => r.headers.get('cf-connecting-ip') ?? 'unknown',
  hashIp: (ip: string) => crypto.createHash('sha256').update(ip).digest('hex').slice(0, 32),
  incrRateLimit: vi.fn(async (_scope: string, key: string) => { state.keys.push(key); return state.limit; }),
}));
vi.mock('@/lib/toego/server-pack', async (orig) => {
  const real = await orig<typeof import('../../src/lib/toego/server-pack')>();
  return { ...real, serverPackConfig: () => state.cfg, serverPackSet: async () => state.set };
});

const route = await import('../../src/app/api/tools/toego/route');
const post = (body: unknown, ip: string | null = '203.0.113.7') => route.POST(new Request('https://example.test/api/tools/toego', {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(ip ? { 'cf-connecting-ip': ip } : {}) },
  body: typeof body === 'string' ? body : JSON.stringify(body),
}));

function privatePackSet() {
  const p = structuredClone(GENERIC_PACK) as Record<string, unknown>;
  p.pack = 'synthetic-private';
  delete p.private;
  delete p.yield;
  return adoptPackSet([p]);
}

describe('/api/tools/toego', () => {
  beforeEach(() => {
    state.cfg = { sha256: 'a'.repeat(64), source: { sha256: 'a'.repeat(64), read: async () => new Uint8Array() } };
    state.set = privatePackSet();
    state.limit = { allowed: true, remaining: 19 };
    state.keys = [];
  });

  it('설정이 없으면 404 — 한도도 세지 않는다', async () => {
    state.cfg = null;
    const res = await post({ text: '가' });
    expect(res.status).toBe(404);
    expect(state.keys).toEqual([]);
  });

  it('점검 결과는 brief 이고 no-store, IP 는 해시로만 센다', async () => {
    const res = await post({ text: '잠재력을 잠금 해제한다. 이는 협업의 중요성을 강조한다.', genre: 'general' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, genre: 'general', remaining: 19 });
    expect(JSON.stringify(body)).not.toMatch(/"(rule|fix|word|frag)"/);
    expect(state.keys).toHaveLength(2);
    expect(state.keys[1]).toBe('toego-server');
    expect(state.keys[0]).toMatch(/^toego-web:[0-9a-f]{32}$/);
    expect(state.keys[0]).not.toContain('203.0.113.7');
  });

  it('하루 한도를 넘으면 429, 카운터가 죽으면 503 — 둘 다 점검하지 않는다', async () => {
    state.limit = { allowed: false, remaining: 0 };
    expect((await post({ text: '가' })).status).toBe(429);
    state.limit = { allowed: true, remaining: 20, failed: true };
    expect((await post({ text: '가' })).status).toBe(503);
  });

  it('IP 를 모르면 403, 깨진 JSON 은 400, 팩을 못 읽으면 503', async () => {
    expect((await post({ text: '가' }, null)).status).toBe(403);
    expect((await post('{')).status).toBe(400);
    state.set = null;
    expect(await (await post({ text: '가' })).json()).toMatchObject({ ok: false, error: 'PACK_UNAVAILABLE' });
  });

  it('너무 큰 본문은 읽기 전에 413', async () => {
    const res = await post({ text: '가'.repeat(150_000) });
    expect(res.status).toBe(413);
  });
});
