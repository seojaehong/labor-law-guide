// 「대화로 보내기」 끝점 — 편집기가 낸 서명 표를 확인하고, 그 사람 칸의 정해 둔 fileId 로 올릴 서명 PUT 을 준다(src/lib/mcp/doc-save.ts).
// 문서 도구 설정(src/lib/mcp/doc-files.ts)이 꺼져 있으면 404.
import { docFilesConfig, noteOidcToken } from '@/lib/mcp/doc-files';
import { handleDocSave } from '@/lib/mcp/doc-save';
import { createMcpIpLimiter } from '@/lib/mcp/request-boundary';
import { extractIp } from '@/lib/client-ip';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const preferredRegion = 'icn1';

const retryAfterSeconds = createMcpIpLimiter();

export async function POST(request: Request) {
  const cfg = docFilesConfig();
  if (!cfg) return Response.json({ ok: false, error: 'Not found' }, { status: 404, headers: { 'cache-control': 'no-store' } });
  const ip = extractIp(request);
  const wait = ip === 'unknown' ? null : retryAfterSeconds(ip);
  if (wait !== null) {
    return Response.json({ ok: false, error: '잠시 뒤 다시 해 보세요.' }, { status: 429, headers: { 'retry-after': String(wait), 'cache-control': 'no-store' } });
  }
  noteOidcToken(request);
  return handleDocSave(request, { secret: cfg.oauth.secret, siteOrigin: cfg.oauth.origin, storage: cfg.storage });
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST', 'cache-control': 'no-store' } });
}
