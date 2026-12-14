// 「대화로 보내기」 — 편집기(/hwp-editor·/doc-edit)가 고친 한글 문서를 문서 도구의 같은 사람 칸에 새 fileId 로 올린다.
//
// 흐름: 문서 도구가 한글 링크를 줄 때 그 사람 칸에 빈 자리(saveFileId, .hwpx)를 정하고, 그 자리만 쓸 수 있는 서명 표를 만들어
//   편집기 링크의 # 뒤(save=)에 싣는다. 편집기는 저장할 때 표와 크기를 이 끝점(/api/doc-files/save)에 내고, 크기를 서명에 넣은
//   PUT 주소를 받아 저장소에 바로 올린다(바이트는 이 서버를 거치지 않는다 — Vercel 응답·요청 4.5MB 상한 밖).
//
// 지키는 것
// - 표 = MCP_OAUTH_SECRET 으로 서명한 {저장 칸, fileId}, 2시간(seal, 용도 'doc-save' — 로그인 토큰과 서로 통하지 않는다).
//   표로는 그 칸의 정해 둔 fileId 하나에만 쓸 수 있다. 다른 칸·다른 fileId·읽기·지우기는 못 한다.
// - 표는 링크의 # 뒤에만 있다(서버 기록·Referer 에 남지 않고, 편집기가 읽자마자 주소창에서 지운다).
// - 크기는 편집기 한도(64MB) 안이어야 하고, PUT 서명에 content-length 를 넣어 선언한 크기만 올라간다.
// - 같은 표로 다시 보내면 같은 fileId 를 덮어쓴다(마지막 저장본). 보관·청소 규칙은 다른 파일과 같다.
import { MAX_EDIT_BYTES } from '@/lib/hwp/limits';
import { SAVE_TOKEN_SHAPE } from '@/lib/hwp/open-link';
import { seal, unseal } from './oauth';

export const SAVE_PURPOSE = 'doc-save';
/** 올림용 서명 PUT 수명 — 받자마자 올린다 */
export const SAVE_PUT_TTL_SEC = 5 * 60;
const SCOPE = /^[0-9a-f]{32}$/;
const SAVE_FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.hwpx$/;

export type SaveClaims = { scope: string; fileId: string };

export function signSaveToken(secret: string, p: SaveClaims, ttlSec: number, now = Date.now()): string {
  if (!SCOPE.test(p.scope) || !SAVE_FILE_ID.test(p.fileId)) throw new Error('저장 자리가 이상합니다');
  return seal(secret, SAVE_PURPOSE, { s: p.scope, f: p.fileId }, ttlSec, now);
}

/** 맞는 표면 {scope, fileId}, 아니면(위조·만료·모양) null */
export function readSaveToken(secret: string, token: unknown, now = Date.now()): SaveClaims | null {
  if (typeof token !== 'string' || !SAVE_TOKEN_SHAPE.test(token)) return null;
  const p = unseal<{ s?: unknown; f?: unknown; exp?: unknown }>(secret, SAVE_PURPOSE, token, now);
  // 표에는 반드시 만료가 있어야 한다(seal 은 ttl 이 없으면 exp 를 넣지 않는다)
  if (!p || typeof p.exp !== 'number' || typeof p.s !== 'string' || typeof p.f !== 'string') return null;
  if (!SCOPE.test(p.s) || !SAVE_FILE_ID.test(p.f)) return null;
  return { scope: p.s, fileId: p.f };
}

type SaveStorage = { signPut: (key: string, o: { ttlSec: number; bytes: number }) => Promise<{ url: string; expiresAt: string; headers?: Record<string, string> }> };
export type SaveDeps = { secret: string; siteOrigin: string; storage: SaveStorage; now?: () => number };

/** 사이트 출처와 그 www 짝(둘 다 같은 사이트로 뜰 수 있다) */
export function siteOrigins(siteOrigin: string): string[] {
  const u = new URL(siteOrigin);
  const host = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
  return [u.origin, `${u.protocol}//${host}${u.port ? `:${u.port}` : ''}`];
}

const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const MAX_BODY = 4096;

export const SAVE_ERRORS = {
  expired: '보내기 표가 만료되었거나 맞지 않습니다. 대화에서 문서 도구로 편집기 링크를 다시 받아 주세요. 고친 문서는 내려받기로 지킬 수 있습니다.',
  size: `보낼 수 있는 크기는 ${MAX_EDIT_BYTES / 1048576}MB 까지입니다.`,
  bad: '요청이 이상합니다.',
  origin: '이 사이트의 편집기에서만 보낼 수 있습니다.',
} as const;

/**
 * POST {token, bytes} → {ok, fileId, uploadUrl, headers, expiresAt}. 편집기는 받은 uploadUrl 로 바이트를 PUT 한다.
 * 같은 출처(편집기 페이지)에서만 받는다 — Origin 이 있으면 사이트 출처와 같아야 한다.
 */
export async function handleDocSave(request: Request, deps: SaveDeps | null): Promise<Response> {
  if (!deps) return json(404, { ok: false, error: 'Not found' });
  const origin = request.headers.get('origin');
  if (origin !== null && !siteOrigins(deps.siteOrigin).includes(origin)) return json(403, { ok: false, error: SAVE_ERRORS.origin });
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) return json(415, { ok: false, error: SAVE_ERRORS.bad });
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY) return json(413, { ok: false, error: SAVE_ERRORS.bad });
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json(413, { ok: false, error: SAVE_ERRORS.bad });
    body = JSON.parse(raw);
  } catch {
    return json(400, { ok: false, error: SAVE_ERRORS.bad });
  }
  const { token, bytes } = (body && typeof body === 'object' ? body : {}) as { token?: unknown; bytes?: unknown };
  const claims = readSaveToken(deps.secret, token, deps.now?.() ?? Date.now());
  if (!claims) return json(401, { ok: false, error: SAVE_ERRORS.expired });
  if (typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes < 1 || bytes > MAX_EDIT_BYTES) return json(413, { ok: false, error: SAVE_ERRORS.size });
  const key = `files/${claims.scope}/${claims.fileId}`;
  let put;
  try {
    put = await deps.storage.signPut(key, { ttlSec: SAVE_PUT_TTL_SEC, bytes });
  } catch {
    return json(502, { ok: false, error: '저장소에 올릴 준비를 하지 못했습니다. 잠시 뒤 다시 해 보세요.' });
  }
  return json(200, { ok: true, fileId: claims.fileId, uploadUrl: put.url, headers: put.headers ?? {}, expiresAt: put.expiresAt });
}
