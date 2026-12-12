import { devices, expect, test } from '@playwright/test';

test('shows accurate newsletter details and submits only after explicit email consent', async ({ page }) => {
  const submitted: unknown[] = [];
  await page.route('**/api/subscribers', async (route) => {
    submitted.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { ok: true } });
  });

  await page.goto('/subscribe');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('노동뉴스 핵심을 메일로 받아보세요');
  await expect(page.getByText(/메일 서비스 Resend에 이메일 주소를 전달합니다/)).toBeVisible();
  await expect(page.getByRole('link', { name: '개인정보 처리방침' }).first()).toHaveAttribute('href', '/privacy');

  const consent = page.getByRole('checkbox', { name: /뉴스레터를 이메일로 받는 데 동의합니다/ });
  const submit = page.getByRole('button', { name: '무료 구독하기' });
  await expect(consent).not.toBeChecked();
  await page.getByRole('textbox', { name: '이메일 주소' }).fill('newsletter-test@example.invalid');
  await submit.click();
  await expect(page.getByText('수신 동의에 체크한 뒤 구독 버튼을 눌러 주세요.')).toBeVisible();
  await expect(consent).toBeFocused();
  expect(submitted).toHaveLength(0);

  await consent.check();
  expect(submitted).toHaveLength(0);
  await submit.click();
  await expect(page.getByText('구독 신청이 완료됐습니다.')).toBeVisible();
  expect(submitted).toHaveLength(1);
  expect(submitted[0]).toMatchObject({
    email: 'newsletter-test@example.invalid',
    source: 'subscribe-page',
    source_slug: null,
    consent_text: '일의 무늬가 보내는 「오늘의 일」 뉴스레터를 이메일로 받는 데 동의합니다.',
  });
});

test('keeps the home form and adds a direct signup entry', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: '이메일 주소' })).toBeVisible();
  const entry = page.getByRole('link', { name: /오늘의 일 노동뉴스 핵심을 메일로 받아보세요/ });
  await expect(entry).toHaveAttribute('href', '/subscribe');
  await entry.click();
  await expect(page).toHaveURL(/\/subscribe$/);
});

test.describe('mobile navigation', () => {
  const { viewport, isMobile, hasTouch, deviceScaleFactor, userAgent } = devices['Pixel 7'];
  test.use({ viewport, isMobile, hasTouch, deviceScaleFactor, userAgent });

  test('offers newsletter signup in the mobile navigation', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: '추가 메뉴 열기' }).tap();
    await page.getByRole('navigation', { name: '주요 탐색' })
      .getByRole('link', { name: '뉴스레터 신청' }).tap();
    await expect(page).toHaveURL(/\/subscribe$/);
  });
});
