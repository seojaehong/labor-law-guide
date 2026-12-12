// 대화 안 쪽 그림 뷰어 — MCP Apps(ui:// 화면). doc_preview 의 결과(structuredContent)를 받아 문서처럼 위아래로 넘겨 보인다.
//   · 처음엔 doc_preview 가 그린 앞 쪽들만 보이고, 스크롤하면 뷰어가 doc_preview_pages(뷰어 전용 도구)로 다음 쪽 묶음을 받아 온다.
//   · 「크게 보기」를 누르면 앱에 전체 화면을 청한다(Claude 는 옆 창·전체 화면. 누름 없이 청하면 거절한다).
//   · 서명 주소가 만료돼 그림이 안 뜨면 그 쪽을 다시 받아 온다.
//
// 앱(호스트)이 이 HTML 을 샌드박스 iframe 에 넣고 postMessage 의 JSON-RPC 로 말을 건다.
//   보기 → 앱: ui/initialize(요청) → ui/notifications/initialized
//   앱 → 보기: ui/notifications/tool-result(params = 도구 결과) — 여기서 쪽 그림 주소를 읽는다
//   보기 → 앱: ui/open-link(편집기·내려받기 링크 열기), ui/notifications/size-changed(높이),
//             tools/call(doc_preview_pages — 다음 쪽 묶음), ui/request-display-mode(크게 보기)
//   앱 → 보기: ui/notifications/host-context-changed(displayMode·containerDimensions 가 바뀜)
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
<title>문서 보기</title>
<style>
  :root { color-scheme: light dark; --ink: #1d1d1f; --sub: #5f6368; --line: #d9d9de; --bg: #fff; --desk: #eef0f3; --accent: #1957c2; }
  @media (prefers-color-scheme: dark) { :root { --ink: #ececf1; --sub: #a1a1aa; --line: #3a3a40; --bg: #1c1c20; --desk: #121215; --accent: #8ab4f8; } }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; }
  body { font: 14px/1.5 system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; color: var(--ink); background: transparent; }
  .app { display: flex; flex-direction: column; border-radius: 10px; overflow: hidden; background: var(--bg); }
  .bar { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 8px 10px; border-bottom: 1px solid var(--line); background: var(--bg); }
  .title { flex: 1 1 160px; min-width: 0; }
  .name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { color: var(--sub); font-size: 12px; }
  .tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  button { min-height: 32px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--ink); font: inherit; cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
  button:disabled { opacity: .4; cursor: default; }
  .doc { overflow: auto; background: var(--desk); padding: 12px; height: 560px; scroll-behavior: smooth; }
  .app.full .doc { height: auto; flex: 1 1 auto; }
  .sheet { position: relative; margin: 0 auto 12px; width: var(--w, 100%); max-width: 100%; background: #fff; border: 1px solid var(--line); box-shadow: 0 1px 3px rgba(0,0,0,.08); aspect-ratio: var(--ar, 0.7071); }
  .sheet img { display: block; width: 100%; height: 100%; }
  .sheet .ph { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 8px; align-items: center; justify-content: center; color: #8a8f98; font-size: 13px; }
  .sheet .no { position: absolute; right: 8px; bottom: 6px; font-size: 11px; color: #8a8f98; background: rgba(255,255,255,.85); padding: 0 6px; border-radius: 6px; }
  .more { text-align: center; padding: 4px 0 12px; }
  .msg { padding: 16px; }
</style>
</head>
<body>
<div class="app" id="app">
  <div class="bar">
    <div class="title"><div class="name" id="name">문서를 기다리는 중</div><div class="sub" id="meta"></div></div>
    <div class="tools">
      <span class="sub" id="pos" aria-live="polite"></span>
      <button id="zoomOut" aria-label="작게" disabled>－</button>
      <button id="zoomIn" aria-label="크게" disabled>＋</button>
      <button id="full" hidden>크게 보기</button>
      <button id="editor" class="primary" hidden>편집기에서 열기</button>
      <button id="download" hidden>내려받기</button>
    </div>
  </div>
  <div class="doc" id="doc" tabindex="0" aria-label="문서 쪽"></div>
  <p class="sub msg" id="note" hidden></p>
</div>
<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const PAGE_RE = /^https:/;
  let nextId = 1, links = {}, fileId = '', total = 0, batch = 8, moreTool = '', mode = 'inline', canFull = false;
  let zoom = 100, ratioSet = false;
  const sheets = new Map(); // 쪽 번호 → { el, state: 'empty'|'loading'|'ready'|'error', url }
  const pending = new Map();
  const send = (msg) => window.parent.postMessage({ jsonrpc: '2.0', ...msg }, '*');
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });
  const notify = (method, params) => send({ method, params });
  const resize = () => notify('ui/notifications/size-changed', { height: Math.ceil($('app').getBoundingClientRect().height) });

  // ── 화면 모드: 대화 안(inline)은 높이 고정 + 안쪽 스크롤, 크게 보기(fullscreen)는 앱이 준 높이를 다 쓴다
  function applyContext(ctx) {
    if (!ctx) return;
    if (Array.isArray(ctx.availableDisplayModes)) canFull = ctx.availableDisplayModes.includes('fullscreen');
    if (typeof ctx.displayMode === 'string') mode = ctx.displayMode;
    const dims = ctx.containerDimensions || {};
    const app = $('app'), doc = $('doc');
    app.classList.toggle('full', mode === 'fullscreen');
    if (mode === 'fullscreen') { app.style.height = (dims.height ? dims.height + 'px' : '100vh'); }
    else { app.style.height = ''; doc.style.height = (dims.maxHeight ? Math.max(280, Math.min(640, dims.maxHeight - 60)) : 560) + 'px'; }
    $('full').hidden = !canFull || !fileId;
    $('full').textContent = mode === 'fullscreen' ? '작게 보기' : '크게 보기';
    resize();
  }

  // ── 쪽 칸
  function sheet(page) {
    let s = sheets.get(page);
    if (s) return s;
    const el = document.createElement('div');
    el.className = 'sheet';
    el.dataset.page = String(page);
    const ph = document.createElement('div'); ph.className = 'ph'; ph.textContent = page + '쪽';
    const no = document.createElement('span'); no.className = 'no'; no.textContent = String(page);
    el.append(ph, no);
    $('doc').append(el);
    s = { el, state: 'empty', url: '' };
    sheets.set(page, s);
    io.observe(el);
    return s;
  }
  function fill(page, url) {
    const s = sheet(page);
    if (!PAGE_RE.test(url)) return;
    s.url = url; s.state = 'ready';
    let img = s.el.querySelector('img');
    if (!img) { img = document.createElement('img'); img.alt = page + '쪽'; s.el.prepend(img); }
    img.onload = () => {
      s.el.querySelector('.ph')?.remove();
      if (!ratioSet && img.naturalWidth && img.naturalHeight) { ratioSet = true; document.documentElement.style.setProperty('--ar', String(img.naturalWidth / img.naturalHeight)); }
    };
    img.onerror = () => { s.state = 'error'; img.remove(); placeholder(s, page, '그림 주소가 만료됐습니다. 다시 받는 중…'); want(page); };
    img.src = url;
  }
  function placeholder(s, page, text, retry) {
    let ph = s.el.querySelector('.ph');
    if (!ph) { ph = document.createElement('div'); ph.className = 'ph'; s.el.prepend(ph); }
    ph.textContent = text;
    if (retry) { const b = document.createElement('button'); b.textContent = '다시 받기'; b.onclick = () => { s.state = 'empty'; want(page); }; ph.append(b); }
  }

  // ── 스크롤하면 보이는 쪽 근처를 묶어 받아 온다
  let busy = false;
  const queue = new Set();
  function want(page) {
    const s = sheets.get(page);
    if (!s || s.state === 'ready' || s.state === 'loading') return;
    if (!moreTool || !fileId) return;
    queue.add(page);
    pump();
  }
  async function pump() {
    if (busy || !queue.size) return;
    busy = true;
    const first = Math.min(...queue);
    const pages = [];
    for (let p = first; p <= total && pages.length < batch; p++) {
      const s = sheets.get(p);
      if (s && (s.state === 'empty' || s.state === 'error')) pages.push(p);
    }
    queue.delete(first);
    if (!pages.length) { busy = false; if (queue.size) pump(); return; }
    pages.forEach((p) => { queue.delete(p); const s = sheets.get(p); s.state = 'loading'; placeholder(s, p, p + '쪽 그리는 중…'); });
    try {
      const r = await request('tools/call', { name: moreTool, arguments: { fileId, pages } });
      const sc = (r && r.structuredContent) || {};
      if (r && r.isError || sc.ok === false) throw new Error(String(sc.error || '쪽 그림을 받지 못했습니다'));
      const got = new Set();
      for (const p of (Array.isArray(sc.pages) ? sc.pages : [])) { if (p && typeof p.url === 'string') { fill(p.page, p.url); got.add(p.page); } }
      pages.filter((p) => !got.has(p)).forEach((p) => { const s = sheets.get(p); s.state = 'error'; placeholder(s, p, p + '쪽을 그리지 못했습니다.', true); });
    } catch (e) {
      pages.forEach((p) => { const s = sheets.get(p); s.state = 'error'; placeholder(s, p, p + '쪽을 받지 못했습니다.', true); });
    } finally {
      busy = false;
      if (queue.size) pump();
    }
  }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) want(Number(e.target.dataset.page));
  }, { root: $('doc'), rootMargin: '800px 0px' });

  // 지금 보고 있는 쪽 번호
  $('doc').addEventListener('scroll', () => {
    const doc = $('doc'), mid = doc.scrollTop + doc.clientHeight / 3;
    let cur = 1;
    for (const [p, s] of sheets) if (s.el.offsetTop <= mid) cur = Math.max(cur, p);
    $('pos').textContent = total ? cur + ' / ' + total + '쪽' : '';
  }, { passive: true });

  function setZoom(z) {
    zoom = Math.max(50, Math.min(200, z));
    document.documentElement.style.setProperty('--w', zoom + '%');
    $('zoomOut').disabled = zoom <= 50; $('zoomIn').disabled = zoom >= 200;
  }

  function render(result) {
    const s = (result && result.structuredContent) || {};
    $('doc').replaceChildren(); sheets.clear(); ratioSet = false;
    if (s.ok === false) {
      $('name').textContent = '쪽 그림을 만들지 못했습니다';
      $('note').hidden = false; $('note').textContent = String(s.error || '');
      $('doc').hidden = true; resize(); return;
    }
    $('doc').hidden = false;
    const first = Array.isArray(s.pages) ? s.pages.filter((p) => p && typeof p.url === 'string' && PAGE_RE.test(p.url)) : [];
    fileId = typeof s.fileId === 'string' ? s.fileId : '';
    const v = s.viewer || {};
    moreTool = typeof v.morePagesTool === 'string' ? v.morePagesTool : '';
    batch = Math.max(1, Math.min(20, Number(v.batch) || 8));
    total = moreTool ? Math.max(first.length, Number(v.maxPages) || 0) : first.length;
    if (!total) total = first.length;
    links = { editor: s.editorUrl, download: s.downloadUrl };
    $('name').textContent = String(s.fileName || '문서');
    const all = Number(s.pageCount) || total;
    $('meta').textContent = '전체 ' + all + '쪽' + (all > total ? ' · 앞 ' + total + '쪽까지 볼 수 있습니다' : '');
    $('editor').hidden = !(typeof links.editor === 'string' && PAGE_RE.test(links.editor));
    $('download').hidden = !(typeof links.download === 'string' && PAGE_RE.test(links.download));
    $('note').hidden = !s.note; $('note').textContent = String(s.note || '');
    for (let p = 1; p <= total; p++) sheet(p);
    for (const p of first) fill(p.page, p.url);
    $('pos').textContent = total ? '1 / ' + total + '쪽' : '';
    $('zoomOut').disabled = false; $('zoomIn').disabled = false; setZoom(zoom);
    $('full').hidden = !canFull;
    resize();
  }

  const open = (url) => request('ui/open-link', { url }).catch(() => {});
  $('editor').onclick = () => open(links.editor);
  $('download').onclick = () => open(links.download);
  $('zoomIn').onclick = () => setZoom(zoom + 25);
  $('zoomOut').onclick = () => setZoom(zoom - 25);
  // 크게 보기 — 누른 그 자리에서 청해야 앱이 받아 준다
  $('full').onclick = () => {
    request('ui/request-display-mode', { mode: mode === 'fullscreen' ? 'inline' : 'fullscreen' })
      .then((r) => applyContext({ displayMode: r && r.mode }))
      .catch(() => {});
  };

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const m = e.data;
    if (!m || m.jsonrpc !== '2.0') return;
    if (m.id !== undefined && pending.has(m.id) && !m.method) {
      const p = pending.get(m.id); pending.delete(m.id);
      return m.error ? p.reject(m.error) : p.resolve(m.result);
    }
    if (m.method === 'ui/notifications/tool-result') render(m.params);
    else if (m.method === 'ui/notifications/host-context-changed') applyContext(m.params);
    else if (m.method === 'ui/resource-teardown' && m.id !== undefined) send({ id: m.id, result: {} });
  });

  request('ui/initialize', {
    protocolVersion: '2026-01-26',
    appInfo: { name: 'k-labor-doc-preview', version: '2' },
    appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
  }).then((r) => { applyContext(r && r.hostContext); notify('ui/notifications/initialized', {}); }).catch(() => {});
  resize();
})();
</script>
</body>
</html>`;
}
