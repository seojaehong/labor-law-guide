import { isNewYearClick } from '@/lib/laws/newyear-clicks';
import { recordBrowserUsage } from '@/lib/usage/server';

const reply = (status: number) => new Response(null, { status });

// 새해 법령 페이지 버튼 횟수. 정해진 버튼 이름과 성공 여부만 남긴다. IP·쿠키·브라우저 정보는 읽지도 저장하지도 않는다.
export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== req.headers.get('host')) return reply(403);
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('action' in body) || !('ok' in body)
    || !isNewYearClick(body.action) || typeof body.ok !== 'boolean') return reply(400);
  // 미리보기와 로컬 시험이 방문자 숫자에 섞이지 않게 운영에서만 쓴다
  if (process.env.VERCEL_ENV === 'production') {
    // 복사 실패는 대개 방문자 브라우저의 클립보드 권한, 파일 열기 실패는 올린 파일 탓이라 우리 고장과 나눈다
    const failure = body.action.startsWith('ppt-')
      ? body.action === 'ppt-company-open' ? 'parse_failed' : 'internal_error'
      : 'blocked';
    await recordBrowserUsage(`laws-newyear-${body.action}`, body.ok ? undefined : failure);
  }
  return reply(204);
}
