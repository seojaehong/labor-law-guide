// 대화 안 쪽 그림 뷰어 — MCP Apps(ui:// 화면). doc_preview 의 결과(structuredContent.pages)를 받아 쪽 그림을 넘겨 보인다.
//
// 앱(호스트)이 이 HTML 을 샌드박스 iframe 에 넣고 postMessage 의 JSON-RPC 로 말을 건다.
//   보기 → 앱: ui/initialize(요청) → ui/notifications/initialized
//   앱 → 보기: ui/notifications/tool-result(params = 도구 결과) — 여기서 쪽 그림 주소를 읽는다
//   보기 → 앱: ui/open-link(편집기·내려받기 링크 열기), ui/notifications/size-changed(높이)
// ★ 외부 스크립트·글꼴을 쓰지 않는다. 그림은 저장소의 서명 주소(<img>)로만 받으므로 CSP 의 resourceDomains 에 저장소 호스트만 둔다.
// ★ 서명 주소는 화면에 글자로 찍지 않는다(복사·화면 공유로 새지 않게). 버튼으로만 연다.

import { createHash } from 'node:crypto';

export const PREVIEW_VIEW_URI = 'ui://k-labor/doc-preview.html';
export const MCP_APP_MIME = 'text/html;profile=mcp-app';

/**
 * Claude 가 MCP Apps 화면에 요구하는 전용 도메인 — 서버 주소 sha256 의 앞 32자 + .claudemcpcontent.com
 * (claude.com/docs/connectors/building/mcp-apps). 다른 앱은 이 값을 쓰지 않거나 무시한다.
 */
export function claudeUiDomain(serverUrl) {
  return `${createHash('sha256').update(serverUrl).digest('hex').slice(0, 32)}.claudemcpcontent.com`;
}

/** 뷰어 HTML. 스크립트 안의 값은 고정 문자열뿐이다(사용자 값은 결과로만 들어오고 textContent·src 로만 쓴다) */
export function previewViewHtml() {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>쪽 그림</title>
<style>
  :root { color-scheme: light dark; --ink: #1d1d1f; --sub: #5f6368; --line: #d9d9de; --bg: #fff; --accent: #1957c2; }
  @media (prefers-color-scheme: dark) { :root { --ink: #ececf1; --sub: #a1a1aa; --line: #3a3a40; --bg: #1c1c20; --accent: #8ab4f8; } }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.6 system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; color: var(--ink); background: transparent; }
  .wrap { padding: 12px; }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .name { font-weight: 600; overflow-wrap: anywhere; }
  .sub { color: var(--sub); font-size: 12px; }
  .page { display: block; width: 100%; height: auto; background: #fff; border: 1px solid var(--line); border-radius: 6px; }
  .nav { display: flex; gap: 6px; align-items: center; }
  button { min-height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: inherit; cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
  button:disabled { opacity: .4; cursor: default; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .note { margin-top: 8px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="bar">
    <div><div class="name" id="name">쪽 그림을 기다리는 중</div><div class="sub" id="meta"></div></div>
    <div class="nav">
      <button id="prev" aria-label="앞 쪽" disabled>‹</button>
      <span id="pos" class="sub" aria-live="polite"></span>
      <button id="next" aria-label="다음 쪽" disabled>›</button>
    </div>
  </div>
  <img id="img" class="page" alt="" hidden>
  <div class="actions">
    <button id="editor" class="primary" hidden>일의 무늬 편집기에서 열기</button>
    <button id="download" hidden>내려받기</button>
  </div>
  <p class="sub note" id="note"></p>
</div>
<script>
(() => {
  const $ = (id) => document.getElementById(id);
  let nextId = 1, pages = [], at = 0, links = {};
  const pending = new Map();
  const send = (msg) => window.parent.postMessage({ jsonrpc: '2.0', ...msg }, '*');
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
  const notify = (method, params) => send({ method, params });
  const resize = () => notify('ui/notifications/size-changed', { height: Math.ceil(document.documentElement.scrollHeight) });

  function show() {
    const p = pages[at];
    $('prev').disabled = at <= 0;
    $('next').disabled = at >= pages.length - 1;
    $('pos').textContent = pages.length ? (at + 1) + ' / ' + pages.length : '';
    if (!p) return;
    const img = $('img');
    img.hidden = false;
    img.alt = p.page + '쪽 그림';
    img.onload = resize;
    img.src = p.url;
  }
  function render(result) {
    const s = (result && result.structuredContent) || {};
    if (s.ok === false) { $('name').textContent = '쪽 그림을 만들지 못했습니다'; $('note').textContent = String(s.error || ''); resize(); return; }
    pages = Array.isArray(s.pages) ? s.pages.filter((p) => p && typeof p.url === 'string' && /^https:/.test(p.url)) : [];
    at = 0;
    links = { editor: s.editorUrl, download: s.downloadUrl };
    $('name').textContent = String(s.fileName || '문서');
    $('meta').textContent = s.pageCount ? '전체 ' + s.pageCount + '쪽 중 ' + pages.length + '쪽' : '';
    $('editor').hidden = !(typeof links.editor === 'string' && /^https:/.test(links.editor));
    $('download').hidden = !(typeof links.download === 'string' && /^https:/.test(links.download));
    $('note').textContent = String(s.note || '');
    show();
    resize();
  }
  const open = (url) => request('ui/open-link', { url }).catch(() => { try { window.open(url, '_blank', 'noopener'); } catch (e) {} });
  $('prev').onclick = () => { if (at > 0) { at--; show(); } };
  $('next').onclick = () => { if (at < pages.length - 1) { at++; show(); } };
  $('editor').onclick = () => open(links.editor);
  $('download').onclick = () => open(links.download);

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const m = e.data;
    if (!m || m.jsonrpc !== '2.0') return;
    if (m.id !== undefined && pending.has(m.id) && !m.method) {
      const p = pending.get(m.id); pending.delete(m.id);
      return m.error ? p.reject(m.error) : p.resolve(m.result);
    }
    if (m.method === 'ui/notifications/tool-result') render(m.params);
    else if (m.method === 'ui/resource-teardown' && m.id !== undefined) send({ id: m.id, result: {} });
  });

  request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'k-labor-doc-preview', version: '1' },
    appCapabilities: {},
  }).then(() => notify('ui/notifications/initialized', {})).catch(() => {});
  resize();
})();
</script>
</body>
</html>`;
}
