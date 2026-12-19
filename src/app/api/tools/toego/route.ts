// 퇴고 서버 점검(/tools/toego 의 「AI 점검」 버튼) — 비공개 팩으로 문체·의미범주·AI 수사를 돌려 줄·칸·등급만 돌려준다.
// 설정이 다 있을 때만 켜진다(src/lib/toego/server-pack.ts). 없으면 404 — 지금 동작 그대로.
// 받은 글은 응답을 만든 뒤 버린다. 본문·결과를 기록하지 않는다(사용 기록은 도구 이름·결과 종류·걸린 시간만).
import { notePackOidc, runServerCheck, SERVER_TEXT_MAX, serverPackConfig, serverPackSet, TOTAL_DAILY_LIMIT, WEB_DAILY_LIMIT } from '@/lib/toego/server-pack';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const preferredRegion = 'icn1';
export const maxDuration = 30;

// 글 10만 자(한글 3바이트) + JSON 따옴표·이스케이프 여유
const MAX_BODY_BYTES = SERVER_TEXT_MAX * 3 + 64 * 1024;
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...extra } });

export async function POST(request: Request) {
  const cfg = serverPackConfig();
  if (!cfg) return json({ ok: false, error: 'NOT_FOUND' }, 404);
  notePackOidc(request);
  // 꺼진 배포에서 데이터베이스 설정까지 요구하지 않게 켜졌을 때만 들인다
  const { withToolUsage } = await import('@/lib/usage/server');
  const { extractIp, hashIp, incrRateLimit } = await import('@/lib/rate-limit');
  return withToolUsage('toego-server', 'web-api', async (usage) => {
    const ip = extractIp(request);
    if (ip === 'unknown') {
      usage.setOutcome('error', 'blocked');
      return json({ ok: false, error: 'BLOCKED' }, 403);
    }
    // 규칙을 거꾸로 알아내는 반복 호출을 늦추는 하루 한도. 카운터가 죽으면 닫힌 쪽으로(팩을 지킨다)
    const limit = await incrRateLimit('ip', `toego-web:${hashIp(ip)}`, WEB_DAILY_LIMIT);
    const total = limit.allowed && !limit.failed ? await incrRateLimit('global', 'toego-server', TOTAL_DAILY_LIMIT) : limit;
    if (limit.failed || total.failed) {
      usage.setOutcome('error', 'internal_error');
      return json({ ok: false, error: 'TEMPORARILY_UNAVAILABLE' }, 503);
    }
    if (!limit.allowed || !total.allowed) {
      usage.setOutcome('limited', 'rate_limited');
      return json({ ok: false, error: 'RATE_LIMITED', max: WEB_DAILY_LIMIT }, 429, { 'retry-after': '3600' });
    }
    const declared = Number(request.headers.get('content-length') ?? '0');
    if (declared > MAX_BODY_BYTES) {
      usage.setOutcome('error', 'invalid_request');
      return json({ ok: false, error: 'INVALID_ARGS', reason: '10만 자 초과' }, 413);
    }
    let body: unknown;
    try {
      const raw = await request.text();
      if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
        usage.setOutcome('error', 'invalid_request');
        return json({ ok: false, error: 'INVALID_ARGS', reason: '10만 자 초과' }, 413);
      }
      body = JSON.parse(raw);
    } catch {
      usage.setOutcome('error', 'parse_failed');
      return json({ ok: false, error: 'INVALID_ARGS' }, 400);
    }
    const set = await serverPackSet(cfg.source);
    if (!set) {
      usage.setOutcome('error', 'not_configured');
      return json({ ok: false, error: 'PACK_UNAVAILABLE' }, 503);
    }
    const { text, genre } = (body && typeof body === 'object' ? body : {}) as { text?: unknown; genre?: unknown };
    const result = runServerCheck({ text, genre }, set);
    if (!result.ok) usage.setOutcome('error', 'error' in result ? 'invalid_request' : 'internal_error');
    return json({ ...result, remaining: limit.remaining });
  }, { signal: request.signal });
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST', 'cache-control': 'no-store' } });
}
