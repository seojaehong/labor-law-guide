import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { newYearEdition } from '@/content/laws-newyear';
import { parseFeedback } from '@/lib/laws/feedback';
import { extractIp, hashIp, incrRateLimit } from '@/lib/rate-limit';
import { CONTACT_EMAIL } from '@/lib/site-contact';

export const dynamic = 'force-dynamic';

const DAILY_LIMIT = 10;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

// 새해 법령 페이지 의견 → 문의와 같은 메일함. 데이터베이스에는 의견을 남기지 않고, 적은 이메일로 자동 회신도 보내지 않는다.
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail('요청 형식이 올바르지 않습니다.', 400);
  }
  const parsed = parseFeedback(body, newYearEdition);
  if (!parsed.ok) return fail(parsed.error, 400);

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.error('Laws feedback: RESEND_API_KEY missing');
    return fail('지금은 의견을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.', 503);
  }
  const limit = await incrRateLimit('ip', `laws-feedback:${hashIp(extractIp(req))}`, DAILY_LIMIT);
  // 카운터가 죽으면 통과로 돌아온다(rate-limit.ts). 메일함으로 바로 나가는 길이라 닫는다
  if (limit.failed) return fail('지금은 의견을 보낼 수 없습니다. 잠시 후 다시 시도해 주세요.', 503);
  if (!limit.allowed) return fail('오늘 보낼 수 있는 의견 수를 넘었습니다. 내일 다시 보내 주세요.', 429);

  const { year, subject, message, email } = parsed.value;
  try {
    // Resend 는 실패를 던지지 않고 error 로 돌려준다
    const { error } = await new Resend(key).emails.send({
      // resend.dev 주소로는 Resend 계정 본인에게만 보낼 수 있어 확인된 도메인 주소를 쓴다
      from: '일의 무늬 <news@yellowenvelope.kr>',
      to: process.env.CONTACT_ADMIN_EMAIL || CONTACT_EMAIL,
      subject: `[일의 무늬] ${year}년 법령 의견 - ${subject}`,
      text: `항목: ${subject}\n이메일: ${email ?? '적지 않음'}\n\n${message}`,
      ...(email && { replyTo: email }),
    });
    if (error) throw new Error(error.name);
  } catch (error) {
    console.error('Laws feedback mail failed', error instanceof Error ? error.message : 'unknown');
    return fail('의견을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.', 502);
  }
  return NextResponse.json({ ok: true });
}
