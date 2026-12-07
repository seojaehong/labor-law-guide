import type { ToegoGenre, ToegoResult } from './engine.bundle.mjs';

type Engine = Pick<typeof import('./engine.bundle.mjs'), 'reviewPrivacyStop' | 'runToegoBrowser'>;
export type CheckInput = { text: string; privacyText: string; genre: ToegoGenre; cellLines?: number[] };
export type CheckRequest = { id: number; input: CheckInput };
export type CheckReply = { ready: true; version: string } | { id: number; result: ToegoResult } | { id: number; error: string };

export function checkText(engine: Engine, input: CheckInput): ToegoResult {
  return engine.reviewPrivacyStop(input.privacyText) ?? engine.runToegoBrowser({ text: input.text, genre: input.genre, cellLines: input.cellLines });
}

const STARTUP_TIMEOUT = 5000;
const CHECK_TIMEOUT = 15000;

export function createEditorRunner(engine: Engine, version: string) {
  let worker: Worker | undefined;
  let nextId = 0;
  let running: number | undefined;
  let booting = true;
  let restartOnCheck: 'optional' | 'required' | undefined;
  let replacement = false;
  let disposed = false;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let pending: { request: CheckRequest; signal?: AbortSignal; resolve: (result?: ToegoResult) => void;
    reject: (error: unknown) => void } | undefined;
  let markReady!: () => void;
  const ready = new Promise<void>(resolve => { markReady = resolve; });

  function cancelPending() {
    pending?.resolve();
    pending = undefined;
  }
  function stopWorker() {
    clearTimeout(deadline);
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      worker = undefined;
    }
    running = undefined;
    booting = false;
    markReady();
  }
  function fallback() {
    stopWorker();
    dispatch();
  }
  function replacementFailed() {
    stopWorker();
    const job = pending;
    pending = undefined;
    restartOnCheck = 'required';
    job?.reject(new Error('Review worker could not complete the check'));
  }
  function recoverStaleWorker(mode: 'optional' | 'required' = 'required') {
    stopWorker();
    restartOnCheck = mode;
    dispatch();
  }
  function dispatch() {
    const job = pending;
    if (!job || booting || running !== undefined || disposed) return;
    if (job.signal?.aborted) { cancelPending(); return; }
    if (restartOnCheck) {
      const mode = restartOnCheck;
      restartOnCheck = undefined;
      startWorker(mode);
      return;
    }
    if (worker) {
      running = job.request.id;
      deadline = setTimeout(() => {
        if (running !== job.request.id || disposed) return;
        if (pending?.request.id === running && replacement) replacementFailed();
        else recoverStaleWorker(!job.signal?.aborted && pending?.request.id !== running ? 'optional' : 'required');
      }, CHECK_TIMEOUT);
      try { worker.postMessage(job.request); }
      catch { if (replacement) replacementFailed(); else fallback(); }
      return;
    }
    pending = undefined;
    try { job.resolve(checkText(engine, job.request.input)); }
    catch (error) { job.reject(error); }
  }
  function startWorker(mode?: 'optional' | 'required') {
    replacement = mode !== undefined;
    booting = true;
    try {
      worker = new Worker(`/toego-editor-worker.${version}.js`, { type: 'module' });
      const onFailure = replacement ? replacementFailed : fallback;
      deadline = setTimeout(mode === 'required' ? onFailure : fallback, STARTUP_TIMEOUT);
      worker.onmessage = ({ data }: MessageEvent<CheckReply>) => {
        if ('ready' in data) {
          if (data.version !== version) { onFailure(); return; }
          if (!booting) return;
          clearTimeout(deadline);
          booting = false;
          markReady();
        } else {
          if (data.id !== running || booting) return;
          clearTimeout(deadline);
          running = undefined;
          if (pending?.request.id === data.id) {
            if ('error' in data) pending.reject(new Error(data.error));
            else pending.resolve(data.result);
            pending = undefined;
          }
        }
        dispatch();
      };
      const source = worker;
      worker.onerror = worker.onmessageerror = () => {
        if (worker !== source || disposed) return;
        if (running !== undefined && running !== pending?.request.id) recoverStaleWorker();
        else onFailure();
      };
    } catch { if (replacement) replacementFailed(); else fallback(); }
  }
  startWorker();
  return {
    ready,
    checkSync: (input: CheckInput) => checkText(engine, input),
    check(input: CheckInput, signal?: AbortSignal): Promise<ToegoResult | undefined> {
      if (disposed || signal?.aborted) return Promise.resolve(undefined);
      cancelPending();
      return new Promise((resolve, reject) => {
        signal?.addEventListener('abort', cancelPending, { once: true });
        const cleanup = () => signal?.removeEventListener('abort', cancelPending);
        pending = { request: { id: ++nextId, input }, signal,
          resolve(result) { cleanup(); resolve(result); },
          reject(error) { cleanup(); reject(error); } };
        dispatch();
      });
    },
    dispose() {
      disposed = true;
      cancelPending();
      stopWorker();
    },
  };
}
