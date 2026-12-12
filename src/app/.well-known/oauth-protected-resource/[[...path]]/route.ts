// 보호 자원 메타데이터(RFC 9728). /.well-known/oauth-protected-resource 와 …/api/mcp/files 둘 다 같은 값.
import { docFilesConfig } from '@/lib/mcp/doc-files';
import { protectedResourceMetadata } from '@/lib/mcp/oauth';
import { json, notConfigured, preflight } from '@/lib/mcp/oauth-http';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const cfg = docFilesConfig();
  if (!cfg) return notConfigured();
  const p = (await ctx.params).path?.join('/') ?? '';
  if (p && p !== 'api/mcp/files') return notConfigured();
  return json(protectedResourceMetadata(cfg.oauth));
}
export const OPTIONS = preflight;
