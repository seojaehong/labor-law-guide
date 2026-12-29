import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-server';
import { extractIp, hashIp } from '@/lib/rate-limit';
import { sendWelcomeEmail } from '@/lib/newsletter-mail';
import { isSubscribeSource } from '@/lib/subscribe-sources';

const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;


// 클라이언트가 보낸 유입 경로. 길이를 자르고 빈 값은 null 로 둔다.
// referrer 가 없는 직접 방문·앱 내 브라우저가 흔하므로 **없는 것을 정상으로 취급한다.**
//
// 2026-10-04 또치 지적으로 범위를 줄였다 — 클라이언트가 **origin+pathname 만** 보낸다
// (쿼리스트링은 first-touch.ts 에서 버린다. 남의 검색어·토큰이 실려 올 수 있다).
// 서버에서도 길이를 300/80 으로 낮춰 두 겹으로 막는다. **필요 없는 것은 받지 않는다.**
//
// 🔴 2026-12-15 `source_slug` 도 이 함수를 타게 했다. 종전에는 `source_slug ?? null` 이라
//    **클라이언트가 보낸 값이 길이 검사 없이 그대로 DB 로 갔다.** 그 자리가 2026-12-15 부터
//    팝업의 **경로**(`/blog/...`)를 받게 되어 길어질 수 있으므로 120자에서 자른다.
//    문자열이 아니면 null 이 된다 — 이것도 종전에는 통과했다.
const trim = (v: unknown, n: number) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null;

export async function POST(req: Request) {
  if (!supabaseAdmin) {
    return NextResponse.json({ error: '서버 설정이 미완료되었습니다.' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '요청 형식이 올바르지 않습니다.' }, { status: 400 });
  }

  const { email, source, source_slug, consent_text, referrer, utm_source, utm_medium, utm_campaign, utm_content } =
    (body || {}) as {
    email?: string;
    source?: string;
    source_slug?: string | null;
    referrer?: string | null;
    utm_source?: string | null;
    utm_medium?: string | null;
    utm_campaign?: string | null;
    utm_content?: string | null;
    consent_text?: string;
  };

  if (typeof email !== 'string' || !EMAIL_RX.test(email)) {
    return NextResponse.json({ error: '이메일 형식이 올바르지 않습니다.' }, { status: 400 });
  }
  if (typeof consent_text !== 'string' || consent_text.length < 20) {
    return NextResponse.json({ error: '수신 동의 정보가 누락되었습니다.' }, { status: 400 });
  }
  // 허용목록은 src/lib/subscribe-sources.ts 한 곳에만 둔다 — 여기에 또 적으면 폼과 갈린다(2026-10-30)
  if (!isSubscribeSource(source)) {
    return NextResponse.json({ error: '잘못된 source 값입니다.' }, { status: 400 });
  }

  const normalized = email.trim().toLowerCase();
  const ip = extractIp(req);
  const ipHashed = hashIp(ip);
  const userAgent = req.headers.get('user-agent')?.slice(0, 500) ?? null;

  // upsert: 이미 unsubscribed인 사용자도 재구독 가능 (status=confirmed로 재설정)
  const { data: existing } = await supabaseAdmin
    .from('subscribers')
    .select('id, status, confirm_token')
    .eq('email', normalized)
    .maybeSingle();

  if (existing) {
    if (existing.status === 'confirmed') {
      return NextResponse.json({
        success: true,
        already_subscribed: true,
        message: '이미 구독 중인 이메일입니다.',
      });
    }
    // 🔴 2026-11-10 — 확인 클릭(더블 옵트인)을 뺀다. 운영자 「이제 확인 클릭은 빼도 되겠어」.
    //   동의는 가입 칸에서 이미 받고 consent_at·consent_text·ip_hash 로 남긴다.
    //   확인 클릭은 법정 요건이 아니라 우리 편의였는데, 실제로는 들어온 사람을 막고 있었다
    //   (11-10 기준 대기 2명 중 한 명은 8일째였다). 대신 환영 메일에 해지 버튼을 둔다.
    // pending or unsubscribed → 바로 confirmed
    const { data: updated, error } = await supabaseAdmin
      .from('subscribers')
      .update({
        status: 'confirmed',
        confirmed_at: new Date().toISOString(),
        // 발송 대상은 confirmed이면서 unsubscribed_at이 비어 있는 구독자다.
        unsubscribed_at: null,
        source: source!,
        source_slug: trim(source_slug, 120),
        referrer: trim(referrer, 300),
        utm_source: trim(utm_source, 80),
        utm_medium: trim(utm_medium, 80),
        utm_campaign: trim(utm_campaign, 80),
        utm_content: trim(utm_content, 80),
        ip_hash: ipHashed,
        user_agent: userAgent,
        consent_at: new Date().toISOString(),
        consent_text,
      })
      .eq('id', existing.id)
      .select('unsubscribe_token')
      .maybeSingle();

    if (error || !updated) {
      return NextResponse.json({ error: '신청 저장에 실패했습니다.' }, { status: 500 });
    }

    const token = updated.unsubscribe_token;
    if (token) {
      try {
        await sendWelcomeEmail({ to: normalized, unsubscribeToken: token });
      } catch (err) {
        console.error('[subscribers] welcome email send failed:', err);
      }
    }
    return NextResponse.json({
      success: true,
      message: '구독이 시작됐습니다. 내일 아침부터 보내 드립니다.',
    });
  }

  const { data: inserted, error } = await supabaseAdmin
    .from('subscribers')
    .insert({
      email: normalized,
      status: 'confirmed',
      confirmed_at: new Date().toISOString(),
      source,
      source_slug: trim(source_slug, 120),
      referrer: trim(referrer, 300),
      utm_source: trim(utm_source, 80),
      utm_medium: trim(utm_medium, 80),
      utm_campaign: trim(utm_campaign, 80),
      utm_content: trim(utm_content, 80),
      ip_hash: ipHashed,
      user_agent: userAgent,
      consent_at: new Date().toISOString(),
      consent_text,
    })
    .select('unsubscribe_token')
    .maybeSingle();

  if (error || !inserted) {
    return NextResponse.json({ error: '신청 저장에 실패했습니다.' }, { status: 500 });
  }

  if (inserted.unsubscribe_token) {
    try {
      await sendWelcomeEmail({ to: normalized, unsubscribeToken: inserted.unsubscribe_token });
    } catch (err) {
      console.error('[subscribers] welcome email send failed:', err);
    }
  }

  return NextResponse.json({
    success: true,
    message: '구독이 시작됐습니다. 내일 아침부터 보내 드립니다.',
  });
}
