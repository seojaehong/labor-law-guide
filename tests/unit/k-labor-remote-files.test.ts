// 원격 파일 도구 — 올림 → 읽기 → 고치기 → 링크. 저장소는 로컬 가짜(loopback HTTP), 작업자는 진짜 convert-worker runJob 을 같은 프로세스에서 부른다.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerRemoteFiles, registerRemoteFilesViewer, remoteFilesTools, parseFileId, kindFromName, workerClient, READ_CHUNK_CHARS } from '../../tools/k-labor/lib/remote-files.mjs';
import { memoryStorage, userScope } from '../../tools/k-labor/lib/doc-links.mjs';
import { runJob } from '../../tools/convert-worker/jobs.mjs';
import { filesModulePath, loadConfig } from '../../tools/convert-worker/core.mjs';

type Tool = { cfg: { title: string; description: string; annotations: object; _meta?: Record<string, unknown> }; h: (a: object) => Promise<{ content: { type?: string; text: string; data?: string; mimeType?: string }[]; structuredContent?: { preview: { pages: { page: number; src?: string; image?: number }[]; editorUrl?: string; downloadUrl?: string; pageCount?: number } } }> };
function fakeServer() {
  const tools: Record<string, Tool> = {};
  return { tools, registerTool(name: string, cfg: Tool['cfg'], h: Tool['h']) { tools[name] = { cfg, h }; } };
}
const call = async (t: Record<string, Tool>, name: string, a: object) => JSON.parse((await t[name].h(a)).content[0].text);
const fixture = (n: string) => readFileSync(join(process.cwd(), 'tests', 'fixtures', 'laws', n));
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** loopback 저장소 — S3 처럼 키별 바이트를 두고 서명 주소 흉내(검사 안 함)를 낸다 */
function loopbackStorage() {
  const objects = new Map<string, Buffer>();
  const puts: { key: string; type?: string; len?: string }[] = [];
  let base = '';
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    const key = decodeURIComponent(url.pathname.slice(1));
    if (req.method === 'GET') {
      const b = objects.get(key);
      if (!b) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-length': b.length });
      return res.end(b);
    }
    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        objects.set(key, Buffer.concat(chunks));
        puts.push({ key, type: req.headers['content-type'], len: req.headers['content-length'] });
        res.writeHead(200); res.end();
      });
      return;
    }
    res.writeHead(405); res.end();
  });
  const sign = (key: string, ttlSec: number) => ({ url: `${base}/${encodeURI(key)}?sig=x`, expiresAt: new Date(Date.now() + ttlSec * 1000).toISOString() });
  const storage = {
    async signPut(key: string, { ttlSec, bytes }: { ttlSec: number; bytes: number }) { return { ...sign(key, ttlSec), headers: { 'content-length': String(bytes) } }; },
    async signPutForWorker(key: string, { ttlSec }: { ttlSec: number }) { return sign(key, ttlSec); },
    async signGet(key: string, { ttlSec }: { ttlSec: number }) { return sign(key, ttlSec); },
    async head(key: string) { const b = objects.get(key); return b ? { bytes: b.length } : null; },
    async deleteObject(key: string) { objects.delete(key); },
  };
  return {
    objects, puts, storage, server,
    start: () => new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${(server.address() as { port: number }).port}`; ok(); })),
  };
}

const workerReady = existsSync(filesModulePath());

describe('원격 파일 도구 — 등록', () => {
  it('다섯 도구, 제목·설명·annotations, 금지어 없음', () => {
    const s = fakeServer();
    registerRemoteFiles(s, { storage: memoryStorage(), runJob: async () => ({}), sub: () => 'u' });
    expect(Object.keys(s.tools)).toEqual(remoteFilesTools);
    for (const t of Object.values(s.tools)) {
      expect(t.cfg.title).toBeTruthy();
      expect(t.cfg.annotations).toBeTruthy();
      expect(`${t.cfg.title}${t.cfg.description}`).not.toMatch(/포괄|대신|대행|대리|지도/);
    }
  });
  it('fileId·확장자', () => {
    expect(parseFileId('0b6f1c2e-1111-4222-8333-444455556666.hwpx')).toEqual({ id: '0b6f1c2e-1111-4222-8333-444455556666.hwpx', kind: 'hwpx' });
    for (const bad of ['../x.hwp', '0b6f1c2e-1111-4222-8333-444455556666.exe', '0b6f1c2e-1111-4222-8333-444455556666', 'x']) expect(parseFileId(bad)).toBeNull();
    expect(kindFromName('취업규칙.HWP')).toBe('hwp');
    expect(kindFromName('a.zip')).toBeNull();
  });
  it('로그인이 없으면 멈춘다', async () => {
    const s = fakeServer();
    registerRemoteFiles(s, { storage: memoryStorage(), runJob: async () => ({}), sub: () => undefined });
    await expect(s.tools.doc_upload_link.h({ name: 'a.hwp', bytes: 10 })).rejects.toThrow('로그인');
  });
});

describe('원격 파일 도구 — 사람별 칸·링크(가짜 작업자)', () => {
  it('올림 링크: 크기 서명·상한·확장자 거절', async () => {
    const s = fakeServer();
    registerRemoteFiles(s, { storage: memoryStorage(), runJob: async () => ({}), sub: () => 'alice', maxUploadBytes: 1000 });
    const ok = await call(s.tools, 'doc_upload_link', { name: '근로계약서.hwpx', bytes: 999 });
    expect(ok.ok).toBe(true);
    expect(ok.method).toBe('PUT');
    expect(ok.headers['content-length']).toBe('999');
    expect(ok.uploadUrl).toContain(`/files/${userScope('alice')}/`);
    expect(ok.uploadUrl).not.toContain('근로계약서');
    expect((await call(s.tools, 'doc_upload_link', { name: 'a.hwpx', bytes: 1001 })).ok).toBe(false);
    expect((await call(s.tools, 'doc_upload_link', { name: 'a.exe', bytes: 10 })).ok).toBe(false);
  });
  it('다른 사람의 fileId 로는 닿지 않는다', async () => {
    const storage = memoryStorage();
    const a = fakeServer();
    const b = fakeServer();
    registerRemoteFiles(a, { storage, runJob: async () => ({}), sub: () => 'alice' });
    registerRemoteFiles(b, { storage, runJob: async () => ({}), sub: () => 'bob' });
    const up = await call(a.tools, 'doc_upload_link', { name: 'x.hwpx', bytes: 3 });
    await storage.put(`files/${userScope('alice')}/${up.fileId}`, new Uint8Array(3));
    expect((await call(a.tools, 'doc_download_link', { fileId: up.fileId })).ok).toBe(true);
    const other = await call(b.tools, 'doc_download_link', { fileId: up.fileId });
    expect(other.ok).toBe(false);
    expect(other.error).toContain('파일이 없습니다');
  });
  it('고치기 결과: 새 fileId, 내려받기·편집기 링크(서명 주소는 가리지 않음), 작업자 실패는 우리말', async () => {
    const storage = memoryStorage();
    const bodies: Record<string, unknown>[] = [];
    let reply: Record<string, unknown> = {};
    const s = fakeServer();
    registerRemoteFiles(s, {
      storage, sub: () => 'alice', siteUrl: 'https://yellowenvelope.kr',
      runJob: async (body: object) => {
        const b = body as Record<string, unknown>;
        bodies.push(b);
        const outKey = new URL(String(b.outputUrl)).pathname.slice(1);
        await storage.put(outKey, new Uint8Array(10));
        return reply;
      },
    });
    const up = await call(s.tools, 'doc_upload_link', { name: 'r.hwp', bytes: 5 });
    await storage.put(`files/${userScope('alice')}/${up.fileId}`, new Uint8Array(5));
    reply = { ok: true, data: { kind: 'hwp', outKind: 'hwp', counts: [{ find: '갑', replaced: 2 }], reopened: true }, output: { bytes: 10, sha256: 'x' } };
    const r = await call(s.tools, 'doc_replace', { fileId: up.fileId, replacements: [{ find: '갑', replace: '을' }], name: '취업규칙' });
    expect(r.ok).toBe(true);
    expect(r.resultFileId).toMatch(/\.hwp$/);
    expect(r.resultFileId).not.toBe(up.fileId);
    expect(r.downloadUrl).toContain('download=%EC%B7%A8%EC%97%85%EA%B7%9C%EC%B9%99.hwp');
    expect(r.editorUrl.startsWith('https://yellowenvelope.kr/hwp-editor#open=')).toBe(true);
    expect(bodies[0]).toMatchObject({ op: 'doc.replace', args: { replacements: [{ find: '갑', replace: '을' }] } });
    // 형식이 이름과 다르면 결과를 지우고 거절
    reply = { ok: true, data: { kind: 'hwpx', outKind: 'hwpx' }, output: { bytes: 10 } };
    const bad = await call(s.tools, 'doc_replace', { fileId: up.fileId, replacements: [{ find: '갑', replace: '을' }] });
    expect(bad.ok).toBe(false);
    expect([...storage.objects.keys()].length).toBe(2);
    reply = { ok: false, code: 'INPUT_FETCH_FAILED', message: 'input fetch returned HTTP 404' };
    const wf = await call(s.tools, 'doc_replace', { fileId: up.fileId, recolor: { allNonBlack: true } });
    expect(wf).toMatchObject({ ok: false, code: 'INPUT_FETCH_FAILED' });
    expect(wf.error).toContain('올린 파일을 가져오지 못했습니다');
  });
  it('쪽 그림 미리보기 — 서명 그림 링크, 앞 2쪽은 그림 콘텐츠, 뷰어용 structuredContent, 한글이면 편집기 링크', async () => {
    const storage = memoryStorage();
    const png = (n: number) => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, n]);
    const bodies: Record<string, unknown>[] = [];
    const s = fakeServer();
    registerRemoteFiles(s, {
      storage, sub: () => 'alice', siteUrl: 'https://yellowenvelope.kr',
      runJob: async (body: object) => {
        const b = body as { outputUrls: string[] };
        bodies.push(b as Record<string, unknown>);
        for (let i = 0; i < 3; i++) await storage.put(new URL(b.outputUrls[i]).pathname.slice(1), png(i + 1));
        return { ok: true, data: { kind: 'hwp', via: 'hwp', pageCount: 9, pages: [1, 2, 3], note: '글꼴' }, outputs: [1, 2, 3].map(() => ({ bytes: 5, contentType: 'image/png' })) };
      },
      fetchImpl: (async (url: string) => new Response(storage.objects.get(new URL(url).pathname.slice(1))!.bytes)) as unknown as typeof fetch,
    });
    expect(s.tools.doc_preview.cfg._meta).toMatchObject({ ui: { resourceUri: 'ui://k-labor/doc-viewer-v1.html' } });
    const up = await call(s.tools, 'doc_upload_link', { name: 'r.hwp', bytes: 5 });
    await storage.put(`files/${userScope('alice')}/${up.fileId}`, new Uint8Array(5));
    const raw = await s.tools.doc_preview.h({ fileId: up.fileId, name: '취업규칙' });
    const r = JSON.parse(raw.content[0].text);
    expect(r.ok).toBe(true);
    expect((bodies[0].outputUrls as string[]).length).toBe(6); // 기본 앞 6쪽
    expect((bodies[0].outputUrls as string[]).every((u) => u.includes(`/files/${userScope('alice')}/`))).toBe(true);
    expect(r.pages.map((p: { page: number }) => p.page)).toEqual([1, 2, 3]);
    expect(r.shownPages).toEqual([1, 2]);
    expect(raw.content.filter((c) => c.type === 'image').map((c) => c.mimeType)).toEqual(['image/png', 'image/png']);
    const pv = raw.structuredContent!.preview;
    expect(pv.pages[0]).toEqual({ page: 1, image: 0 });
    expect(pv.pages[1]).toEqual({ page: 2, image: 1 });
    expect(pv.pages[2].src!.startsWith('https://storage.test/files/')).toBe(true);
    expect(pv.editorUrl!.startsWith('https://yellowenvelope.kr/hwp-editor#open=')).toBe(true);
    expect(pv.pageCount).toBe(9);
    // 쪽을 주면 그 수만큼만 출력 주소를 만든다, images:0 이면 그림 콘텐츠 없음
    const r2 = await s.tools.doc_preview.h({ fileId: up.fileId, pages: [2, 5, 7], images: 0 });
    expect((bodies[1].outputUrls as string[]).length).toBe(3);
    expect(bodies[1].args).toEqual({ pages: [2, 5, 7] });
    expect(r2.content.some((c) => c.type === 'image')).toBe(false);
  });
  it('원격 뷰어 자원 — 저장소 호스트만 그림 허용', async () => {
    const res: { read: () => Promise<{ contents: { _meta: { ui: { csp: { resourceDomains: string[] } } } }[] }> }[] = [];
    const server = { registerResource: (_n: string, _u: string, _m: object, read: never) => res.push({ read }) };
    expect(registerRemoteFilesViewer(server, { storage: { host: 'k-labor-docs-1-apne2.s3.ap-northeast-2.amazonaws.com' } })).toBe(true);
    expect((await res[0].read()).contents[0]._meta.ui.csp.resourceDomains).toEqual(['https://k-labor-docs-1-apne2.s3.ap-northeast-2.amazonaws.com']);
  });
  it('workerClient — /jobs 로 Bearer, 닿지 않으면 우리말 실패', async () => {
    const seen: { url: string; auth: string }[] = [];
    const ok = workerClient({ url: 'https://worker.example/any', token: 't', fetchImpl: (async (url: string, init: RequestInit) => {
      seen.push({ url, auth: (init.headers as Record<string, string>).authorization });
      return Response.json({ ok: true });
    }) as unknown as typeof fetch });
    expect(await ok({ op: 'doc.read' })).toEqual({ ok: true });
    expect(seen[0]).toEqual({ url: 'https://worker.example/jobs', auth: 'Bearer t' });
    const down = workerClient({ url: 'https://worker.example', token: 't', fetchImpl: (async () => { throw new Error('x'); }) as unknown as typeof fetch });
    expect((await down({})).code).toBe('WORKER_UNREACHABLE');
  });
});

describe.skipIf(!workerReady)('원격 파일 도구 — 진짜 작업자와 왕복', () => {
  const st = loopbackStorage();
  let tools: Record<string, Tool>;
  beforeAll(async () => {
    await st.start();
    const host = new URL((await st.storage.signGet('x', { ttlSec: 1 })).url).host;
    const config = loadConfig({ ...process.env, CONVERT_TOKEN: 'test-token-0123456789', ALLOWED_STORAGE_HOSTS: host, STORAGE_ALLOW_HTTP: '1' });
    const s = fakeServer();
    registerRemoteFiles(s, {
      storage: st.storage, sub: () => 'alice',
      runJob: async (body: object) => JSON.parse(Buffer.from((await runJob(config, Buffer.from(JSON.stringify(body)))).body).toString("utf8")),
    });
    tools = s.tools;
  });
  afterAll(() => { st.server.closeAllConnections(); st.server.close(); });

  async function upload(name: string) {
    const bytes = fixture(name);
    const up = await call(tools, 'doc_upload_link', { name, bytes: bytes.length });
    const res = await fetch(up.uploadUrl, { method: 'PUT', headers: up.headers, body: bytes });
    expect(res.status).toBe(200);
    return { up, bytes };
  }

  it('hwpx 올려 읽기(나눠 받기)', { timeout: 60_000 }, async () => {
    const { up } = await upload('sample-rules.hwpx');
    const r = await call(tools, 'doc_read', { fileId: up.fileId });
    expect(r.ok).toBe(true);
    expect(r.kind).toBe('hwpx');
    expect(r.markdown.length).toBeGreaterThan(0);
    expect(r.markdown.length).toBeLessThanOrEqual(READ_CHUNK_CHARS);
    if (r.nextOffset) {
      const r2 = await call(tools, 'doc_read', { fileId: up.fileId, offset: r.nextOffset });
      expect(r2.offset).toBe(r.nextOffset);
    }
  });

  it('hwpx 쪽 그림 — 작업자가 PNG 를 저장소에 쓰고 결과에 그림이 실린다', { timeout: 120_000 }, async () => {
    const { up } = await upload('sample-rules.hwpx');
    const raw = await tools.doc_preview.h({ fileId: up.fileId, pages: [1], images: 1 });
    const r = JSON.parse(raw.content[0].text);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.pages).toHaveLength(1);
    const img = raw.content.find((c) => c.type === 'image')!;
    expect(Buffer.from(img.data!, 'base64').subarray(0, 4).toString('hex')).toBe('89504e47');
    const key = [...st.objects.keys()].find((k) => k.endsWith('.p001.png'))!;
    expect(st.objects.get(key)!.subarray(0, 4).toString('hex')).toBe('89504e47');
  });
  it('hwp 고치기 — 결과가 저장소에 남고 sha256 이 맞는다, 원본은 그대로', { timeout: 120_000 }, async () => {
    const { up, bytes } = await upload('sample-rules.hwp');
    const r = await call(tools, 'doc_replace', { fileId: up.fileId, replacements: [{ find: '제', replace: '第' }], recolor: { allNonBlack: true } });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.outKind).toBe('hwp');
    expect(r.reopened).toBe(true);
    const stored = st.objects.get(`files/${userScope('alice')}/${r.resultFileId}`)!;
    expect(sha(stored)).toBe(r.output?.sha256 ?? r.sha256);
    expect(st.objects.get(`files/${userScope('alice')}/${up.fileId}`)!.equals(bytes)).toBe(true);
    const again = await call(tools, 'doc_read', { fileId: r.resultFileId });
    expect(again.markdown).toContain('第');
  });
});
