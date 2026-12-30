import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { CONTACT_EMAIL } from '@/lib/site-contact';

// resend.dev 주소로는 Resend 계정 본인에게만 보낼 수 있어 확인된 도메인 주소를 쓴다
const NOTICE_FROM = '일의 무늬 <news@yellowenvelope.kr>';
const ACK_FROM = `일의 무늬 <${CONTACT_EMAIL}>`;

function getResend() {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY가 설정되지 않았습니다.');
  return new Resend(key);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Only one plain mailbox is allowed, never display-name syntax or a list.
// This is syntactic validation, not proof of ownership.
function parseEmail(value: unknown): string | null {
  if (typeof value !== 'string' || [...value].some(ch => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) return null;
  const email = value.trim();
  if (email.length > 254) return null;
  const parts = email.split('@');
  if (parts.length !== 2 || parts[0].length > 64) return null;
  if (!/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(parts[0])) return null;
  if (!/^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(parts[1])) return null;
  return email;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '입력 형식을 확인해주세요.' }, { status: 400 });
    }
    const { name, phone, email: rawEmail, type, message } = body;

    if ([name, phone, message].some(value => typeof value !== 'string' || !value.trim()) ||
        (type != null && typeof type !== 'string')) {
      return NextResponse.json({ error: '필수 항목을 입력해주세요.' }, { status: 400 });
    }

    const email = rawEmail == null || rawEmail === '' ? null : parseEmail(rawEmail);
    if (rawEmail != null && rawEmail !== '' && !email) {
      return NextResponse.json({ error: '이메일 주소를 확인해주세요.' }, { status: 400 });
    }

    const resend = getResend();

    const safeName = escapeHtml(name);
    const safePhone = escapeHtml(phone);
    const safeEmail = email ? escapeHtml(email) : '미입력';
    const safeType = escapeHtml(type || '일반');
    const safeMessage = escapeHtml(message);

    // 1. 관리자에게 문의 알림. Resend 는 실패를 던지지 않고 error 로 돌려준다
    const notice = await resend.emails.send({
      from: NOTICE_FROM,
      ...(email ? { replyTo: email } : {}),
      to: process.env.CONTACT_ADMIN_EMAIL || CONTACT_EMAIL,
      subject: '[일의 무늬] 새 문의',
      html: `
        <h2>새 문의가 접수되었습니다</h2>
        <table style="border-collapse:collapse;width:100%">
          <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold;width:100px">이름</td><td style="padding:8px;border:1px solid #ddd">${safeName}</td></tr>
          <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold">연락처</td><td style="padding:8px;border:1px solid #ddd">${safePhone}</td></tr>
          <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold">이메일</td><td style="padding:8px;border:1px solid #ddd">${safeEmail}</td></tr>
          <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold">유형</td><td style="padding:8px;border:1px solid #ddd">${safeType}</td></tr>
          <tr><td style="padding:8px;border:1px solid #ddd;font-weight:bold">내용</td><td style="padding:8px;border:1px solid #ddd;white-space:pre-line">${safeMessage}</td></tr>
        </table>
      `,
    });
    if (notice.error || !notice.data?.id) throw new Error('Contact notice was not accepted');

    // A submitted mailbox has not been ownership-verified. Do not echo any
    // visitor-supplied name, phone, message or other inquiry data to that address.
    let acknowledgement: 'not_requested' | 'accepted' | 'failed' = 'not_requested';
    if (email) {
      acknowledgement = 'failed';
      try {
        const reply = await resend.emails.send({
          from: ACK_FROM,
          replyTo: CONTACT_EMAIL,
          to: email,
          subject: '[일의 무늬] 문의가 접수되었습니다',
          text: '일의 무늬에 문의가 접수되었습니다. 확인 후 회신이 필요한 경우 연락드립니다. 본인이 제출하지 않은 문의라면 이 메일을 무시해 주세요.',
        });
        if (reply.error || !reply.data?.id) {
          console.error('Contact auto-reply was not accepted');
        } else {
          acknowledgement = 'accepted';
        }
      } catch {
        // The notice has already been accepted. Do not cause a duplicate submission.
        console.error('Contact auto-reply failed');
      }
    }

    return NextResponse.json({ ok: true, acknowledgement });
  } catch {
    console.error('Contact API failed');
    return NextResponse.json(
      { error: '전송에 실패했습니다.' },
      { status: 500 }
    );
  }
}
