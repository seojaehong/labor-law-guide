import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { HwpDocument, initSync } from '@rhwp/core';
import { expect, it, vi } from 'vitest';
import { buildToegoBrowser } from '../../scripts/build-toego-browser.mjs';
import { createBlankHwpx } from '../../scripts/hwp-editor/blank-document.mjs';
import { reviewPrivacyText } from '../../scripts/hwp-editor/review-text';
import { indexParagraphs } from '../../src/lib/hwp/para-index';
import { joinParagraphs, makeReview } from '../../src/lib/toego/editor-review';
import { checkText, createEditorRunner, type CheckInput, type CheckReply } from '../../src/lib/toego/editor-runner';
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

it('opens the blank HWPX, reviews inserted text and preserves it when saved', () => {
  const doc = new HwpDocument(createBlankHwpx());
  let saved: Uint8Array;
  try {
    expect(joinParagraphs(indexParagraphs(doc))).toBe('');
    doc.insertText(0, 0, 0, '문장이다 .');
    const paragraphs = indexParagraphs(doc);
    const review = makeReview(paragraphs, engine.runToegoBrowser({ text: joinParagraphs(paragraphs), genre: 'general' }));
    expect(review.cards).toContainEqual(expect.objectContaining({ piece: '다 .', replacement: '다.' }));
    saved = doc.exportHwpx();
  } finally { doc.free(); }
  const reopened = new HwpDocument(saved);
  try {
    expect(joinParagraphs(indexParagraphs(reopened))).toBe('문장이다 .');
  } finally { reopened.free(); }
});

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
    const after = '교통비 700원';
    const two = '식대 지급액 1,000원, 간식비 지급액 1000원';
    const one = '간식비 지급액 1,000원';
    const privateText = '900101-' + '1234567';
    const long = '가'.repeat(400_001);
    const cases: [string | undefined, string, object | undefined][] = [
      ['식대 1,000원·교통비 500원', after, { total: 2, changes: expect.arrayContaining([
        expect.objectContaining({ kind: 'changed' }), expect.objectContaining({ kind: 'removed' }),
      ]) }],
      [two, one, { total: 1, changes: [{ ambiguous: true, candidates: [
        { side: 'before', value: '1,000원' }, { side: 'before', value: '1000원' },
      ] }] }],
      [one, two, { total: 1, changes: [{ kind: 'added', ambiguous: true, candidates: [
        { side: 'after', value: '1,000원' }, { side: 'after', value: '1000원' },
      ] }] }],
      [after, '', { total: 1, changes: [{ kind: 'removed' }] }],
      ['', after, { total: 1, changes: [{ kind: 'added' }] }],
      [undefined, after, undefined], [after, after, undefined],
      [long, after, { skipped: true }], [after, long, { skipped: true }],
      [privateText, after, undefined], [after, privateText, undefined],
    ];
    for (const [original, text, comparison] of cases) {
      const req = { ...input, original, text };
      worker.postMessage({ id: 19, input: req });
      const [reply] = await once(worker, 'message');
      expect(reply.result).toEqual(checkText(engine, req));
      if (comparison) expect(reply.result.comparison).toMatchObject(comparison);
      else expect(reply.result.comparison).toBeUndefined();
      if (original === privateText || text === privateText) expect(reply.result.error).toBe(stop);
    }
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
      expect(worker.terminate).toHaveBeenCalledOnce();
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
