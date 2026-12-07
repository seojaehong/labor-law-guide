import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { HwpDocument, initSync } from '@rhwp/core';
import { expect, it, vi } from 'vitest';
import { buildToegoBrowser } from '../../scripts/build-toego-browser.mjs';
import { reviewPrivacyText } from '../../scripts/hwp-editor/review-text';
import { indexParagraphs } from '../../src/lib/hwp/para-index';
import { joinParagraphs, makeReview } from '../../src/lib/toego/editor-review';
import { createEditorRunner, type CheckInput, type CheckReply } from '../../src/lib/toego/editor-runner';
import * as engine from '../../src/lib/toego/entry.mjs';

const rows = [
  { text: '😀 끝이다 .', controls: 0, loc: { section: 0, para: 1, path: [] } },
  { text: '잠재력을 잠금 해제한다.\r\n😀 끝이다 .', controls: 0, loc: { section: 1, para: 3,
    path: [{ controlIndex: 1, cellIndex: 2, cellParaIndex: 0 }] } },
];
const input: CheckInput = { text: joinParagraphs(rows), privacyText: '', genre: 'general' };

const version = '0123456789abcdef';
const workerUrl = `/toego-editor-worker.${version}.js`;
const stop = '입력에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 가린 뒤 다시 점검해 주세요.';

async function reopenedTextboxInput(): Promise<CheckInput> {
  const require = createRequire(import.meta.url);
  initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) });
  const doc = HwpDocument.createEmpty();
  let bytes: Uint8Array;
  try {
    doc.insertText(0, 0, 0, '가다 . 뒤');
    const { paraIdx, controlIdx } = JSON.parse(doc.createShapeControl(JSON.stringify({
      sectionIdx: 0, paraIdx: 0, charOffset: 0, width: 8000, height: 3000, shapeType: 'textbox',
    })));
    doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, '900101-' + '1234567');
    doc.splitParagraphInCell(0, paraIdx, controlIdx, 0, 0, 7);
    bytes = doc.exportHwp();
  } finally { doc.free(); }
  const reopened = new HwpDocument(bytes);
  try {
    const [box] = JSON.parse(reopened.getObjects());
    expect(reopened.getCellParagraphCount(0, box.para, box.controlIndex, 0)).toBe(2);
    expect(reopened.getTextInCell(0, box.para, box.controlIndex, 0, 0, 0, 7)).toBe('900101-');
    expect(reopened.getTextInCell(0, box.para, box.controlIndex, 0, 1, 0, 7)).toBe('1234567');
    const text = joinParagraphs(indexParagraphs(reopened));
    expect(text).toBe('가다 . 뒤');
    return { text, genre: 'general', privacyText: (await reviewPrivacyText(reopened, () => true, text))! };
  } finally { reopened.free(); }
}

it('issues identical cards, cell locations and privacy stops across the actual bundled worker boundary', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'toego-worker-'));
  let worker: Worker | undefined;
  try {
    const out = join(dir, 'worker.mjs');
    const asset = await buildToegoBrowser({ out, worker: true });
    const shim = `import { parentPort } from 'node:worker_threads';
      globalThis.self = globalThis;
      self.postMessage = msg => parentPort.postMessage(msg);
      parentPort.on('message', data => self.onmessage({ data }));\n`;
    worker = new Worker(new URL('data:text/javascript;base64,' + Buffer.from(shim + readFileSync(out, 'utf8')).toString('base64')));
    const [hello] = await once(worker, 'message');
    for (const req of [input, { ...input, privacyText: '머리말 900101-' + '1234567' },
      ...(['general', 'legal'] as const).map(genre => ({ ...input, genre, text: '질문을 건넨다.' }))]) {
      const expected = req.privacyText ? { ok: false, error: stop, rrnLines: [1] } : engine.runToegoBrowser(req);
      worker.postMessage({ id: 17, input: req });
      const [reply] = await once(worker, 'message');
      expect(reply).toEqual({ id: 17, result: expected });
      expect(makeReview(rows, reply.result)).toEqual(makeReview(rows, expected));
      if (req.privacyText) expect(makeReview(rows, reply.result)).toMatchObject({ message: stop, cards: [] });
      if (req === input) expect(makeReview(rows, reply.result).cards.at(-1)?.target?.loc).toEqual(rows[1].loc);
      if (req.text === '질문을 건넨다.') expect(reply.result.prose.hits.map((h: { rule: string }) => h.rule))
        .toEqual(req.genre === 'legal' ? ['gen-AST-16'] : []);
    }
    expect(hello).toEqual({ ready: true, version: expect.stringMatching(/^[a-f0-9]{16}$/) });
    expect(hello.version).toBe(asset.version);
    worker.postMessage({ id: 18, input: await reopenedTextboxInput() });
    const [textboxReply] = await once(worker, 'message');
    expect(textboxReply).toMatchObject({ id: 18, result: { ok: false, error: stop } });
  } finally {
    await worker?.terminate();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('runs the same review on the main thread when workers are unavailable', async () => {
  vi.stubGlobal('Worker', undefined);
  const runner = createEditorRunner(engine, version);
  try {
    await runner.ready;
    expect(await runner.check(input)).toEqual(engine.runToegoBrowser(input));
    const stopped = await runner.check({ ...input, privacyText: '머리말 900101-' + '1234567' });
    expect(stopped).toEqual({ ok: false, error: stop, rrnLines: [1] });
    expect(makeReview(rows, stopped!).cards).toHaveLength(0);
    expect(await runner.check(await reopenedTextboxInput())).toMatchObject({ ok: false, error: stop });
    for (const genre of ['general', 'legal'] as const) {
      const result = await runner.check({ ...input, genre, text: '질문을 건넨다.' });
      expect(result?.prose?.hits.map(hit => hit.rule)).toEqual(genre === 'legal' ? ['gen-AST-16'] : []);
    }
  } finally { runner.dispose(); vi.unstubAllGlobals(); }
});

it('coalesces pending input and falls back on a worker load or transport error', async () => {
  const worker = {
    onmessage: (_event: { data: CheckReply }) => {},
    onerror: () => {},
    postMessage: vi.fn(), terminate: vi.fn(),
  };
  vi.stubGlobal('Worker', class { constructor() { return worker; } });
  const runner = createEditorRunner(engine, version);
  try {
    worker.onmessage({ data: { ready: true, version } });
    await runner.ready;
    const first = runner.check(input);
    const middle = runner.check({ ...input, text: '둘째' });
    const lastInput = { ...input, text: '끝이다 .' };
    const last = runner.check(lastInput);
    expect(await Promise.all([first, middle])).toEqual([undefined, undefined]);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    worker.onmessage({ data: { id: 1, result: { ok: true } } });
    expect(worker.postMessage.mock.calls).toEqual([[{ id: 1, input }], [{ id: 3, input: lastInput }]]);
    worker.onerror();
    expect(await last).toEqual(engine.runToegoBrowser(lastInput));
    expect(worker.terminate).toHaveBeenCalledOnce();
  } finally { runner.dispose(); vi.unstubAllGlobals(); }
});

it('keeps the latest check on a replacement worker after an aborted check times out', async () => {
  vi.useFakeTimers();
  const workers: StubWorker[] = [];
  class StubWorker {
    postMessage = vi.fn();
    terminate = vi.fn();
    onmessage(_event: { data: CheckReply }) {}
    constructor() { workers.push(this); }
  }
  vi.stubGlobal('Worker', StubWorker);
  const runToegoBrowser = vi.fn(engine.runToegoBrowser);
  const runner = createEditorRunner({ ...engine, runToegoBrowser }, version);
  try {
    workers[0].onmessage({ data: { ready: true, version } });
    const old = new AbortController();
    const first = runner.check(input, old.signal);
    old.abort();
    await expect(first).resolves.toBeUndefined();
    const latest = runner.check({ ...input, text: '최신' });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(runToegoBrowser).not.toHaveBeenCalled();
    expect(workers[0].terminate).toHaveBeenCalledOnce();
    expect(workers).toHaveLength(2);
    workers[1].onmessage({ data: { ready: true, version } });
    expect(workers[1].postMessage).toHaveBeenCalledWith({ id: 2, input: { ...input, text: '최신' } });
    workers[1].onmessage({ data: { id: 2, result: { ok: true } } });
    await expect(latest).resolves.toEqual({ ok: true });
  } finally { runner.dispose(); vi.unstubAllGlobals(); vi.useRealTimers(); }
});

it.each(['onerror', 'onmessageerror'] as const)('B1 replaces a cancelled worker on %s and keeps the next check off the main thread', async event => {
  class StubWorker {
    postMessage = vi.fn();
    terminate = vi.fn();
    onmessage(_event: { data: CheckReply }) {}
    onerror() {}
    onmessageerror() {}
    constructor() { workers.push(this); }
  }
  const workers: StubWorker[] = [];
  vi.stubGlobal('Worker', StubWorker);
  const runToegoBrowser = vi.fn(engine.runToegoBrowser);
  const runner = createEditorRunner({ ...engine, runToegoBrowser }, version);
  try {
    workers[0].onmessage({ data: { ready: true, version } });
    const old = new AbortController();
    const first = runner.check(input, old.signal);
    old.abort();
    await expect(first).resolves.toBeUndefined();
    const latestInput = { ...input, text: '가'.repeat(208_889) };
    const latest = runner.check(latestInput);
    workers[0][event]();
    expect(workers).toHaveLength(2);
    workers[1].onmessage({ data: { ready: true, version } });
    expect(workers[1].postMessage).toHaveBeenCalledWith({ id: 2, input: latestInput });
    workers[1].onmessage({ data: { id: 2, result: { ok: true } } });
    await expect(latest).resolves.toEqual({ ok: true });
    const next = runner.check(input);
    expect(workers[1].postMessage).toHaveBeenLastCalledWith({ id: 3, input });
    workers[1].onmessage({ data: { id: 3, result: { ok: true } } });
    await expect(next).resolves.toEqual({ ok: true });
    expect(runToegoBrowser).not.toHaveBeenCalled();
  } finally { runner.dispose(); vi.unstubAllGlobals(); }
});

it('B1 reports a failed replacement instead of replaying the pending text synchronously', async () => {
  const worker = { onmessage(_event: { data: CheckReply }) {}, onerror() {}, terminate: vi.fn(), postMessage: vi.fn() };
  let started = false;
  vi.stubGlobal('Worker', class { constructor() {
    if (started) throw new Error('replacement unavailable');
    started = true;
    return worker;
  } });
  const runToegoBrowser = vi.fn(engine.runToegoBrowser);
  const runner = createEditorRunner({ ...engine, runToegoBrowser }, version);
  try {
    worker.onmessage({ data: { ready: true, version } });
    const old = new AbortController();
    const first = runner.check(input, old.signal);
    old.abort();
    await first;
    const latest = runner.check(input);
    worker.onerror();
    await expect(latest).rejects.toThrow();
    expect(runToegoBrowser).not.toHaveBeenCalled();
  } finally { runner.dispose(); vi.unstubAllGlobals(); }
});

it.each(['startup', 'silent check', 'wrong version', 'aborted check'] as const)('recovers from %s', async mode => {
  vi.useFakeTimers();
  const worker = { terminate: vi.fn(), postMessage: vi.fn(), onerror() {}, onmessage(_e: { data: CheckReply }) {} };
  const construct = vi.fn();
  vi.stubGlobal('Worker', class { constructor(url: string) { construct(url); return worker; } });
  const runToegoBrowser = vi.fn(engine.runToegoBrowser);
  const runner = createEditorRunner({ ...engine, runToegoBrowser }, version);
  try {
    if (mode !== 'startup') worker.onmessage({ data: { ready: true, version: mode === 'wrong version' ? 'older' : version } });
    const signal = new AbortController();
    const old = runner.check(input, signal.signal);
    if (mode === 'aborted check') signal.abort();
    if (mode === 'wrong version') {
      expect(worker.postMessage).not.toHaveBeenCalled();
      await old;
    } else {
      const last = mode === 'aborted check' ? undefined : runner.check({ ...input, text: '최신' });
      await vi.runAllTimersAsync();
      // A silent, superseded check gets a replacement; its own startup deadline also expires here.
      expect(worker.terminate).toHaveBeenCalledTimes(mode === 'silent check' ? 2 : 1);
      await runner.ready;
      expect(await old).toBeUndefined();
      await last;
    }
    expect(runToegoBrowser.mock.calls.map(([req]) => req.text))
      .toEqual(mode === 'aborted check' ? [] : [mode === 'wrong version' ? input.text : '최신']);
    expect(construct).toHaveBeenCalledWith(workerUrl);
  } finally { runner.dispose(); vi.unstubAllGlobals(); vi.useRealTimers(); }
});

it('does not send or replay cancelled queued input when the busy worker finishes or errors', async () => {
  const worker = { terminate: vi.fn(), postMessage: vi.fn(), onerror() {}, onmessage(_e: { data: CheckReply }) {} };
  vi.stubGlobal('Worker', class { constructor() { return worker; } });
  const runToegoBrowser = vi.fn(engine.runToegoBrowser);
  const runner = createEditorRunner({ ...engine, runToegoBrowser }, version);
  try {
    worker.onmessage({ data: { ready: true, version } });
    const first = runner.check(input);
    const closing = new AbortController();
    const queued = runner.check({ ...input, text: '닫힌 패널' }, closing.signal);
    closing.abort();
    await expect(Promise.all([first, queued])).resolves.toEqual([undefined, undefined]);
    worker.onmessage({ data: { id: 1, result: { ok: true } } });
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    const last = new AbortController();
    const reading = runner.check(input, last.signal);
    last.abort();
    worker.onerror();
    await expect(reading).resolves.toBeUndefined();
    expect(runToegoBrowser).not.toHaveBeenCalled();
  } finally { runner.dispose(); vi.unstubAllGlobals(); }
});
