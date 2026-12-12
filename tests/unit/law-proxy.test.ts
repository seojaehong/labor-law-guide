// 법제처 국내 고정 IP 중계(261212) — 중계 서버(tools/law-proxy)·k-labor 중계 방식(getJson)·원격판 law 묶음 켜기.
// 네트워크 없음: 가짜 법제처를 127.0.0.1 에 띄우고, getJson 은 fetch 를 바꿔 부른다. OC·토큰은 합성값.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { configFromEnv, createProxyServer, redactOc, tokenOk } from '../../tools/law-proxy/server.mjs';
import { getJson, lawOc, lawProxy, lawReady } from '../../tools/k-labor/lib/law-drf.mjs';
import { registerRemote, remoteLawEnabled, remoteTools, REMOTE_TOOLS } from '../../tools/k-labor/remote.mjs';
import { lawTools } from '../../tools/k-labor/groups/law.mjs';

const SYN_OC = 'synthetic-proxy-oc';
const TOKEN = 'a'.repeat(40);
const listen = (s: http.Server) => new Promise<number>((ok) => s.listen(0, '127.0.0.1', () => ok((s.address() as AddressInfo).port)));
const close = (s: http.Server) => new Promise((ok) => s.close(ok));

describe('중계 서버', () => {
  const seen: { url: string; referer?: string }[] = [];
  let upstream: http.Server;
  let proxy: http.Server;
  let base = '';
  const logs: Record<string, unknown>[] = [];
  beforeAll(async () => {
    upstream = http.createServer((req, res) => {
      seen.push({ url: req.url || '', referer: req.headers.referer });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ LawSearch: { totalCnt: '1', law: { 법령상세링크: `/DRF/lawService.do?OC=${SYN_OC}&target=law&MST=1` } } }));
    });
    const up = await listen(upstream);
    const cfg = configFromEnv({ LAW_OC: SYN_OC, LAW_PROXY_TOKEN: `${'b'.repeat(40)}, ${TOKEN}`, LAW_UPSTREAM: `http://127.0.0.1:${up}/DRF`, LAW_REFERER: 'https://yellowenvelope.kr/', RATE_PER_MIN: '5' });
    proxy = createProxyServer(cfg, { log: (o: Record<string, unknown>) => logs.push(o) });
    base = `http://127.0.0.1:${await listen(proxy)}`;
  });
  afterAll(async () => { await close(proxy); await close(upstream); });
  const get = (p: string, token: string | null = TOKEN) => fetch(`${base}${p}`, token ? { headers: { authorization: `Bearer ${token}` } } : {});

  it('설정 — OC·토큰이 없거나 토큰이 짧으면 뜨지 않는다', () => {
    expect(() => configFromEnv({ LAW_PROXY_TOKEN: TOKEN })).toThrow(/LAW_OC/);
    expect(() => configFromEnv({ LAW_OC: SYN_OC })).toThrow(/LAW_PROXY_TOKEN/);
    expect(() => configFromEnv({ LAW_OC: SYN_OC, LAW_PROXY_TOKEN: 'short' })).toThrow(/32자/);
    expect(configFromEnv({ LAW_OC: SYN_OC, LAW_PROXY_TOKEN: TOKEN }).host).toBe('127.0.0.1');
  });

  it('토큰 비교', () => {
    expect(tokenOk(`Bearer ${TOKEN}`, [TOKEN])).toBe(true);
    expect(tokenOk(`Bearer ${TOKEN}x`, [TOKEN])).toBe(false);
    expect(tokenOk(TOKEN, [TOKEN])).toBe(false);
    expect(tokenOk(undefined, [TOKEN])).toBe(false);
  });

  it('OC 지우기', () => {
    expect(redactOc(`a?OC=${SYN_OC}&target=x "/x?type=1&amp;OC=${SYN_OC}"`)).toBe('a?OC=&target=x "/x?type=1&amp;OC="');
  });

  it('토큰 없음·틀림은 401, 다른 요청 이름·경로는 404, GET 만 받는다, healthz 는 법제처를 부르지 않는다', async () => {
    const before = seen.length;
    expect((await get('/DRF/lawSearch.do?target=law', null)).status).toBe(401);
    expect((await get('/DRF/lawSearch.do?target=law', 'c'.repeat(40))).status).toBe(401);
    expect((await get('/DRF/oldAndNew.do?target=law')).status).toBe(404);
    expect((await get('/etc/passwd')).status).toBe(404);
    expect((await fetch(`${base}/DRF/lawSearch.do`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` } })).status).toBe(405);
    expect((await get('/healthz', null)).status).toBe(200);
    expect(seen.length).toBe(before);
  });

  it('들어온 OC 는 버리고 서버 OC 를 붙이며, 응답의 OC 는 지우고, Referer 를 넣고, 로그에 검색어를 남기지 않는다', async () => {
    const r = await get('/DRF/lawSearch.do?target=law&query=%EA%B7%BC%EB%A1%9C%EA%B8%B0%EC%A4%80%EB%B2%95&OC=attacker&oc=x');
    expect(r.status).toBe(200);
    const body = await r.text();
    expect(body).not.toContain(SYN_OC);
    expect(JSON.parse(body).LawSearch.totalCnt).toBe('1');
    const last = seen.at(-1)!;
    const q = new URL(last.url, 'http://x').searchParams;
    expect(q.getAll('OC')).toEqual([SYN_OC]);
    expect(q.get('oc')).toBeNull();
    expect(q.get('query')).toBe('근로기준법');
    expect(last.referer).toBe('https://yellowenvelope.kr/');
    const line = JSON.stringify(logs.at(-1));
    expect(line).toContain('lawSearch.do');
    expect(line).not.toContain('근로기준법');
    expect(line).not.toContain(SYN_OC);
  });

  it('분당 한도를 넘으면 429', async () => {
    let limited = 0;
    for (let i = 0; i < 6; i++) if ((await get('/DRF/lawService.do?target=law&MST=1')).status === 429) limited++;
    expect(limited).toBeGreaterThan(0);
  });
});

describe('k-labor 중계 방식(getJson)', () => {
  const env = { ...process.env };
  afterEach(() => { vi.unstubAllGlobals(); process.env = { ...env }; });

  it('중계가 켜지면 OC 없이 중계 주소로 토큰을 실어 보낸다 — 홈 폴더 .env 도 읽지 않는다', async () => {
    delete process.env.LAW_OC;
    process.env.LAW_PROXY_URL = 'https://law-proxy.example.kr/';
    process.env.LAW_PROXY_TOKEN = TOKEN;
    const calls: { url: string; auth: string | null }[] = [];
    vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), auth: new Headers(init?.headers).get('authorization') });
      return new Response(JSON.stringify({ LawSearch: { totalCnt: '0' } }), { status: 200 });
    });
    expect(lawOc()).toBeNull();
    expect(lawReady()).toBe(true);
    await getJson('lawSearch.do', { target: 'law', query: '근로기준법' });
    const u = new URL(calls[0].url);
    expect(u.origin + u.pathname).toBe('https://law-proxy.example.kr/DRF/lawSearch.do');
    expect(u.searchParams.get('OC')).toBeNull();
    expect(u.searchParams.get('type')).toBe('JSON');
    expect(calls[0].auth).toBe(`Bearer ${TOKEN}`);
  });

  it('중계 거절(401)은 다시 시도하지 않고 토큰 확인을 안내한다', async () => {
    process.env.LAW_PROXY_URL = 'https://law-proxy.example.kr';
    process.env.LAW_PROXY_TOKEN = TOKEN;
    let n = 0;
    vi.stubGlobal('fetch', async () => { n++; return new Response('{"error":"unauthorized"}', { status: 401 }); });
    await expect(getJson('lawSearch.do', { target: 'law' })).rejects.toMatchObject({ code: 'proxy-auth' });
    expect(n).toBe(1);
  });

  it('설정 오류 — 하나만 있거나 http 주소면 막는다(로컬 시험 주소는 허용)', () => {
    process.env.LAW_PROXY_URL = 'https://law-proxy.example.kr';
    delete process.env.LAW_PROXY_TOKEN;
    expect(() => lawProxy()).toThrow(/함께/);
    expect(lawReady()).toBe(false);
    process.env.LAW_PROXY_TOKEN = TOKEN;
    process.env.LAW_PROXY_URL = 'http://law-proxy.example.kr';
    expect(() => lawProxy()).toThrow(/https/);
    process.env.LAW_PROXY_URL = 'http://127.0.0.1:8787';
    expect(lawProxy()).toEqual({ url: 'http://127.0.0.1:8787', token: TOKEN });
  });

  it('요청 이름은 lawSearch.do·lawService.do 형식만', async () => {
    process.env.LAW_PROXY_URL = 'https://law-proxy.example.kr';
    process.env.LAW_PROXY_TOKEN = TOKEN;
    await expect(getJson('../admin', {})).rejects.toMatchObject({ code: 'endpoint' });
  });
});

describe('원격판 law 묶음', () => {
  type Reg = { name: string };
  const fake = () => { const tools: Reg[] = []; return { tools, registerTool(name: string) { tools.push({ name }); }, tool() { throw new Error('legacy'); } }; };
  const ON = { LAW_PROXY_URL: 'https://law-proxy.example.kr', LAW_PROXY_TOKEN: TOKEN };

  it('기본(중계 설정 없음)은 싣지 않는다', () => {
    expect(remoteLawEnabled({})).toBe(false);
    expect(remoteLawEnabled({ LAW_PROXY_URL: ON.LAW_PROXY_URL })).toBe(false);
    for (const n of lawTools) expect(REMOTE_TOOLS).not.toContain(n);
  });

  it('중계 두 값이 다 있으면 21개를 싣고, K_LABOR_REMOTE_LAW=false 면 끈다', () => {
    expect(remoteLawEnabled(ON)).toBe(true);
    const names = remoteTools(ON);
    for (const n of lawTools) expect(names).toContain(n);
    expect(names.length).toBe(REMOTE_TOOLS.length + lawTools.length);
    const s = fake();
    registerRemote(s, ON);
    expect(s.tools.map((t) => t.name).sort()).toEqual([...names].sort());
    expect(remoteLawEnabled({ ...ON, K_LABOR_REMOTE_LAW: 'false' })).toBe(false);
  });
});
