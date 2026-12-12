// 원격 파일 도구(/api/mcp/files)의 로그인 — OAuth 2.1 인가 서버를 상태 없이(서명 토큰) 둔다.
//
// 사용자 결정(261212): 계산·서식 도구(/api/mcp/mcp)는 지금처럼 로그인 없이 열어 두고, 고객 파일을 다루는 도구만 로그인한다.
// 이 사이트에는 회원 계정이 없으므로 「이메일로 받은 6자리 코드」로 사람을 확인한다(메일은 기존 Resend).
//
// 상태를 저장하지 않는다 — client_id·인가 코드·토큰이 모두 MCP_OAUTH_SECRET 으로 서명한 값이다.
//   · client_id      = 서명된 {redirect_uris}(동적 등록, RFC 7591). 만료 없음.
//   · 메일 확인      = 서명된 {이메일 해시, 코드 해시, 인가 요청 해시}, 10분. 시도 횟수는 함수 인스턴스 메모리로 센다(대략의 상한).
//   · 인가 코드      = 서명된 {sub, client, redirect_uri, PKCE challenge}, 5분. PKCE(S256) 필수.
//   · access token  = 서명된 {sub, scope files, aud}, 1시간. refresh token 30일.
// 한계(설계 문서 §8-6): 개별 토큰 취소는 못 한다 — 비밀값을 바꾸면 전부 끝난다. 인가 코드 재사용은 PKCE 가 막는다(verifier 없이는 못 바꾼다).
// sub 는 이메일 그대로가 아니라 HMAC(비밀값, 이메일) — 토큰은 서명만 하고 암호화하지 않으므로 이메일이 토큰에 드러나지 않게.
import crypto from 'node:crypto';

export const SCOPE = 'files';
export const ACCESS_TTL_SEC = 60 * 60;
export const REFRESH_TTL_SEC = 30 * 24 * 60 * 60;
export const CODE_TTL_SEC = 5 * 60;
export const EMAIL_TTL_SEC = 10 * 60;
export const REQUEST_TTL_SEC = 15 * 60;
export const FILES_PATH = '/api/mcp/files';

export type OAuthConfig = {
  secret: string;
  origin: string;
  /** null = 아무도 로그인 못 함(기본), '*' = 누구나, 그 밖 = 이 주소·도메인만 */
  allowed: Set<string> | '*' | null;
};

/** 설정. 비밀값이 없거나 짧으면 null — 파일 도구 전체가 꺼진 채로 둔다 */
export function oauthConfig(env: Record<string, string | undefined>, origin: string): OAuthConfig | null {
  const secret = env.MCP_OAUTH_SECRET;
  if (!secret || secret.length < 32) return null;
  const raw = (env.DOC_FILES_ALLOWED_EMAILS ?? '').trim();
  const allowed = raw === '*' ? '*' : raw ? new Set(raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) : null;
  return { secret, origin: new URL(origin).origin, allowed };
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const mac = (secret: string, purpose: string, body: string) => crypto.createHmac('sha256', secret).update(`${purpose}\n${body}`).digest();

/** 서명 토큰 = base64url(JSON).base64url(HMAC(용도, JSON)). 용도가 다르면 서로 통하지 않는다 */
export function seal(secret: string, purpose: string, payload: Record<string, unknown>, ttlSec: number | null, now = Date.now()): string {
  const body = b64u(JSON.stringify({ ...payload, ...(ttlSec ? { exp: Math.floor(now / 1000) + ttlSec } : {}) }));
  return `${body}.${b64u(mac(secret, purpose, body))}`;
}

export function unseal<T = Record<string, unknown>>(secret: string, purpose: string, token: unknown, now = Date.now()): T | null {
  if (typeof token !== 'string' || token.length > 8192) return null;
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  const want = mac(secret, purpose, body);
  const got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof p !== 'object' || p === null) return null;
    if (typeof p.exp === 'number' && p.exp * 1000 < now) return null;
    return p as T;
  } catch {
    return null;
  }
}

/** 사람 식별자 — 이메일을 비밀값으로 HMAC. 저장 칸은 이 값을 한 번 더 해시한다(doc-links userScope) */
export const subjectOf = (cfg: OAuthConfig, email: string) => `e:${crypto.createHmac('sha256', cfg.secret).update(`sub\n${email.trim().toLowerCase()}`).digest('hex').slice(0, 40)}`;

export const resourceUrl = (cfg: OAuthConfig) => `${cfg.origin}${FILES_PATH}`;
export const resourceMetadataUrl = (cfg: OAuthConfig) => `${cfg.origin}/.well-known/oauth-protected-resource${FILES_PATH}`;

export function authServerMetadata(cfg: OAuthConfig) {
  return {
    issuer: cfg.origin,
    authorization_endpoint: `${cfg.origin}/api/oauth/authorize`,
    token_endpoint: `${cfg.origin}/api/oauth/token`,
    registration_endpoint: `${cfg.origin}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
  };
}

export function protectedResourceMetadata(cfg: OAuthConfig) {
  return {
    resource: resourceUrl(cfg),
    authorization_servers: [cfg.origin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: '일의 무늬 문서 도구',
  };
}

/** 받을 수 있는 돌아갈 주소 — https, 또는 이 컴퓨터(로컬 클라이언트). 조각(#)·사용자 정보는 안 된다 */
export function okRedirect(u: unknown): u is string {
  if (typeof u !== 'string' || u.length > 2000) return false;
  try {
    const url = new URL(u);
    if (url.hash || url.username || url.password) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]');
  } catch {
    return false;
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * 인가 요청의 redirect_uri 를 등록된 주소와 맞춘다. 맞으면 「돌려보낼 주소」, 아니면 null.
 * - 그대로 같으면 그 주소.
 * - 이 컴퓨터(localhost·127.0.0.1·[::1]) 주소는 포트를 따지지 않는다(RFC 8252 §7.3 — 앱이 빈 포트를 그때그때 연다).
 *   호스트 셋도 같은 것으로 본다: Next.js 의 NextURL 이 요청 주소 문자열의 첫 127.0.0.1 을 질의 문자열 안까지
 *   localhost 로 바꿔 버려(next/dist/server/web/next-url.js REGEX_LOCALHOST_HOSTNAME) 127.0.0.1 로 등록한 앱이 막혔다(#412).
 *   돌려보낼 때는 등록된 호스트에 요청의 포트를 붙인다 — 토큰 교환 때 앱이 보내는 redirect_uri 와 같아진다.
 */
export function matchRedirect(registered: readonly string[], requested: string): string | null {
  if (registered.includes(requested)) return requested;
  let want: URL;
  try {
    want = new URL(requested);
  } catch {
    return null;
  }
  if (want.protocol !== 'http:' || !LOOPBACK.has(want.hostname)) return null;
  for (const r of registered) {
    let reg: URL;
    try {
      reg = new URL(r);
    } catch {
      continue;
    }
    if (reg.protocol !== 'http:' || !LOOPBACK.has(reg.hostname)) continue;
    if (reg.pathname !== want.pathname || reg.search !== want.search) continue;
    if (reg.port === want.port) return r; // 포트까지 같으면 등록한 글자 그대로(127.0.0.1 → localhost 로 바뀌어 온 경우)
    reg.port = want.port;
    return reg.toString();
  }
  return null;
}

/** 같은 주소인가 — 글자가 달라도 URL 로 풀어 같으면 같다(끝 / 같은 표기 차이).
 *  이 컴퓨터 주소(http loopback)끼리는 호스트 표기만 다른 것도 같다 — 인가 단계(matchRedirect)와 관대함을 맞춘다.
 *  포트·경로·질의는 정확히 같아야 한다. */
export function sameUri(a: string, b: string) {
  if (a === b) return true;
  try {
    const x = new URL(a);
    const y = new URL(b);
    if (x.href === y.href) return true;
    const loop = (u: URL) => u.protocol === 'http:' && LOOPBACK.has(u.hostname);
    return loop(x) && loop(y) && x.port === y.port && x.pathname === y.pathname && x.search === y.search && x.hash === y.hash && x.username === y.username && x.password === y.password;
  } catch {
    return false;
  }
}

type Fail = { error: string; error_description: string };
const err = (error: string, error_description: string): Fail => ({ error, error_description });

/** 동적 등록. 돌려줌 = RFC 7591 응답 또는 오류 */
export function registerClient(cfg: OAuthConfig, body: unknown, now = Date.now()) {
  const b = (body ?? {}) as Record<string, unknown>;
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 10 || !uris.every(okRedirect)) {
    return err('invalid_redirect_uri', 'redirect_uris 는 https(또는 localhost) 주소 1~10개여야 합니다.');
  }
  const method = b.token_endpoint_auth_method ?? 'none';
  if (method !== 'none') return err('invalid_client_metadata', '공개 클라이언트(token_endpoint_auth_method none)만 받습니다.');
  const name = typeof b.client_name === 'string' ? b.client_name.slice(0, 100) : undefined;
  const client_id = seal(cfg.secret, 'client', { r: uris, ...(name ? { n: name } : {}) }, null);
  return {
    client_id,
    client_id_issued_at: Math.floor(now / 1000),
    redirect_uris: uris,
    ...(name ? { client_name: name } : {}),
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: SCOPE,
  };
}

export type AuthRequest = { clientId: string; clientName?: string; redirectUri: string; state?: string; codeChallenge: string; scope: string; resource: string };

/**
 * 인가 요청 검사. redirect_uri 를 믿을 수 없으면 { fatal } — 그 주소로 돌려보내지 않고 화면에 오류만 보인다.
 * redirect_uri 는 믿을 수 있는데 다른 것이 틀리면 { redirectError } — 그 주소로 error 를 붙여 돌려보낸다.
 */
export function checkAuthorize(cfg: OAuthConfig, q: Record<string, string | undefined>):
  | { ok: AuthRequest } | { fatal: string } | { redirectError: string } {
  const client = unseal<{ r: string[]; n?: string }>(cfg.secret, 'client', q.client_id);
  if (!client) return { fatal: '등록되지 않은 클라이언트입니다.' };
  const redirectUri = q.redirect_uri === undefined ? (client.r.length === 1 ? client.r[0] : undefined) : matchRedirect(client.r, q.redirect_uri);
  if (!redirectUri) return { fatal: '등록되지 않은 돌아갈 주소입니다.' };
  const back = (e: string, d: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set('error', e);
    u.searchParams.set('error_description', d);
    if (q.state) u.searchParams.set('state', q.state);
    return { redirectError: u.toString() };
  };
  if (q.response_type !== 'code') return back('unsupported_response_type', 'response_type 은 code 여야 합니다.');
  if (q.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge ?? '')) return back('invalid_request', 'PKCE(S256) code_challenge 가 필요합니다.');
  const scope = q.scope ? q.scope.split(' ').filter(Boolean) : [SCOPE];
  if (!scope.every((s) => s === SCOPE)) return back('invalid_scope', `scope 는 ${SCOPE} 만 있습니다.`);
  const resource = q.resource ?? resourceUrl(cfg);
  if (resource.replace(/\/$/, '') !== resourceUrl(cfg)) return back('invalid_target', `resource 는 ${resourceUrl(cfg)} 입니다.`);
  return { ok: { clientId: q.client_id!, clientName: client.n, redirectUri, state: q.state, codeChallenge: q.code_challenge!, scope: SCOPE, resource: resourceUrl(cfg) } };
}

/** 화면 사이에 인가 요청을 들고 다니는 서명 값(손대면 무효) */
export const sealRequest = (cfg: OAuthConfig, r: AuthRequest, now = Date.now()) => seal(cfg.secret, 'authreq', r, REQUEST_TTL_SEC, now);
export const unsealRequest = (cfg: OAuthConfig, t: unknown, now = Date.now()) => unseal<AuthRequest>(cfg.secret, 'authreq', t, now);

export function emailAllowed(cfg: OAuthConfig, email: string) {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e)) return false;
  if (cfg.allowed === '*') return true;
  if (!cfg.allowed) return false;
  return cfg.allowed.has(e) || cfg.allowed.has(`@${e.split('@')[1]}`);
}

/** 메일 코드 발급. code 는 메일로만 보내고, challenge 는 다음 화면의 숨은 칸에 둔다 */
export function issueEmailChallenge(cfg: OAuthConfig, email: string, request: string, now = Date.now()) {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const e = email.trim().toLowerCase();
  const challenge = seal(cfg.secret, 'email', { e: sha(e), m: b64u(Buffer.from(e)), c: sha(`${code}\n${e}`), q: sha(request) }, EMAIL_TTL_SEC, now);
  return { code, challenge };
}

/** 코드가 맞으면 이메일을, 아니면 null */
export function checkEmailChallenge(cfg: OAuthConfig, challenge: unknown, code: unknown, request: string, now = Date.now()): string | null {
  const p = unseal<{ e: string; m: string; c: string; q: string }>(cfg.secret, 'email', challenge, now);
  if (!p || typeof code !== 'string' || !/^\d{6}$/.test(code.trim())) return null;
  const email = Buffer.from(p.m, 'base64url').toString('utf8');
  if (p.q !== sha(request) || p.e !== sha(email)) return null;
  const a = Buffer.from(p.c);
  const b = Buffer.from(sha(`${code.trim()}\n${email}`));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? email : null;
}

/** 코드 확인이 끝난 뒤 돌아갈 주소(인가 코드 포함) */
export function issueAuthCode(cfg: OAuthConfig, r: AuthRequest, email: string, now = Date.now()) {
  const code = seal(cfg.secret, 'code', { s: subjectOf(cfg, email), c: sha(r.clientId), r: r.redirectUri, p: r.codeChallenge }, CODE_TTL_SEC, now);
  const u = new URL(r.redirectUri);
  u.searchParams.set('code', code);
  if (r.state) u.searchParams.set('state', r.state);
  u.searchParams.set('iss', cfg.origin);
  return u.toString();
}

// cn = 클라이언트가 동적 등록 때 스스로 밝힌 이름(client_name). 믿을 값이 아니다 — 쪽 그림을 어떻게 보여 줄지 고르는 데만 쓴다.
function tokens(cfg: OAuthConfig, sub: string, client: string, now: number, clientName?: string) {
  const cn = clientName ? clientName.slice(0, 100) : undefined;
  return {
    access_token: seal(cfg.secret, 'access', { s: sub, sc: SCOPE, aud: resourceUrl(cfg), ...(cn ? { cn } : {}) }, ACCESS_TTL_SEC, now),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL_SEC,
    refresh_token: seal(cfg.secret, 'refresh', { s: sub, c: client }, REFRESH_TTL_SEC, now),
    scope: SCOPE,
  };
}

/** 토큰 끝점(form 값). 돌려줌 = 토큰 응답 또는 { error } */
export function exchangeToken(cfg: OAuthConfig, form: Record<string, string | undefined>, now = Date.now()) {
  const clientId = form.client_id;
  const registered = unseal<{ r: string[]; n?: string }>(cfg.secret, 'client', clientId);
  if (!registered) return err('invalid_client', '등록되지 않은 클라이언트입니다.');
  const client = sha(clientId!);
  if (form.grant_type === 'authorization_code') {
    const c = unseal<{ s: string; c: string; r: string; p: string }>(cfg.secret, 'code', form.code, now);
    if (!c || c.c !== client) return err('invalid_grant', '인가 코드가 없거나 만료됐습니다.');
    if (form.redirect_uri && !sameUri(form.redirect_uri, c.r)) return err('invalid_grant', 'redirect_uri 가 다릅니다.');
    const v = form.code_verifier ?? '';
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(v) || b64u(crypto.createHash('sha256').update(v).digest()) !== c.p) {
      return err('invalid_grant', 'code_verifier 가 맞지 않습니다.');
    }
    return tokens(cfg, c.s, client, now, registered.n);
  }
  if (form.grant_type === 'refresh_token') {
    const r = unseal<{ s: string; c: string }>(cfg.secret, 'refresh', form.refresh_token, now);
    if (!r || r.c !== client) return err('invalid_grant', 'refresh token 이 없거나 만료됐습니다.');
    return tokens(cfg, r.s, client, now, registered.n);
  }
  return err('unsupported_grant_type', 'authorization_code 또는 refresh_token 만 받습니다.');
}

/** Authorization: Bearer … → { sub, clientName? }, 아니면 null */
export function accessTokenClaims(cfg: OAuthConfig, authorization: string | null, now = Date.now()): { sub: string; clientName?: string } | null {
  const m = /^Bearer ([A-Za-z0-9_.-]{20,8192})$/.exec(authorization ?? '');
  if (!m) return null;
  const t = unseal<{ s: string; sc: string; aud: string; cn?: string }>(cfg.secret, 'access', m[1], now);
  if (!t || t.sc !== SCOPE || t.aud !== resourceUrl(cfg) || typeof t.s !== 'string') return null;
  return { sub: t.s, ...(typeof t.cn === 'string' && t.cn ? { clientName: t.cn } : {}) };
}

/** Authorization: Bearer … → sub, 아니면 null */
export function verifyAccessToken(cfg: OAuthConfig, authorization: string | null, now = Date.now()): string | null {
  return accessTokenClaims(cfg, authorization, now)?.sub ?? null;
}

/** 401 응답의 WWW-Authenticate — 클라이언트가 이 값을 보고 로그인을 시작한다(MCP 인가 규격) */
export const wwwAuthenticate = (cfg: OAuthConfig, error?: string) =>
  `Bearer resource_metadata="${resourceMetadataUrl(cfg)}", scope="${SCOPE}"${error ? `, error="${error}"` : ''}`;

/** 메일 코드 시도 횟수(함수 인스턴스 메모리). 한 challenge 에 5번 */
export function createAttemptCounter(max = 5) {
  const seen = new Map<string, { n: number; until: number }>();
  return (challenge: string, now = Date.now()) => {
    for (const [k, v] of seen) if (v.until < now) seen.delete(k);
    const k = sha(challenge);
    const cur = seen.get(k) ?? { n: 0, until: now + EMAIL_TTL_SEC * 1000 };
    cur.n += 1;
    seen.set(k, cur);
    return cur.n <= max;
  };
}
