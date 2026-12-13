// 인가 화면 — 이메일 → 메일로 받은 6자리 코드 → 클라이언트로 돌아감(인가 코드).
// GET  = 인가 요청 검사 후 이메일 칸. 잘못된 redirect_uri 로는 절대 돌려보내지 않는다.
// POST = (req, email) → 코드 메일, (req, ch, code) → 확인 후 302.
import { docFilesConfig, sendLoginCode } from '@/lib/mcp/doc-files';
import {
  checkAuthorize, checkEmailChallenge, createAttemptCounter, emailAllowed, issueAuthCode, issueEmailChallenge, sealRequest, unsealRequest,
} from '@/lib/mcp/oauth';
import { loginPage, notConfigured } from '@/lib/mcp/oauth-http';
import { createMcpIpLimiter } from '@/lib/mcp/request-boundary';
import { extractIp } from '@/lib/client-ip';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const attempt = createAttemptCounter(5);
const ipLimit = createMcpIpLimiter();
const NOT_ALLOWED = '이 이메일로는 로그인할 수 없습니다. 관리자에게 사용 허락을 받으세요.';

export async function GET(request: Request) {
  const cfg = docFilesConfig();
  if (!cfg) return notConfigured();
  const q = Object.fromEntries(new URL(request.url).searchParams);
  const r = checkAuthorize(cfg.oauth, q);
  if ('fatal' in r) return loginPage({ step: 'error', message: r.fatal });
  if ('redirectError' in r) return Response.redirect(r.redirectError, 302);
  return loginPage({ step: 'email', request: sealRequest(cfg.oauth, r.ok), clientName: r.ok.clientName, redirectUri: r.ok.redirectUri });
}

export async function POST(request: Request) {
  const cfg = docFilesConfig();
  if (!cfg) return notConfigured();
  const ip = extractIp(request);
  if (ip !== 'unknown' && ipLimit(ip) !== null) return loginPage({ step: 'error', message: '요청이 너무 많습니다. 잠시 뒤 다시 해 보세요.' });
  const raw = await request.text();
  if (raw.length > 16 * 1024) return loginPage({ step: 'error', message: '요청이 너무 큽니다.' });
  const f = Object.fromEntries(new URLSearchParams(raw));
  const req = unsealRequest(cfg.oauth, f.req);
  if (!req) return loginPage({ step: 'error', message: '로그인 요청이 만료됐습니다. 처음부터 다시 연결하세요.' });

  if (!f.ch) {
    const email = String(f.email ?? '').trim().toLowerCase();
    if (!emailAllowed(cfg.oauth, email)) return loginPage({ step: 'email', request: f.req, clientName: req.clientName, redirectUri: req.redirectUri, message: NOT_ALLOWED });
    const { code, challenge } = issueEmailChallenge(cfg.oauth, email, f.req);
    try {
      await sendLoginCode(email, code, req.clientName);
    } catch {
      return loginPage({ step: 'email', request: f.req, clientName: req.clientName, redirectUri: req.redirectUri, message: '메일을 보내지 못했습니다. 잠시 뒤 다시 해 보세요.' });
    }
    return loginPage({ step: 'code', request: f.req, challenge, clientName: req.clientName, redirectUri: req.redirectUri, message: `${email} 로 코드를 보냈습니다.` });
  }

  if (!attempt(f.ch)) return loginPage({ step: 'error', message: '코드를 너무 많이 틀렸습니다. 처음부터 다시 연결하세요.' });
  const email = checkEmailChallenge(cfg.oauth, f.ch, f.code, f.req);
  if (!email) return loginPage({ step: 'code', request: f.req, challenge: f.ch, clientName: req.clientName, redirectUri: req.redirectUri, message: '코드가 맞지 않거나 만료됐습니다.' });
  if (!emailAllowed(cfg.oauth, email)) return loginPage({ step: 'error', message: NOT_ALLOWED });
  return new Response(null, { status: 302, headers: { location: issueAuthCode(cfg.oauth, req, email), 'cache-control': 'no-store' } });
}
