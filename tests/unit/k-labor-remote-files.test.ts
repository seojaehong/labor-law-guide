// 원격 파일 도구 — 올림 → 읽기 → 고치기 → 링크. 저장소는 로컬 가짜(loopback HTTP), 작업자는 진짜 convert-worker runJob 을 같은 프로세스에서 부른다.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerRemoteFiles, remoteFilesTools, parseFileId, kindFromName, workerClient, READ_CHUNK_CHARS } from '../../tools/k-labor/lib/remote-files.mjs';
import { memoryStorage, userScope } from '../../tools/k-labor/lib/doc-links.mjs';
import { runJob } from '../../tools/convert-worker/jobs.mjs';
import { filesModulePath, loadConfig } from '../../tools/convert-worker/core.mjs';

type Tool = { cfg: { title: string; description: string; annotations: object }; h: (a: object) => Promise<{ content: { text: string }[] }> };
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
  it('네 도구, 제목·설명·annotations, 금지어 없음', () => {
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
  it('expectedCount — 작업자에 그대로 넘기고, 작업자 거절은 mismatches 를 싣고, 맞춰 보지 못한 결과는 지운다', async () => {
    const storage = memoryStorage();
    const bodies: Record<string, unknown>[] = [];
    let reply: Record<string, unknown> = {};
    const s = fakeServer();
    registerRemoteFiles(s, {
      storage, sub: () => 'alice',
      runJob: async (body: object) => {
        const b = body as Record<string, unknown>;
        bodies.push(b);
        // 실패 응답이면 작업자는 결과를 올리지 않는다
        if (reply.ok) await storage.put(new URL(String(b.outputUrl)).pathname.slice(1), new Uint8Array(10));
        return reply;
      },
    });
    const up = await call(s.tools, 'doc_upload_link', { name: 'r.hwpx', bytes: 5 });
    await storage.put(`files/${userScope('alice')}/${up.fileId}`, new Uint8Array(5));
    const objects = () => [...storage.objects.keys()].length;
    const replacements = [{ find: '갑', replace: '을', expectedCount: 2 }];

    // 맞으면 지금과 같은 결과
    reply = { ok: true, data: { kind: 'hwpx', outKind: 'hwpx', counts: [{ find: '갑', replaced: 2 }], reopened: true }, output: { bytes: 10 } };
    const ok = await call(s.tools, 'doc_replace', { fileId: up.fileId, replacements });
    expect(ok.ok).toBe(true);
    expect(bodies.at(-1)).toMatchObject({ op: 'doc.replace', args: { replacements } });
    expect(objects()).toBe(2);

    // 작업자가 COUNT_MISMATCH 로 거절 — 항목마다 예상·찾은 수를 그대로
    const mismatches = [{ find: '갑', expected: 2, found: 3, replaced: 3 }];
    reply = { ok: false, code: 'COUNT_MISMATCH', message: '찾은 수가 예상(expectedCount)과 달라 아무것도 고치지 않았습니다(결과 파일을 쓰지 않음). 「갑」 예상 2곳 · 찾음 3곳.', details: { kind: 'hwpx', mismatches } };
    const no = await call(s.tools, 'doc_replace', { fileId: up.fileId, replacements });
    expect(no).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches });
    expect(no.error).toContain('예상 2곳 · 찾음 3곳');
    expect(objects()).toBe(2);

    // 작업자가 정하지 않은 칸(문서 본문 등)을 실어 보내도 넘기지 않는다
    reply = { ok: false, code: 'COUNT_MISMATCH', message: 'BODY_SECRET_77 본문', details: { kind: 'hwpx', mismatches: [{ ...mismatches[0], textBefore: 'BODY_SECRET_77' }] } };
    const forged = await call(s.tools, 'doc_replace', { fileId: up.fileId, replacements });
    expect(forged).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches });
    expect(JSON.stringify(forged)).not.toContain('BODY_SECRET_77');

    // expectedCount 를 모르는 옛 작업자가 다 바꿔 올렸으면 창구가 다시 맞춰 보고 결과를 지운다
    reply = { ok: true, data: { kind: 'hwpx', outKind: 'hwpx', counts: [{ find: '갑', replaced: 3 }], reopened: true }, output: { bytes: 10 } };
    const old = await call(s.tools, 'doc_replace', { fileId: up.fileId, replacements });
    expect(old).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches });
    expect(old.resultFileId).toBeUndefined();
    expect(objects()).toBe(2);
    // 바꾼 수를 돌려주지 않는 결과도 맞춰 볼 수 없으니 남기지 않는다
    reply = { ok: true, data: { kind: 'hwpx', outKind: 'hwpx', reopened: true }, output: { bytes: 10 } };
    const blind = await call(s.tools, 'doc_replace', { fileId: up.fileId, replacements });
    expect(blind).toMatchObject({ ok: false, code: 'COUNT_MISMATCH' });
    expect(objects()).toBe(2);
    // expectedCount 가 없으면 지금처럼(바꾼 수를 맞춰 보지 않는다)
    const free = await call(s.tools, 'doc_replace', { fileId: up.fileId, replacements: [{ find: '갑', replace: '을' }] });
    expect(free.ok).toBe(true);
    expect(objects()).toBe(3);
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

  it('expectedCount — 맞으면 고치고, 다르면 저장소에 결과가 생기지 않는다', { timeout: 120_000 }, async () => {
    const { up } = await upload('sample-rules.hwpx');
    const first = await call(tools, 'doc_replace', { fileId: up.fileId, replacements: [{ find: '제', replace: '第' }] });
    expect(first.ok, JSON.stringify(first)).toBe(true);
    const n = first.counts[0].replaced as number;
    expect(n).toBeGreaterThan(0);
    expect(first.crossRun).toBeUndefined(); // 견본에 글자 모양 경계에 걸친 「제」 가 없어야 찾은 수 = 바꾼 수
    const ok = await call(tools, 'doc_replace', { fileId: up.fileId, replacements: [{ find: '제', replace: '第', expectedCount: n }] });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    expect(ok.sha256).toBe(first.sha256);
    const before = st.objects.size;
    const no = await call(tools, 'doc_replace', { fileId: up.fileId, replacements: [{ find: '제', replace: '第', expectedCount: n + 1 }] });
    expect(no).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ find: '제', expected: n + 1, found: n, replaced: n }] });
    expect(st.objects.size).toBe(before);
  });
});

describe('expectedCount — worker reply validation', () => {
  async function simulate(counts: { find: string; replaced: unknown }[], failedDelete = false) {
    const storage = memoryStorage();
    if (failedDelete) storage.deleteObject = async () => { throw new Error('503 SECRET'); };
    const s = fakeServer();
    registerRemoteFiles(s, {
      storage, sub: () => 'alice',
      runJob: async (body: object) => {
        const { outputUrl } = body as { outputUrl: string };
        await storage.put(new URL(outputUrl).pathname.slice(1), new Uint8Array(10));
        return { ok: true, data: { counts, outKind: 'hwpx' } };
      },
    });
    const { fileId } = await call(s.tools, 'doc_upload_link', { name: 'r.hwpx', bytes: 5 });
    await storage.put(`files/${userScope('alice')}/${fileId}`, new Uint8Array(5));
    const replacements = [{ find: 'A', replace: 'X', expectedCount: 1 }, { find: 'B', replace: 'Y' }];
    const reply = await call(s.tools, 'doc_replace', { fileId, replacements });
    return { reply, objects: storage.objects.size };
  }

  it.each([2, true, '1', 1.5])('matches by find and rejects invalid or unexpected counts (%s)', async replaced => {
    const { reply, objects } = await simulate([{ find: 'B', replaced: 1 }, { find: 'A', replaced }]);
    expect(reply).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ find: 'A' }] });
    expect(reply.downloadUrl).toBeUndefined();
    expect(objects).toBe(1);
  });

  it('accepts a valid reordered result', async () => {
    expect((await simulate([{ find: 'B', replaced: 2 }, { find: 'A', replaced: 1 }])).reply.ok).toBe(true);
  });

  it('reports possible residue if deletion fails', async () => {
    const { reply, objects } = await simulate([{ find: 'A', replaced: 2 }, { find: 'B', replaced: 1 }], true);
    expect(objects).toBe(2);
    expect(reply).toMatchObject({ ok: false, code: 'COUNT_MISMATCH_CLEANUP_FAILED', mismatches: [{ find: 'A', found: 2 }] });
    expect(reply.error).toMatch(/남아 있을 수/);
    expect(JSON.stringify(reply)).not.toMatch(/쓰지 않음|아무것도 고치지|SECRET|downloadUrl/);
  });
});
