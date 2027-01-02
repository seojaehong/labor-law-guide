// 판례 전문 중계 — 퇴고엔진 판례 인용 대조(check_citations·/tools/toego)가 법제처 키(LAW_OC) 없이 쓰도록 서버가 법제처를 대신 부른다.
//   GET /api/tools/precedent?caseNo=2020다12345&court=대법원&date=2023-07-13
//   → { ok: true, found: true, court, date, text, source } · 다른 법원 판결만 있으면 { ok: true, found: false, court, date } · 없으면 { ok: true, found: false }
// ★ 받는 것은 사건번호·법원·선고일뿐이다 — 문서 글은 이 경로로 오지 않는다(대조는 부른 쪽에서 한다). 받은 값은 저장하지 않는다.
// ★ 법제처는 등록한 국내 IP 만 받는다. 이 배포에서는 LAW_OC(직접) 또는 LAW_PROXY_URL·LAW_PROXY_TOKEN(국내 고정 IP 중계, PR #409)이
//   있어야 켜진다. 둘 다 없으면 503 not-configured. 긴급 차단은 K_LABOR_PREC_LOOKUP=false.
import { NextRequest, NextResponse } from 'next/server';
import { withToolUsage, type UsageContext } from '@/lib/usage/server';
import { extractIp, hashIp, incrRateLimit } from '@/lib/rate-limit';
import { precedentLookupConfigured } from '@/lib/precedent-lookup';
import { drfFetchBody } from '../../../../../tools/k-labor/lib/cite-check.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const IP_DAILY_LIMIT = 400;
const GLOBAL_DAILY_LIMIT = 8_000;
// 법원 사건번호(2020다12345) 또는 노동위원회 사건번호(중앙2023부해1234)
const CASE_NO = /^(?:[가-힣]{2})?\d{2,4}[가-힣]{1,3}\d{1,7}$/;
const COURT = /^[가-힣()（）\s]{2,30}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const json = (body: Record<string, unknown>, status = 200, cache = 'no-store') =>
  NextResponse.json(body, { status, headers: { 'cache-control': cache } });

export async function GET(req: NextRequest) {
  return withToolUsage('precedent-text', 'web-api', (usage) => handle(req, usage), { signal: req.signal });
}

async function handle(req: NextRequest, usage: UsageContext) {
  const q = req.nextUrl.searchParams;
  const caseNo = (q.get('caseNo') ?? '').replace(/\s/g, '');
  const court = (q.get('court') ?? '').trim();
  const date = (q.get('date') ?? '').trim();
  if (!CASE_NO.test(caseNo) || (court && !COURT.test(court)) || (date && !DATE.test(date))) {
    return json({ ok: false, reason: 'invalid', message: '사건번호(예: 2020다12345)·법원·선고일(YYYY-MM-DD) 형식을 확인해 주세요.' }, 400);
  }
  if (!precedentLookupConfigured()) {
    usage.setOutcome('error', 'not_configured');
    return json({ ok: false, reason: 'not-configured', message: '이 서버에는 아직 법제처 판례 조회가 설정되지 않았습니다. 판결 전문을 붙여 넣어 대조해 주세요.' }, 503);
  }
  const ip = hashIp(extractIp(req));
  for (const [scope, key, max] of [['ip', `precedent:${ip}`, IP_DAILY_LIMIT], ['global', 'precedent', GLOBAL_DAILY_LIMIT]] as const) {
    const limit = await incrRateLimit(scope, key, max);
    if (!limit.allowed) {
      usage.setOutcome('limited', 'rate_limited');
      return json({ ok: false, reason: 'limit', message: '오늘 판례 조회 한도를 넘었습니다. 내일 다시 시도하거나 전문을 붙여 넣어 주세요.' }, 429);
    }
  }
  try {
    const got = await drfFetchBody(court, caseNo, { date: date || null });
    // 공개 판결 전문 — 같은 질의는 하루 동안 CDN 에 둔다(법제처 호출을 줄인다)
    const cache = 'public, max-age=0, s-maxage=86400';
    if (!got) return json({ ok: true, found: false }, 200, cache);
    if (!got.text) return json({ ok: true, found: false, court: got.court ?? null, date: got.date ?? null, source: got.source ?? '법제처' }, 200, cache);
    return json({ ok: true, found: true, court: got.court ?? null, date: got.date ?? null, text: got.text, source: got.source ?? '법제처' }, 200, cache);
  } catch (e) {
    usage.setOutcome('error', 'upstream_failed');
    const msg = e instanceof Error && e.message ? e.message : '법제처 조회 중 오류';
    return json({ ok: false, reason: 'upstream', message: `법제처 조회를 하지 못했습니다: ${msg}` }, 502);
  }
}
