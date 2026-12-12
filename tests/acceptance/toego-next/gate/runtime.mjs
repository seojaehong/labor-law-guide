import { execFileSync, fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

export const BASELINE_COMMIT = '1bcb6f0fa0d87aca59a3f3ee2080c18d74132f5e';
export const BASELINE_ROOT = 'D:/Users/iceam/dev/_wt/toego-baseline-1bcb6f0f';

function verifyRoot(root, baseline) {
  const git = (...args) => execFileSync('git', ['--no-optional-locks', '-c', 'safe.directory=' + root.replaceAll('\\', '/'), '-C', root, ...args], {
    encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024,
  });
  if (realpathSync(git('rev-parse', '--show-toplevel').trim()) !== root) {
    throw new Error(`Expected the Git worktree root: ${root}`);
  }
  const commit = git('rev-parse', '--verify', 'HEAD').trim();
  if (!baseline) return { commit, mode: 'candidate' };
  if (commit !== BASELINE_COMMIT) throw new Error(`Unexpected baseline commit ${commit}`);
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD').trim();
  if (branch !== 'HEAD') throw new Error('Baseline must have detached HEAD');

  const status = git('status', '--porcelain=v1', '--untracked-files=all', '-z');
  const installLogs = {};
  for (const entry of status.split('\0').filter(Boolean)) {
    if (entry === '?? ci.err') {
      installLogs['ci.err'] = createHash('sha256').update(readFileSync(resolve(root,'ci.err'))).digest('hex');
      continue;
    }
    throw new Error(`Unexpected baseline worktree change: ${entry}`);
  }
  return { commit, installLogs, mode: 'detached-source-clean' };
}

export async function openRuntime(rootPath, { baseline = false } = {}) {
  const root = realpathSync(resolve(rootPath));
  const checkout = verifyRoot(root, baseline);
  const child = fork(new URL('./runtime-child.mjs', import.meta.url), [], {
    cwd: root, execArgv: [], windowsHide: true,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'], serialization: 'advanced',
  });
  const pending = new Map();
  let sequence = 0;
  let failure;
  const rejectAll = error => {
    failure = error;
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  child.on('error', rejectAll);
  child.on('exit', (code, signal) => rejectAll(new Error(`Runtime exited (${code ?? signal}): ${root}`)));
  child.on('message', ({ id, result, error }) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error));
    else request.resolve(result);
  });
  const send = (method, rows) => new Promise((fulfill, reject) => {
    if (failure) return reject(failure);
    const id = ++sequence;
    pending.set(id, { resolve: fulfill, reject });
    child.send({ id, method, rows }, error => {
      if (error) { pending.delete(id); reject(error); }
    });
  });
  try {
    const provenance = { ...checkout, ...await send('init') };
    const invokeBatch = rows => send('batch', rows);
    return {
      provenance, invokeBatch,
      invoke: async (tool, args) => (await invokeBatch([{ tool, args }]))[0],
      close: async () => {
        if (child.connected) {
          try { await send('close'); } finally { if (child.connected) child.disconnect(); }
        }
      },
    };
  } catch (error) {
    child.kill();
    throw error;
  }
}
