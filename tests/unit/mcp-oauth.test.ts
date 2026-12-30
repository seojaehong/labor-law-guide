// 파일 도구 로그인(OAuth) — 서명 토큰·PKCE·메일 코드, 그리고 경로들(/api/oauth/*, /.well-known/*, /api/mcp/files).
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  oauthConfig, seal, unseal, registerClient, checkAuthorize, matchRedirect, sameUri, sealRequest, issueEmailChallenge, checkEmailChallenge,
  issueAuthCode, exchangeToken, verifyAccessToken, emailAllowed, okRedirect, subjectOf, createAttemptCounter, wwwAuthenticate,
} from '@/lib/mcp/oauth';
import { formActionSource, loginPage } from '@/lib/mcp/oauth-http';

const sent = vi.hoisted(() => [] as { to: string; subject: string; text: string }[]);
vi.mock('resend', () => ({
  Resend: class { emails = { send: async (m: { to: string; subject: string; text: string }) => { sent.push(m); return { data: { id: 'x' }, error: null }; } }; },
}));
vi.mock('@/lib/sanction-cases', () => ({ fetchSanctionCases: async () => [] }));
vi.mock('@/lib/usage/server', () => ({
  withToolUsage: async (_id: string, _p: string, run: (u: { setOutcome(): void }) => Promise<Response>) => run({ setOutcome() {} }),
}));

const SECRET = 'x'.repeat(40);
const cfg = oauthConfig({ MCP_OAUTH_SECRET: SECRET, DOC_FILES_ALLOWED_EMAILS: 'nosa@example.kr,@office.example' }, 'https://yellowenvelope.kr')!;
const CB = 'https://claude.ai/api/mcp/auth_callback';
const b64u = (b: Buffer) => b.toString('base64url');
const verifier = 'v'.repeat(50);
const challenge = b64u(crypto.createHash('sha256').update(verifier).digest());

function login(email = 'nosa@example.kr') {
  const client = registerClient(cfg, { redirect_uris: [CB], client_name: 'Claude' });
  if ('error' in client) throw new Error(client.error);
  const r = checkAuthorize(cfg, { client_id: client.client_id, redirect_uri: CB, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 's1' });
  if (!('ok' in r)) throw new Error(JSON.stringify(r));
  const req = sealRequest(cfg, r.ok);
  const { code, challenge: ch } = issueEmailChallenge(cfg, email, req);
  const got = checkEmailChallenge(cfg, ch, code, req)!;
  const back = new URL(issueAuthCode(cfg, r.ok, got));
  return { client, back, req, code, ch };
}

describe('서명 토큰', () => {
  it('용도·만료·변조', () => {
    const t = seal(SECRET, 'a', { x: 1 }, 60, 1_000_000);
    expect(unseal(SECRET, 'a', t, 1_000_000)).toMatchObject({ x: 1 });
    expect(unseal(SECRET, 'b', t, 1_000_000)).toBeNull();
    expect(unseal(SECRET, 'a', t, 1_000_000 + 61_000)).toBeNull();
    expect(unseal('y'.repeat(40), 'a', t, 1_000_000)).toBeNull();
    const [body, sig] = t.split('.');
    const forged = `${Buffer.from(JSON.stringify({ x: 2, exp: 9e9 })).toString('base64url')}.${sig}`;
    expect(unseal(SECRET, 'a', forged)).toBeNull();
    expect(unseal(SECRET, 'a', `${body}.${sig}.x`)).toBeNull();
  });
  it('비밀값이 없거나 짧으면 꺼짐', () => {
    expect(oauthConfig({}, 'https://a.kr')).toBeNull();
    expect(oauthConfig({ MCP_OAUTH_SECRET: 'short' }, 'https://a.kr')).toBeNull();
  });
});

describe('등록·인가', () => {
  it('돌아갈 주소는 https 또는 localhost', () => {
    expect(okRedirect(CB)).toBe(true);
    expect(okRedirect('http://localhost:3333/cb')).toBe(true);
    expect(okRedirect('http://evil.example/cb')).toBe(false);
    expect(okRedirect('https://a.kr/cb#x')).toBe(false);
    expect(okRedirect('javascript:alert(1)')).toBe(false);
    expect(registerClient(cfg, { redirect_uris: ['http://evil.example/cb'] })).toMatchObject({ error: 'invalid_redirect_uri' });
    expect(registerClient(cfg, { redirect_uris: [CB], token_endpoint_auth_method: 'client_secret_basic' })).toMatchObject({ error: 'invalid_client_metadata' });
  });
  it('등록 안 된 redirect_uri 로는 돌려보내지 않는다, PKCE·scope·resource 오류는 돌려보낸다', () => {
    const c = registerClient(cfg, { redirect_uris: [CB] }) as { client_id: string };
    expect(checkAuthorize(cfg, { client_id: c.client_id, redirect_uri: 'https://evil.example/cb', response_type: 'code' })).toHaveProperty('fatal');
    expect(checkAuthorize(cfg, { client_id: 'nope', redirect_uri: CB })).toHaveProperty('fatal');
    const noPkce = checkAuthorize(cfg, { client_id: c.client_id, redirect_uri: CB, response_type: 'code', state: 'z' }) as { redirectError: string };
    expect(new URL(noPkce.redirectError).searchParams.get('error')).toBe('invalid_request');
    expect(new URL(noPkce.redirectError).searchParams.get('state')).toBe('z');
    const base = { client_id: c.client_id, redirect_uri: CB, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' };
    expect(checkAuthorize(cfg, { ...base, scope: 'admin' })).toHaveProperty('redirectError');
    expect(checkAuthorize(cfg, { ...base, resource: 'https://other.example/mcp' })).toHaveProperty('redirectError');
    expect(checkAuthorize(cfg, { ...base, resource: 'https://yellowenvelope.kr/api/mcp/files' })).toHaveProperty('ok');
  });
  it('허용 이메일·도메인만', () => {
    expect(emailAllowed(cfg, 'NOSA@example.kr')).toBe(true);
    expect(emailAllowed(cfg, 'kim@office.example')).toBe(true);
    expect(emailAllowed(cfg, 'kim@other.example')).toBe(false);
    expect(emailAllowed(oauthConfig({ MCP_OAUTH_SECRET: SECRET }, 'https://a.kr')!, 'a@b.kr')).toBe(false);
    expect(emailAllowed(oauthConfig({ MCP_OAUTH_SECRET: SECRET, DOC_FILES_ALLOWED_EMAILS: '*' }, 'https://a.kr')!, 'a@b.kr')).toBe(true);
  });
  it('메일 코드 — 틀린 코드·다른 요청·만료는 거절, 시도 5번', () => {
    const { req, code, ch } = login();
    const wrong = code === '000000' ? '111111' : '000000';
    expect(checkEmailChallenge(cfg, ch, wrong, req)).toBeNull();
    expect(checkEmailChallenge(cfg, ch, code, `${req}x`)).toBeNull();
    expect(checkEmailChallenge(cfg, ch, code, req, Date.now() + 11 * 60_000)).toBeNull();
    const count = createAttemptCounter(5);
    expect([1, 2, 3, 4, 5, 6].map(() => count(ch))).toEqual([true, true, true, true, true, false]);
  });
});

describe('토큰', () => {
  it('코드 → 토큰(PKCE) → 검증, 새로 고침', () => {
    const { client, back } = login();
    expect(back.origin + back.pathname).toBe(CB);
    expect(back.searchParams.get('state')).toBe('s1');
    expect(back.searchParams.get('iss')).toBe('https://yellowenvelope.kr');
    const code = back.searchParams.get('code')!;
    expect(exchangeToken(cfg, { grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: CB, code_verifier: 'w'.repeat(50) })).toMatchObject({ error: 'invalid_grant' });
    const other = registerClient(cfg, { redirect_uris: [CB] }) as { client_id: string };
    expect(exchangeToken(cfg, { grant_type: 'authorization_code', code, client_id: other.client_id, redirect_uri: CB, code_verifier: verifier })).toMatchObject({ error: 'invalid_grant' });
    const t = exchangeToken(cfg, { grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: CB, code_verifier: verifier }) as { access_token: string; refresh_token: string; expires_in: number };
    expect(t.expires_in).toBe(3600);
    const sub = verifyAccessToken(cfg, `Bearer ${t.access_token}`);
    expect(sub).toBe(subjectOf(cfg, 'nosa@example.kr'));
    expect(sub).not.toContain('nosa');
    expect(Buffer.from(t.access_token.split('.')[0], 'base64url').toString()).not.toContain('nosa');
    expect(verifyAccessToken(cfg, `Bearer ${t.refresh_token}`)).toBeNull();
    expect(verifyAccessToken(cfg, `Bearer ${t.access_token}`, Date.now() + 3601_000)).toBeNull();
    const r = exchangeToken(cfg, { grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: client.client_id }) as { access_token: string };
    expect(verifyAccessToken(cfg, `Bearer ${r.access_token}`)).toBe(sub);
    expect(exchangeToken(cfg, { grant_type: 'password', client_id: client.client_id })).toMatchObject({ error: 'unsupported_grant_type' });
  });
  it('WWW-Authenticate 에 보호 자원 메타데이터 위치', () => {
    expect(wwwAuthenticate(cfg)).toBe('Bearer resource_metadata="https://yellowenvelope.kr/.well-known/oauth-protected-resource/api/mcp/files", scope="files"');
  });
});

describe('로그인 화면 CSP', () => {
  const csp = (r: Response) => r.headers.get('content-security-policy')!;

  it('돌아갈 주소의 origin 을 form-action 에 더하고 나머지 CSP 는 그대로 둔다', () => {
    const r = loginPage({ step: 'code', request: 'r', challenge: 'c', redirectUri: 'https://app.example.com/cb?x=1' });
    expect(csp(r)).toBe("default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://app.example.com; frame-ancestors 'none'; base-uri 'none'");
    expect(csp(loginPage({ step: 'email', request: 'r', redirectUri: 'http://localhost:3333/callback' }))).toContain("form-action 'self' http://localhost:3333;");
  });

  it('주소가 없거나 오류 화면이면 self 만', () => {
    expect(csp(loginPage({ step: 'code', request: 'r', challenge: 'c' }))).toContain("form-action 'self';");
    expect(csp(loginPage({ step: 'error', message: 'x', redirectUri: 'https://app.example.com/cb' }))).toContain("form-action 'self';");
  });

  it('앱 스킴은 스킴만, 이상한 값은 버린다', () => {
    expect(formActionSource('myapp://oauth/cb')).toBe('myapp:');
    expect(formActionSource('com.example.app:/cb')).toBe('com.example.app:');
    expect(formActionSource('not a url')).toBeUndefined();
    expect(formActionSource('https://a.example/cb; script-src *')).toBe('https://a.example');
    expect(formActionSource(undefined)).toBeUndefined();
  });
});

describe('경로(설정을 켠 채로, 네트워크 없이)', () => {
  const ENV = {
    MCP_OAUTH_SECRET: SECRET, DOC_FILES_ALLOWED_EMAILS: 'nosa@example.kr', DOC_FILES_BUCKET: 'k-labor-doc-files-test',
    DOC_FILES_ACCESS_KEY_ID: 'AKIATEST', DOC_FILES_SECRET_ACCESS_KEY: 'secret', DOC_WORKER_URL: 'https://worker.example.test', DOC_WORKER_TOKEN: 't',
    RESEND_API_KEY: 're_test', K_LABOR_REMOTE_ENABLED: 'true', NEXT_PUBLIC_SITE_URL: 'https://yellowenvelope.kr',
  };
  beforeEach(() => { for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v); sent.length = 0; });
  afterEach(() => vi.unstubAllEnvs());
  const HEAD = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const list = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

  it('끝까지: 메타데이터 → 등록 → 이메일 → 코드 → 토큰 → /api/mcp/files 에 파일 도구', async () => {
    const as = await import('@/app/.well-known/oauth-authorization-server/route');
    const meta = await (as.GET()).json();
    expect(meta.code_challenge_methods_supported).toEqual(['S256']);
    const pr = await import('@/app/.well-known/oauth-protected-resource/[[...path]]/route');
    const prm = await (await pr.GET(new Request('https://x'), { params: Promise.resolve({ path: ['api', 'mcp', 'files'] }) })).json();
    expect(prm.resource).toBe('https://yellowenvelope.kr/api/mcp/files');

    const reg = await import('@/app/api/oauth/register/route');
    const client = await (await reg.POST(new Request('https://x/api/oauth/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [CB], client_name: 'Claude' }) }))).json();
    expect(client.client_id).toBeTruthy();

    const authz = await import('@/app/api/oauth/authorize/route');
    const q = new URLSearchParams({ client_id: client.client_id, redirect_uri: CB, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'st' });
    const page = await authz.GET(new Request(`https://yellowenvelope.kr/api/oauth/authorize?${q}`));
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    const html = await page.text();
    const reqTok = /name="req" value="([^"]+)"/.exec(html)![1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
    const post = (f: Record<string, string>) => authz.POST(new Request('https://yellowenvelope.kr/api/oauth/authorize', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() }));

    const denied = await (await post({ req: reqTok, email: 'stranger@example.kr' })).text();
    expect(denied).toContain('로그인할 수 없습니다');
    expect(sent).toHaveLength(0);

    const codeRes = await post({ req: reqTok, email: 'nosa@example.kr' });
    // 코드 확인 뒤 claude.ai 로 302 하므로 form-action 이 그 origin 을 허락해야 한다(아니면 브라우저가 막아 화면이 멈춘다)
    expect(codeRes.headers.get('content-security-policy')).toContain("form-action 'self' https://claude.ai;");
    const codePage = await codeRes.text();
    expect(sent[0].to).toBe('nosa@example.kr');
    const mailed = /로그인 코드: (\d{6})/.exec(sent[0].text)![1];
    const ch = /name="ch" value="([^"]+)"/.exec(codePage)![1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
    const done = await post({ req: reqTok, ch, code: mailed });
    expect(done.status).toBe(302);
    const back = new URL(done.headers.get('location')!);
    expect(back.searchParams.get('state')).toBe('st');

    const tok = await import('@/app/api/oauth/token/route');
    const t = await (await tok.POST(new Request('https://x/api/oauth/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, client_id: client.client_id, redirect_uri: CB, code_verifier: verifier }).toString(),
    }))).json();
    expect(t.token_type).toBe('Bearer');

    const route = await import('@/app/api/mcp/[transport]/route');
    const noTok = await route.POST(new Request('https://yellowenvelope.kr/api/mcp/files', { method: 'POST', headers: HEAD, body: list }));
    expect(noTok.status).toBe(401);
    expect(noTok.headers.get('www-authenticate')).toContain('resource_metadata="https://yellowenvelope.kr/.well-known/oauth-protected-resource/api/mcp/files"');
    const bad = await route.POST(new Request('https://yellowenvelope.kr/api/mcp/files', { method: 'POST', headers: { ...HEAD, authorization: 'Bearer abc.def-ghi_jkl.mno' }, body: list }));
    expect(bad.status).toBe(401);
    expect(bad.headers.get('www-authenticate')).toContain('invalid_token');
    const get = await route.GET(new Request('https://yellowenvelope.kr/api/mcp/files'));
    expect(get.status).toBe(401);

    const ok = await route.POST(new Request('https://yellowenvelope.kr/api/mcp/files', { method: 'POST', headers: { ...HEAD, authorization: `Bearer ${t.access_token}` }, body: list }));
    expect(ok.status).toBe(200);
    const names = (await ok.json()).result.tools.map((x: { name: string }) => x.name);
    expect(names).toEqual(expect.arrayContaining(['doc_upload_link', 'doc_read', 'doc_replace', 'doc_download_link', 'check_contract']));

    const pub = await route.POST(new Request('https://yellowenvelope.kr/api/mcp/mcp', { method: 'POST', headers: HEAD, body: list }));
    const pubNames = (await pub.json()).result.tools.map((x: { name: string }) => x.name);
    expect(pubNames).not.toContain('doc_upload_link');
    const sneak = await route.POST(new Request('https://yellowenvelope.kr/api/mcp/mcp', {
      method: 'POST', headers: HEAD, body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'doc_upload_link', arguments: { name: 'a.hwp', bytes: 1 } } }),
    }));
    expect(JSON.stringify(await sneak.json())).not.toContain('uploadUrl');
  });

  it('설정이 없으면 파일 경로·OAuth 경로는 404, 공개 끝점은 그대로', async () => {
    vi.stubEnv('MCP_OAUTH_SECRET', '');
    const route = await import('@/app/api/mcp/[transport]/route');
    expect((await route.POST(new Request('https://yellowenvelope.kr/api/mcp/files', { method: 'POST', headers: HEAD, body: list }))).status).toBe(404);
    expect((await route.POST(new Request('https://yellowenvelope.kr/api/mcp/mcp', { method: 'POST', headers: HEAD, body: list }))).status).toBe(200);
    const as = await import('@/app/.well-known/oauth-authorization-server/route');
    expect(as.GET().status).toBe(404);
    const reg = await import('@/app/api/oauth/register/route');
    expect((await reg.POST(new Request('https://x', { method: 'POST', body: '{}' }))).status).toBe(404);
  });
});

describe('이 컴퓨터(loopback) 돌아갈 주소 — #412', () => {
  const LB = 'http://127.0.0.1:8765/callback';
  it('matchRedirect: 그대로·포트만 다름·호스트 표기 다름은 통과, 경로·https·남의 호스트는 거절', () => {
    expect(matchRedirect([LB], LB)).toBe(LB);
    // Next.js NextURL 이 질의 문자열의 127.0.0.1 을 localhost 로 바꿔 보낸다 — 등록한 글자 그대로 돌려준다
    expect(matchRedirect([LB], 'http://localhost:8765/callback')).toBe(LB);
    expect(matchRedirect([LB], 'http://127.0.0.1:50123/callback')).toBe('http://127.0.0.1:50123/callback');
    expect(matchRedirect(['http://localhost/cb'], 'http://127.0.0.1:9000/cb')).toBe('http://localhost:9000/cb');
    expect(matchRedirect([LB], 'http://127.0.0.1:8765/other')).toBeNull();
    expect(matchRedirect([LB], 'http://127.0.0.1:8765/callback?x=1')).toBeNull();
    expect(matchRedirect(['https://app.example/cb'], 'https://app.example:444/cb')).toBeNull();
    expect(matchRedirect([LB], 'http://evil.example:8765/callback')).toBeNull();
    expect(matchRedirect([LB], 'not a url')).toBeNull();
  });
  it('127.0.0.1 로 등록한 앱: 바뀌어 온 localhost 요청도 인가 → 토큰까지', () => {
    const client = registerClient(cfg, { redirect_uris: [LB] }) as { client_id: string };
    const r = checkAuthorize(cfg, { client_id: client.client_id, redirect_uri: 'http://localhost:8765/callback', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' });
    expect(r).toHaveProperty('ok');
    const ok = (r as { ok: { redirectUri: string } }).ok;
    expect(ok.redirectUri).toBe(LB);
    const back = new URL(issueAuthCode(cfg, ok as never, 'nosa@example.kr'));
    expect(back.origin + back.pathname).toBe(LB);
    const t = exchangeToken(cfg, { grant_type: 'authorization_code', code: back.searchParams.get('code')!, client_id: client.client_id, redirect_uri: LB, code_verifier: verifier });
    expect(t).toHaveProperty('access_token');
  });
  it('sameUri: 토큰 단계도 loopback 호스트 표기 차이는 같게, 포트·경로·호스트가 다르면 다르게', () => {
    expect(sameUri('http://localhost:8765/callback', LB)).toBe(true);
    expect(sameUri('http://[::1]:8765/callback', LB)).toBe(true);
    expect(sameUri('http://localhost:8766/callback', LB)).toBe(false);
    expect(sameUri('http://localhost:8765/other', LB)).toBe(false);
    expect(sameUri('http://localhost:8765/callback?x=1', LB)).toBe(false);
    expect(sameUri('https://localhost:8765/callback', 'https://127.0.0.1:8765/callback')).toBe(false);
    expect(sameUri('http://evil.example:8765/callback', LB)).toBe(false);
  });
  it('localhost 로 등록하고 토큰 요청엔 127.0.0.1 을 보내는 앱도 토큰을 받는다', () => {
    const reg = 'http://localhost:8765/callback';
    const client = registerClient(cfg, { redirect_uris: [reg] }) as { client_id: string };
    const r = checkAuthorize(cfg, { client_id: client.client_id, redirect_uri: reg, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' });
    const ok = (r as { ok: { redirectUri: string } }).ok;
    const back = new URL(issueAuthCode(cfg, ok as never, 'nosa@example.kr'));
    const t = exchangeToken(cfg, { grant_type: 'authorization_code', code: back.searchParams.get('code')!, client_id: client.client_id, redirect_uri: LB, code_verifier: verifier });
    expect(t).toHaveProperty('access_token');
  });
});
