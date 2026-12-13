// 대화 안 쪽 그림 뷰어(MCP Apps UI 자원) — 자원 등록 모양과, 뷰어 스크립트의 메시지 주고받기를 가짜 DOM 에서 돌려 본다.
import { describe, expect, it } from 'vitest';
import { VIEWER_HTML, VIEWER_MIME, VIEWER_URI, UI_PROTOCOL_VERSION, pickInline, registerDocViewer, viewerToolMeta } from '../../tools/k-labor/lib/doc-viewer.mjs';

type Msg = { jsonrpc: string; id?: number; method?: string; params?: Record<string, unknown>; result?: unknown };

/** 뷰어 스크립트가 쓰는 만큼만 흉내 낸 DOM */
function fakeDom() {
  const els: Record<string, Record<string, unknown>> = {};
  const created: Record<string, unknown>[] = [];
  const mk = (id?: string) => {
    const el: Record<string, unknown> = { id, textContent: '', hidden: false, disabled: false, children: [] as unknown[], attrs: {} };
    el.appendChild = (c: unknown) => { (el.children as unknown[]).push(c); return c; };
    Object.defineProperty(el, 'innerHTML', { get: () => '', set: () => { el.children = []; } });
    return el;
  };
  const ids = ['title', 'prev', 'pos', 'next', 'all', 'editor', 'download', 'pages', 'note'];
  for (const id of ids) els[id] = mk(id);
  const attrs: Record<string, string> = {};
  const document = {
    getElementById: (id: string) => els[id],
    createElement: () => { const e = mk(); created.push(e); return e; },
    documentElement: { scrollHeight: 640, setAttribute: (k: string, v: string) => { attrs[k] = v; } },
  };
  const sent: Msg[] = [];
  const listeners: ((ev: { source: unknown; data: Msg }) => void)[] = [];
  const parent = { postMessage: (m: Msg) => sent.push(m) };
  const window = { parent, addEventListener: (_t: string, f: (ev: { source: unknown; data: Msg }) => void) => listeners.push(f) };
  const deliver = (data: Msg, source: unknown = parent) => listeners.forEach((f) => f({ source, data }));
  return { els, created, attrs, document, window, parent, sent, deliver };
}

function runViewer() {
  const dom = fakeDom();
  const script = /<script>([\s\S]*)<\/script>/.exec(VIEWER_HTML)![1];
  new Function('window', 'document', script)(dom.window, dom.document);
  return dom;
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const PNG = 'iVBORw0KGgo=';

describe('뷰어 자원', () => {
  it('도구 _meta 는 표준 키·옛 키·ChatGPT 별칭을 모두 단다', () => {
    expect(viewerToolMeta()).toEqual({ ui: { resourceUri: VIEWER_URI }, 'ui/resourceUri': VIEWER_URI, 'openai/outputTemplate': VIEWER_URI });
    expect(VIEWER_URI.startsWith('ui://')).toBe(true);
  });
  it('자원 등록 — mime·csp(그림 호스트만, 요청 없음)·HTML', async () => {
    const got: { name: string; uri: string; meta: { mimeType: string }; read: () => Promise<{ contents: { uri: string; mimeType: string; text: string; _meta: { ui: { csp: { connectDomains: string[]; resourceDomains: string[] } } } }[] }> }[] = [];
    const server = { registerResource: (name: string, uri: string, meta: { mimeType: string }, read: () => Promise<never>) => got.push({ name, uri, meta, read }) };
    expect(registerDocViewer(server, { resourceDomains: ['https://b.s3.ap-northeast-2.amazonaws.com'] })).toBe(true);
    expect(got[0].uri).toBe(VIEWER_URI);
    expect(got[0].meta.mimeType).toBe('text/html;profile=mcp-app');
    const c = (await got[0].read()).contents[0];
    expect(c.mimeType).toBe(VIEWER_MIME);
    expect(c._meta.ui.csp).toEqual({ connectDomains: [], resourceDomains: ['https://b.s3.ap-northeast-2.amazonaws.com'] });
    expect(c.text).toContain('<!doctype html>');
    // 외부 스크립트·요청 없음
    expect(c.text).not.toMatch(/<script[^>]+src=|fetch\(|XMLHttpRequest/);
    // 허용 목록 대리처럼 registerResource 가 없으면 걸지 않는다
    expect(registerDocViewer({ registerTool() {} })).toBe(false);
  });
  it('그림 예산 — 쪽 수와 바이트 안에서 앞쪽부터', () => {
    const p = (page: number, n: number) => ({ page, png: new Uint8Array(n) });
    const r = pickInline([p(1, 500_000), p(2, 500_000), p(3, 100), { page: 4, svg: '<svg/>' }], { count: 3 });
    expect(r.picked.map((x) => x.page)).toEqual([1, 3]);
    expect(r.skipped).toEqual([2, 4]);
  });
});

describe('뷰어 스크립트 — MCP Apps 메시지', () => {
  it('ui/initialize → initialized → tool-result 로 그리기 → 크기 알림 → 링크 열기', async () => {
    const dom = runViewer();
    const init = dom.sent[0];
    expect(init).toMatchObject({ jsonrpc: '2.0', id: 1, method: 'ui/initialize' });
    expect(init.params).toMatchObject({ protocolVersion: UI_PROTOCOL_VERSION, appInfo: { name: 'k-labor-doc-viewer' } });
    dom.deliver({ jsonrpc: '2.0', id: 1, result: { protocolVersion: UI_PROTOCOL_VERSION, hostContext: { theme: 'dark' } } });
    await flush();
    expect(dom.sent.map((m) => m.method)).toContain('ui/notifications/initialized');
    expect(dom.attrs['data-theme']).toBe('dark');

    dom.deliver({
      jsonrpc: '2.0', method: 'ui/notifications/tool-result',
      params: {
        content: [{ type: 'text', text: '{}' }, { type: 'image', data: PNG, mimeType: 'image/png' }],
        structuredContent: { preview: {
          name: '취업규칙.hwp', pageCount: 9, note: '글꼴 바꿈',
          pages: [{ page: 1, image: 0 }, { page: 2, src: 'https://b.s3.ap-northeast-2.amazonaws.com/p2.png?sig=1' }, { page: 3, src: 'javascript:alert(1)' }],
          editorUrl: 'https://yellowenvelope.kr/hwp-editor#open=x', downloadUrl: 'https://b.s3.ap-northeast-2.amazonaws.com/f.hwp?sig=1',
        } },
      },
    });
    expect(dom.els.title.textContent).toBe('취업규칙.hwp');
    expect(dom.els.pos.textContent).toBe('1쪽 (1/2)'); // javascript: 주소는 버린다
    expect((dom.created.find((e) => typeof e.src === 'string') as { src: string }).src).toBe(`data:image/png;base64,${PNG}`); // image:0 → content 의 그림
    expect(dom.els.note.textContent).toContain('전체 9쪽 중 2쪽');
    expect(dom.els.editor.hidden).toBe(false);
    expect(dom.els.prev.disabled).toBe(true);
    expect(dom.els.next.disabled).toBe(false);
    expect(dom.sent.some((m) => m.method === 'ui/notifications/size-changed' && (m.params as { height: number }).height === 640)).toBe(true);

    (dom.els.next.onclick as () => void)();
    expect(dom.els.pos.textContent).toBe('2쪽 (2/2)');
    (dom.els.all.onclick as () => void)();
    expect((dom.els.pages.children as unknown[]).length).toBe(2);

    (dom.els.editor.onclick as () => void)();
    const open = dom.sent.find((m) => m.method === 'ui/open-link')!;
    expect(open.params).toEqual({ url: 'https://yellowenvelope.kr/hwp-editor#open=x' });
  });

  it('structuredContent 가 없으면 결과의 그림 콘텐츠로 그린다, 부모가 아닌 곳의 메시지는 무시', async () => {
    const dom = runViewer();
    dom.deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { content: [{ type: 'image', data: PNG, mimeType: 'image/png' }] } }, { other: true });
    expect(dom.els.pos.textContent).toBe('');
    dom.deliver({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { content: [{ type: 'text', text: 'x' }, { type: 'image', data: PNG, mimeType: 'image/png' }] } });
    expect(dom.els.pos.textContent).toBe('1쪽 (1/1)');
    const img = dom.created.find((e) => typeof e.src === 'string') as { src: string };
    expect(img.src).toBe(`data:image/png;base64,${PNG}`);
    // 호스트의 요청(ping 등)에는 빈 응답
    dom.deliver({ jsonrpc: '2.0', id: 77, method: 'ping' });
    expect(dom.sent.at(-1)).toEqual({ jsonrpc: '2.0', id: 77, result: {} });
  });
});
