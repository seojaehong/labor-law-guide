import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startToolUsage, withToolUsage } from '@/lib/usage/server';

const io = vi.hoisted(() => ({
  after: vi.fn<(write: () => Promise<void>) => void>(),
  insert: vi.fn(),
  abortSignal: vi.fn(),
  from: vi.fn(),
}));
vi.mock('next/server', () => ({ after: io.after }));
vi.mock('@/lib/supabase-server', () => ({ supabaseAdmin: { from: io.from } }));

describe('tool usage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fixture');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    io.from.mockReturnValue({ insert: io.insert });
    io.insert.mockReturnValue({ abortSignal: io.abortSignal });
    io.abortSignal.mockResolvedValue({ error: null });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('projects six metadata fields and never reads the response body', async () => {
    const response = Response.json({ input: 'fixture-input', output: 'fixture-output' });
    const observed = await withToolUsage('workplace', 'web-api', async () => response);
    expect(observed).toBe(response);
    expect(response.bodyUsed).toBe(false);
    expect(io.insert).not.toHaveBeenCalled();
    await io.after.mock.calls[0][0]();
    expect(io.from).toHaveBeenCalledWith('tool_usage_events');
    expect(io.insert.mock.calls).toEqual([[{
      tool_id: 'workplace', path_kind: 'web-api', result: 'ok', error_code: null,
      duration_ms: expect.any(Number), created_at: expect.any(String),
    }]]);
    expect(io.abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  });

  it('propagates the original tool exception and stores only a fixed code', async () => {
    const failure = new Error('fixture-exception');
    await expect(withToolUsage('workplace', 'web-api', async () => { throw failure; })).rejects.toBe(failure);
    await io.after.mock.calls[0][0]();
    expect(io.insert.mock.calls[0][0]).toMatchObject({ result: 'error', error_code: 'internal_error' });
    expect(JSON.stringify(io.insert.mock.calls)).not.toContain(failure.message);
  });

  it('keeps 429 distinct, ignores unregistered user-supplied names, and finishes once', async () => {
    const usage = startToolUsage('calc-dispatch', 'web-api');
    usage.setTool('fixture-unregistered');
    usage.finish('limited', 'rate_limited');
    usage.finish('ok');
    await io.after.mock.calls[0][0]();
    expect(io.insert.mock.calls).toHaveLength(1);
    expect(io.insert.mock.calls[0][0]).toMatchObject({ tool_id: 'calc-dispatch', result: 'limited', error_code: 'rate_limited' });
    expect(JSON.stringify(io.insert.mock.calls)).not.toContain('fixture-unregistered');
  });

  it('validates names and error codes at the write boundary', async () => {
    await withToolUsage('fixture-unregistered', 'mcp', async (usage) => {
      // @ts-expect-error An untyped integration may pass a raw string.
      usage.setOutcome('error', 'fixture-exception');
      return { output: 'fixture-output' };
    });
    await io.after.mock.calls[0][0]();
    expect(io.insert.mock.calls[0][0]).toMatchObject({
      tool_id: 'mcp', path_kind: 'mcp', result: 'error', error_code: 'internal_error',
    });
    expect(JSON.stringify(io.insert.mock.calls)).not.toContain('fixture-');
  });

  it('records abort before the handler settles and never records its late success', async () => {
    const abort = new AbortController();
    let resolve!: (value: Response) => void;
    const value = new Response(null);
    const pending = withToolUsage('workplace', 'web-api', () => new Promise<Response>((r) => { resolve = r; }), { signal: abort.signal });
    abort.abort();
    await io.after.mock.calls[0][0]();
    expect(io.insert.mock.calls[0][0]).toMatchObject({ result: 'error', error_code: 'cancelled' });
    resolve(value);
    expect(await pending).toBe(value);
    expect(io.insert).toHaveBeenCalledTimes(1);
  });

  it('preserves the tool response on database and scheduler failure', async () => {
    const response = new Response(null, { status: 429 });
    io.abortSignal.mockRejectedValue(new Error('fixture-storage'));
    expect(await withToolUsage('workplace', 'web-api', async () => response)).toBe(response);
    await expect(io.after.mock.calls[0][0]()).resolves.toBeUndefined();
    expect(io.insert.mock.calls[0][0]).toMatchObject({ result: 'limited', error_code: 'rate_limited' });
    io.after.mockImplementation(() => { throw new Error('fixture-scheduler'); });
    expect(await withToolUsage('workplace', 'web-api', async () => response)).toBe(response);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('fixture-');
  });
});
