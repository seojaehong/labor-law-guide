import { RhwpEditor } from '@rhwp/editor';
import { EditorTransport } from '@rhwp/editor/transport.js';

// The pinned 0.8.7 factory only exposes destroy() after ready. Own the iframe
// and its SDK transport during startup so a timeout can tear down both.
/** @param {HTMLElement} host @param {string} url @param {AbortSignal} signal */
async function connect(host, url, signal) {
  const response = await fetch(url, { method: 'HEAD', signal });
  if (!response.ok) throw new Error(`편집기를 불러오지 못했습니다 (HTTP ${response.status}). 「한글 문서 열기·고치기」(/tools/hwp)에서 찾아 바꾸기를 쓸 수 있습니다`);
  signal.throwIfAborted();
  const frame = document.createElement('iframe');
  frame.style.cssText = 'width:100%;height:100%;border:0';
  frame.allow = 'clipboard-read; clipboard-write';
  frame.src = url;
  const transport = new EditorTransport(frame, url);
  let rejectAbort;
  const aborted = new Promise((_, reject) => { rejectAbort = reject; });
  const onAbort = () => rejectAbort(signal.reason);
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true, signal }));
    host.appendChild(frame);
    await Promise.race([loaded, aborted]);
    await Promise.race([transport.connect(), aborted]);
    for (;;) {
      try {
        if (await Promise.race([transport.request('ready'), aborted])) break;
      } catch (error) {
        signal.throwIfAborted();
        console.debug('Editor is still starting', error);
      }
      await Promise.race([new Promise(resolve => setTimeout(resolve, 250)), aborted]);
    }
    return new RhwpEditor(frame, transport);
  } catch (error) {
    transport.destroy();
    frame.remove();
    throw error;
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/** @param {HTMLElement} host @param {string} hashed @param {string} fixed @param {AbortSignal} lifetime */
export async function openStudio(host, hashed, fixed, lifetime) {
  /** @param {string} url @param {number} timeoutMs */
  async function attempt(url, timeoutMs) {
    lifetime.throwIfAborted();
    const controller = new AbortController();
    const onClose = () => controller.abort(lifetime.reason);
    lifetime.addEventListener('abort', onClose, { once: true });
    const timer = setTimeout(() => controller.abort(new Error('편집기 준비 시간이 초과되었습니다')), timeoutMs);
    try {
      return await connect(host, url, controller.signal);
    } finally {
      clearTimeout(timer);
      lifetime.removeEventListener('abort', onClose);
    }
  }
  try { return await attempt(hashed, 12_000); }
  catch (error) {
    lifetime.throwIfAborted();
    console.warn('Retrying the fixed editor URL after startup failed', error);
    return attempt(fixed, 30_000);
  }
}
