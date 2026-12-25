import { after } from 'next/server';

export type UsageResult = 'ok' | 'error' | 'limited';
const codes = ['invalid_request', 'rate_limited', 'upstream_failed', 'internal_error', 'not_configured', 'blocked', 'parse_failed', 'cancelled'] as const;
export type UsageCode = typeof codes[number];
type PathKind = 'web-api' | 'mcp';
type Outcome = { result: UsageResult; code?: UsageCode };
export type UsageContext = {
  setTool(id: string): void;
  setOutcome(result: UsageResult, code?: UsageCode): void;
};

// Dispatchers may receive arbitrary names. Only allow application-owned identifiers.
const webTools = new Set([
  'calc-dispatch', 'check_min_wage', 'calc_ordinary_wage', 'calc_overtime', 'calc_severance',
  'lookup_law_article', 'branch-directory', 'workplace', 'contract-check-extract',
  'ordinary-wage-context', 'rules-review-ocr', 'severance-context', 'work-rules-precise',
  'work-rules-precise-feedback', 'a2a-search', 'analyze', 'harassment', 'sanction',
  'chat', 'cases', 'search', 'sanction-cases', 'pkb-search', 'faq-search',
  'search_blog', 'suggest_case_analyzer', 'chat-tool-dispatch', 'precedent-text', 'toego-server',
]);
const mcpBoundary = new Set(['mcp']);

let writeWarningShown = false;
function reportUnavailable() {
  if (!writeWarningShown) {
    writeWarningShown = true;
    console.warn('[tool-usage] write unavailable');
  }
}

type UsageRow = {
  tool_id: string;
  path_kind: PathKind | 'browser';
  result: UsageResult;
  error_code: UsageCode | null;
  duration_ms: number;
  created_at: string;
};

async function persist(row: UsageRow) {
  try {
    const { supabaseAdmin } = await import('@/lib/supabase-server');
    if (!supabaseAdmin) return reportUnavailable();
    const { error } = await supabaseAdmin.from('tool_usage_events').insert(row)
      .abortSignal(AbortSignal.timeout(1500));
    if (error) reportUnavailable();
  } catch {
    reportUnavailable();
  }
}

/** 브라우저에서 끝난 일을 센다. 이름은 부르는 쪽이 정해진 목록으로 거른 뒤 넘긴다. */
export function recordBrowserUsage(toolId: string, failure?: Exclude<UsageCode, 'rate_limited'>) {
  return persist({
    tool_id: toolId, path_kind: 'browser', result: failure ? 'error' : 'ok',
    error_code: failure ?? null, duration_ms: 0, created_at: new Date().toISOString(),
  });
}

type UsageOptions = { registeredMcpTools?: ReadonlySet<string>; signal?: AbortSignal; startedAt?: number };

export function startToolUsage(toolId: string, path: PathKind, options: UsageOptions = {}) {
  const { registeredMcpTools = mcpBoundary, signal } = options;
  const allowed = path === 'mcp' ? registeredMcpTools : webTools;
  let tool = allowed.has(toolId) ? toolId : (path === 'mcp' ? 'mcp' : 'calc-dispatch');
  const start = options.startedAt ?? performance.now();
  let outcome: Outcome = { result: 'ok' };
  let complete: ((row: UsageRow) => void) | undefined;
  if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    // Register in the request context, including for handlers that finish in a stream callback.
    const terminal = new Promise<UsageRow>((resolve) => { complete = resolve; });
    try {
      after(async () => { await persist(await terminal); });
    } catch {
      complete = undefined;
      reportUnavailable();
    }
  }
  const onAbort = () => usage.finish('error', 'cancelled');
  const usage = {
    setTool(id: string) { if (allowed.has(id)) tool = id; },
    setOutcome(result: UsageResult, code?: UsageCode) { outcome = { result, code }; },
    finish(result = outcome.result, code = outcome.code) {
      if (!complete) return;
      signal?.removeEventListener('abort', onAbort);
      const safeResult = result === 'ok' || result === 'limited' ? result : 'error';
      complete({
        tool_id: tool, path_kind: path, result: safeResult,
        error_code: safeResult === 'ok' ? null : safeResult === 'limited' ? 'rate_limited'
          : code && code !== 'rate_limited' && codes.includes(code) ? code : 'internal_error',
        duration_ms: Math.round(Math.max(0, performance.now() - start)),
        created_at: new Date().toISOString(),
      });
      complete = undefined;
    },
  };
  if (complete && signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  return usage;
}

function httpOutcome(status: number): Outcome | undefined {
  if (status === 429) return { result: 'limited', code: 'rate_limited' };
  if (status === 401 || status === 403) return { result: 'error', code: 'blocked' };
  if (status >= 500) return { result: 'error', code: 'internal_error' };
  if (status >= 400) return { result: 'error', code: 'invalid_request' };
}

export async function withToolUsage<T>(
  toolId: string, path: PathKind, run: (usage: UsageContext) => Promise<T>,
  options: UsageOptions = {},
): Promise<T> {
  const usage = startToolUsage(toolId, path, options);
  let explicitOutcome = false;
  try {
    const value = await run({
      setTool: usage.setTool,
      setOutcome(result, code) { explicitOutcome = true; usage.setOutcome(result, code); },
    });
    if (!explicitOutcome && value instanceof Response) {
      const outcome = httpOutcome(value.status);
      if (outcome) usage.setOutcome(outcome.result, outcome.code);
    }
    return value;
  } catch (error) {
    usage.setOutcome('error', 'internal_error');
    throw error;
  } finally {
    usage.finish();
  }
}
