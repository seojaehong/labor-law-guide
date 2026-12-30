import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import * as route from '@/app/api/mcp/[transport]/route';
import { REMOTE_TOOLS, registerRemote } from '../../tools/k-labor/remote.mjs';
import { HUB_LINES, HUB_TOOLS, hubEntryOf, hubMembers, registerRemoteHub, rewriteLegacyCall } from '../../tools/k-labor/hub.mjs';
import { toolFailure } from '../../tools/k-labor/lib/common.mjs';
import { MAX_MCP_BODY_BYTES } from '@/lib/mcp/request-boundary';
import { bannedHits } from '@/lib/tool-kit/banned';

const track = vi.hoisted(() => vi.fn());
const filesConfig = vi.hoisted(() => vi.fn(() => null as unknown));
vi.mock('@/lib/mcp/doc-files', () => ({ docFilesConfig: filesConfig, noteOidcToken: vi.fn() }));
vi.mock('@/lib/sanction-cases', () => ({ fetchSanctionCases: async () => { throw new Error('synthetic'); } }));
vi.mock('@/lib/usage/server', () => ({
  withToolUsage: async (id: string, path: string, run: (u: { setOutcome(r: string, c?: string): void }) => Promise<Response>) => {
    let outcome: { result: string; code?: string } | undefined;
    const response = await run({ setOutcome: (result, code) => { outcome = { result, code }; } });
    track(id, path, outcome?.result ?? 'ok', outcome?.code ?? null);
    return response;
  },
}));

const MIN_WAGE = { unit: 'hour', amount: 10500 };
const HEAD = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

async function connect(register: (s: McpServer) => void) {
  const server = new McpServer({ name: 't', version: '0' });
  register(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: 't', version: '0' });
  await client.connect(a);
  return client;
}
const textOf = (r: unknown) => ((r as { content: { type: string; text?: string }[] }).content).filter((c) => c.type === 'text').map((c) => c.text).join('\n');

describe('k-labor 상위 진입점(hub)', () => {
  it('원격 공개 도구가 모두 진입점 하나에만 들어가고, 모두 「언제 쓰나」 한 줄이 있다', () => {
    const members = hubMembers();
    const all = Object.values(members).flat();
    expect([...all].sort()).toEqual([...REMOTE_TOOLS].sort());
    expect(new Set(all).size).toBe(all.length);
    for (const n of REMOTE_TOOLS) expect((HUB_LINES as Record<string, string>)[n], n).toBeTruthy();
    expect(hubEntryOf('count_regular_workers')).toBe('labor_check');
    expect(hubEntryOf('check_contractor')).toBe('labor_check');
    expect(hubEntryOf('calc_retirement_tax')).toBe('labor_calc');
    expect(hubEntryOf('list_hr_forms')).toBe('labor_office');
    expect(hubEntryOf('doc_read')).toBeUndefined();
  });

  it('도구 목록이 낱개 보기의 4분의 1 아래로 줄어든다', async () => {
    const flat = await (await connect((s) => registerRemote(s))).listTools();
    const hub = await (await connect((s) => registerRemoteHub(s))).listTools();
    expect(hub.tools.map((t) => t.name)).toEqual(HUB_TOOLS);
    const size = (x: unknown) => JSON.stringify(x).length;
    expect(size(hub.tools)).toBeLessThan(size(flat.tools) / 4);
    for (const t of hub.tools) {
      expect(bannedHits(`${t.title}\n${t.description}`), t.name).toEqual([]);
      expect(t.title, t.name).toBeTruthy();
      expect(t.annotations?.readOnlyHint, t.name).toBe(true);
    }
  });

  it('진입점으로 부른 결과가 낱개 도구 결과와 같다', async () => {
    const flat = await (await connect((s) => registerRemote(s))).callTool({ name: 'check_min_wage', arguments: MIN_WAGE });
    const hub = await (await connect((s) => registerRemoteHub(s))).callTool({ name: 'labor_calc', arguments: { tool: 'check_min_wage', args: MIN_WAGE } });
    expect(textOf(hub)).toBe(textOf(flat));
    expect(hub.isError).toBeFalsy();
  });

  it('args 를 빼면 그 도구의 설명과 입력 칸을 돌려준다', async () => {
    const r = await (await connect((s) => registerRemoteHub(s))).callTool({ name: 'labor_calc', arguments: { tool: 'calc_severance' } });
    const body = JSON.parse(textOf(r));
    expect(body).toMatchObject({ ok: true, tool: 'calc_severance' });
    expect(body.inputSchema.type).toBe('object');
    expect(Object.keys(body.inputSchema.properties).length).toBeGreaterThan(0);
  });

  it('입력이 틀리면 오류와 입력 칸을 같이 주고 invalid_request 로 센다', async () => {
    let seen: unknown;
    registerRemoteHub({
      registerTool(name: string, _cfg: unknown, handler: (a: unknown) => Promise<unknown>) {
        if (name === 'labor_calc') seen = handler;
      },
    });
    const r = await (seen as (a: unknown) => Promise<Record<string | symbol, unknown>>)({ tool: 'check_min_wage', args: { unit: 'hour', amount: 'synthetic-invalid' } });
    expect(r[toolFailure]).toBe('invalid_request');
    const body = JSON.parse(textOf(r));
    expect(body.ok).toBe(false);
    expect(body.inputSchema.properties.amount).toBeTruthy();
  });

  it('다른 진입점의 도구 이름은 받지 않는다', async () => {
    const r = await (await connect((s) => registerRemoteHub(s))).callTool({ name: 'labor_calc', arguments: { tool: 'check_contract', args: {} } });
    expect(r.isError).toBe(true);
  });

  it('예전 낱개 이름 호출을 진입점 호출로 바꾼다', () => {
    expect(rewriteLegacyCall({ name: 'check_min_wage', arguments: MIN_WAGE })).toEqual({ name: 'labor_calc', arguments: { tool: 'check_min_wage', args: MIN_WAGE } });
    expect(rewriteLegacyCall({ name: 'labor_calc', arguments: {} })).toBeNull();
    expect(rewriteLegacyCall({ name: 'doc_read', arguments: {} })).toBeNull();
  });
});

describe('원격 라우트 — 상위 진입점 보기', () => {
  beforeEach(() => { vi.stubEnv('K_LABOR_REMOTE_ENABLED', 'true'); vi.stubEnv('SANCTION_API_TOKEN', undefined); filesConfig.mockReturnValue(null); track.mockClear(); });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
  async function rpc(url: string, body: object) {
    const res = await route.POST(new Request(url, { method: 'POST', headers: HEAD, body: JSON.stringify(body) }));
    return { status: res.status, json: await res.json() };
  }
  const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };

  it('기본 주소는 낱개 도구 그대로, /api/mcp/hub 와 ?view=hub 는 진입점 3개', async () => {
    expect((await rpc('https://example.test/api/mcp/mcp', list)).json.result.tools).toHaveLength(REMOTE_TOOLS.length);
    for (const u of ['https://example.test/api/mcp/hub', 'https://example.test/api/mcp/mcp?view=hub']) {
      const names = (await rpc(u, list)).json.result.tools.map((t: { name: string }) => t.name);
      expect(names, u).toEqual(HUB_TOOLS);
    }
  });

  it('공개 Office 목록과 합성 서식 검사 결과는 낱개 보기와 같다', async () => {
    const flat = await connect((s) => registerRemote(s));
    const hub = await connect((s) => registerRemoteHub(s));
    try {
      const spec = { sheets: [{ name: '합성', columns: [{ key: 'a', header: '예시' }] }] };
      const made = JSON.parse(textOf(await flat.callTool({ name: 'make_xlsx_from_spec_bytes', arguments: { spec } })));
      expect(made.ok).toBe(true);
      const args = { base64: made.base64 };
      const direct = await flat.callTool({ name: 'inspect_xlsx_bytes', arguments: args });
      const grouped = await hub.callTool({ name: 'labor_office', arguments: { tool: 'inspect_xlsx_bytes', args } });
      expect(JSON.parse(textOf(grouped)).ok).toBe(true);
      expect(textOf(grouped)).toBe(textOf(direct));
      const catalog = (await hub.listTools()).tools.find(t => t.name === 'labor_office')!;
      expect(catalog.description).toContain('합성 표본');
      expect(catalog.description).toContain('개인정보는 보내지 않는다');
      expect(catalog.description).not.toContain('서버에 남기지 않는다');
    } finally {
      await flat.close();
      await hub.close();
    }
  });

  it('허용 목록·로그인 및 공통 HTTP 본문 제한을 두 보기에서 유지한다', async () => {
    filesConfig.mockReturnValue({ oauth: { secret: 'synthetic-test-only-secret-not-a-credential', origin: 'https://example.test', allowed: null } });
    for (const url of ['https://example.test/api/mcp/mcp', 'https://example.test/api/mcp/hub']) {
      const names = (await rpc(url, list)).json.result.tools.map((t: {name: string}) => t.name);
      expect(names).not.toContain('doc_read');
      expect(names).not.toContain('search_sanction_cases');
      expect(names).not.toContain('inspect_xlsx');
      const bounded = await route.POST(new Request(url, { method: 'POST', headers: { ...HEAD, 'content-length': String(MAX_MCP_BODY_BYTES + 1) }, body: '{}' }));
      expect(bounded.status).toBe(413);
    }
    for (const url of ['https://example.test/api/mcp/files', 'https://example.test/api/mcp/files?view=hub']) {
      expect((await rpc(url, list)).status).toBe(401);
    }
  });

  it('진입점 호출을 안쪽 도구 이름으로 세고, 예전 이름 호출도 돈다', async () => {
    const hubUrl = 'https://example.test/api/mcp/hub';
    const a = await rpc(hubUrl, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'labor_calc', arguments: { tool: 'check_min_wage', args: MIN_WAGE } } });
    const b = await rpc(hubUrl, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'check_min_wage', arguments: MIN_WAGE } });
    const c = await rpc(hubUrl, { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'labor_calc', arguments: { tool: 'check_min_wage', args: { amount: 'x' } } } });
    expect(a.json.result.content[0].text).toBe(b.json.result.content[0].text);
    expect(JSON.parse(c.json.result.content[0].text)).toMatchObject({ ok: false, tool: 'check_min_wage' });
    expect(track.mock.calls).toEqual([
      ['check_min_wage', 'mcp', 'ok', null],
      ['check_min_wage', 'mcp', 'ok', null],
      ['check_min_wage', 'mcp', 'error', 'invalid_request'],
    ]);
  });
});
