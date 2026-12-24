// 정답 세트(held-out) 채점기 — 핵심 로직. 의존성 없음(node 내장만).
// 사례 파일은 이 저장소 밖에 둔다(README). 여기에는 채점 방법만 있고 기대값은 없다.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

export const RUNNER_VERSION = '1';
export const REVIEW_STATES = ['needs-review', 'approved', 'rejected'];
const KINDS = ['equals', 'money', 'invalid', 'contains'];

// ── 사례 읽기 ────────────────────────────────────────────────────────────────

function listJson(path) {
  const st = statSync(path);
  if (st.isFile()) return [path];
  const out = [];
  for (const name of readdirSync(path).sort()) {
    if (name.startsWith('.')) continue;
    const p = join(path, name);
    if (statSync(p).isDirectory()) out.push(...listJson(p));
    else if (name.endsWith('.json')) out.push(p);
  }
  return out;
}

function kindOf(e) {
  if (e && typeof e === 'object') {
    if ('invalid' in e) return 'invalid';
    if ('money' in e) return 'money';
    if ('contains' in e) return 'contains';
    if ('equals' in e) return 'equals';
  }
  return null;
}

/** 사례 파일(들)을 읽어 검사하고, 묶음 지문(sha256)을 낸다. 형식이 틀리면 throw. */
export function loadCases(path) {
  const root = resolve(path);
  const files = listJson(root);
  if (!files.length) throw new Error(`사례 파일(.json)이 없습니다: ${root}`);
  const hash = createHash('sha256');
  const cases = [];
  const problems = [];
  for (const f of files) {
    const raw = readFileSync(f, 'utf8');
    const rel = relative(statSync(root).isFile() ? resolve(root, '..') : root, f).split(sep).join('/');
    hash.update(rel).update('\0').update(raw).update('\0');
    let doc;
    try { doc = JSON.parse(raw); } catch (e) { problems.push(`${rel}: JSON 오류 — ${e.message}`); continue; }
    const list = Array.isArray(doc) ? doc : Array.isArray(doc?.cases) ? doc.cases : [doc];
    list.forEach((c, i) => {
      const where = `${rel}#${c?.id ?? i}`;
      if (!c || typeof c !== 'object') return problems.push(`${where}: 사례가 객체가 아닙니다`);
      if (typeof c.id !== 'string' || !c.id) problems.push(`${where}: id 가 없습니다`);
      if (typeof c.tool !== 'string' || !c.tool) problems.push(`${where}: tool 이 없습니다`);
      if (!c.input || typeof c.input !== 'object' || Array.isArray(c.input)) problems.push(`${where}: input 은 객체여야 합니다`);
      if (!Array.isArray(c.expect) || !c.expect.length) problems.push(`${where}: expect 가 비었습니다`);
      else c.expect.forEach((e, j) => {
        const k = kindOf(e);
        if (!k) problems.push(`${where}: expect[${j}] 종류를 모릅니다(${KINDS.join('·')} 중 하나)`);
        if ((k === 'equals' || k === 'contains') && typeof e.path !== 'string') problems.push(`${where}: expect[${j}] 에 path 가 없습니다`);
        if (k === 'money' && !Number.isFinite(e.money)) problems.push(`${where}: expect[${j}].money 는 숫자여야 합니다`);
      });
      const st = c.review?.status ?? 'needs-review';
      if (!REVIEW_STATES.includes(st)) problems.push(`${where}: review.status 는 ${REVIEW_STATES.join('·')} 중 하나`);
      cases.push({ ...c, review: { status: st, ...(c.review ?? {}) }, file: rel });
    });
  }
  const seen = new Set();
  for (const c of cases) {
    if (seen.has(c.id)) problems.push(`id 중복: ${c.id}`);
    seen.add(c.id);
  }
  if (problems.length) throw new Error(`사례 파일 형식 오류 ${problems.length}건\n- ${problems.join('\n- ')}`);
  return { root, files: files.length, cases, sha256: hash.digest('hex') };
}

/** 사례 경로가 저장소 안이면 true — 정답이 코딩 에이전트에게 보이지 않게 하려는 경계. */
export function insideRepo(casesPath, repoRoot) {
  const a = resolve(casesPath) + sep;
  const b = resolve(repoRoot) + sep;
  return a.startsWith(b);
}

// ── 비교 ────────────────────────────────────────────────────────────────────

/** 'result.blocks[0].insurance' 같은 경로로 값을 꺼낸다. 없으면 undefined. */
export function getPath(obj, path) {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[p];
  }
  return cur;
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 본문 글에 금액이 그대로 나오는지(1,234,567원 · 1234567 · −1,000 모두 인정). */
export function moneyAppears(text, won) {
  const norm = String(text).normalize('NFKC').replace(/[−–]/g, '-').replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1');
  const lit = String(Math.abs(won));
  const sign = won < 0 ? '-' : '(?<!-)';
  return new RegExp(`(?<![\\d.])${sign}${lit}(?:\\.0+)?(?![\\d]|\\.\\d)`).test(norm);
}

/** 한 기대값을 검사한다. expected 는 결과에 싣지 않는다(공개 여부는 호출부가 정함). */
export function checkOne(e, res) {
  const k = kindOf(e);
  if (k === 'invalid') {
    const rejected = res.rpcError?.code === -32602;
    return { check: 'invalid', ok: e.invalid ? rejected : !rejected, actual: rejected ? 'rejected' : 'accepted' };
  }
  if (k === 'money') return { check: 'money', ok: moneyAppears(res.text, e.money), actual: null };
  const actual = getPath(res.data, e.path);
  if (k === 'contains') {
    const ok = Array.isArray(actual) ? actual.some((v) => deepEqual(v, e.contains) || (typeof v === 'string' && typeof e.contains === 'string' && v.includes(e.contains)))
      : typeof actual === 'string' && typeof e.contains === 'string' && actual.includes(e.contains);
    return { check: `contains ${e.path}`, ok, actual };
  }
  const tol = Number.isFinite(e.tolerance) ? e.tolerance : 0;
  const ok = typeof e.equals === 'number' && typeof actual === 'number' ? Math.abs(actual - e.equals) <= tol : deepEqual(actual, e.equals);
  return { check: e.path, ok, actual };
}

/** 도구가 사람에게 값을 더 달라고 했거나(needs), 금액을 정하지 못했는지(null·미확정). */
export function asksHuman(res, results) {
  const d = res.data ?? {};
  if (Array.isArray(d.needs) && d.needs.length) return true;
  if (d.result?.status === 'needs-input' || d.status === 'needs-input') return true;
  if (Array.isArray(d.result?.unconfirmed) && d.result.unconfirmed.length) return true;
  return results.some((r) => !r.ok && r.actual === null && r.check !== 'money');
}

/** 사례 하나의 판정: pass · fail · needs-human · error. tool-missing 은 호출 전에 정한다. */
export function judge(c, res) {
  if (res.transportError) return { status: 'error', checks: [], humanNeeded: false, error: res.transportError };
  const expectsRejection = c.expect.every((e) => kindOf(e) === 'invalid' && e.invalid === true);
  const explicitRejection = res.rpcError?.code === -32602;
  // An internal failure or an untyped tool error cannot prove input validation.
  if ((res.rpcError || res.isError || res.data?.ok === false) && !(expectsRejection && explicitRejection)) {
    return { status: 'error', checks: [], humanNeeded: false, error: '도구 오류 또는 판정 불가 응답' };
  }
  const checks = c.expect.map((e) => checkOne(e, res));
  const allOk = checks.every((r) => r.ok);
  const humanNeeded = asksHuman(res, checks);
  const status = humanNeeded ? 'needs-human' : allOk ? 'pass' : 'fail';
  return { status, checks, humanNeeded };
}

// ── 응답 정리 ───────────────────────────────────────────────────────────────

export function normalizeResponse(raw) {
  const blocks = Array.isArray(raw?.content) ? raw.content : [];
  const text = blocks.filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
  let data = {};
  if (raw?.structuredContent && typeof raw.structuredContent === 'object') data = raw.structuredContent;
  else {
    try {
      const p = JSON.parse(text);
      if (p && typeof p === 'object' && !Array.isArray(p)) data = p;
    } catch { /* 본문이 JSON 이 아니면 비워 둔다 */ }
  }
  return { text, data, isError: raw?.isError === true };
}

// ── MCP stdio 연결(SDK 없이 줄 단위 JSON-RPC) ────────────────────────────────

export async function connectStdio(serverPath, { cwd, timeoutMs = 60_000 } = {}) {
  const child = spawn(process.execPath, [serverPath], { cwd, stdio: ['pipe', 'pipe', 'ignore'] });
  const pending = new Map();
  let nextId = 1;
  let buf = '';
  let dead = null;
  const fail = (err) => { dead = err; for (const { reject } of pending.values()) reject(err); pending.clear(); };
  child.on('error', fail);
  child.on('exit', (code) => fail(new Error(`서버가 끝났습니다(code ${code})`)));
  const send = (msg) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.method && msg.id !== undefined) { // 서버가 먼저 묻는 요청(ping 등)
        if (msg.method === 'ping') send({ id: msg.id, result: {} });
        else send({ id: msg.id, error: { code: -32601, message: 'not supported by golden-eval' } });
        continue;
      }
      const p = pending.get(msg.id);
      if (!p) continue;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(Object.assign(new Error(msg.error.message ?? 'rpc error'), { rpc: msg.error }));
      else p.resolve(msg.result);
    }
  });
  const request = (method, params) => new Promise((res, rej) => {
    if (dead) return rej(dead);
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`${method} 응답이 ${timeoutMs}ms 안에 오지 않았습니다`)); }, timeoutMs);
    pending.set(id, { resolve: res, reject: rej, timer });
    send({ id, method, params });
  });
  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'golden-eval', version: RUNNER_VERSION } });
  send({ method: 'notifications/initialized', params: {} });
  return {
    async listTools() {
      const all = [];
      let cursor;
      do {
        const r = await request('tools/list', cursor ? { cursor } : {});
        all.push(...(r.tools ?? []));
        cursor = r.nextCursor;
      } while (cursor);
      return all;
    },
    async callTool(name, args) {
      const t0 = performance.now();
      try {
        const raw = await request('tools/call', { name, arguments: args });
        const ms = performance.now() - t0;
        return { ...normalizeResponse(raw), latencyMs: ms, bytes: Buffer.byteLength(JSON.stringify(raw)) };
      } catch (e) {
        const ms = performance.now() - t0;
        if (e.rpc) return { text: String(e.rpc.message ?? ''), data: {}, isError: true, rpcError: e.rpc, latencyMs: ms, bytes: 0 };
        return { text: '', data: {}, isError: true, transportError: e.message, latencyMs: ms, bytes: 0 };
      }
    },
    close() { child.stdin.end(); child.kill(); },
  };
}

// ── 채점 ────────────────────────────────────────────────────────────────────

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

/**
 * 사례 묶음을 서버에 돌려 성적표를 만든다.
 * reveal=false 면 성적표에 기대값을 싣지 않는다(코딩 에이전트가 로그로 정답을 배우지 못하게).
 */
export async function evaluate({ set, client, reveal = false, onlyApproved = false, tool = null }) {
  const tools = await client.listTools();
  const specChars = Object.fromEntries(tools.map((t) => [t.name, JSON.stringify({ description: t.description, inputSchema: t.inputSchema }).length]));
  const chosen = set.cases.filter((c) => (!onlyApproved || c.review.status === 'approved') && c.review.status !== 'rejected' && (!tool || c.tool === tool));
  const rows = [];
  for (const c of chosen) {
    if (!(c.tool in specChars)) {
      rows.push({ id: c.id, tool: c.tool, review: c.review.status, status: 'tool-missing', humanNeeded: false, checks: [] });
      continue;
    }
    const res = await client.callTool(c.tool, c.input);
    const j = judge(c, res);
    rows.push({
      id: c.id,
      tool: c.tool,
      review: c.review.status,
      status: j.status,
      humanNeeded: j.humanNeeded,
      latencyMs: round(res.latencyMs),
      responseBytes: res.bytes,
      ...(j.error ? { error: j.error } : {}),
      failed: j.checks.filter((r) => !r.ok).map((r, i) => ({
        check: r.check,
        actual: r.actual,
        ...(reveal ? { expected: c.expect[j.checks.indexOf(r)] } : {}),
      })),
      ...(reveal ? { source: c.source ?? null } : {}),
    });
  }
  const count = (pred) => rows.filter(pred).length;
  const summarize = (rs) => {
    const n = rs.length;
    const pass = rs.filter((r) => r.status === 'pass').length;
    const missing = rs.filter((r) => r.status === 'tool-missing').length;
    return {
      cases: n,
      pass,
      fail: rs.filter((r) => r.status === 'fail').length,
      needsHuman: rs.filter((r) => r.status === 'needs-human').length,
      toolMissing: missing,
      error: rs.filter((r) => r.status === 'error').length,
      completionRate: n ? round(pass / n, 3) : null,
      completionRateExcludingMissing: n - missing ? round(pass / (n - missing), 3) : null,
      humanInterventions: rs.filter((r) => r.humanNeeded).length,
    };
  };
  const ran = rows.filter((r) => r.latencyMs !== undefined);
  const byTool = {};
  for (const t of [...new Set(rows.map((r) => r.tool))].sort()) {
    const rs = rows.filter((r) => r.tool === t);
    const rr = rs.filter((r) => r.latencyMs !== undefined);
    byTool[t] = {
      ...summarize(rs),
      specChars: specChars[t] ?? null,
      avgLatencyMs: rr.length ? round(rr.reduce((s, r) => s + r.latencyMs, 0) / rr.length) : null,
      avgResponseBytes: rr.length ? Math.round(rr.reduce((s, r) => s + r.responseBytes, 0) / rr.length) : null,
    };
  }
  return {
    runner: `golden-eval v${RUNNER_VERSION}`,
    generatedAt: new Date().toISOString(),
    caseSet: { files: set.files, cases: set.cases.length, scored: rows.length, sha256: set.sha256 },
    totals: {
      ...summarize(rows),
      approved: count((r) => r.review === 'approved'),
      needsReview: count((r) => r.review === 'needs-review'),
    },
    approvedOnly: summarize(rows.filter((r) => r.review === 'approved')),
    cost: {
      callsPerCase: 1,
      avgLatencyMs: ran.length ? round(ran.reduce((s, r) => s + r.latencyMs, 0) / ran.length) : null,
      totalResponseBytes: ran.reduce((s, r) => s + r.responseBytes, 0),
      allToolsSpecChars: Object.values(specChars).reduce((s, n) => s + n, 0),
      toolCount: tools.length,
      llmTokens: null,
      llmTokensNote: '도구를 직접 부르는 방식이라 모델 토큰 비용은 아직 재지 않습니다(README 「아직 못 재는 것」).',
    },
    byTool,
    cases: rows,
  };
}
