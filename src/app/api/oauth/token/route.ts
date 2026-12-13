// 토큰 끝점 — authorization_code(+PKCE)·refresh_token. 공개 클라이언트만.
import { docFilesConfig } from '@/lib/mcp/doc-files';
import { exchangeToken } from '@/lib/mcp/oauth';
import { json, notConfigured, preflight } from '@/lib/mcp/oauth-http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const cfg = docFilesConfig();
  if (!cfg) return notConfigured();
  const raw = await request.text();
  if (raw.length > 32 * 1024) return json({ error: 'invalid_request' }, 400);
  const type = request.headers.get('content-type') ?? '';
  let form: Record<string, string>;
  try {
    form = type.includes('application/json') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
  } catch {
    return json({ error: 'invalid_request' }, 400);
  }
  const r = exchangeToken(cfg.oauth, form);
  if ('error' in r) return json(r, r.error === 'invalid_client' ? 401 : 400);
  return json(r, 200, { pragma: 'no-cache' });
}
export const OPTIONS = preflight;
