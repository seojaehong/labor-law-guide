/**
 * 「편집기에서 열기」 링크 — 문서 도구(k-labor 원격판)가 만든 결과 파일을 /hwp-editor 에서 바로 연다.
 *
 * 링크 모양: `/hwp-editor#open=<서명된 내려받기 주소>&name=<파일 이름>`
 * - 주소는 `#` 뒤(조각)에 둔다. 조각은 브라우저가 서버로 보내지 않으므로 서명 주소가 이 사이트의
 *   접속 기록·Referer 에 남지 않는다. 편집기는 읽자마자 주소창에서 지운다.
 * - 허용한 저장소 호스트(NEXT_PUBLIC_HWP_OPEN_HOSTS, 쉼표로 구분, 정확히 같은 이름만)의 https 주소만 받는다.
 *   비어 있으면 링크 열기는 꺼져 있다. 와일드카드는 받지 않는다(누구나 만들 수 있는 하위 도메인을 막으려고).
 * - 받을 때 쿠키·Referer 를 보내지 않고, 다른 곳으로 넘기는 응답(redirect)은 거절한다.
 * - 크기는 편집기 한도(MAX_EDIT_BYTES)를 받는 도중에도 지킨다.
 */

export const OPEN_PARAM = 'open';
export const NAME_PARAM = 'name';
/** 「대화로 보내기」 표(문서 도구가 서명, src/lib/mcp/doc-save.ts). 서버가 확인하므로 여기서는 모양만 본다 */
export const SAVE_PARAM = 'save';
export const SAVE_TOKEN_SHAPE = /^[A-Za-z0-9_-]{10,1500}\.[A-Za-z0-9_-]{20,100}$/;

export type OpenLink = { url: URL; name: string; save?: string };
export type OpenLinkParse = { ok: true; link: OpenLink } | { ok: false; error: string };

export const LINK_ERRORS = {
  badUrl: '이 링크의 주소로는 문서를 열 수 없습니다. 문서 도구가 만든 링크인지 확인하세요',
  disabled: '이 사이트에서는 아직 링크로 문서를 열 수 없습니다. 파일을 내려받아 「hwp·hwpx 파일 열기」로 여세요',
  expired: '링크가 만료되었거나 열 수 없는 링크입니다. 문서 도구에서 새 링크를 받아 주세요',
  tooBig: '파일이 이 기기에서 열 수 있는 크기를 넘습니다. 파일을 내려받아 한글에서 여세요',
  network: '파일을 받지 못했습니다. 링크가 만료되었거나 연결이 끊겼을 수 있습니다. 문서 도구에서 새 링크를 받아 주세요',
} as const;

/** 허용 호스트 목록. 클라이언트 번들에 값이 들어가도록 부르는 쪽에서 process.env.NEXT_PUBLIC_HWP_OPEN_HOSTS 를 그대로 넘긴다 */
export function allowedHosts(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map(h => h.trim().toLowerCase())
    .filter(h => h && /^[a-z0-9.-]+$/.test(h) && !h.startsWith('.') && !h.endsWith('.'));
}

/** 내려받는 파일 이름. 경로·제어 문자를 빼고, 한글 확장자가 아니면 null(그때는 파일 형식으로 이름을 붙인다) */
export function safeFileName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const base = raw.replace(/[\u0000-\u001f\u007f]/g, '').split(/[\\/]/).pop()!.trim().slice(0, 120);
  return /\.(hwp|hwpx)$/i.test(base) && base.length > 5 ? base : null;
}

/** 주소창 조각(`#open=…&name=…`)을 읽는다. 링크가 아니면 null */
export function parseOpenLink(hash: string, hosts: readonly string[]): OpenLinkParse | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const raw = params.get(OPEN_PARAM);
  if (raw === null) return null;
  if (!hosts.length) return { ok: false, error: LINK_ERRORS.disabled };
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, error: LINK_ERRORS.badUrl }; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port
    || !hosts.includes(url.hostname.toLowerCase())) {
    return { ok: false, error: LINK_ERRORS.badUrl };
  }
  url.hash = '';
  const save = params.get(SAVE_PARAM);
  return {
    ok: true,
    link: { url, name: safeFileName(params.get(NAME_PARAM)) ?? '', ...(save && SAVE_TOKEN_SHAPE.test(save) ? { save } : {}) },
  };
}

/** 주소창에서 링크 조각을 지운다 — 서명 주소가 방문 기록·북마크·화면 공유에 남지 않게 */
export function stripOpenLink(loc: Pick<Location, 'pathname' | 'search'>, history: Pick<History, 'replaceState'>) {
  history.replaceState(null, '', loc.pathname + loc.search);
}

/** 서명 주소에서 파일을 받는다. 크기 한도를 넘으면 받는 도중에 멈춘다 */
export async function fetchLinkBytes(
  url: URL,
  max: number,
  tooBig: string = LINK_ERRORS.tooBig,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetchImpl(url.href, {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', signal,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new Error(LINK_ERRORS.network);
  }
  if (!res.ok) throw new Error(res.status >= 400 && res.status < 500 ? LINK_ERRORS.expired : LINK_ERRORS.network);
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => {});
    throw new Error(tooBig);
  }
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > max) throw new Error(tooBig);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let step: ReadableStreamReadResult<Uint8Array>;
    try { step = await reader.read(); } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      throw new Error(LINK_ERRORS.network);
    }
    if (step.done) break;
    total += step.value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      throw new Error(tooBig);
    }
    chunks.push(step.value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}
