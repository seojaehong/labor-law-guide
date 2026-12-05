import * as engine from './engine.bundle.mjs';
import { checkText, type CheckRequest, type CheckReply } from './editor-runner';

function reply(message: CheckReply) { self.postMessage(message); }
self.onmessage = ({ data: { id, input } }: MessageEvent<CheckRequest>) => {
  try { reply({ id, result: checkText(engine, input) }); }
  catch { reply({ id, error: 'Editor review failed' }); }
};
// Replaced with the digest of this bundle (including the engine rules) at build time.
reply({ ready: true, version: '__LLG_EDITOR_WORKER_DIGEST__' });
