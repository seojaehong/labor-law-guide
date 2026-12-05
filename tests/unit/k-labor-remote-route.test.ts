import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import * as route from '@/app/api/mcp/[transport]/route';
import {
  MAX_MCP_BODY_BYTES,
  MAX_MCP_JSON_ELEMENTS,
  MAX_MCP_TOOL_ELEMENTS,
  MCP_RATE_LIMIT_PER_MINUTE,
  REMOTE_OFFICE_ENVELOPE_BYTES,
  REMOTE_OFFICE_MAX_BASE64_CHARS,
  REMOTE_OFFICE_MAX_INPUT_BYTES,
} from '@/lib/mcp/request-boundary';
import { REMOTE_TOOLS } from '../../tools/k-labor/remote.mjs';

const track = vi.hoisted(() => vi.fn());
const elapsed = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sanction-cases', () => ({ fetchSanctionCases: async () => { throw new Error('synthetic'); } }));
vi.mock('@/lib/usage/server', () => ({
  withToolUsage: async (
    id: string,
    path: string,
    run: (usage: { setOutcome(result: string, code?: string): void }) => Promise<Response>,
    options?: { startedAt?: number },
  ) => {
    let outcome: { result: string; code?: string } | undefined;
    const response = await run({ setOutcome: (result, code) => { outcome = { result, code }; } });
    elapsed(performance.now() - (options?.startedAt ?? performance.now()));
    track(id, path, outcome?.result ?? (response.status === 429 ? 'limited' : 'ok'),
      outcome?.code ?? (response.status === 429 ? 'rate_limited' : null));
    return response;
  },
}));

// 서버/SDK까지 로컬 메모리에서 실행한다. 네트워크·개인정보·실제 호스트 설정은 쓰지 않는다.
const URL_ = 'https://example.test/api/mcp/mcp';
const HEAD = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
const PLAIN_WEEK = { fullAttendance: true, joinedMidWeek: false, endsBeforeWeekEnd: false };
function req(body: string, headers: HeadersInit = HEAD) {
  return new Request(URL_, { method: 'POST', headers, body });
}
async function rpc(body: object) {
  const res = await route.POST(req(JSON.stringify(body)));
  return { status: res.status, headers: res.headers, json: await res.json() };
}
function call(name: string, args: object, id = 2) {
  return rpc({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
}

beforeEach(() => { vi.stubEnv('K_LABOR_REMOTE_ENABLED', 'true'); track.mockClear(); elapsed.mockClear(); });
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('원격 k-labor 라우트', () => {
  it('classifies contract validation after SDK dispatch', async () => {
    const response = await call('check_contract', { contract: [] });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.json.result.content[0].text)).toMatchObject({ ok: false });
    expect(track.mock.calls).toEqual([['check_contract', 'mcp', 'error', 'invalid_request']]);
  });

  it('classifies a rejected sanction case lookup', async () => {
    const key = 'synthetic-test-authorization';
    vi.stubEnv('SANCTION_API_TOKEN', key);
    const response = await route.POST(req(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_sanction_cases', arguments: { type: 'sexual' } },
    }), { ...HEAD, authorization: `Bearer ${key}` }));
    expect(response.status).toBe(200);
    expect((await response.json()).result.isError).toBe(true);
    expect(track.mock.calls).toEqual([['search_sanction_cases', 'mcp', 'error', 'upstream_failed']]);
  });
  it('선호 리전·동적 Node 실행을 선언한다(실제 리전을 입증하는 시험은 아님)', () => {
    expect(route.preferredRegion).toBe('icn1');
    expect(route.dynamic).toBe('force-dynamic');
    expect(route.runtime).toBe('nodejs');
  });

  it('K_LABOR_REMOTE_ENABLED=false 이면 닫힌다', async () => {
    vi.stubEnv('K_LABOR_REMOTE_ENABLED', 'false');
    expect((await rpc(list)).status).toBe(503);
  });

  it.each([undefined, '', '1'])('별도 설정이 없으면 열려 있다: %s', async (value) => {
    vi.stubEnv('K_LABOR_REMOTE_ENABLED', value);
    expect((await rpc(list)).status).toBe(200);
  });

  it('같은 IP 가 분당 한도를 넘으면 429, 다른 IP 는 영향이 없다', async () => {
    const send = (ip: string) => route.POST(req(JSON.stringify(list), { ...HEAD, 'cf-connecting-ip': ip }));
    for (let i = 0; i < MCP_RATE_LIMIT_PER_MINUTE; i++) expect((await send('203.0.113.9')).status).toBe(200);
    const over = await send('203.0.113.9');
    expect(over.status).toBe(429);
    expect(over.headers.get('retry-after')).toBeTruthy();
    expect((await send('203.0.113.10')).status).toBe(200);
    expect(track.mock.calls).toEqual([['mcp', 'mcp', 'limited', 'rate_limited']]);
  });

  it('counts each tool call once, including schema and tool failures, without caller-supplied labels', async () => {
    await rpc(list);
    await call('calc_weekly_holiday_pay', { hourlyWage: 10320, weeklyHours: 40, ...PLAIN_WEEK });
    await call('calc_weekly_holiday_pay', { hourlyWage: 'synthetic-invalid' });
    await call('inspect_xlsx_bytes', { base64: 'synthetic-invalid' });
    await call('private-filename-synthetic.pdf', {});
    await call('search_sanction_cases', {});
    expect(track.mock.calls).toEqual([
      ['calc_weekly_holiday_pay', 'mcp', 'ok', null],
      ['calc_weekly_holiday_pay', 'mcp', 'error', 'invalid_request'],
      ['inspect_xlsx_bytes', 'mcp', 'error', 'internal_error'],
      ['mcp', 'mcp', 'error', 'invalid_request'],
      ['mcp', 'mcp', 'error', 'invalid_request'],
    ]);
  });

  it('records canonical transport failures without reading rejected bodies for labels', async () => {
    await route.POST(req('{'));
    await route.POST(req('{}', { ...HEAD, 'content-length': String(MAX_MCP_BODY_BYTES + 1) }));
    vi.stubEnv('K_LABOR_REMOTE_ENABLED', 'false');
    await rpc(list);
    expect(track.mock.calls).toEqual([
      ['mcp', 'mcp', 'error', 'parse_failed'],
      ['mcp', 'mcp', 'error', 'invalid_request'],
      ['mcp', 'mcp', 'error', 'blocked'],
    ]);
  });

  it('records an authorized private tool using its registered identifier', async () => {
    const token = 'synthetic-token-0123456789abcdef';
    vi.stubEnv('SANCTION_API_TOKEN', token);
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
      name: 'search_sanction_cases', arguments: { type: 'secret' },
    } };
    // This unindexed category returns a notice without querying the database.
    const response = await route.POST(req(JSON.stringify(body), { ...HEAD, authorization: `Bearer ${token}` }));
    expect(response.status).toBe(200);
    expect(track.mock.calls).toEqual([['search_sanction_cases', 'mcp', 'ok', null]]);
  });

  it.each(['tool', 'malformed'])('includes time spent reading the body for %s', async (kind) => {
    let now = 100;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const data = kind === 'malformed' ? '{' : JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'calc_weekly_holiday_pay', arguments: { hourlyWage: 10320, weeklyHours: 40, ...PLAIN_WEEK } } });
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        now += 450;
        controller.enqueue(new TextEncoder().encode(data));
        controller.close();
      },
    }, { highWaterMark: 0 });
    const init = { method: 'POST', headers: HEAD, body, duplex: 'half' };
    await route.POST(new Request(URL_, init));
    expect(elapsed).toHaveBeenLastCalledWith(450);
  });

  it('initialize에 원격 입력 전송 고지와 도구 기능이 있다', async () => {
    const { status, json, headers } = await rpc({
      jsonrpc: '2.0', id: 0, method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'synthetic-unit-test', version: '1' } },
    });
    expect(status).toBe(200);
    expect(json.result.serverInfo.name).toBe('k-labor');
    expect(json.result.capabilities.tools).toBeDefined();
    expect(json.result.instructions).toContain('서버로 전송');
    expect(headers.get('mcp-session-id')).toBeNull();
  });

  it('tools/list는 계약 도구를 포함한 37개를 공개하며 응답을 캐시하지 않는다', async () => {
    const { status, json, headers } = await rpc(list);
    expect(status).toBe(200);
    const names = json.result.tools.map((t: { name: string }) => t.name).sort();
    expect(names).toEqual([...REMOTE_TOOLS].sort());
    expect(names).toHaveLength(37); // 261203 make_tbm·broadcast·education_pptx_bytes 추가 · 261202 extract_docx_bytes 추가 · 261201 make_docx_from_markdown_bytes 추가 · 261127 calc_childcare_reduction_pay 는 게시 전까지 원격 제외(calcRemoteHeld)
    expect(headers.get('content-type')).toContain('application/json');
    expect(headers.get('cache-control')).toBe('no-store');
  });

  it('주휴수당의 정확한 계산값과 요청 ID를 보존한다', async () => {
    // 261127 — 평상 주(개근·입사 주 아님·퇴사 주 아님)를 말해야 금액이 나온다. 비우면 needs-input
    const { status, json } = await call('calc_weekly_holiday_pay', { hourlyWage: 10320, weeklyHours: 40, ...PLAIN_WEEK });
    expect(status).toBe(200);
    expect(json.id).toBe(2);
    expect(json.result.isError).not.toBe(true);
    expect(json.result.content[0].text).toContain('82,560');
  });

  it('노사협의회 확인 도구가 원격판에서 신고 기한을 낸다(숫자·날짜만 받는다)', async () => {
    const { status, json } = await call('assess_labor_council', { headcount: 45, installDate: '2026-11-20', today: '2026-11-10' });
    expect(status).toBe(200);
    expect(json.result.isError).not.toBe(true);
    const r = JSON.parse(json.result.content[0].text);
    expect(r.installation.result).toBe('설치 의무 있음');
    expect(r.deadlines.report.due).toBe('2026-12-05');
  });

  it('노사협의회 회의 확인 도구가 원격판에서 정원 기준 정족수·의결을 낸다(숫자·날짜만)', async () => {
    const { status, json } = await call('check_council_meeting', {
      kind: '정기', meetingDate: '2026-12-03', noticeDate: '2026-11-25', workerSeats: 5, employerSeats: 5, workerPresent: 4, employerPresent: 5,
      agenda: [{ type: '의결', article: '21-2', inFavor: 6 }], today: '2026-11-10',
    });
    expect(status).toBe(200);
    expect(json.result.isError).not.toBe(true);
    const r = JSON.parse(json.result.content[0].text);
    expect(r.quorum.held).toBe(true);
    expect(r.agenda[0].result).toBe('의결');
    expect(r.resolutionNotice.due).toBe('2026-12-13');
  });

  // G4 Act on 1 — 원격 오피스 한도는 본문 상한(request-boundary)에서 계산한다. 라우트를 실제로 지나 확인한다
  describe('원격 오피스 도구 — 라우트를 지나는 한도', () => {
    const smallXlsx = async () => {
      const { makeXlsxFromSpec } = await import('@/lib/office/xlsx/make');
      const r = await makeXlsxFromSpec({ sheets: [{ name: '평가표', columns: [{ key: 'id', header: 'ID' }, { key: 'h', header: '위험요인' }], rows: [{ id: 'H1', h: '합성' }] }] });
      if (!r.ok) throw new Error('make 실패');
      return Buffer.from(r.bytes).toString('base64');
    };

    it('정책 상한은 본문 상한 안에 들어간다', () => {
      expect(REMOTE_OFFICE_MAX_BASE64_CHARS + REMOTE_OFFICE_ENVELOPE_BYTES).toBe(MAX_MCP_BODY_BYTES);
      expect(Math.ceil(REMOTE_OFFICE_MAX_INPUT_BYTES / 3) * 4).toBeLessThanOrEqual(REMOTE_OFFICE_MAX_BASE64_CHARS);
    });

    it('작은 합성 xlsx 는 라우트를 지나 inspect·extract 된다', async () => {
      const b64 = await smallXlsx();
      const a = await call('inspect_xlsx_bytes', { base64: b64 });
      expect(a.status).toBe(200);
      expect(JSON.parse(a.json.result.content[0].text).ok).toBe(true);
      const b = await call('extract_xlsx_rows_bytes', { base64: b64 });
      expect(JSON.parse(b.json.result.content[0].text).rows[0].cells['위험요인'].raw).toBe('합성');
    });

    it('정책 상한을 1바이트 넘는 입력은 본문 상한 안이어도 INPUT_TOO_LARGE', async () => {
      const b64 = Buffer.from(new Uint8Array(REMOTE_OFFICE_MAX_INPUT_BYTES + 1)).toString('base64');
      const body = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'inspect_xlsx_bytes', arguments: { base64: b64 } } });
      if (body.length > MAX_MCP_BODY_BYTES) {
        // 스키마 max(REMOTE_OFFICE_MAX_BASE64_CHARS) 바로 위라 본문이 넘으면 413 — 어느 쪽이든 도구는 돌지 않는다
        expect((await route.POST(req(body))).status).toBe(413);
        return;
      }
      const res = await route.POST(req(body));
      const json = await res.json();
      expect(json.result.isError === true || JSON.parse(json.result.content[0].text).code === 'INPUT_TOO_LARGE').toBe(true);
    });

    it('본문 상한(64KB)을 넘는 base64 는 라우트가 413 으로 막는다', async () => {
      const b64 = Buffer.from(new Uint8Array(MAX_MCP_BODY_BYTES)).toString('base64');
      const res = await route.POST(req(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'extract_pptx_bytes', arguments: { base64: b64 } } })));
      expect(res.status).toBe(413);
    });
  });

  it('잘못된 도구 입력은 구조화된 오류를 낸다', async () => {
    const { status, json } = await call('calc_weekly_holiday_pay', { hourlyWage: 'invalid', weeklyHours: 40 });
    expect(status).toBe(200);
    expect(json.result.isError).toBe(true);
    expect(json.result.content[0].text).toContain('hourlyWage');
  });

  it.each(['make_form', 'send_fax'])('%s 호출을 허용하지 않는다', async (name) => {
    const { json } = await call(name, {});
    expect(json.result.isError).toBe(true);
    expect(json.result.content[0].text).toMatch(/not found/i);
  });

  it.each(['{', '', '"unfinished'])('깨진/빈 JSON은 즉시 parse error 응답: %s', async (body) => {
    const res = await route.POST(req(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32700);
  });

  it.each(['[]', '[{}]', 'null', '1', '"text"'])('배치·비객체 입력을 거부한다: %s', async (body) => {
    const res = await route.POST(req(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32600);
  });

  it('JSON media type이 아니면 415로 거부한다', async () => {
    const res = await route.POST(req('{}', { ...HEAD, 'content-type': 'text/plain' }));
    expect(res.status).toBe(415);
  });

  it('본문 크기를 Content-Length 없이도 제한한다', async () => {
    const res = await route.POST(req(' '.repeat(MAX_MCP_BODY_BYTES + 1)));
    expect(res.status).toBe(413);
  });

  it('선언된 초과 크기는 본문 파싱 전 거부한다', async () => {
    const res = await route.POST(req('{', { ...HEAD, 'content-length': String(MAX_MCP_BODY_BYTES + 1) }));
    expect(res.status).toBe(413);
  });

  it('깊은 JSON은 SDK 이전에 거부한다', async () => {
    const body = '{"x":'.repeat(40) + '0' + '}'.repeat(40);
    const res = await route.POST(req(body));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain('too complex');
  });

  it('본문 상한보다 작은 넓은 객체도 요소 수로 제한한다', async () => {
    const res = await route.POST(req(JSON.stringify({ x: Array(MAX_MCP_JSON_ELEMENTS + 1).fill(0) })));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toContain('too complex');
  });

  it('SDK 자체의 tools/call 요소 제한도 활성화되어 있다', async () => {
    const { status, json } = await call('calc_weekly_holiday_pay', {
      hourlyWage: 10320, weeklyHours: 40, unused: Array(MAX_MCP_TOOL_ELEMENTS).fill(0),
    });
    expect(status).toBe(200);
    expect(json.result.isError).toBe(true);
    expect(json.result.content[0].text).toMatch(/elements|1000/);
  });

  it('동시 요청 결과와 ID를 섞지 않는다', async () => {
    const results = await Promise.all([10000, 20000, 30000].map((hourlyWage, i) =>
      call('calc_weekly_holiday_pay', { hourlyWage, weeklyHours: 40, ...PLAIN_WEEK }, 10 + i)));
    results.forEach(({ json }, i) => {
      expect(json.id).toBe(10 + i);
      expect(json.result.content[0].text).toContain(((i + 1) * 80000).toLocaleString('en-US'));
    });
  });

  it('알림은 빈 202로 응답한다', async () => {
    const res = await route.POST(req(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })));
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');
  });

  it('SSE GET과 세션 DELETE는 제공하지 않는다', async () => {
    for (const handler of [route.GET, route.DELETE]) {
      const res = handler();
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('POST');
    }
  });

  it('다른 transport 경로로 도구를 공개하지 않는다', async () => {
    const res = await route.POST(new Request('https://example.test/api/mcp/unknown', { method: 'POST', headers: HEAD, body: JSON.stringify(list) }));
    expect(res.status).toBe(404);
  });

  it('입력과 예외를 console에 남기지 않는다', async () => {
    const spies = [vi.spyOn(console, 'log'), vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    await route.POST(req('{'));
    await call('calc_weekly_holiday_pay', { hourlyWage: 10320, weeklyHours: 40 });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('실제 SDK 클라이언트의 initialize → list → call 흐름이 JSON 전송과 호환된다', async () => {
    const client = new Client({ name: 'synthetic-client', version: '1' });
    const transport = new StreamableHTTPClientTransport(new URL(URL_), {
      // 네트워크 대신 같은 프로세스의 라우트로 연결한다. Claude 호스트 실측은 아니다.
      fetch: async (input, init) => {
        const request = new Request(input, init);
        return request.method === 'POST' ? route.POST(request) : route.GET();
      },
    });
    try {
      await client.connect(transport);
      expect((await client.listTools()).tools).toHaveLength(37);
      const result = await client.callTool({ name: 'calc_weekly_holiday_pay', arguments: { hourlyWage: 10320, weeklyHours: 40, ...PLAIN_WEEK } });
      expect(result.isError).not.toBe(true);
      expect(JSON.stringify(result.content)).toContain('82,560');
    } finally {
      await client.close();
    }
  });
});
