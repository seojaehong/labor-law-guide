// 원격 k-labor: /api/mcp/mcp. 무인증 공개 끝점이며 입력은 서버로 전송되지만 저장하지 않는다.
// 긴급 차단은 K_LABOR_REMOTE_ENABLED=false.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { observeRemoteResults, registerRemote, REMOTE_TOOLS } from '../../../../../tools/k-labor/remote.mjs';
import { registerSanction, sanctionTools } from '../../../../../tools/k-labor/groups/sanction.mjs';
import { fetchSanctionCases } from '@/lib/sanction-cases';
import { sanctionAuthorized } from '@/lib/sanction-token';
import pkg from '../../../../../tools/k-labor/package.json';
import { extractIp } from '@/lib/client-ip';
import { withToolUsage, type UsageCode } from '@/lib/usage/server';
import { MAX_MCP_BODY_BYTES, MAX_MCP_TOOL_ELEMENTS, createMcpIpLimiter, mcpError, readMcpJson } from '@/lib/mcp/request-boundary';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// 선호 리전일 뿐 보장이 아니다. 실제 리전은 배포 후 응답 헤더 x-vercel-id 로 확인한다.
// 261212 실측: vercel.json regions 가 sin1 일 때 이 값은 무시되고 sin1 에서 돌았다. 프로젝트 기본을 icn1 로 맞춘다.
export const preferredRegion = 'icn1';
export const maxDuration = 60;

const retryAfterSeconds = createMcpIpLimiter();
const publicTools = new Set<string>(REMOTE_TOOLS);
const registeredTools = new Set<string>([...REMOTE_TOOLS, ...sanctionTools, 'mcp']);

export async function POST(request: Request) {
  if (new URL(request.url).pathname !== '/api/mcp/mcp') {
    return mcpError(404, -32000, 'Not found');
  }
  const usageOptions = { startedAt: performance.now(), signal: request.signal, registeredMcpTools: registeredTools };
  function recordRejection(response: Response, code: UsageCode) {
    return withToolUsage('mcp', 'mcp', async (usage) => {
      usage.setOutcome(code === 'rate_limited' ? 'limited' : 'error', code);
      return response;
    }, usageOptions);
  }
  if (process.env.K_LABOR_REMOTE_ENABLED === 'false') {
    return recordRejection(mcpError(503, -32000, 'Remote MCP is not enabled'), 'blocked');
  }
  const ip = extractIp(request);
  const wait = ip === 'unknown' ? null : retryAfterSeconds(ip);
  if (wait !== null) {
    // Preserve the rate limit before any body read. The tool name is unknown.
    const limited = mcpError(429, -32000, 'Too many requests');
    limited.headers.set('retry-after', String(wait));
    return recordRejection(limited, 'rate_limited');
  }
  const parsed = await readMcpJson(request);
  if (parsed.response) return recordRejection(parsed.response, parsed.parseFailed ? 'parse_failed' : 'invalid_request');
  const data = parsed.data;
  let authorized: boolean;
  try {
    authorized = sanctionAuthorized(request);
  } catch {
    return recordRejection(mcpError(500, -32603, 'Internal error'), 'internal_error');
  }
  if (!data || typeof data !== 'object' || !('method' in data) || data.method !== 'tools/call' || !('id' in data)) {
    const response = await dispatch(request, data, authorized);
    return response.ok ? response : recordRejection(response, response.status >= 500 ? 'internal_error' : 'invalid_request');
  }
  const params = 'params' in data ? data.params : undefined;
  const name = params && typeof params === 'object' && 'name' in params ? params.name : undefined;
  const allowed = typeof name === 'string' && (publicTools.has(name) || (authorized && sanctionTools.includes(name)));
  return withToolUsage(allowed ? name : 'mcp', 'mcp', async (usage) => {
    // The SDK can return HTTP 200 when it rejects a call before the handler.
    let failure: UsageCode | null = 'invalid_request';
    const response = await dispatch(request, data, authorized, (code) => { failure = code; });
    if (response.ok && failure) usage.setOutcome('error', failure);
    return response;
  }, usageOptions);
}

async function dispatch(request: Request, data: unknown, authorized: boolean, onResult?: (code: UsageCode | null) => void) {
  // 요청마다 분리한다. SDK의 입력 요소 상한은 기본값이 무제한이므로 반드시 지정한다.
  const server = new McpServer(
    { name: 'k-labor', version: pkg.version },
    {
      maxToolInputElements: MAX_MCP_TOOL_ELEMENTS,
      instructions: '원격 노동 계산·계약서 점검 도구입니다. 입력은 서버로 전송되지만 저장하지 않습니다.',
    },
  );
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    // parsedBody 경로에서는 SDK의 바이트 검사가 생략되므로 위 readMcpJson이 먼저 검사한다.
    maxRequestBodySize: MAX_MCP_BODY_BYTES,
  });
  try {
    const registry = onResult ? observeRemoteResults(server, onResult) : server;
    registerRemote(registry);
    // 양정 사례는 1차에 우리만 — 토큰이 맞을 때만 등록한다(REMOTE_TOOLS 밖).
    if (authorized) registerSanction(registry, { fetchCases: fetchSanctionCases });
    await server.connect(transport);
    const response = await transport.handleRequest(request, { parsedBody: data });
    response.headers.set('cache-control', 'no-store');
    return response;
  } catch {
    return mcpError(500, -32603, 'Internal error');
  } finally {
    // JSON 응답만 사용하므로 응답 완료 뒤 SSE/세션을 남기지 않는다.
    await server.close();
  }
}

function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { Allow: 'POST', 'cache-control': 'no-store' } });
}

export { methodNotAllowed as GET, methodNotAllowed as DELETE };
