// 대화 안 쪽 그림 뷰어 — MCP Apps(공식 확장 io.modelcontextprotocol/ui, 2026-01-26) UI 자원.
//
// doc_preview(PC 판·원격판)가 이 자원을 _meta.ui.resourceUri 로 가리킨다. MCP Apps 를 지원하는 앱(Claude 웹·데스크톱,
// ChatGPT, VS Code, Goose 등)은 도구 결과 아래에 이 HTML 을 샌드박스 iframe 으로 띄우고, 결과(structuredContent)를
// ui/notifications/tool-result 로 넘겨준다. 지원하지 않는 앱은 이 자원을 무시하고 결과의 그림 콘텐츠·링크를 쓴다.
//
// ★ 외부 스크립트를 싣지 않는다(공식 SDK @modelcontextprotocol/ext-apps 2.x 는 MCP SDK v2 를 요구해 1.x 인 이 패키지에 못 묶는다).
//   필요한 메시지(ui/initialize → ui/notifications/initialized, tool-result 받기, size-changed, open-link)만 손으로 쓴다.
// ★ 그림은 결과에 실린 data: 주소(PC 판)나 서명 주소(원격판, 저장소 호스트를 csp.resourceDomains 에 적는다)로만 읽는다.
//   뷰어는 어디에도 요청을 보내지 않는다(connectDomains 비움).

export const VIEWER_URI = 'ui://k-labor/doc-viewer-v1.html';
export const VIEWER_MIME = 'text/html;profile=mcp-app';
export const UI_PROTOCOL_VERSION = '2026-01-26';

/**
 * doc_preview 도구의 _meta. 표준 키(ui.resourceUri)에 옛 키·ChatGPT 별칭을 함께 단다 — 앱마다 읽는 키가 달라서.
 */
export function viewerToolMeta() {
  return { ui: { resourceUri: VIEWER_URI }, 'ui/resourceUri': VIEWER_URI, 'openai/outputTemplate': VIEWER_URI };
}

/** 뷰어 HTML(자기 완결, 외부 요청 없음) */
export const VIEWER_HTML = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>문서 쪽 그림</title>
<style>
  :root { color-scheme: light dark; --fg:#1f2328; --muted:#5d6670; --line:#d0d7de; --bg:transparent; --btn:#f3f4f6; }
  [data-theme="dark"] { --fg:#e6edf3; --muted:#9aa4ae; --line:#3a424b; --btn:#262c33; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --fg:#e6edf3; --muted:#9aa4ae; --line:#3a424b; --btn:#262c33; } }
  html, body { margin:0; padding:0; background:var(--bg); color:var(--fg); font: 14px/1.45 system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif; }
  .bar { display:flex; flex-wrap:wrap; gap:6px; align-items:center; padding:8px 4px; }
  .title { font-weight:600; margin-right:auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:60%; }
  button { font:inherit; color:var(--fg); background:var(--btn); border:1px solid var(--line); border-radius:6px; padding:4px 10px; cursor:pointer; }
  button[disabled] { opacity:.45; cursor:default; }
  .page { margin:0 4px 8px; border:1px solid var(--line); border-radius:4px; overflow:hidden; background:#fff; }
  .page img { display:block; width:100%; height:auto; }
  .note { color:var(--muted); font-size:12px; padding:0 4px 8px; }
  .empty { color:var(--muted); padding:16px 4px; }
</style>
</head>
<body>
<div class="bar">
  <span class="title" id="title">문서 쪽 그림</span>
  <button id="prev" disabled>이전</button>
  <span id="pos" class="note" style="padding:0"></span>
  <button id="next" disabled>다음</button>
  <button id="all">모두 보기</button>
  <button id="editor" hidden>편집기에서 열기</button>
  <button id="download" hidden>내려받기</button>
</div>
<div id="pages"><div class="empty">쪽 그림을 기다리는 중입니다…</div></div>
<div class="note" id="note"></div>
<script>
(function () {
  var PROTOCOL = '${UI_PROTOCOL_VERSION}';
  var nextId = 1, pending = {}, state = { pages: [], at: 0, all: false, editorUrl: '', downloadUrl: '' };
  function send(msg) { window.parent.postMessage(msg, '*'); }
  function request(method, params) {
    var id = nextId++;
    send({ jsonrpc: '2.0', id: id, method: method, params: params || {} });
    return new Promise(function (resolve) { pending[id] = resolve; });
  }
  function notify(method, params) { send({ jsonrpc: '2.0', method: method, params: params || {} }); }
  function reportSize() {
    notify('ui/notifications/size-changed', { height: Math.ceil(document.documentElement.scrollHeight) });
  }
  function applyTheme(ctx) {
    var t = ctx && ctx.theme;
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  }
  // 결과 읽기 — structuredContent.preview 가 먼저, 없으면 content 의 그림 콘텐츠
  function readResult(result) {
    var sc = (result && result.structuredContent) || {};
    var pv = sc.preview || sc;
    var pages = [], imgs = [];
    // 결과의 그림 콘텐츠 — 쪽 목록이 image(순번)로 가리키거나, 쪽 목록이 없으면 이것만 그린다(같은 그림을 두 번 싣지 않게)
    if (Array.isArray(result && result.content)) {
      result.content.forEach(function (c) {
        if (c && c.type === 'image' && typeof c.data === 'string' && /^image\\/(png|jpeg|webp|gif)$/.test(c.mimeType || '')) imgs.push('data:' + c.mimeType + ';base64,' + c.data);
      });
    }
    if (Array.isArray(pv.pages)) {
      pv.pages.forEach(function (p) {
        if (!p) return;
        if (typeof p.image === 'number' && imgs[p.image]) pages.push({ page: p.page, src: imgs[p.image] });
        else if (typeof p.src === 'string' && /^(data:image\\/|https:\\/\\/)/.test(p.src)) pages.push({ page: p.page, src: p.src });
      });
    }
    if (!pages.length) imgs.forEach(function (src, i) { pages.push({ page: (pv.shownPages && pv.shownPages[i]) || i + 1, src: src }); });
    state.pages = pages; state.at = 0;
    state.editorUrl = typeof pv.editorUrl === 'string' && /^https:\\/\\//.test(pv.editorUrl) ? pv.editorUrl : '';
    state.downloadUrl = typeof pv.downloadUrl === 'string' && /^https:\\/\\//.test(pv.downloadUrl) ? pv.downloadUrl : '';
    document.getElementById('title').textContent = pv.name ? String(pv.name) : '문서 쪽 그림';
    var notes = [];
    if (pv.pageCount && pages.length < pv.pageCount) notes.push('전체 ' + pv.pageCount + '쪽 중 ' + pages.length + '쪽을 보여 줍니다.');
    if (pv.note) notes.push(String(pv.note));
    if (pv.expiresAt) notes.push('그림 링크는 ' + new Date(pv.expiresAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) + '까지 열립니다.');
    document.getElementById('note').textContent = notes.join(' ');
    render();
  }
  function img(p) {
    var d = document.createElement('div'); d.className = 'page';
    var i = document.createElement('img'); i.alt = p.page + '쪽'; i.src = p.src; i.onload = reportSize;
    d.appendChild(i); return d;
  }
  function render() {
    var box = document.getElementById('pages'); box.innerHTML = '';
    var n = state.pages.length;
    if (!n) { box.innerHTML = '<div class="empty">보여 줄 쪽 그림이 없습니다.</div>'; }
    else if (state.all) state.pages.forEach(function (p) { box.appendChild(img(p)); });
    else box.appendChild(img(state.pages[state.at]));
    document.getElementById('pos').textContent = n ? (state.all ? n + '쪽' : (state.pages[state.at].page + '쪽 (' + (state.at + 1) + '/' + n + ')')) : '';
    document.getElementById('prev').disabled = state.all || state.at <= 0;
    document.getElementById('next').disabled = state.all || state.at >= n - 1;
    document.getElementById('all').textContent = state.all ? '한 쪽씩' : '모두 보기';
    document.getElementById('all').disabled = n < 2;
    document.getElementById('editor').hidden = !state.editorUrl;
    document.getElementById('download').hidden = !state.downloadUrl;
    reportSize();
  }
  document.getElementById('prev').onclick = function () { if (state.at > 0) { state.at--; render(); } };
  document.getElementById('next').onclick = function () { if (state.at < state.pages.length - 1) { state.at++; render(); } };
  document.getElementById('all').onclick = function () { state.all = !state.all; render(); };
  document.getElementById('editor').onclick = function () { if (state.editorUrl) request('ui/open-link', { url: state.editorUrl }); };
  document.getElementById('download').onclick = function () { if (state.downloadUrl) request('ui/open-link', { url: state.downloadUrl }); };

  window.addEventListener('message', function (ev) {
    if (ev.source !== window.parent) return;
    var m = ev.data;
    if (!m || m.jsonrpc !== '2.0') return;
    if (m.id !== undefined && !m.method) { var r = pending[m.id]; delete pending[m.id]; if (r) r(m.result || {}); return; }
    if (m.method === 'ui/notifications/tool-result') readResult(m.params);
    else if (m.method === 'ui/notifications/host-context-changed') applyTheme(m.params);
    else if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} }); // ping·resource-teardown 등은 빈 응답
  });
  request('ui/initialize', {
    appInfo: { name: 'k-labor-doc-viewer', title: '문서 쪽 그림', version: '1' },
    appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] },
    protocolVersion: PROTOCOL,
  }).then(function (res) {
    applyTheme(res && res.hostContext);
    notify('ui/notifications/initialized', {});
    reportSize();
  });
})();
</script>
</body>
</html>
`;

/**
 * 뷰어 UI 자원을 서버에 건다. 자원 등록이 없는 얇은 중계(원격판 허용 목록 대리)에는 걸지 않는다.
 * @param {*} server McpServer
 * @param {{ resourceDomains?: string[] }} [opts] 원격판은 서명 그림 주소의 호스트(https://<버킷>.s3.<리전>.amazonaws.com)
 */
export function registerDocViewer(server, { resourceDomains = [] } = {}) {
  if (typeof server?.registerResource !== 'function') return false;
  const meta = { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains } } };
  server.registerResource(
    'doc-viewer',
    VIEWER_URI,
    { title: '문서 쪽 그림 뷰어', description: 'doc_preview 결과의 쪽 그림을 대화 안에서 넘겨 보는 화면', mimeType: VIEWER_MIME, _meta: meta },
    async () => ({ contents: [{ uri: VIEWER_URI, mimeType: VIEWER_MIME, text: VIEWER_HTML, _meta: meta }] }),
  );
  return true;
}

/** 그림 콘텐츠로 실을 쪽 고르기 — 쪽 수·바이트 예산 안에서 앞쪽부터. 넘친 쪽은 skipped 로 */
export const INLINE_IMAGE_BUDGET = 900 * 1024;
export function pickInline(pages, { count = 2, budget = INLINE_IMAGE_BUDGET } = {}) {
  const picked = [];
  const skipped = [];
  let used = 0;
  for (const p of pages) {
    if (picked.length >= count) break;
    if (!p.png) { skipped.push(p.page); continue; }
    if (used + p.png.length > budget) { skipped.push(p.page); continue; }
    used += p.png.length;
    picked.push(p);
  }
  return { picked, skipped, bytes: used };
}

export const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
