// 서비스 관측 로그(api_logs, work_rule_observations)를 쓸 수 있는 Supabase 프로젝트 호스트 목록.
// 엉뚱한 프로젝트에 운영 로그를 쓰지 않도록 일부러 코드에 고정한다.
// 서울 리전 이전(docs/supabase-seoul-migration.md) 전환 때 새 프로젝트 호스트를 여기에 한 줄 더하고,
// 이전이 끝나 싱가포르 프로젝트를 정리할 때 옛 호스트를 지운다.
export const ALLOWED_SUPABASE_HOSTS: readonly string[] = [
  'mewqgevgdgghhatqtuos.supabase.co', // yellow-envelope-law, ap-southeast-1(싱가포르)
];

export function isAllowedSupabaseUrl(raw: string | undefined | null): boolean {
  if (!raw) return false;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && ALLOWED_SUPABASE_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}
