import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { longIds, longInput } from './long-inputs.mjs';

// Count selected scanner visits in a separate process. Keep all probes out of the timed engine.
function loadEngine(root, instrument) {
  const visits = { chars: 0, tokens: 0, cells: 0 };
  globalThis.toegoVisits = visits;
  globalThis.toegoFindName = (text, name, from = 0) => {
    const at = text.indexOf(name, from);
    visits.chars += (at < 0 ? text.length : at + name.length) - from;
    return at;
  };
  registerHooks({
    load(url, context, next) {
      if (url.endsWith('.json')) return next(url, { ...context, importAttributes: { type: 'json' } });
      const mod = next(url, context);
      if (!instrument || !url.endsWith('.mjs')) return mod;
      let source = String(mod.source);
      function insert(anchor, code) {
        assert.equal(source.split(anchor).length, 2, 'Stale measurement probe: ' + anchor);
        source = source.replace(anchor, () => code + anchor);
      }
      function probe(anchor, field) {
        insert(anchor, 'globalThis.toegoVisits.' + field + '++; ');
      }
      if (url.endsWith('/norms.mjs')) {
        probe('const q = last.get(line[i]);', 'chars');
        probe('const w = m[1];', 'tokens');
        probe('const value = cell[0];', 'cells');
      } else if (url.endsWith('/table-boundaries.mjs')) {
        probe('const ch = line[i];', 'chars');
        if (source.includes('function plainTable(')) {
          insert('const text = line.slice(start, end);', 'globalThis.toegoVisits.chars += end - start; globalThis.toegoVisits.cells++; ');
        }
        if (source.includes('slashes = slashRun.lastIndex - i;'))
          insert('slashes = slashRun.lastIndex - i;', 'globalThis.toegoVisits.chars += slashRun.lastIndex - i - 1; ');
        probe("const separator = text.indexOf('이상,');", 'cells');
      } else if (url.endsWith('/preserve.mjs')) {
        insert('const head = ENUM_HEAD.exec(u.raw)', 'globalThis.toegoVisits.chars += u.raw.length; ');
        probe('const len = m[0].trimEnd().length;', 'tokens');
        probe('const key = sb[k].key;', 'tokens');
        probe('const l = q.get(t.key);', 'tokens');
        if (source.includes('function amountNames(')) {
          probe('const gap = unit.raw.slice(end, t.start);', 'tokens');
          insert('const prose = raw.slice(cursor, start)', 'globalThis.toegoVisits.chars += start - cursor; ');
          insert('chunks.push(raw.slice(cursor)', 'globalThis.toegoVisits.chars += raw.length - cursor; ');
          const scan = 'let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)';
          assert.ok(source.includes(scan));
          source = source.replace(scan, 'let at = globalThis.toegoFindName(text, name); at >= 0; at = globalThis.toegoFindName(text, name, at + 1)');
        }
      } else return mod;
      return { ...mod, source };
    },
  });
  return { visits, load: file => import(pathToFileURL(resolve(root, 'tools/k-labor/lib/prose', file))) };
}

const cpuMs = start => {
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
};
async function measure(root, tool, id, mode) {
  const { load, visits } = loadEngine(root, mode === 'visits');
  const { before, after } = longInput(id);
  assert.ok(before.length <= 400000 && after.length <= 400000);
  const norms = tool === 'T2';
  const engine = await load(norms ? 'norms.mjs' : 'preserve.mjs');
  const run = norms ? () => engine.checkNorms(before, { checks: ['comma'] }).comma
    : () => engine.checkRewrite(before, after).items.numbers;
  const wall = performance.now();
  const result = run();
  const firstWallMs = performance.now() - wall;
  const peakMiB = process.resourceUsage().maxRSS / 1024;
  const digest = createHash('sha256').update(JSON.stringify(result)).digest('hex');
  if (mode === 'visits') return { visits, digest };
  if (mode === 'memory') {
    // Both revisions perform exactly five calls, independent of throughput.
    for (let i = 1; i < 5; i++) run();
    return { peakMiB, fiveCallPeakMiB: process.resourceUsage().maxRSS / 1024, digest };
  }
  const output = {
    total: norms ? result.counts.A + result.counts.B : result.total ?? result.changes.length,
    shown: (norms ? result.hits : result.changes).length,
    candidates: (result.changes ?? []).reduce((n, c) => n + (c.candidates?.length ?? 0), 0),
    truncated: result.truncated === true,
  };
  const warmup = process.cpuUsage();
  do { run(); } while (cpuMs(warmup) < 600);
  const samples = [];
  for (let trial = 0; trial < 5; trial++) {
    let n = 0;
    const start = process.cpuUsage();
    do { run(); n++; } while (cpuMs(start) < 350);
    samples.push(cpuMs(start) / n);
  }
  const cpu = [...samples].sort((a, b) => a - b)[2];
  return { cpu, samples, firstWallMs, output, digest, length: [before.length, after.length] };
}

const args = process.argv.slice(2);
if (args[0] === '--child') {
  console.log(JSON.stringify(await measure(...args.slice(1))));
} else {
  const [baseline, candidate, out] = args;
  assert.ok(baseline && candidate && out, 'Usage: node long-measure.mjs baseline candidate output.json [case ...]');
  function sourceHashes(root) {
    return Object.fromEntries(['norms.mjs', 'preserve.mjs', 'table-boundaries.mjs'].map(file => {
      const path = resolve(root, 'tools/k-labor/lib/prose', file);
      return [file, existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null];
    }));
  }
  const sources = { baseline: sourceHashes(baseline), candidate: sourceHashes(candidate) };
  const rows = [];
  for (const id of args.slice(3).length ? args.slice(3) : longIds) {
    for (const tool of ['T2', 'T1']) {
      const row = { id, tool };
      for (const [version, root] of Object.entries({ baseline, candidate })) {
        const child = mode => JSON.parse(execFileSync(process.execPath, [
          fileURLToPath(import.meta.url), '--child', root, tool, id, mode,
        ], { encoding: 'utf8', windowsHide: true, timeout: 180000 }));
        const measured = child('time');
        const counted = child('visits');
        const memory = child('memory');
        assert.equal(measured.digest, counted.digest);
        assert.equal(measured.digest, memory.digest);
        row[version] = { ...measured, ...memory, visits: counted.visits };
      }
      const a = row.baseline, b = row.candidate;
      row.ratio = b.cpu / a.cpu;
      const memoryOK = ['peakMiB', 'fiveCallPeakMiB'].every(k => b[k] <= 1.5 * a[k] || b[k] - a[k] <= 32);
      row.pass = row.ratio <= 2 && memoryOK
        && (tool === 'T2' ? b.firstWallMs < 3000 : b.cpu < 8000);
      rows.push(row);
      console.log(id, tool, row.ratio.toFixed(2), row.pass ? 'PASS' : 'FAIL');
      assert.deepEqual({ baseline: sourceHashes(baseline), candidate: sourceHashes(candidate) }, sources);
      writeFileSync(out, JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, sources, rows }, null, 2));
    }
  }
  if (rows.some(r => !r.pass)) process.exitCode = 1;
}
