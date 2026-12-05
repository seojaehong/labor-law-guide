import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { expect, it, vi } from 'vitest';
import { buildToegoBrowser } from '../../scripts/build-toego-browser.mjs';
import { joinParagraphs, makeReview } from '../../src/lib/toego/editor-review';
import { checkText, createEditorRunner, type CheckInput, type CheckReply } from '../../src/lib/toego/editor-runner';
import * as engine from '../../src/lib/toego/entry.mjs';

const rows = [
  { text: '😀 끝이다 .', controls: 0, loc: { section: 0, para: 1, path: [] } },
  { text: '잠재력을 잠금 해제한다.\r\n😀 끝이다 .', controls: 0, loc: { section: 1, para: 3,
    path: [{ controlIndex: 1, cellIndex: 2, cellParaIndex: 0 }] } },
];
const input: CheckInput = { text: joinParagraphs(rows), privacyText: '', genre: 'general' };

it('issues identical cards, cell locations and privacy stops across the actual bundled worker boundary', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'toego-worker-'));
  let worker: Worker | undefined;
  try {
    const out = join(dir, 'worker.mjs');
    await buildToegoBrowser({ out, worker: true });
    const shim = `import { parentPort } from 'node:worker_threads';
      globalThis.self = globalThis;
      self.postMessage = msg => parentPort.postMessage(msg);
      parentPort.on('message', data => self.onmessage({ data }));\n`;
    worker = new Worker(new URL('data:text/javascript;base64,' + Buffer.from(shim + readFileSync(out, 'utf8')).toString('base64')));
    expect(await once(worker, 'message')).toEqual([{ ready: true }]);
    for (const privacyText of ['', '머리말 900101-' + '1234567']) {
      const req = { ...input, privacyText };
      const expected = checkText(engine, req);
      worker.postMessage({ id: 17, input: req });
      const [reply] = await once(worker, 'message');
      expect(reply).toEqual({ id: 17, result: expected });
      expect(makeReview(rows, reply.result)).toEqual(makeReview(rows, expected));
      if (!privacyText) expect(makeReview(rows, expected).cards.at(-1)?.target?.loc).toEqual(rows[1].loc);
    }
  } finally {
    await worker?.terminate();
    rmSync(dir, { recursive: true, force: true });
  }
});

it('runs the same review on the main thread when workers are unavailable', async () => {
  vi.stubGlobal('Worker', undefined);
  const runner = createEditorRunner(engine);
  try {
    await runner.ready;
    expect(await runner.check(input)).toEqual(checkText(engine, input));
  } finally { runner.dispose(); vi.unstubAllGlobals(); }
});

it('coalesces pending input and falls back on a worker load or transport error', async () => {
  const worker = {
    onmessage: (_event: { data: CheckReply }) => {},
    onerror: () => {},
    postMessage: vi.fn(), terminate: vi.fn(),
  };
  vi.stubGlobal('Worker', class { constructor() { return worker; } });
  const runner = createEditorRunner(engine);
  try {
    worker.onmessage({ data: { ready: true } });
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
    expect(await last).toEqual(checkText(engine, lastInput));
    expect(worker.terminate).toHaveBeenCalledOnce();
  } finally { runner.dispose(); vi.unstubAllGlobals(); }
});
