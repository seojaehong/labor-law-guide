// 원격 doc_preview — 앱에 따라 대화 안 뷰어(MCP Apps)·그림 블록·편집기 링크로 보여 준다. 작업자·저장소는 가짜.
import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { registerRemoteFiles, PREVIEW_MAX_PAGES, PREVIEW_BATCH_PAGES } from '../../tools/k-labor/lib/remote-files.mjs';
import { memoryStorage, userScope } from '../../tools/k-labor/lib/doc-links.mjs';
import { CLIENT_RULES, chooseDisplay, displayFor } from '../../tools/k-labor/lib/agent-display.mjs';
import { MCP_APP_MIME, PREVIEW_VIEW_URI, previewViewHtml } from '../../tools/k-labor/lib/preview-view.mjs';
import { accessTokenClaims, checkAuthorize, checkEmailChallenge, exchangeToken, issueAuthCode, issueEmailChallenge, oauthConfig, registerClient, sealRequest, verifyAccessToken } from '../../src/lib/mcp/oauth';

type Result = { content: { type: string; text?: string; data?: string; mimeType?: string }[]; structuredContent?: Record<string, unknown> };
type Tool = { cfg: Record<string, unknown>; h: (a: object) => Promise<Result> };
function fakeServer() {
  const tools: Record<string, Tool> = {};
  const resources: Record<string, { uri: string; cfg: Record<string, unknown>; read: () => Promise<{ contents: { uri: string; mimeType: string; text: string }[] }> }> = {};
  return {
    tools, resources,
    registerTool(name: string, cfg: Tool['cfg'], h: Tool['h']) { tools[name] = { cfg, h }; },
    registerResource(name: string, uri: string, cfg: Record<string, unknown>, read: () => Promise<never>) { resources[name] = { uri, cfg, read }; },
  };
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

async function setup(clientName?: string, kind = 'hwp') {
  const storage = memoryStorage('k-labor-docs-test-apne2.s3.ap-northeast-2.amazonaws.com');
  const jobs: Record<string, unknown>[] = [];
  const s = fakeServer();
  const fetchImpl = vi.fn(async () => new Response(PNG, { status: 200 }));
  registerRemoteFiles(s, {
    storage, sub: () => 'alice', siteUrl: 'https://yellowenvelope.kr', resources: s, clientName: () => clientName, fetchImpl: fetchImpl as unknown as typeof fetch,
    runJob: async (body: object) => {
      const b = body as { op: string; outputUrls: string[]; args: { pages?: number[] } };
      jobs.push(b);
      const pages = b.args.pages ?? [1, 2];
      for (let i = 0; i < pages.length; i++) await storage.put(new URL(b.outputUrls[i]).pathname.slice(1), PNG);
      return { ok: true, op: 'doc.preview', data: { kind, pageCount: 7, pages, note: '나눔고딕' }, outputs: pages.map(() => ({ bytes: PNG.length, contentType: 'image/png', sha256: 'x' })) };
    },
  });
  const up = JSON.parse((await s.tools.doc_upload_link.h({ name: `a.${kind}`, bytes: 5 })).content[0].text!);
  await storage.put(`files/${userScope('alice')}/${up.fileId}`, new Uint8Array(5));
  return { s, storage, jobs, fetchImpl, fileId: up.fileId as string };
}
const text = (r: Result) => JSON.parse(r.content[0].text!);

describe('앱 판정', () => {
  it('앱 이름 → 보여 주는 방식', () => {
    expect(displayFor('Claude').display).toBe('app');
    expect(displayFor('claude-ai').display).toBe('app');
    expect(displayFor('Claude Code').display).toBe('link');
    expect(displayFor('claude-code').display).toBe('link');
    expect(displayFor('ChatGPT').display).toBe('app');
    expect(displayFor('Visual Studio Code').display).toBe('app');
    expect(displayFor('Cursor').display).toBe('app');
    expect(displayFor('Windsurf').display).toBe('link');
    expect(displayFor('Codex').display).toBe('link');
    expect(displayFor('codex-mcp-client').display).toBe('link');
    expect(displayFor('gemini-cli-mcp-client').display).toBe('link');
    expect(displayFor(undefined)).toEqual({ id: 'unknown', display: 'link' });
    expect(displayFor('어떤 앱')).toEqual({ id: 'unknown', display: 'link' });
  });
  it('view 를 주면 그대로, auto 면 앱 판정', () => {
    expect(chooseDisplay('image', 'Claude Code').display).toBe('image');
    expect(chooseDisplay('auto', 'Claude').display).toBe('app');
    expect(chooseDisplay(undefined, undefined).display).toBe('link');
    expect(CLIENT_RULES.every((r) => ['app', 'image', 'link'].includes(r.display))).toBe(true);
  });
});

describe('원격 doc_preview', () => {
  it('등록: 뷰어 화면(ui://, MCP Apps 형식, 저장소 호스트만 CSP)과 도구 _meta', async () => {
    const { s } = await setup('Claude');
    const v = s.resources['doc-preview-view'];
    expect(v.uri).toBe(PREVIEW_VIEW_URI);
    expect(v.cfg.mimeType).toBe(MCP_APP_MIME);
    const read = await v.read();
    expect(read.contents[0].text).toContain('ui/initialize');
    expect(JSON.stringify(v.cfg._meta)).toContain('https://k-labor-docs-test-apne2.s3.ap-northeast-2.amazonaws.com');
    expect(s.tools.doc_preview.cfg._meta).toEqual({ ui: { resourceUri: PREVIEW_VIEW_URI } });
    expect(`${s.tools.doc_preview.cfg.title}${s.tools.doc_preview.cfg.description}`).not.toMatch(/포괄|대신|대행|대리|지도/);
  });
  it('뷰어 HTML 은 외부 스크립트·글꼴을 부르지 않는다', () => {
    const html = previewViewHtml();
    expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=|@import|https?:\/\/(?!www\.w3)/);
  });
  it('app(Claude): 그림 주소는 structuredContent 에만, 글 요약에는 편집기 링크', async () => {
    const { s, jobs, fileId, fetchImpl } = await setup('Claude');
    const r = await s.tools.doc_preview.h({ fileId });
    const t = text(r);
    expect(t).toMatchObject({ ok: true, display: 'app', app: 'claude', pageCount: 7, pagesShown: [1, 2] });
    expect(t.editorUrl).toMatch(/^https:\/\/yellowenvelope\.kr\/hwp-editor#open=/);
    expect(r.content).toHaveLength(1);
    const pages = r.structuredContent!.pages as { page: number; url: string }[];
    expect(pages.map((p) => p.page)).toEqual([1, 2]);
    expect(pages[0].url).toContain(`/files/${userScope('alice')}/`);
    expect(r.content[0].text).not.toContain(pages[0].url);
    expect(jobs[0]).toMatchObject({ op: 'doc.preview' });
    expect((jobs[0].outputUrls as string[]).length).toBe(PREVIEW_MAX_PAGES);
    expect(fetchImpl).not.toHaveBeenCalled();
    // 뷰어가 스크롤하며 더 받을 범위
    expect(r.structuredContent!.viewer).toEqual({ morePagesTool: 'doc_preview_pages', batch: PREVIEW_BATCH_PAGES, maxPages: 7 });
  });
  it('doc_preview_pages: 뷰어 전용(visibility app) — 다음 쪽 묶음의 서명 주소를 structuredContent 로', async () => {
    const { s, fileId, jobs } = await setup('Claude');
    expect(s.tools.doc_preview_pages.cfg._meta).toEqual({ ui: { resourceUri: PREVIEW_VIEW_URI, visibility: ['app'] } });
    const r = await s.tools.doc_preview_pages.h({ fileId, pages: [6, 7] });
    const t = text(r);
    expect(t).toMatchObject({ ok: true, pageCount: 7, pagesShown: [6, 7] });
    expect(r.content[0].text).not.toMatch(/https:/); // 글에는 주소를 싣지 않는다
    const pages = r.structuredContent!.pages as { page: number; url: string }[];
    expect(pages.map((p) => p.page)).toEqual([6, 7]);
    expect(pages[0].url).toContain(`/files/${userScope('alice')}/`);
    expect(jobs.at(-1)).toMatchObject({ op: 'doc.preview', args: { pages: [6, 7] } });
    expect((jobs.at(-1)!.outputUrls as string[]).length).toBe(2);
    const other = await s.tools.doc_preview_pages.h({ fileId: `${crypto.randomUUID()}.hwp`, pages: [1] });
    expect(other.structuredContent).toMatchObject({ ok: false });
  });
  it('뷰어 HTML: 스크롤로 더 받기·크게 보기·만료 주소 다시 받기', () => {
    const html = previewViewHtml();
    expect(html).toContain("request('tools/call'");
    expect(html).toContain('ui/request-display-mode');
    expect(html).toContain('ui/notifications/host-context-changed');
    expect(html).toContain('IntersectionObserver');
    expect(html).toContain('img.onerror');
  });
  it('image(view 로 고를 때만): PNG 그림 블록을 싣는다', async () => {
    const { s, fileId } = await setup('Claude Code');
    const r = await s.tools.doc_preview.h({ fileId, pages: [3], view: 'image' });
    expect(text(r)).toMatchObject({ display: 'image', pagesShown: [3] });
    const imgs = r.content.filter((c) => c.type === 'image');
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toMatchObject({ mimeType: 'image/png', data: PNG.toString('base64') });
  });
  it('link(모르는 앱·Claude Code): 쪽 그림 링크(10분) + 편집기 링크, 그림 바이트는 싣지 않는다', async () => {
    for (const name of [undefined, 'Claude Code']) {
      const { s, jobs, fileId, fetchImpl } = await setup(name);
      const r = await s.tools.doc_preview.h({ fileId });
      const t = text(r);
      expect(t.display).toBe('link');
      expect(t.editorUrl).toContain('/hwp-editor#open=');
      expect(t.pageImages.map((p: { page: number }) => p.page)).toEqual([1, 2]);
      expect(t.pageImages[0].imageUrl).toContain(`/files/${userScope('alice')}/`);
      expect(t.pageImagesExpireInMinutes).toBe(10);
      expect(t.note).toContain('pageImages');
      expect(jobs).toHaveLength(1);
      expect(r.content).toHaveLength(1);
      expect(r.structuredContent).toBeUndefined();
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });
  it('link + pdf: 편집기 링크 대신 내려받기 링크', async () => {
    const { s, fileId } = await setup(undefined, 'pdf');
    const t = text(await s.tools.doc_preview.h({ fileId }));
    expect(t.editorUrl).toBeUndefined();
    expect(t.downloadUrl).toBeTruthy();
    expect(t.note).toContain('downloadUrl');
  });
  it('작업자 실패는 우리말 + 링크는 그대로', async () => {
    const storage = memoryStorage();
    const bad = fakeServer();
    registerRemoteFiles(bad, {
      storage, sub: () => 'alice', siteUrl: 'https://yellowenvelope.kr', clientName: () => 'Claude',
      runJob: async () => ({ ok: false, code: 'PREVIEW_UNAVAILABLE', message: 'no soffice' }),
    });
    const up = JSON.parse((await bad.tools.doc_upload_link.h({ name: 'a.hwpx', bytes: 5 })).content[0].text!);
    await storage.put(`files/${userScope('alice')}/${up.fileId}`, new Uint8Array(5));
    const r = await bad.tools.doc_preview.h({ fileId: up.fileId });
    const t = text(r);
    expect(t).toMatchObject({ ok: false, code: 'PREVIEW_UNAVAILABLE' });
    expect(t.error).toBe('no soffice'); // 작업자가 준 이유를 그대로(뭉뚱그린 문구가 원인을 가렸다, #412)
    expect(t.editorUrl).toContain('/hwp-editor#open=');
    expect(r.structuredContent).toMatchObject({ ok: false });
  });
  it('작업자가 건너뛴 없는 쪽은 skippedPages 로 알린다', async () => {
    const storage = memoryStorage();
    const sv = fakeServer();
    registerRemoteFiles(sv, {
      storage, sub: () => 'alice', siteUrl: 'https://yellowenvelope.kr', clientName: () => 'Claude Code',
      runJob: async (body: object) => {
        const b = body as { outputUrls: string[] };
        await storage.put(new URL(b.outputUrls[0]).pathname.slice(1), PNG);
        return { ok: true, data: { kind: 'hwp', pageCount: 1, pages: [1] }, outputs: [{ bytes: PNG.length, contentType: 'image/png' }] };
      },
    });
    const up = JSON.parse((await sv.tools.doc_upload_link.h({ name: 'a.hwp', bytes: 5 })).content[0].text!);
    await storage.put(`files/${userScope('alice')}/${up.fileId}`, new Uint8Array(5));
    const t = text(await sv.tools.doc_preview.h({ fileId: up.fileId, pages: [1, 2, 3] }));
    expect(t).toMatchObject({ ok: true, pagesShown: [1], skippedPages: [2, 3], pageCount: 1 });
    expect(t.skippedNote).toContain('1쪽');
  });
  it('작업자 TIMEOUT 은 쪽 수를 줄이라는 안내', async () => {
    const storage = memoryStorage();
    const sv = fakeServer();
    registerRemoteFiles(sv, { storage, sub: () => 'alice', siteUrl: 'https://yellowenvelope.kr', runJob: async () => ({ ok: false, code: 'TIMEOUT', message: 'job timed out' }) });
    const up = JSON.parse((await sv.tools.doc_upload_link.h({ name: 'a.pdf', bytes: 5 })).content[0].text!);
    await storage.put(`files/${userScope('alice')}/${up.fileId}`, new Uint8Array(5));
    expect(text(await sv.tools.doc_preview.h({ fileId: up.fileId })).error).toContain('pages 로 쪽 수를 줄여');
  });
  it('남의 fileId 는 거절', async () => {
    const { s } = await setup('Claude');
    const r = await s.tools.doc_preview.h({ fileId: `${crypto.randomUUID()}.hwp` });
    expect(text(r).ok).toBe(false);
    expect(r.structuredContent).toMatchObject({ ok: false });
  });
});

describe('fileId 는 주민번호 가림에 걸리지 않는다', () => {
  it('숫자 칸이 주민번호 모양인 fileId 도 그대로 돌려준다', async () => {
    const storage = memoryStorage();
    const s = fakeServer();
    registerRemoteFiles(s, { storage, runJob: async () => ({}), sub: () => 'alice' });
    // 「9b070246-5991-…」는 가림 규칙이 주민번호로 읽던 모양
    const fileId = '9b070246-5991-4565-9189-f1da18ebe336.hwp';
    await storage.put(`files/${userScope('alice')}/${fileId}`, new Uint8Array(3));
    const r = text(await s.tools.doc_download_link.h({ fileId }));
    expect(r.ok).toBe(true);
    expect(r.fileId).toBe(fileId);
  });
  it('fileId 가 아닌 값은 그대로 가린다', async () => {
    const s = fakeServer();
    registerRemoteFiles(s, { storage: memoryStorage(), runJob: async () => ({}), sub: () => 'alice' });
    const r = (await s.tools.doc_download_link.h({ fileId: '900101-1234567' })).content[0].text!;
    expect(r).not.toContain('900101-1234567');
  });
});

describe('OAuth 토큰의 앱 이름', () => {
  const cfg = oauthConfig({ MCP_OAUTH_SECRET: 'x'.repeat(40), DOC_FILES_ALLOWED_EMAILS: 'nosa@example.kr' }, 'https://yellowenvelope.kr')!;
  const CB = 'https://claude.ai/api/mcp/auth_callback';
  const verifier = 'v'.repeat(50);
  const challenge = crypto.createHash('sha256').update(verifier).digest().toString('base64url');
  function token(client_name?: string) {
    const client = registerClient(cfg, { redirect_uris: [CB], ...(client_name ? { client_name } : {}) });
    if ('error' in client) throw new Error(String(client.error));
    const r = checkAuthorize(cfg, { client_id: client.client_id, redirect_uri: CB, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256' });
    if (!('ok' in r) || !r.ok) throw new Error('authorize');
    const req = sealRequest(cfg, r.ok);
    const { code, challenge: ch } = issueEmailChallenge(cfg, 'nosa@example.kr', req);
    const email = checkEmailChallenge(cfg, ch, code, req)!;
    const back = new URL(issueAuthCode(cfg, r.ok, email));
    const t = exchangeToken(cfg, { grant_type: 'authorization_code', client_id: client.client_id, code: back.searchParams.get('code')!, redirect_uri: CB, code_verifier: verifier });
    if (!('access_token' in t)) throw new Error(JSON.stringify(t));
    return t;
  }
  it('등록 이름이 access token 에 실리고 sub 판정은 그대로', () => {
    const t = token('Claude');
    const claims = accessTokenClaims(cfg, `Bearer ${t.access_token}`);
    expect(claims?.clientName).toBe('Claude');
    expect(verifyAccessToken(cfg, `Bearer ${t.access_token}`)).toBe(claims?.sub);
    const r = exchangeToken(cfg, { grant_type: 'refresh_token', client_id: (registerClient(cfg, { redirect_uris: [CB] }) as { client_id: string }).client_id, refresh_token: t.refresh_token });
    expect('error' in r).toBe(true);
  });
  it('이름 없이 등록하면 clientName 없음', () => {
    const t = token();
    expect(accessTokenClaims(cfg, `Bearer ${t.access_token}`)).toEqual({ sub: expect.any(String) });
  });
});
