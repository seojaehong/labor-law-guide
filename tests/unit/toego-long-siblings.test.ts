import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildToegoBrowser, DEFAULT_OUT } from '../../scripts/build-toego-browser.mjs';
import { longIds, longInput } from '../../scripts/toego-next/long-inputs.mjs';
import type { ToegoResult } from '../../src/lib/toego/engine.bundle.mjs';
import { registerDocs } from '../../tools/k-labor/groups/docs.mjs';
import { checkNorms } from '../../tools/k-labor/lib/prose/norms.mjs';
import { checkRewrite } from '../../tools/k-labor/lib/prose/preserve.mjs';
import { tableRows } from '../../tools/k-labor/lib/prose/table-boundaries.mjs';

const server = new McpServer({ name: 'toego', version: 'test' });
const client = new Client({ name: 'siblings', version: 'test' });
let dir: string | undefined;
let worker: Worker;
let browser: typeof import('../../src/lib/toego/engine.bundle.mjs');
let sequence = 0;

beforeAll(async () => {
  registerDocs(server);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  let bundle = DEFAULT_OUT, workerFile: string, version: string;
  if (process.env.TOEGO_BUILT_ASSETS === '1') {
    version = JSON.parse(readFileSync('src/lib/toego/worker-version.json', 'utf8'));
    workerFile = resolve('public', 'toego-editor-worker.' + version + '.js');
  } else {
    dir = mkdtempSync(join(tmpdir(), 'toego-siblings-'));
    bundle = join(dir, 'engine.bundle.mjs');
    workerFile = join(dir, 'worker.mjs');
    await buildToegoBrowser({ out: bundle });
    ({ version } = await buildToegoBrowser({ out: workerFile, worker: true }));
  }
  browser = await import(/* @vite-ignore */ pathToFileURL(bundle).href);
  const shim = [
    "import { parentPort } from 'node:worker_threads';",
    'globalThis.self = globalThis;',
    'self.postMessage = m => parentPort.postMessage(m);',
    'await import(' + JSON.stringify(pathToFileURL(workerFile).href) + ');',
    "parentPort.on('message', data => self.onmessage({data}));",
  ].join('\n');
  worker = new Worker(new URL('data:text/javascript,' + encodeURIComponent(shim)));
  const [ready] = await once(worker, 'message', { signal: AbortSignal.timeout(5000) });
  expect(ready).toEqual({ ready: true, version });
}, 20000);

afterAll(async () => {
  await worker?.terminate();
  await client.close();
  await server.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function fromWorker(text: string): Promise<ToegoResult> {
  const id = ++sequence;
  const message = once(worker, 'message', { signal: AbortSignal.timeout(15000) });
  worker.postMessage({ id, input: { text, privacyText: text, genre: 'legal' } });
  const [reply] = await message;
  expect(reply.id).toBe(id);
  expect(reply.error).toBeUndefined();
  return reply.result;
}

async function publicResult(name: string, args: Record<string, string>) {
  const response = await client.callTool({ name, arguments: args });
  expect(response.isError).toBeFalsy();
  if (!Array.isArray(response.content) || response.content.length !== 1) throw new Error('Expected one public result');
  const [body] = response.content;
  if (body.type !== 'text') throw new Error('Expected public text payload');
  return JSON.parse(body.text) as unknown;
}

const fixed = [
  ['range', '| 근로자 5인 이상, 10인 미만 |', []],
  ['conditional', '| 근로자 0인 이상, 3인 이하로 줄이면 위반이다 |', [[1, 10]]],
  ['escaped', '| 머리 | 기준 |\r\n|---|---|\r\n| 😀 \\| 근로자 5인 이상, 10인 미만 | 비고 |', [[3, 15]]],
] as const;

// 웹·작업자는 법률 장르(기본값)로 본다 — 공개 도구에도 같은 장르를 준다(261219: 법률 서면은 연결어미 뒤 쉼표가 B)
async function sameNorms(text: string) {
  const expected = { ok: true, ...checkNorms(text, { genre: 'legal' }) };
  expect(await publicResult('check_norms', { text, genre: 'legal' })).toEqual(expected);
  expect(browser.runToegoBrowser({ text }).norms).toEqual(expected);
  expect((await fromWorker(text)).norms).toEqual(expected);
  return expected.comma;
}

it.each(fixed)('four paths preserve %s warning positions', async (_id, text, positions) => {
  const comma = await sameNorms(text);
  expect(comma.hits.map((h: { line: number; col: number }) => [h.line, h.col])).toEqual(positions);
});

it.each(longIds)('four norms paths and both rewrite paths agree on %s', async id => {
  const { before, after } = longInput(id);
  if (id === 'backslashes-400000') expect(before).toHaveLength(400000);
  const comma = await sameNorms(before);
  const rewrite = checkRewrite(before, after);
  expect(await publicResult('check_rewrite', { before, after })).toEqual({ ok: true, ...rewrite });
  if (id === 'formal-4000') {
    expect(comma).toMatchObject({ counts: { A: 0, B: 2000 }, truncated: true });
    expect(comma.hits).toHaveLength(500);
  }
  if (id === 'candidates-101') {
    const numbers = rewrite.items.numbers;
    expect(numbers).toMatchObject({ total: 101, truncated: true });
    expect(numbers.changes).toHaveLength(100);
    for (const change of numbers.changes) expect(change.candidates).toHaveLength(2);
  }
}, 60000);

it.each([500, 501])('preserves the warning cap across all four paths at %i', async n => {
  const comma = await sameNorms(Array(n).fill('| 잔여 0인 이상, 회의 |').join('\n'));
  expect(comma.counts.B).toBe(n);
  expect(comma.hits).toHaveLength(500);
  expect(comma.hits.at(-1).line).toBe(500);
  expect(comma.truncated === true).toBe(n > 500);
});

it('keeps all one hundred public amount slots and their two candidates at the cap', async () => {
  const input = longInput('candidates-101');
  const firstHundred = (text: string) => text.split('\n').slice(0, 200).join('\n');
  const before = firstHundred(input.before), after = firstHundred(input.after);
  const result = checkRewrite(before, after);
  expect(await publicResult('check_rewrite', { before, after })).toEqual({ ok: true, ...result });
  const numbers = result.items.numbers;
  expect(numbers.truncated).toBeUndefined();
  expect(numbers.changes).toHaveLength(100);
  for (const change of numbers.changes) expect(change.candidates).toHaveLength(2);
});

it('preserves cell offsets and next-cell continuations in plain and delimited tables', () => {
  const row = '| 근로자 5인 이상, 10인 미만 |   | 인 경우 |';
  for (const lines of [[row, row], ['| 기준 | 메모 | 조건 |', '|---|---|---|', row]]) {
    // A leading blank line forces the contextual parser at the same block boundary.
    expect(tableRows(lines)).toEqual(tableRows(['', ...lines]).slice(1));
  }
});

it('rejects one character beyond the public input limit', async () => {
  const text = longInput('backslashes-400000').before + '가';
  expect(text).toHaveLength(400001);
  const stop = { ok: false, error: 'INVALID_ARGS', reason: '40만 자 초과' };
  expect(browser.runToegoBrowser({ text })).toEqual(stop);
  expect(await fromWorker(text)).toEqual(stop);
  const response = await client.callTool({ name: 'check_norms', arguments: { text } });
  expect(response.isError).toBe(true);
  expect(response.content).toEqual([expect.objectContaining({ text: expect.stringContaining('40만 자 초과') })]);
});

