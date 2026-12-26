import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const send = vi.hoisted(() => vi.fn());
vi.mock('resend', () => ({ Resend: class { emails = { send }; } }));

const post = async (body: unknown) => {
  const { POST } = await import('@/app/api/contact/route');
  return POST({ json: async () => body } as NextRequest);
};
const inquiry = { name: '가', phone: '010-0000-0000', message: '문의' };

describe('/api/contact 메일', () => {
  beforeEach(() => { vi.stubEnv('RESEND_API_KEY', 'test'); vi.stubEnv('CONTACT_ADMIN_EMAIL', ''); send.mockReset().mockResolvedValue({ data: { id: '1' }, error: null }); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('확인된 도메인 주소로 보낸다', async () => {
    expect((await post({ ...inquiry, email: 'a@example.com' })).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
    for (const [mail] of send.mock.calls) expect(mail.from).toContain('@yellowenvelope.kr>');
    expect(send.mock.calls[0][0].to).toBe('hello@yellowenvelope.kr');
  });
  it('관리자 메일이 거절되면 접수됐다고 하지 않는다', async () => {
    send.mockResolvedValue({ data: null, error: { name: 'validation_error' } });
    expect((await post(inquiry)).status).toBe(500);
  });
  it('자동 회신만 실패하면 접수는 성공이다', async () => {
    send.mockResolvedValueOnce({ data: { id: '1' }, error: null }).mockResolvedValueOnce({ data: null, error: { name: 'validation_error' } });
    expect((await post({ ...inquiry, email: 'a@example.com' })).status).toBe(200);
  });
});
