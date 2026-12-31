import { after } from 'next/server';
import { recordBrowserUsage } from '@/lib/usage/server';

// 밖에 올린 글마다 따로 주는 주소. 어느 글에서 왔는지 횟수만 세고 원래 페이지로 넘긴다.
const targets = new Map([
  ['start', '/howto/start'],
  ['a-login', '/howto/gov-login'],
  ['a-forms', '/tools/mandate-forms'],
  ['b', '/howto/k-labor'],
]);

// 카톡·검색의 미리보기 수집기는 사람이 누른 것이 아니다. 브라우저 정보는 여기서만 보고 남기지 않는다.
const robot = /bot|crawl|spider|scrap|preview|externalhit|slurp|yeti/i;

type Context = { params: Promise<{ key: string }> };

async function move({ params }: Context, count: (key: string) => void) {
  const { key } = await params;
  const target = targets.get(key);
  if (!target) return new Response(null, { status: 404 });
  count(key);
  return new Response(null, { status: 302, headers: { location: target, 'cache-control': 'no-store' } });
}

export async function GET(req: Request, context: Context) {
  return move(context, (key) => {
    // 미리보기 배포와 로컬 시험이 숫자에 섞이지 않게 운영에서만 센다
    if (process.env.VERCEL_ENV !== 'production' || robot.test(req.headers.get('user-agent') ?? '')) return;
    // 누르기 전에 브라우저가 미리 읽어 두는 요청
    if (/prefetch|prerender/i.test(req.headers.get('sec-purpose') ?? req.headers.get('purpose') ?? '')) return;
    after(() => recordBrowserUsage(`go-${key}`));
  });
}

// 주소만 확인하는 요청은 세지 않는다
export async function HEAD(_req: Request, context: Context) {
  return move(context, () => {});
}
