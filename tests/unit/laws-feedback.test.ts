import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newYearEdition } from '@/content/laws-newyear';
import { FEEDBACK_MAX, parseFeedback } from '@/lib/laws/feedback';
import { bannedHits } from '@/lib/tool-kit/banned';

const send = vi.fn();
const incrRateLimit = vi.fn();
vi.mock('resend', () => ({ Resend: class { emails = { send }; } }));
vi.mock('@/lib/rate-limit', () => ({ extractIp: () => '203.0.113.7', hashIp: () => 'hashed', incrRateLimit }));

const parse = (body: unknown) => parseFeedback(body, newYearEdition);
const card = newYearEdition(2027)!.items[0];

describe('parseFeedback', () => {
  it('내용만 있어도 받고, 이메일은 적은 경우에만 담는다', () => {
    expect(parse({ year: 2027, message: ' 금액이 다릅니다 ' })).toEqual({ ok: true, value: { year: 2027, subject: '페이지 전체', message: '금액이 다릅니다' } });
    expect(parse({ year: 2027, item: card.id, message: '가', email: ' a@example.com ' })).toMatchObject({ value: { subject: card.title, email: 'a@example.com' } });
  });
  it.each([
    [null], [{ message: '가' }], [{ year: 1999, message: '가' }], [{ year: 2027, item: 'x\nBcc: y', message: '가' }],
    [{ year: 2027, message: '  ' }], [{ year: 2027, message: 3 }], [{ year: 2027, message: '가'.repeat(FEEDBACK_MAX + 1) }],
    [{ year: 2027, message: '가', email: 'not-an-address' }], [{ year: 2027, message: '가', email: 'a@b.com, c@d.com' }],
  ])('잘못된 요청 %# 을 막는다', body => {
    expect(parse(body).ok).toBe(false);
  });
});

describe('POST /api/laws/feedback', () => {
  const post = async (body: unknown) => {
    const { POST } = await import('@/app/api/laws/feedback/route');
    return POST(new Request('http://localhost/api/laws/feedback', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }));
  };
  beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', 'test');
    vi.stubEnv('CONTACT_ADMIN_EMAIL', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    send.mockReset().mockResolvedValue({ data: { id: '1' }, error: null });
    incrRateLimit.mockReset().mockResolvedValue({ allowed: true });
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('문의 메일함으로 한 통만 보내고 자동 회신은 없다', async () => {
    const response = await post({ year: 2027, item: card.id, message: '<b>금액</b>', email: 'a@example.com' });
    expect(response.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ from: expect.stringContaining('@yellowenvelope.kr>'), to: 'hello@yellowenvelope.kr', replyTo: 'a@example.com', subject: `[일의 무늬] 2027년 법령 의견 - ${card.title}` });
    expect(send.mock.calls[0][0].text).toContain('<b>금액</b>');
    expect(send.mock.calls[0][0]).not.toHaveProperty('html');
  });
  it('메일이 실패하면 보냈다고 하지 않는다', async () => {
    send.mockResolvedValue({ data: null, error: { name: 'validation_error' } });
    expect((await post({ year: 2027, message: '가' })).status).toBe(502);
  });
  it('형식 오류, 한도, 설정 누락을 나눠 답하고 메일을 보내지 않는다', async () => {
    expect((await post('{')).status).toBe(400);
    expect((await post({ year: 2027 })).status).toBe(400);
    incrRateLimit.mockResolvedValue({ allowed: false });
    expect((await post({ year: 2027, message: '가' })).status).toBe(429);
    incrRateLimit.mockResolvedValue({ allowed: true, failed: true });
    expect((await post({ year: 2027, message: '가' })).status).toBe(503);
    incrRateLimit.mockResolvedValue({ allowed: true });
    vi.stubEnv('RESEND_API_KEY', '');
    expect((await post({ year: 2027, message: '가' })).status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });
});

it('의견란은 내용만 필수이고 이름과 전화번호 칸이 없다', async () => {
  const { default: FeedbackForm } = await import('@/app/laws/[year]/FeedbackForm');
  const html = renderToStaticMarkup(createElement(FeedbackForm, { year: 2027, items: [card], item: card.id, onItem: () => {} }));
  expect(html).toContain('<form method="post"');
  expect(html.match(/required=""/g)).toHaveLength(1);
  expect(html).toMatch(/<textarea[^>]*name="message"[^>]*required=""/);
  expect(html).not.toMatch(/type="tel"|name="(name|phone)"/);
  for (const [, id] of html.matchAll(/for="([^"]+)"/g)) expect(html).toContain(`id="${id}"`);
  expect(html).toContain(`<option value="${card.id}" selected="">`);
  expect(html).toContain('보유기간: 처리 후 1년');
  expect(bannedHits(html)).toEqual([]);
});
