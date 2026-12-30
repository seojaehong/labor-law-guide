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
    expect(send.mock.calls[0][0].replyTo).toBe('a@example.com');
    expect(send.mock.calls[1][0]).toMatchObject({ from: '일의 무늬 <hello@yellowenvelope.kr>', replyTo: 'hello@yellowenvelope.kr', to: 'a@example.com' });
  });
  it('관리자 메일이 거절되면 접수됐다고 하지 않는다', async () => {
    send.mockResolvedValue({ data: null, error: { name: 'validation_error' } });
    expect((await post(inquiry)).status).toBe(500);
  });
  it('자동 회신만 실패하면 접수는 성공이다', async () => {
    send.mockResolvedValueOnce({ data: { id: '1' }, error: null }).mockResolvedValueOnce({ data: null, error: { name: 'validation_error' } });
    const result = await post({ ...inquiry, email: 'a@example.com' });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ ok: true, acknowledgement: 'failed' });
  });
  it('이메일 없이 접수하면 Reply-To와 자동 확인 메일이 없다', async () => {
    const result = await post(inquiry);
    expect(await result.json()).toEqual({ ok: true, acknowledgement: 'not_requested' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).not.toHaveProperty('replyTo');
  });
  it('단일 메일함만 허용한다', async () => {
    for (const email of ['bad', 'first@example.com,second@example.com', 'Display <test@example.com>', ['test@example.com'], 'test@example.com\n']) {
      expect((await post({ ...inquiry, email })).status).toBe(400);
    }
    expect(send).not.toHaveBeenCalled();
  });
  it('자동 회신에는 미검증 메일함으로 문의 원문을 되돌려 보내지 않는다', async () => {
    const result = await post({ ...inquiry, name: '합성사용자', message: '합성문의원문', email: ' test+contact@example.com ' });
    expect(await result.json()).toEqual({ ok: true, acknowledgement: 'accepted' });
    const [notice, ack] = send.mock.calls.map(([mail]) => mail);
    expect(notice.replyTo).toBe('test+contact@example.com');
    expect(notice.html).toContain('합성문의원문');
    expect(JSON.stringify(ack)).not.toContain('합성문의원문');
    expect(JSON.stringify(ack)).not.toContain('합성사용자');
  });
  it('자동 회신에서 예외가 생겨도 이미 접수된 문의를 실패로 표시하지 않는다', async () => {
    send.mockResolvedValueOnce({ data: { id: '1' }, error: null }).mockRejectedValueOnce(new Error('synthetic'));
    const result = await post({ ...inquiry, email: 'a@example.com' });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ ok: true, acknowledgement: 'failed' });
  });
  it('제공자 응답이 접수 ID를 주지 않으면 거짓 성공으로 세지 않는다', async () => {
    send.mockResolvedValueOnce({ data: null, error: null });
    expect((await post(inquiry)).status).toBe(500);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
