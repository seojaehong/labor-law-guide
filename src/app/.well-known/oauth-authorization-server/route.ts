// OAuth 인가 서버 메타데이터(RFC 8414). 원격 파일 도구가 설정돼 있을 때만 있다.
import { docFilesConfig } from '@/lib/mcp/doc-files';
import { authServerMetadata } from '@/lib/mcp/oauth';
import { json, notConfigured, preflight } from '@/lib/mcp/oauth-http';

export const dynamic = 'force-dynamic';

export function GET() {
  const cfg = docFilesConfig();
  return cfg ? json(authServerMetadata(cfg.oauth)) : notConfigured();
}
export const OPTIONS = preflight;
