// 원격 k-labor: /api/mcp/mcp. 무인증 공개 끝점이며 입력은 서버로 전송된다. 공개 Office는 합성 표본·작은 시험용 서식 전용.
// 긴급 차단은 K_LABOR_REMOTE_ENABLED=false.
// /api/mcp/files: 같은 도구 + 고객 파일 도구(올림·읽기·고치기·링크). 로그인(OAuth) 필수 — 토큰이 없으면 401 과 함께
//   WWW-Authenticate 로 로그인 위치를 알려 주고, 클라이언트(Claude 등)가 연결할 때 로그인 화면을 띄운다.
//   환경변수가 다 있을 때만 켜진다(src/lib/mcp/doc-files.ts). 없으면 404 — 지금 동작 그대로.
// 상위 진입점 보기: /api/mcp/hub 또는 두 주소 뒤에 ?view=hub — 공개 도구 37개를 진입점 3개(labor_calc·labor_check·labor_office)로 묶어
//   도구 목록 토큰을 줄인다(tools/k-labor/hub.mjs). 예전 낱개 이름으로 온 호출도 진입점으로 바꿔 그대로 돈다. 기본 보기는 지금 그대로.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { observeRemoteResults, registerRemote, REMOTE_TOOLS } from '../../../../../tools/k-labor/remote.mjs';
import { HUB_TOOLS, registerRemoteHub, rewriteLegacyCall } from '../../../../../tools/k-labor/hub.mjs';
import { registerSanction, sanctionTools } from '../../../../../tools/k-labor/groups/sanction.mjs';
import { fetchSanctionCases } from '@/lib/sanction-cases';
import { sanctionAuthorized } from '@/lib/sanction-token';
import pkg from '../../../../../tools/k-labor/package.json';
import { extractIp } from '@/lib/client-ip';
import { withToolUsage, type UsageCode } from '@/lib/usage/server';
import { MAX_MCP_BODY_BYTES, MAX_MCP_TOOL_ELEMENTS, createMcpIpLimiter, mcpError, readMcpJson } from '@/lib/mcp/request-boundary';
import { registerRemoteFiles, remoteFilesTools } from '../../../../../tools/k-labor/lib/remote-files.mjs';
import { docFilesConfig, noteOidcToken, type DocFilesConfig } from '@/lib/mcp/doc-files';
import { accessTokenClaims, verifyAccessToken, wwwAuthenticate } from '@/lib/mcp/oauth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// 선호 리전일 뿐 보장이 아니다. 실제 리전은 배포 후 응답/플랫폼 설정으로 확인한다.
export const preferredRegion = 'icn1';
export const maxDuration = 60;

const retryAfterSeconds = createMcpIpLimiter();
const publicTools = new Set<string>(REMOTE_TOOLS);
const hubTools = new Set<string>(HUB_TOOLS);
const registeredTools = new Set<string>([...REMOTE_TOOLS, ...HUB_TOOLS, ...sanctionTools, ...remoteFilesTools, 'mcp']);
const fileTools = new Set<string>(remoteFilesTools);

// clientName = 앱이 로그인(동적 등록) 때 밝힌 이름. 쪽 그림을 보여 주는 방식 고르기에만 쓴다(tools/k-labor/lib/agent-display.mjs).
type Files = { cfg: DocFilesConfig; sub: string; clientName?: string };

export async function POST(request: Request) {
  const url = new URL(request.url);
  const path = url.pathname;
  const hub = path === '/api/mcp/hub' || url.searchParams.get('view') === 'hub';
  let files: Files | null = null;
  if (path === '/api/mcp/files') {
    const cfg = docFilesConfig();
    if (!cfg) return mcpError(404, -32000, 'Not found');
    const claims = accessTokenClaims(cfg.oauth, request.headers.get('authorization'));
    if (!claims) {
      const res = mcpError(401, -32001, 'Login required');
      res.headers.set('www-authenticate', wwwAuthenticate(cfg.oauth, request.headers.has('authorization') ? 'invalid_token' : undefined));
      return res;
    }
    noteOidcToken(request);
    files = { cfg, sub: claims.sub, clientName: claims.clientName };
  } else if (path !== '/api/mcp/mcp' && path !== '/api/mcp/hub') {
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
    const response = await dispatch(request, data, authorized, files, hub);
    return response.ok ? response : recordRejection(response, response.status >= 500 ? 'internal_error' : 'invalid_request');
  }
  // 상위 진입점 보기에서 예전 낱개 이름으로 온 호출은 진입점 호출로 바꾼다
  const rewritten = hub && 'params' in data ? rewriteLegacyCall(data.params) : null;
  const body = rewritten ? Object.assign({}, data, { params: rewritten }) : data;
  const params = 'params' in body ? body.params : undefined;
  const name = params && typeof params === 'object' && 'name' in params ? params.name : undefined;
  const allowed = typeof name === 'string' && ((hub ? hubTools.has(name) : publicTools.has(name)) || (authorized && sanctionTools.includes(name)) || (files !== null && fileTools.has(name)));
  // 진입점 호출은 안쪽 도구 이름으로 센다 — 낱개 보기와 같은 표에서 도구별 호출 수를 비교하게
  const inner = allowed && hubTools.has(name as string) ? innerToolName(params) : undefined;
  return withToolUsage(inner ?? (allowed ? name as string : 'mcp'), 'mcp', async (usage) => {
    // The SDK can return HTTP 200 when it rejects a call before the handler.
    let failure: UsageCode | null = 'invalid_request';
    const response = await dispatch(request, body, authorized, files, hub, (code) => { failure = code; });
    if (response.ok && failure) usage.setOutcome('error', failure);
    return response;
  }, usageOptions);
}

function innerToolName(params: unknown) {
  const args = params && typeof params === 'object' && 'arguments' in params ? params.arguments : undefined;
  const tool = args && typeof args === 'object' && 'tool' in args ? args.tool : undefined;
  return typeof tool === 'string' && publicTools.has(tool) ? tool : undefined;
}

async function dispatch(request: Request, data: unknown, authorized: boolean, files: Files | null, hub: boolean, onResult?: (code: UsageCode | null) => void) {
  // 요청마다 분리한다. SDK의 입력 요소 상한은 기본값이 무제한이므로 반드시 지정한다.
  const server = new McpServer(
    { name: 'k-labor', version: pkg.version },
    {
      maxToolInputElements: MAX_MCP_TOOL_ELEMENTS,
      instructions: files
        ? '원격 노동 계산·계약서 점검 도구와 문서 도구입니다. 문서는 doc_upload_link 로 받은 링크에 올린 뒤 fileId 로 읽고 고칩니다. ' +
          'doc_preview 는 쪽 그림을 앱에 맞춰(대화 안 뷰어·그림·편집기 링크) 보여 줍니다. 올린 파일은 서울 리전 비공개 저장소에 로그인한 사람별로 두고, 1시간이 지나면 지우기 시작해 늦어도 하루 안에 모두 지웁니다.'
        : '원격 노동 계산·계약서 점검 도구입니다. 입력은 서버로 전송됩니다. 공개 Office는 합성 표본·작은 시험용 서식 전용이며 고객 문서·개인정보는 보내지 마세요.',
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
    if (hub) registerRemoteHub(registry);
    else registerRemote(registry);
    // 양정 사례는 1차에 우리만 — 토큰이 맞을 때만 등록한다(REMOTE_TOOLS 밖).
    if (authorized) registerSanction(registry, { fetchCases: fetchSanctionCases });
    // 고객 파일 도구는 로그인한 /api/mcp/files 에만 — 저장 칸은 로그인 식별자로 나뉜다.
    if (files) {
      const { cfg, sub, clientName } = files;
      registerRemoteFiles(registry, {
        storage: cfg.storage, runJob: cfg.runJob, siteUrl: cfg.siteUrl, sub: () => sub,
        // 대화 안 뷰어(ui://) 화면은 진짜 서버에 등록한다 — registry 는 도구만 중계한다
        resources: server, clientName: () => clientName,
      });
    }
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

function methodNotAllowed(request?: Request) {
  // 로그인 경로는 GET 에도 401 과 로그인 위치를 준다 — 클라이언트가 연결을 시험할 때 로그인을 알게.
  if (request && new URL(request.url).pathname === '/api/mcp/files') {
    const cfg = docFilesConfig();
    if (cfg && !verifyAccessToken(cfg.oauth, request.headers.get('authorization'))) {
      return new Response(null, { status: 401, headers: { 'www-authenticate': wwwAuthenticate(cfg.oauth), 'cache-control': 'no-store' } });
    }
  }
  return new Response(null, { status: 405, headers: { Allow: 'POST', 'cache-control': 'no-store' } });
}

export { methodNotAllowed as GET, methodNotAllowed as DELETE };
