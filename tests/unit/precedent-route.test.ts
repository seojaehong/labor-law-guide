// /api/tools/precedent — 키 없는 판례 인용 대조용 판례 전문 중계. 사건번호만 받고, 설정이 없으면 503(합성 사건).
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const limit = vi.hoisted(() => vi.fn(async (): Promise<{ allowed: boolean; failed?: boolean }> => ({ allowed: true })));
const drf = vi.hoisted(() => vi.fn(async (): Promise<unknown> => null));
const outcome = vi.hoisted(() => vi.fn());

vi.mock('@/lib/usage/server', () => ({
  withToolUsage: async (_id: string, _path: string, run: (c: unknown) => Promise<unknown>) => run({ setTool: vi.fn(), setOutcome: outcome }),
}));
vi.mock('@/lib/rate-limit', () => ({ hashIp: () => 'h', extractIp: () => '', incrRateLimit: limit }));
vi.mock('../../tools/k-labor/lib/cite-check.mjs', () => ({ drfFetchBody: drf }));

const { GET } = await import('@/app/api/tools/precedent/route');
const { precedentLookupConfigured } = await import('@/lib/precedent-lookup');

const req = (qs: string) => new NextRequest(`https://example.test/api/tools/precedent?${qs}`);
const env = { ...process.env };

beforeEach(() => {
  process.env.LAW_OC = 'synthetic-oc';
  limit.mockClear();
  drf.mockReset();
  outcome.mockClear();
});
afterEach(() => { process.env = { ...env }; });

describe('precedentLookupConfigured', () => {
  it('LAW_OC 또는 중계 두 값이 있어야 켜지고, K_LABOR_PREC_LOOKUP=false 면 끈다', () => {
    expect(precedentLookupConfigured({})).toBe(false);
    expect(precedentLookupConfigured({ LAW_OC: 'x' })).toBe(true);
    expect(precedentLookupConfigured({ LAW_PROXY_URL: 'https://p.test' })).toBe(false);
    expect(precedentLookupConfigured({ LAW_PROXY_URL: 'https://p.test', LAW_PROXY_TOKEN: 't' })).toBe(true);
    expect(precedentLookupConfigured({ LAW_OC: 'x', K_LABOR_PREC_LOOKUP: 'false' })).toBe(false);
  });
});

describe('GET /api/tools/precedent', () => {
  it('사건번호·법원·선고일로 전문을 받아 돌려주고, CDN 에 하루 둔다', async () => {
    drf.mockResolvedValue({ court: '대법원', date: '2099-01-09', text: '판결 전문', source: '법제처' });
    const res = await GET(req('caseNo=2099다1&court=대법원&date=2099-01-09'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, found: true, court: '대법원', date: '2099-01-09', text: '판결 전문', source: '법제처' });
    expect(res.headers.get('cache-control')).toMatch(/s-maxage=86400/);
    expect(drf).toHaveBeenCalledWith('대법원', '2099다1', { date: '2099-01-09' });
  });

  it('노동위원회 사건번호도 받는다 · 다른 법원 판결만 있으면 found:false 와 그 법원', async () => {
    drf.mockResolvedValue({ court: '청주지방법원', date: '2098-01-01', text: null, source: '법제처' });
    const r = await (await GET(req('caseNo=2099나3&court=대전고등법원'))).json();
    expect(r).toEqual({ ok: true, found: false, court: '청주지방법원', date: '2098-01-01', source: '법제처' });
    drf.mockResolvedValue(null);
    expect(await (await GET(req('caseNo=중앙2096부해44&court=중앙노동위원회'))).json()).toEqual({ ok: true, found: false });
  });

  it('사건번호 모양이 아니면 법제처를 부르지 않고 400 — 문서 글 같은 긴 값은 받지 않는다', async () => {
    for (const qs of ['caseNo=', 'caseNo=근로자에게 정기적으로 지급하는', 'caseNo=2099다1&court=<script>', 'caseNo=2099다1&date=2099.1.9']) {
      expect((await GET(req(qs))).status).toBe(400);
    }
    expect(drf).not.toHaveBeenCalled();
  });

  it('설정이 없으면 503 not-configured, 한도를 넘으면 429, 법제처 오류는 502', async () => {
    delete process.env.LAW_OC;
    const off = await GET(req('caseNo=2099다1'));
    expect(off.status).toBe(503);
    expect((await off.json()).reason).toBe('not-configured');
    expect(outcome).toHaveBeenCalledWith('error', 'not_configured');
    process.env.LAW_OC = 'synthetic-oc';
    limit.mockResolvedValueOnce({ allowed: false });
    expect((await GET(req('caseNo=2099다1'))).status).toBe(429);
    drf.mockRejectedValue(new Error('법제처에 닿지 못했습니다(TimeoutError).'));
    const bad = await GET(req('caseNo=2099다1'));
    expect(bad.status).toBe(502);
    expect((await bad.json()).message).toMatch(/닿지 못했습니다/);
  });
});
