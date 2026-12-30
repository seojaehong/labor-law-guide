#!/usr/bin/env node
// 법제처 Open API(DRF) 국내 고정 IP 중계 — 서버1(국내, 법제처 OC 에 IP 등록됨)에서 돈다.
// 왜: 원격 k-labor(Vercel sin1)는 해외 유동 IP 라 법제처가 받지 않는다. 사이트·DB 는 싱가포르에 두고 법제처 호출만 이 중계를 거친다(261212 결정).
//
// 하는 일
//   GET /DRF/lawSearch.do · /DRF/lawService.do  →  https://www.law.go.kr/DRF/... 로 그대로 넘긴다.
//   - Authorization: Bearer <LAW_PROXY_TOKEN> 이 맞을 때만 받는다(여러 개면 쉼표로 — 교체할 때 둘 다 넣는다).
//   - 들어온 OC 는 버리고 이 서버의 LAW_OC 를 붙인다. OC 는 이 서버의 env 에만 있다.
//   - 법제처 응답의 「상세링크」에 들어 있는 OC= 값은 지운다(응답으로 OC 가 새지 않게).
//   - 로그에는 요청 이름·target·상태·시간만 남긴다. 검색어·사건번호·본문은 남기지 않는다.
// 하지 않는 일: TLS. 127.0.0.1 에서만 듣고, 앞단(Caddy 또는 Cloudflare Tunnel)이 https 를 맡는다 — README.md.
//
// 의존 패키지 없음. Node 20 이상.
//   LAW_OC=... LAW_PROXY_TOKEN=... node tools/law-proxy/server.mjs
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ENDPOINTS = new Set(['lawSearch.do', 'lawService.do']);
const MAX_QUERY = 4096;

/** env → 설정. 빠진 값이 있으면 던진다(조용히 뜨지 않는다)
 * @param {Record<string, string | undefined>} [env] */
export function configFromEnv(env = process.env) {
  const oc = String(env.LAW_OC || '').trim();
  const tokens = String(env.LAW_PROXY_TOKEN || '').split(',').map((t) => t.trim()).filter(Boolean);
  if (!oc) throw new Error('LAW_OC 가 없습니다');
  if (!tokens.length) throw new Error('LAW_PROXY_TOKEN 이 없습니다');
  if (tokens.some((t) => t.length < 32)) throw new Error('LAW_PROXY_TOKEN 은 32자 이상이어야 합니다(openssl rand -hex 32)');
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  return {
    oc,
    tokens,
    upstream: String(env.LAW_UPSTREAM || 'https://www.law.go.kr/DRF').replace(/\/+$/, ''),
    referer: String(env.LAW_REFERER || '').trim() || null,
    host: String(env.HOST || '127.0.0.1'),
    port: num(env.PORT, 8787),
    ratePerMin: num(env.RATE_PER_MIN, 120),
    maxBytes: num(env.MAX_BYTES, 8 * 1024 * 1024),
    timeoutMs: num(env.TIMEOUT_MS, 20_000),
  };
}

const digest = (s) => crypto.createHash('sha256').update(s).digest();
/** 토큰 비교 — 길이가 달라도 시간이 같게 sha256 으로 맞춰 비교한다 */
export function tokenOk(header, tokens) {
  const m = /^Bearer\s+(.+)$/i.exec(String(header || ''));
  if (!m) return false;
  const got = digest(m[1].trim());
  let ok = false;
  for (const t of tokens) ok = crypto.timingSafeEqual(got, digest(t)) || ok;
  return ok;
}

/** 응답 본문의 OC= 값을 지운다(법제처 「법령상세링크」 등) */
export const redactOc = (body) => body.replace(/([?&](?:amp;)?OC=)[^&"'\s<>\\]*/gi, '$1');

/** 분당 요청 수 — 전체 한 통(서버 OC 하나를 나눠 쓰므로) */
function limiter(perMin) {
  let windowStart = Date.now();
  let count = 0;
  return () => {
    const now = Date.now();
    if (now - windowStart >= 60_000) { windowStart = now; count = 0; }
    count += 1;
    return count <= perMin ? 0 : Math.ceil((60_000 - (now - windowStart)) / 1000);
  };
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

export function createProxyServer(cfg, { log = (o) => console.log(JSON.stringify(o)) } = {}) {
  const take = limiter(cfg.ratePerMin);
  return http.createServer(async (req, res) => {
    const started = Date.now();
    let u;
    try { u = new URL(req.url || '/', 'http://proxy.local'); } catch { return send(res, 400, { error: 'bad-url' }); }
    if (u.pathname === '/healthz') return send(res, 200, { ok: true });
    if (req.method !== 'GET') return send(res, 405, { error: 'method' }, { allow: 'GET' });
    const m = /^\/DRF\/([A-Za-z]+\.do)$/.exec(u.pathname);
    if (!m || !ENDPOINTS.has(m[1])) return send(res, 404, { error: 'not-found' });
    if (!tokenOk(req.headers.authorization, cfg.tokens)) return send(res, 401, { error: 'unauthorized' });
    if (u.search.length > MAX_QUERY) return send(res, 414, { error: 'query-too-long' });
    const wait = take();
    if (wait) return send(res, 429, { error: 'rate-limited' }, { 'retry-after': String(wait) });

    const up = new URL(`${cfg.upstream}/${m[1]}`);
    for (const [k, v] of u.searchParams) if (k.toUpperCase() !== 'OC') up.searchParams.append(k, v);
    up.searchParams.set('OC', cfg.oc);
    const target = u.searchParams.get('target') || '';
    const headers = { 'user-agent': 'k-labor-law-proxy/1' };
    if (cfg.referer) headers.referer = cfg.referer;

    let status = 502;
    let bytes = 0;
    try {
      const r = await fetch(up, { headers, redirect: 'manual', signal: AbortSignal.timeout(cfg.timeoutMs) });
      const len = Number(r.headers.get('content-length') || 0);
      if (len > cfg.maxBytes) { status = 502; return send(res, 502, { error: 'upstream-too-large' }); }
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > cfg.maxBytes) { status = 502; return send(res, 502, { error: 'upstream-too-large' }); }
      const body = redactOc(new TextDecoder('utf-8').decode(buf));
      status = r.status >= 300 && r.status < 400 ? 502 : r.status;
      bytes = Buffer.byteLength(body);
      res.writeHead(status, { 'content-type': r.headers.get('content-type') || 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(body);
    } catch (e) {
      status = e?.name === 'TimeoutError' ? 504 : 502;
      send(res, status, { error: status === 504 ? 'upstream-timeout' : 'upstream-unreachable' });
    } finally {
      log({ t: new Date().toISOString(), ep: m[1], target, status, ms: Date.now() - started, bytes });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let cfg;
  try { cfg = configFromEnv(); } catch (e) { console.error(`law-proxy: ${e.message}`); process.exit(1); }
  createProxyServer(cfg).listen(cfg.port, cfg.host, () => {
    console.log(`law-proxy: http://${cfg.host}:${cfg.port} → ${cfg.upstream} (분당 ${cfg.ratePerMin}회)`);
  });
}
