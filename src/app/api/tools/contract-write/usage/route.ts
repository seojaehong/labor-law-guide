import { isFinishEvent } from '@/lib/contract-write/finish';
import { recordBrowserUsage } from '@/lib/usage/server';

const reply = (status: number) => new Response(null, { status });

// 근로계약서 작성 도구를 끝낸 기록. 정해진 이름만 남긴다. IP·쿠키·브라우저 정보는 읽지도 저장하지도 않는다.
export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== req.headers.get('host')) return reply(403);
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('event' in body) || !isFinishEvent(body.event)) return reply(400);
  // 미리보기와 로컬 시험이 방문자 숫자에 섞이지 않게 운영에서만 쓴다
  if (process.env.VERCEL_ENV === 'production') await recordBrowserUsage(`contract-write-${body.event}`);
  return reply(204);
}
