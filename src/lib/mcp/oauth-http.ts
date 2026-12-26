// OAuth 경로들이 같이 쓰는 응답 도우미. 메타데이터·등록·토큰은 브라우저 클라이언트도 부르므로 CORS 를 연다(쿠키를 쓰지 않는다).
export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version',
  'access-control-max-age': '600',
};

export const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...CORS, 'cache-control': 'no-store', ...extra } });

export const notConfigured = () => json({ error: 'not_found' }, 404);
export const preflight = () => new Response(null, { status: 204, headers: CORS });

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * form-action 에 더할 돌아갈 주소. 코드 확인 POST 는 클라이언트의 redirect_uri 로 302 하는데,
 * 브라우저는 폼 제출 뒤의 리다이렉트에도 form-action 을 적용하므로 'self' 만 두면 앱으로 못 돌아간다.
 * http(s) 는 origin 만, 그 밖의 스킴(myapp: 같은 앱 주소)은 스킴만 더한다. 이상한 값은 더하지 않는다.
 */
export function formActionSource(redirectUri?: string): string | undefined {
  if (!redirectUri) return undefined;
  let u: URL;
  try { u = new URL(redirectUri); } catch { return undefined; }
  if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
  return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) ? u.protocol : undefined;
}

/** 로그인 화면(이메일 → 코드). 남의 사이트 안에 끼워 넣지 못하게 막는다 */
export function loginPage({ step, request, challenge, clientName, message, redirectUri }: {
  step: 'email' | 'code' | 'error'; request?: string; challenge?: string; clientName?: string; message?: string; redirectUri?: string;
}) {
  const back = step === 'error' ? undefined : formActionSource(redirectUri);
  const formAction = back ? `form-action 'self' ${back}` : "form-action 'self'";
  const who = clientName ? `<p class="who">「${esc(clientName)}」이(가) 일의 무늬 문서 도구를 쓰려고 합니다.</p>` : '';
  const note = message ? `<p class="msg">${esc(message)}</p>` : '';
  const hidden = (n: string, v?: string) => (v ? `<input type="hidden" name="${n}" value="${esc(v)}">` : '');
  const body = step === 'error'
    ? note
    : step === 'email'
      ? `${who}${note}<form method="post" action="/api/oauth/authorize">${hidden('req', request)}
          <label for="email">이메일</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="254">
          <button type="submit">로그인 코드 받기</button></form>
          <p class="fine">올린 파일은 서울 리전 비공개 저장소에 로그인한 사람별로 두고, 1시간이 지나면 지우기 시작해 늦어도 하루 안에 모두 지웁니다.</p>`
      : `${who}${note}<form method="post" action="/api/oauth/authorize">${hidden('req', request)}${hidden('ch', challenge)}
          <label for="code">메일로 받은 6자리 코드</label><input id="code" name="code" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" required maxlength="6">
          <button type="submit">확인</button></form>`;
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>일의 무늬 문서 도구 로그인</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;max-width:420px;margin:48px auto;padding:0 20px;color:#1f2937}
h1{font-size:20px}label{display:block;margin:16px 0 6px;font-size:14px}input{width:100%;box-sizing:border-box;padding:10px;font-size:16px;border:1px solid #d1d5db;border-radius:8px}
button{margin-top:14px;width:100%;padding:11px;font-size:16px;border:0;border-radius:8px;background:#1f2937;color:#fff}.msg{color:#b91c1c}.who,.fine{font-size:14px;color:#4b5563}</style>
</head><body><h1>일의 무늬 문서 도구</h1>${body}</body></html>`;
  return new Response(html, {
    status: step === 'error' ? 400 : 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; ${formAction}; frame-ancestors 'none'; base-uri 'none'`,
      'referrer-policy': 'no-referrer',
    },
  });
}
