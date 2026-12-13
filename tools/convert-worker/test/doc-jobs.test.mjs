// node --test tools/convert-worker/test/doc-jobs.test.mjs
// 문서 작업대 op(doc.read·doc.replace·doc.preview) — 로컬 가짜 스토리지로 서명 URL 왕복을 시험하고,
// 같은 입력을 PC 판(k-labor CLI, files 묶음)으로 돌린 결과와 sha256 을 맞춰 본다(「컴터와 동일한 결과」).
// k-labor/files 묶음이 있어야 돈다 — 먼저 `node tools/k-labor/build.mjs`(kordoc 은 tools/k-labor/node_modules).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { after, before, describe, test } from 'node:test';

import { filesModulePath, loadConfig } from '../core.mjs';
import { createApp } from '../server.mjs';

process.env.CONVERT_QUIET = '1';
const TOKEN = 'test-token-0123456789';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..');
const fixture = (n) => readFileSync(join(repo, 'tests', 'fixtures', 'laws', n));
const cli = join(repo, 'tools', 'k-labor', 'dist', 'server.mjs');

let skip = existsSync(filesModulePath()) ? false : `k-labor/files 묶음 없음(${filesModulePath()}) — node tools/k-labor/build.mjs`;
if (!skip) {
  try {
    await import(pathToFileURL(filesModulePath()).href).then((m) => m.docKind(new Uint8Array(fixture('sample-rules.hwpx'))));
  } catch (e) {
    skip = `k-labor/files 를 부르지 못함(kordoc 설치?): ${e?.message ?? e}`;
  }
}

function startStorage() {
  const objects = new Map();
  const puts = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET') {
      const b = objects.get(url.pathname);
      if (!b) {
        res.writeHead(404);
        return res.end();
      }
      res.writeHead(200, { 'content-length': b.length });
      return res.end(b);
    }
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        objects.set(url.pathname, Buffer.concat(chunks));
        puts.push({ path: url.pathname, type: req.headers['content-type'] });
        res.writeHead(200);
        res.end();
      });
      return;
    }
    res.writeHead(405);
    res.end();
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, objects, puts, base: `http://127.0.0.1:${server.address().port}` })));
}

async function job(url, body) {
  const r = await fetch(`${url}/jobs`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
}

/** PC 판 — k-labor CLI 로 doc_replace 를 돌려 결과 파일 sha256 을 얻는다 */
function pcReplace(name, args) {
  const dir = mkdtempSync(join(tmpdir(), 'doc-jobs-pc-'));
  try {
    const src = join(dir, name);
    writeFileSync(src, fixture(name));
    const a = join(dir, 'a.json');
    writeFileSync(a, JSON.stringify({ file: src, ...args, outFile: join(dir, `out.${args.saveAs ?? name.slice(name.lastIndexOf('.') + 1)}`) }));
    const out = JSON.parse(execFileSync(process.execPath, [cli, 'call', 'doc_replace', a, '--groups', 'files'], { encoding: 'utf8', env: { ...process.env, K_LABOR_WORKDIR: dir }, timeout: 120_000 }));
    assert.equal(out.ok, true, JSON.stringify(out));
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('POST /jobs — 문서 작업대 op', { skip }, () => {
  let st;
  let w;
  before(async () => {
    st = await startStorage();
    const config = loadConfig({ ...process.env, CONVERT_TOKEN: TOKEN, ALLOWED_STORAGE_HOSTS: new URL(st.base).host, STORAGE_ALLOW_HTTP: '1' });
    w = await new Promise((ok) => {
      const server = createApp(config);
      server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}` }));
    });
    st.objects.set('/in/rules.hwpx', fixture('sample-rules.hwpx'));
    st.objects.set('/in/rules.hwp', fixture('sample-rules.hwp'));
  });
  after(() => {
    w.server.closeAllConnections();
    w.server.close();
    st.server.closeAllConnections();
    st.server.close();
  });

  const ARGS = { replacements: [{ find: '제', replace: '第' }], recolor: { allNonBlack: true } };

  // hwp 기본 = 형식 변환 없이 바로 고침(hwp 로 냄), saveAs hwpx = hwpx 로 옮겨 고침 — 둘 다 같은 입력이면 같은 바이트
  for (const [name, key, saveAs] of [['sample-rules.hwpx', 'rules.hwpx'], ['sample-rules.hwp', 'rules.hwp'], ['sample-rules.hwp', 'rules.hwp', 'hwpx']]) {
    test(`doc.replace ${name}${saveAs ? ` saveAs ${saveAs}` : ''} — PC 판과 결과 sha256 이 같다`, { timeout: 120_000 }, async () => {
      const args = saveAs ? { ...ARGS, saveAs } : ARGS;
      const outPath = `/out/${key}.${saveAs ?? 'x'}.edited`;
      const r = await job(w.url, { op: 'doc.replace', inputUrl: `${st.base}/in/${key}`, outputUrl: `${st.base}${outPath}`, args });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(r.json.ok, true);
      assert.equal(r.json.data.reopened, true);
      const stored = st.objects.get(outPath);
      assert.equal(r.json.output.sha256, sha(stored));
      assert.equal(r.json.data.sha256, sha(stored));
      const pc = pcReplace(name, args);
      assert.equal(pc.outKind, r.json.data.outKind);
      assert.deepEqual(pc.counts, r.json.data.counts);
      assert.equal(r.json.data.outKind, saveAs ?? key.slice(key.lastIndexOf('.') + 1));
      assert.equal(pc.sha256, r.json.output.sha256, '같은 입력 → PC 와 같은 결과 파일');
    });
  }

  // expectedCount — 맞으면 없을 때와 같은 결과(PC 판과도 같음), 다르면 422 COUNT_MISMATCH 이고 PUT 이 없다
  for (const [name, key] of [['sample-rules.hwpx', 'rules.hwpx'], ['sample-rules.hwp', 'rules.hwp']]) {
    test(`doc.replace ${name} expectedCount — 맞으면 같은 결과, 다르면 PUT 없이 422`, { timeout: 120_000 }, async () => {
      const plain = await job(w.url, { op: 'doc.replace', inputUrl: `${st.base}/in/${key}`, outputUrl: `${st.base}/out/${key}.plain`, args: ARGS });
      assert.equal(plain.status, 200, JSON.stringify(plain.json));
      const n = plain.json.data.counts[0].replaced;
      assert.ok(n > 0);
      assert.equal(plain.json.data.crossRun, undefined, '견본에 글자 모양 경계에 걸친 「제」 가 없어야 찾은 수 = 바꾼 수');
      const args = { ...ARGS, replacements: [{ ...ARGS.replacements[0], expectedCount: n }] };
      const ok = await job(w.url, { op: 'doc.replace', inputUrl: `${st.base}/in/${key}`, outputUrl: `${st.base}/out/${key}.expected`, args });
      assert.equal(ok.status, 200, JSON.stringify(ok.json));
      assert.equal(ok.json.output.sha256, plain.json.output.sha256);
      assert.equal(pcReplace(name, args).sha256, ok.json.output.sha256, '같은 입력 → PC 와 같은 결과 파일');
      const before = st.puts.length;
      const wrong = { ...ARGS, replacements: [{ ...ARGS.replacements[0], expectedCount: n + 1 }] };
      const no = await job(w.url, { op: 'doc.replace', inputUrl: `${st.base}/in/${key}`, outputUrl: `${st.base}/out/${key}.wrong`, args: wrong });
      assert.equal(no.status, 422, JSON.stringify(no.json));
      assert.equal(no.json.code, 'COUNT_MISMATCH');
      assert.deepEqual(no.json.details.mismatches, [{ find: '제', expected: n + 1, found: n, replaced: n }]);
      assert.match(no.json.message, new RegExp(`예상 ${n + 1}곳 · 찾음 ${n}곳`));
      assert.equal(st.puts.length, before);
      assert.equal(st.objects.has(`/out/${key}.wrong`), false);
    });
  }

  test('doc.read — outputUrl 이 없으면 data.markdown, 있으면 .md 를 PUT', async () => {
    const a = await job(w.url, { op: 'doc.read', inputUrl: `${st.base}/in/rules.hwpx` });
    assert.equal(a.status, 200, JSON.stringify(a.json));
    assert.equal(a.json.data.kind, 'hwpx');
    assert.ok(a.json.data.markdown.length > 0);
    assert.equal(a.json.data.chars, a.json.data.markdown.length);
    assert.equal(a.json.output, undefined);
    const b = await job(w.url, { op: 'doc.read', inputUrl: `${st.base}/in/rules.hwpx`, outputUrl: `${st.base}/out/rules.md` });
    assert.equal(b.status, 200, JSON.stringify(b.json));
    assert.equal(b.json.data.markdown, undefined);
    assert.equal(st.objects.get('/out/rules.md').toString('utf8'), a.json.data.markdown);
    assert.match(b.json.output.contentType, /text\/markdown/);
  });

  test('doc.preview — 쪽마다 outputUrls[i] 로 PNG(또는 SVG) PUT', { timeout: 120_000 }, async () => {
    const r = await job(w.url, { op: 'doc.preview', inputUrl: `${st.base}/in/rules.hwpx`, outputUrls: [`${st.base}/out/p1`, `${st.base}/out/p2`] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.pages.length, r.json.outputs.length);
    assert.ok(r.json.data.pageCount >= 1);
    const first = st.objects.get('/out/p1');
    assert.equal(r.json.outputs[0].sha256, sha(first));
    if (r.json.outputs[0].contentType === 'image/png') assert.equal(first.subarray(1, 4).toString('latin1'), 'PNG');
    assert.ok(r.json.data.note);
  });

  test('doc.preview — outputUrls 가 없거나 21개 이상이면 400', async () => {
    assert.equal((await job(w.url, { op: 'doc.preview', inputUrl: `${st.base}/in/rules.hwpx` })).status, 400);
    const many = Array.from({ length: 21 }, (_, i) => `${st.base}/out/x${i}`);
    assert.equal((await job(w.url, { op: 'doc.preview', inputUrl: `${st.base}/in/rules.hwpx`, outputUrls: many })).status, 400);
  });

  test('doc.replace 거절 — 주민번호 모양·빈 요청·문서 아님은 422, PUT 없음', async () => {
    const before = st.puts.length;
    const rrn = await job(w.url, { op: 'doc.replace', inputUrl: `${st.base}/in/rules.hwpx`, outputUrl: `${st.base}/out/no1`, args: { replacements: [{ find: '제', replace: '900101-1234567' }] } });
    assert.equal(rrn.status, 422);
    assert.equal(rrn.json.code, 'INVALID_ARGS');
    const empty = await job(w.url, { op: 'doc.replace', inputUrl: `${st.base}/in/rules.hwpx`, outputUrl: `${st.base}/out/no2`, args: {} });
    assert.equal(empty.status, 422);
    st.objects.set('/in/not-doc.bin', Buffer.from('plain text, not a document'));
    const bad = await job(w.url, { op: 'doc.replace', inputUrl: `${st.base}/in/not-doc.bin`, outputUrl: `${st.base}/out/no3`, args: ARGS });
    assert.equal(bad.status, 422);
    assert.equal(bad.json.code, 'UNSUPPORTED_INPUT');
    assert.equal(st.puts.length, before);
  });
});
