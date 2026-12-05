import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  setTool: vi.fn(),
  setOutcome: vi.fn(),
  entered: vi.fn(),
}));
const limit = vi.hoisted(() => vi.fn(async (): Promise<{ allowed: boolean; failed?: boolean }> => ({ allowed: true })));
const workplaces = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({ ok: false, reason: 'upstream' })));

vi.mock('@/lib/usage/server', () => ({
  withToolUsage: async (id: string, path: string, run: (context: typeof calls) => Promise<unknown>) => {
    calls.entered(id, path);
    return run(calls);
  },
}));
vi.mock('@/lib/rate-limit', () => ({
  hashIp: () => 'test',
  extractIp: () => '',
  incrRateLimit: limit,
}));
vi.mock('@/lib/workplace-lookup', () => ({
  normalizeBizNo: () => 'test',
  fetchWorkplaces: workplaces,
}));
vi.mock('@/lib/labor-calc', () => ({ calcOvertime: () => ({ amount: 1 }) }));

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/lib/supabase-server', () => ({ supabaseAdmin: null }));
import { POST as wageContext } from '@/app/api/tools/ordinary-wage-context/route';
import { POST as severanceContext } from '@/app/api/tools/severance-context/route';

import { POST as calculate } from '@/app/api/tools/calc/route';
import { GET as lookup } from '@/app/api/tools/workplace/route';
import { GET as directory } from '@/app/api/tools/branch-directory/route';
import { POST as precise } from '@/app/api/tools/work-rules-precise/route';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('web tool usage boundaries', () => {
  it.each([
    ['workplace', 'bizNo=test', lookup],
    ['branch-directory', 'bizNo=test', directory],
    ['branch-directory', 'address=test', directory],
  ] as const)('records a fail-open counter while serving %s?%s', async (id, query, handler) => {
    vi.clearAllMocks();
    limit.mockResolvedValueOnce({ allowed: true, failed: true });
    if (query.startsWith('bizNo')) workplaces.mockResolvedValueOnce({
      ok: true, rows: [{ name: 'a', address: 'a' }, { name: 'b', address: 'b' }],
    });
    const response = await handler(new NextRequest(`http://localhost/api/tools/${id}?${query}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
    expect(calls.setOutcome.mock.calls).toEqual([['error', 'upstream_failed']]);
  });

  it('records exhausted judgments with billable output and preserves the comparison response', async () => {
    vi.clearAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('WORK_RULES_PRECISE_ENABLED', '1');
    vi.stubEnv('WORK_RULES_PRECISE_ANTHROPIC_API_KEY', 'synthetic');
    vi.stubEnv('TURNSTILE_SECRET_KEY', '');
    const ask = vi.fn(async () => Response.json({ stop_reason: 'max_tokens', usage: { output_tokens: 1 } }));
    vi.stubGlobal('fetch', ask);
    const response = await precise(new Request('http://localhost/precise', { method: 'POST',
      body: JSON.stringify({ rules: '제1조(예시) 합성 조문.', since: '20990101' }),
    }));
    expect(ask).toHaveBeenCalledTimes(3);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ articles: 1, flagged: 1, rows: [{ '점검 결과': '추가 확인' }] });
    expect(calls.setOutcome.mock.calls).toEqual([['error', 'upstream_failed']]);
  });
  it('attributes a dispatched calculation without forwarding arguments', async () => {
    vi.clearAllMocks();
    const response = await calculate(new NextRequest('http://localhost/api/tools/calc', {
      method: 'POST',
      body: JSON.stringify({ tool: 'calc_overtime', args: { arbitrary: 'private' } }),
    }));
    expect(await response.json()).toEqual({ tool: 'calc_overtime', result: { amount: 1 } });
    expect(calls.entered).toHaveBeenCalledWith('calc-dispatch', 'web-api');
    expect(calls.setTool.mock.calls).toEqual([['calc_overtime']]);
  });

  it('does not forward an unknown user-supplied name', async () => {
    vi.clearAllMocks();
    const response = await calculate(new NextRequest('http://localhost/api/tools/calc', {
      method: 'POST', body: JSON.stringify({ tool: 'arbitrary private name' }),
    }));
    expect(response.status).toBe(400);
    expect(calls.entered).toHaveBeenCalledWith('calc-dispatch', 'web-api');
    expect(calls.setTool).not.toHaveBeenCalled();
  });

  it('records a failed lookup even though the legacy response is HTTP 200', async () => {
    vi.clearAllMocks();
    const response = await lookup(new NextRequest('http://localhost/api/tools/workplace?bizNo=test'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: false, reason: 'upstream' });
    expect(calls.entered).toHaveBeenCalledWith('workplace', 'web-api');
    expect(calls.setOutcome).toHaveBeenCalledWith('error', 'upstream_failed');
  });

  it.each([
    ['ordinary-wage-context', wageContext],
    ['severance-context', severanceContext],
  ] as const)('preserves the fallback payload while marking %s limited', async (id, route) => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const execute = () => route(new NextRequest('http://localhost/context', {method: 'POST', body: '{}'}));
    for (let n = 0; n < 30; n++) await execute();
    vi.clearAllMocks();
    const response = await execute();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({limited: true});
    expect(calls.entered).toHaveBeenCalledWith(id, 'web-api');
    expect(calls.setOutcome.mock.calls).toEqual([['limited', 'rate_limited']]);
  });
});
