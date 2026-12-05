import type { ToegoGenre, ToegoResult } from './engine.bundle.mjs';

type Engine = Pick<typeof import('./engine.bundle.mjs'), 'reviewPrivacyStop' | 'runToegoBrowser'>;
export type CheckInput = { text: string; privacyText: string; genre: ToegoGenre };
export type CheckRequest = { id: number; input: CheckInput };
export type CheckReply = { ready: true } | { id: number; result: ToegoResult } | { id: number; error: string };

export function checkText(engine: Engine, input: CheckInput): ToegoResult {
  return engine.reviewPrivacyStop(input.privacyText) ?? engine.runToegoBrowser({ text: input.text, genre: input.genre });
}

export function createEditorRunner(engine: Engine) {
  let worker: Worker | undefined;
  let nextId = 0;
  let running = false;
  let disposed = false;
  let pending: { request: CheckRequest; resolve: (result?: ToegoResult) => void; reject: (error: Error) => void } | undefined;

  function dispatch() {
    if (!pending || running) return;
    if (worker) {
      try {
        worker.postMessage(pending.request);
        running = true;
        return;
      } catch { stopWorker(); }
    }
    const job = pending;
    pending = undefined;
    try { job.resolve(checkText(engine, job.request.input)); }
    catch (e) { job.reject(e instanceof Error ? e : new Error(String(e))); }
  }
  function stopWorker() {
    worker?.terminate();
    worker = undefined;
    running = false;
  }
  let markReady!: () => void;
  const ready = new Promise<void>(resolve => { markReady = resolve; });
  try {
    worker = new Worker('/toego-editor-worker.js', { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<CheckReply>) => {
      if ('ready' in data) { markReady(); return; }
      running = false;
      if (pending?.request.id === data.id) {
        if ('error' in data) pending.reject(new Error(data.error));
        else pending.resolve(data.result);
        pending = undefined;
      }
      dispatch();
    };
    worker.onerror = worker.onmessageerror = () => { stopWorker(); markReady(); dispatch(); };
  } catch { markReady(); }
  return {
    ready,
    check(input: CheckInput): Promise<ToegoResult | undefined> {
      if (disposed) return Promise.resolve(undefined);
      pending?.resolve(undefined);
      return new Promise((resolve, reject) => {
        pending = { request: { id: ++nextId, input }, resolve, reject };
        dispatch();
      });
    },
    dispose() {
      disposed = true;
      stopWorker();
      pending?.resolve(undefined);
      pending = undefined;
      markReady();
    },
  };
}
