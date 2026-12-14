/**
 * 「대화로 보내기」 — 편집기에서 고친 hwpx 를 문서 도구의 같은 사람 칸에 올린다(서버 쪽은 src/lib/mcp/doc-save.ts).
 *
 * 1. /api/doc-files/save 에 링크의 표(save)와 크기를 내고, 크기를 서명에 넣은 PUT 주소를 받는다.
 * 2. 그 주소로 바이트를 저장소에 바로 올린다(쿠키·Referer 없이, 다른 곳으로 넘기는 응답은 거절).
 * 3. 대화 안 뷰어 iframe 안이면 부모(뷰어)에 fileId 를 알린다 — 뷰어가 대화에 전한다.
 */

export const SAVE_ENDPOINT = '/api/doc-files/save';
/** 편집 화면(/doc-edit) → 대화 안 뷰어 알림의 type. 싣는 것은 fileId 와 이름뿐이다(fileId 만으로는 로그인 없이 아무것도 못 한다) */
export const SAVED_MESSAGE_TYPE = 'k-labor/doc-saved';

export const SAVE_BACK_ERRORS = {
  network: '대화로 보내지 못했습니다. 연결을 확인하고 다시 눌러 주세요. 고친 문서는 「hwpx 로 저장」으로 내려받아 지킬 수 있습니다.',
  upload: '저장소에 올리지 못했습니다. 다시 눌러 주세요. 계속 안 되면 「hwpx 로 저장」으로 내려받으세요.',
} as const;

export type SaveBackResult = { fileId: string };

export async function sendToConversation(token: string, bytes: Uint8Array, fetchImpl: typeof fetch = fetch): Promise<SaveBackResult> {
  let res: Response;
  try {
    res = await fetchImpl(SAVE_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token, bytes: bytes.byteLength }),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new Error(SAVE_BACK_ERRORS.network);
  }
  let body: { ok?: boolean; error?: string; fileId?: string; uploadUrl?: string } = {};
  try { body = await res.json(); } catch { /* 아래에서 실패로 */ }
  if (!res.ok || !body.ok || typeof body.fileId !== 'string' || typeof body.uploadUrl !== 'string') {
    throw new Error(body.error || SAVE_BACK_ERRORS.network);
  }
  const upload = new URL(body.uploadUrl);
  if (upload.protocol !== 'https:') throw new Error(SAVE_BACK_ERRORS.upload);
  let put: Response;
  try {
    // content-length 는 브라우저가 바이트 수로 붙인다(서명된 크기와 같아야 올라간다)
    put = await fetchImpl(upload.href, {
      method: 'PUT', body: bytes.slice(), credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    });
  } catch {
    throw new Error(SAVE_BACK_ERRORS.upload);
  }
  if (!put.ok) throw new Error(SAVE_BACK_ERRORS.upload);
  return { fileId: body.fileId };
}

/** 대화 안 뷰어 iframe 안에서 떴으면 부모에 알린다. 부모 출처는 미리 모르므로 '*' — 싣는 값은 비밀이 아니다 */
type HostWindow = { parent: { postMessage(message: unknown, targetOrigin: string): void } | null };
export function notifyHost(fileId: string, name: string, win: HostWindow = window) {
  if (!win.parent || (win.parent as unknown) === win) return false;
  win.parent.postMessage({ type: SAVED_MESSAGE_TYPE, fileId, name }, '*');
  return true;
}
