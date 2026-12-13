// 동적 클라이언트 등록(RFC 7591). 상태를 저장하지 않는다 — client_id 가 서명된 redirect_uris 다.
import { docFilesConfig } from '@/lib/mcp/doc-files';
import { registerClient } from '@/lib/mcp/oauth';
import { json, notConfigured, preflight } from '@/lib/mcp/oauth-http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const cfg = docFilesConfig();
  if (!cfg) return notConfigured();
  const raw = await request.text();
  if (raw.length > 16 * 1024) return json({ error: 'invalid_client_metadata', error_description: '요청이 너무 큽니다.' }, 400);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'invalid_client_metadata', error_description: 'JSON 이 아닙니다.' }, 400);
  }
  const r = registerClient(cfg.oauth, body);
  return 'error' in r ? json(r, 400) : json(r, 201);
}
export const OPTIONS = preflight;
