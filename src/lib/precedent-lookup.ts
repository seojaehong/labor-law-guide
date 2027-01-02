// 판례 전문 중계(/api/tools/precedent)를 이 배포에서 켤 수 있는가.
// 법제처는 등록한 국내 IP 만 받는다 — LAW_OC(직접) 또는 LAW_PROXY_URL·LAW_PROXY_TOKEN(국내 고정 IP 중계, PR #409)이 있어야 한다.
// 긴급 차단은 K_LABOR_PREC_LOOKUP=false.
export function precedentLookupConfigured(env: Record<string, string | undefined> = process.env): boolean {
  if ((env.K_LABOR_PREC_LOOKUP ?? '').trim() === 'false') return false;
  if ((env.LAW_OC ?? '').trim()) return true;
  return Boolean((env.LAW_PROXY_URL ?? '').trim() && (env.LAW_PROXY_TOKEN ?? '').trim());
}
