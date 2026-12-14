// 「대화로 보내기」 — 편집기에서 고친 한글 문서를 문서 도구의 같은 사람 칸에 새 fileId 로 올린다.
import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { SAVE_ERRORS, SAVE_PUT_TTL_SEC, handleDocSave, readSaveToken, signSaveToken, siteOrigins } from '@/lib/mcp/doc-save';
import { seal } from '@/lib/mcp/oauth';
import { SAVED_MESSAGE_TYPE, SAVE_BACK_ERRORS, SAVE_ENDPOINT, notifyHost, sendToConversation } from '@/lib/hwp/save-back';
import { MAX_EDIT_BYTES } from '@/lib/hwp/limits';
import { memoryStorage, userScope } from '../../tools/k-labor/lib/doc-links.mjs';

const SECRET = 's'.repeat(40);
const SITE = 'https://yellowenvelope.kr';
const scope = userScope('alice');
const fileId = `${crypto.randomUUID()}.hwpx`;
const NOW = 1_800_000_000_000;

function req(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${SITE}/api/doc-files/save`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: SITE, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('보내기 표', () => {
  it('서명한 칸·fileId 를 그대로 돌려준다', () => {
    const t = signSaveToken(SECRET, { scope, fileId }, 3600, NOW);
    expect(readSaveToken(SECRET, t, NOW)).toEqual({ scope, fileId });
  });
  it('만료·다른 비밀값·고친 표·다른 용도의 토큰은 거절', () => {
    const t = signSaveToken(SECRET, { scope, fileId }, 60, NOW);
    expect(readSaveToken(SECRET, t, NOW + 61_000)).toBeNull();
    expect(readSaveToken('x'.repeat(40), t, NOW)).toBeNull();
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ s: userScope('mallory'), f: fileId, exp: NOW / 1000 + 60 })).toString('base64url');
    expect(readSaveToken(SECRET, `${forged}.${sig}`, NOW)).toBeNull();
    expect(readSaveToken(SECRET, `${body}.${sig}x`, NOW)).toBeNull();
    // 로그인 토큰(다른 용도)으로는 못 쓴다
    expect(readSaveToken(SECRET, seal(SECRET, 'access', { s: scope, f: fileId }, 60, NOW), NOW)).toBeNull();
    // 만료 없는 표는 받지 않는다
    expect(readSaveToken(SECRET, seal(SECRET, 'doc-save', { s: scope, f: fileId }, null, NOW), NOW)).toBeNull();
  });
  it('자리는 사람 칸 + .hwpx fileId 만', () => {
    expect(() => signSaveToken(SECRET, { scope: 'alice', fileId }, 60)).toThrow();
    expect(() => signSaveToken(SECRET, { scope, fileId: fileId.replace('.hwpx', '.hwp') }, 60)).toThrow();
    expect(() => signSaveToken(SECRET, { scope, fileId: '../x.hwpx' }, 60)).toThrow();
  });
  it('www 짝도 같은 사이트', () => {
    expect(siteOrigins(SITE)).toEqual([SITE, 'https://www.yellowenvelope.kr']);
    expect(siteOrigins('https://www.yellowenvelope.kr')).toEqual(['https://www.yellowenvelope.kr', SITE]);
  });
});

describe('/api/doc-files/save', () => {
  const setup = () => {
    const storage = memoryStorage('storage.test', () => NOW);
    const signPut = vi.spyOn(storage, 'signPut');
    return { storage, signPut, deps: { secret: SECRET, siteOrigin: SITE, storage, now: () => NOW } };
  };
  const token = () => signSaveToken(SECRET, { scope, fileId }, 3600, NOW);

  it('맞는 표면 그 칸의 그 fileId 로 크기를 서명한 PUT 을 준다', async () => {
    const { deps, signPut } = setup();
    const r = await handleDocSave(req({ token: token(), bytes: 1234 }), deps);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const b = await r.json();
    expect(b).toMatchObject({ ok: true, fileId, headers: { 'content-length': '1234' } });
    expect(new URL(b.uploadUrl).pathname).toBe(`/files/${scope}/${fileId}`);
    expect(signPut).toHaveBeenCalledWith(`files/${scope}/${fileId}`, { ttlSec: SAVE_PUT_TTL_SEC, bytes: 1234 });
  });
  it('설정이 없으면 404', async () => {
    expect((await handleDocSave(req({}), null)).status).toBe(404);
  });
  it('다른 출처에서는 403, 출처 머리줄이 없거나 www 면 받는다', async () => {
    const { deps } = setup();
    expect((await handleDocSave(req({ token: token(), bytes: 1 }, { origin: 'https://evil.example' }), deps)).status).toBe(403);
    expect((await handleDocSave(req({ token: token(), bytes: 1 }, { origin: 'https://www.yellowenvelope.kr' }), deps)).status).toBe(200);
    const noOrigin = new Request(`${SITE}/api/doc-files/save`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: token(), bytes: 1 }) });
    expect((await handleDocSave(noOrigin, deps)).status).toBe(200);
  });
  it('표가 틀리거나 만료면 401 과 다시 받는 법', async () => {
    const { deps, signPut } = setup();
    for (const t of ['', 'abc', signSaveToken(SECRET, { scope, fileId }, 1, NOW - 10_000), signSaveToken('y'.repeat(40), { scope, fileId }, 60, NOW)]) {
      const r = await handleDocSave(req({ token: t, bytes: 1 }), deps);
      expect(r.status).toBe(401);
      expect((await r.json()).error).toBe(SAVE_ERRORS.expired);
    }
    expect(signPut).not.toHaveBeenCalled();
  });
  it('크기는 1바이트~편집기 한도', async () => {
    const { deps } = setup();
    for (const bytes of [0, -1, 1.5, '10', MAX_EDIT_BYTES + 1]) {
      expect((await handleDocSave(req({ token: token(), bytes }), deps)).status).toBe(413);
    }
    expect((await handleDocSave(req({ token: token(), bytes: MAX_EDIT_BYTES }), deps)).status).toBe(200);
  });
  it('JSON 이 아니거나 너무 크면 거절', async () => {
    const { deps } = setup();
    expect((await handleDocSave(req('{'), deps)).status).toBe(400);
    expect((await handleDocSave(req({ token: token(), bytes: 1 }, { 'content-type': 'text/plain' }), deps)).status).toBe(415);
    expect((await handleDocSave(req({ token: token(), bytes: 1, pad: 'x'.repeat(5000) }), deps)).status).toBe(413);
  });
});

describe('편집기 쪽 보내기', () => {
  it('표와 크기를 내고 받은 주소로 바이트를 PUT 한다', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url === SAVE_ENDPOINT) return Response.json({ ok: true, fileId, uploadUrl: 'https://storage.test/files/x?sig=1', headers: { 'content-length': '3' } });
      return new Response(null, { status: 200 });
    });
    const r = await sendToConversation('t.k', new Uint8Array([1, 2, 3]), fetchImpl as unknown as typeof fetch);
    expect(r).toEqual({ fileId });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ token: 't.k', bytes: 3 });
    expect(calls[1]).toMatchObject({ url: 'https://storage.test/files/x?sig=1', init: { method: 'PUT', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' } });
  });
  it('끝점이 거절하면 그 말을, 올림이 실패하면 우리말을', async () => {
    const refuse = vi.fn(async () => Response.json({ ok: false, error: SAVE_ERRORS.expired }, { status: 401 }));
    await expect(sendToConversation('t.k', new Uint8Array(1), refuse as unknown as typeof fetch)).rejects.toThrow(SAVE_ERRORS.expired);
    const badPut = vi.fn(async (url: string) => url === SAVE_ENDPOINT
      ? Response.json({ ok: true, fileId, uploadUrl: 'https://storage.test/x' })
      : new Response(null, { status: 403 }));
    await expect(sendToConversation('t.k', new Uint8Array(1), badPut as unknown as typeof fetch)).rejects.toThrow(SAVE_BACK_ERRORS.upload);
    const http = vi.fn(async () => Response.json({ ok: true, fileId, uploadUrl: 'http://storage.test/x' }));
    await expect(sendToConversation('t.k', new Uint8Array(1), http as unknown as typeof fetch)).rejects.toThrow(SAVE_BACK_ERRORS.upload);
  });
  it('iframe 안이면 부모에 fileId 만 알린다', () => {
    const postMessage = vi.fn();
    expect(notifyHost(fileId, 'a_수정.hwpx', { parent: { postMessage } })).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: SAVED_MESSAGE_TYPE, fileId, name: 'a_수정.hwpx' }, '*');
    const top: { parent: unknown } = { parent: null };
    top.parent = top;
    expect(notifyHost(fileId, 'a.hwpx', top as never)).toBe(false);
  });
});
