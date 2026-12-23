import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '@/app/api/laws/usage/route';
import { recordNewYearClick } from '@/lib/laws/newyear-clicks';

const io = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), abortSignal: vi.fn() }));
vi.mock('@/lib/supabase-server', () => ({ supabaseAdmin: { from: io.from } }));

const post = (body: unknown, headers: Record<string, string> = {}) => POST(new Request('https://yellowenvelope.kr/api/laws/usage', {
  method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { host: 'yellowenvelope.kr', origin: 'https://yellowenvelope.kr', 'x-forwarded-for': '203.0.113.7', 'user-agent': 'fixture-agent', ...headers },
}));

beforeEach(() => {
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  io.from.mockReset().mockReturnValue({ insert: io.insert });
  io.insert.mockReset().mockReturnValue({ abortSignal: io.abortSignal });
  io.abortSignal.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('POST /api/laws/usage', () => {
  it.each(['ppt-blue-square', 'ppt-company-open', 'ppt-company-0', 'ppt-company-3', 'prompt-client', 'prompt-ppt', 'copy-all', 'copy-item'])('%s 를 횟수로만 남긴다', async action => {
    expect((await post({ action, ok: true, file: 'secret.pptx', text: '입력한 글' })).status).toBe(204);
    expect(io.from).toHaveBeenCalledWith('tool_usage_events');
    // 표에 가는 값 전체. 방문자·파일·입력값이 끼면 여기서 걸린다
    expect(io.insert.mock.calls).toEqual([[{
      tool_id: `laws-newyear-${action}`, path_kind: 'browser', result: 'ok', error_code: null,
      duration_ms: 0, created_at: expect.any(String),
    }]]);
    // 표의 tool_id 제약(20261205_tool_usage_events.sql)
    expect(io.insert.mock.calls[0][0].tool_id).toMatch(/^[a-z][a-z0-9_-]{0,79}$/);
  });

  // 코드는 표 제약(20261205_tool_usage_events.sql)이 받는 값이어야 한다
  it.each([
    ['copy-all', 'blocked'], ['prompt-client', 'blocked'], ['ppt-company-open', 'parse_failed'],
    ['ppt-company', 'internal_error'], ['ppt-report-present', 'internal_error'],
  ])('%s 실패는 %s 로 나눠 센다', async (action, code) => {
    expect((await post({ action, ok: false })).status).toBe(204);
    expect(io.insert.mock.calls[0][0]).toMatchObject({ result: 'error', error_code: code });
  });

  it.each([[{ action: 'other', ok: true }], [{ action: 'copy-all' }], [{ action: 'copy-all', ok: 'yes' }], [null], ['{']])('모르는 요청 %# 은 남기지 않는다', async body => {
    expect((await post(body)).status).toBe(400);
    expect(io.insert).not.toHaveBeenCalled();
  });

  it.each(['https://example.com', 'null', ''])('다른 사이트(%s)에서 온 요청은 막는다', async origin => {
    expect((await post({ action: 'copy-all', ok: true }, { origin })).status).toBe(403);
    expect(io.insert).not.toHaveBeenCalled();
  });

  it('미리보기에서는 받기만 하고 쓰지 않는다', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect((await post({ action: 'copy-all', ok: true })).status).toBe(204);
    expect(io.insert).not.toHaveBeenCalled();
  });

  it('데이터베이스가 죽어도 오류로 번지지 않는다', async () => {
    io.abortSignal.mockRejectedValue(new Error('down'));
    expect((await post({ action: 'copy-all', ok: true })).status).toBe(204);
  });
});

it('전송 실패가 버튼 쪽으로 새지 않는다', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('blocked'));
  vi.stubGlobal('fetch', fetch);
  expect(() => recordNewYearClick('prompt-notice', true)).not.toThrow();
  await Promise.resolve();
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ action: 'prompt-notice', ok: true });
});
