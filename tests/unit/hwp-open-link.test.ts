import { describe, expect, it, vi } from 'vitest';
import { LINK_ERRORS, allowedHosts, fetchLinkBytes, parseOpenLink, safeFileName, stripOpenLink } from '../../src/lib/hwp/open-link';

const HOST = 'files.example-storage.test';
const signed = `https://${HOST}/o/결과.hwp?X-Sig=abc&X-Expires=600`;
const hashOf = (url: string, name?: string) => '#' + new URLSearchParams({ open: url, ...(name ? { name } : {}) }).toString();

function streamResponse(chunks: number[], init: ResponseInit & { length?: number } = {}) {
  const body = new ReadableStream<Uint8Array>({
    start(c) { for (const n of chunks) c.enqueue(new Uint8Array(n)); c.close(); },
  });
  const headers = new Headers(init.headers);
  if (init.length !== undefined) headers.set('content-length', String(init.length));
  return new Response(body, { status: init.status ?? 200, headers });
}

describe('편집기에서 열기 링크', () => {
  it('허용 호스트는 정확한 이름만 받고 와일드카드·빈 값은 버린다', () => {
    expect(allowedHosts(` ${HOST.toUpperCase()}, *.supabase.co, ,.bad, ok.test `)).toEqual([HOST, 'ok.test']);
    expect(allowedHosts(undefined)).toEqual([]);
  });

  it('링크가 아니면 null, 허용 목록이 비었으면 꺼져 있다고 알린다', () => {
    expect(parseOpenLink('', [HOST])).toBeNull();
    expect(parseOpenLink('#section-2', [HOST])).toBeNull();
    expect(parseOpenLink(hashOf(signed), [])).toEqual({ ok: false, error: LINK_ERRORS.disabled });
  });

  it('허용한 저장소의 https 주소만 열고, 이름은 한글 확장자일 때만 쓴다', () => {
    const r = parseOpenLink(hashOf(signed, '결과보고서_수정.hwp'), [HOST]);
    expect(r).toMatchObject({ ok: true, link: { name: '결과보고서_수정.hwp' } });
    if (r?.ok) expect(r.link.url.href).toBe(new URL(signed).href);
    expect(parseOpenLink(hashOf(signed, 'evil.exe'), [HOST])).toMatchObject({ ok: true, link: { name: '' } });
    for (const bad of [
      signed.replace('https:', 'http:'),
      signed.replace(HOST, `${HOST}.evil.test`),
      signed.replace(HOST, `evil.${HOST}`),
      signed.replace(HOST, `user:pw@${HOST}`),
      signed.replace(HOST, `${HOST}:8443`),
      'javascript:alert(1)',
      'not a url',
    ]) expect(parseOpenLink(hashOf(bad), [HOST])).toEqual({ ok: false, error: LINK_ERRORS.badUrl });
  });

  it('파일 이름에서 경로·제어 문자를 뺀다', () => {
    expect(safeFileName('../../a/b\\보고서.hwpx')).toBe('보고서.hwpx');
    expect(safeFileName('보고\u0000서.HWP')).toBe('보고서.HWP');
    expect(safeFileName('.hwp')).toBeNull();
    expect(safeFileName(null)).toBeNull();
  });

  it('주소창에서 서명 주소를 지운다', () => {
    const replaceState = vi.fn();
    stripOpenLink({ pathname: '/hwp-editor', search: '?x=1' }, { replaceState });
    expect(replaceState).toHaveBeenCalledWith(null, '', '/hwp-editor?x=1');
  });

  it('쿠키·Referer 없이 받고 다른 곳으로 넘기는 응답은 거절하게 요청한다', async () => {
    const f = vi.fn(async () => streamResponse([3, 4]));
    const bytes = await fetchLinkBytes(new URL(signed), 100, undefined, undefined, f as unknown as typeof fetch);
    expect(bytes.byteLength).toBe(7);
    expect(f).toHaveBeenCalledWith(new URL(signed).href, expect.objectContaining({
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    }));
  });

  it('크기 한도는 선언된 길이와 받는 도중 모두 지킨다', async () => {
    const big = vi.fn(async () => streamResponse([10], { length: 101 }));
    await expect(fetchLinkBytes(new URL(signed), 100, undefined, undefined, big as unknown as typeof fetch)).rejects.toThrow(LINK_ERRORS.tooBig);
    const lying = vi.fn(async () => streamResponse([60, 60]));
    await expect(fetchLinkBytes(new URL(signed), 100, undefined, undefined, lying as unknown as typeof fetch)).rejects.toThrow(LINK_ERRORS.tooBig);
  });

  it('만료(4xx)와 연결 실패를 나눠 알린다', async () => {
    const expired = vi.fn(async () => new Response('denied', { status: 403 }));
    await expect(fetchLinkBytes(new URL(signed), 100, undefined, undefined, expired as unknown as typeof fetch)).rejects.toThrow(LINK_ERRORS.expired);
    const down = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(fetchLinkBytes(new URL(signed), 100, undefined, undefined, down as unknown as typeof fetch)).rejects.toThrow(LINK_ERRORS.network);
  });
});
