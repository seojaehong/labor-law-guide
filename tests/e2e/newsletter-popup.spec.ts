import { expect, test } from '@playwright/test';

const key = 'nl_modal_v1';

test('popup contains focus, remembers signup after dismissal, and never sends a real request', async ({ page }) => {
  const calls: unknown[] = [];
  await page.route('**/api/subscribers', async (route) => {
    calls.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { success: true } });
  });
  await page.clock.install();
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: '오늘의 일 뉴스레터 안내' });
  await expect(dialog).toHaveCount(0);
  await page.clock.runFor(20_100);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '안내 창 닫기' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => !document.activeElement?.closest('main'))).toBe(true);
  await dialog.getByRole('textbox', { name: '이메일 주소' }).fill('popup@example.invalid');
  await dialog.getByRole('checkbox', { name: /뉴스레터를 이메일로 받는 데 동의합니다/ }).check();
  await dialog.getByRole('button', { name: '구독하기', exact: true }).click();
  await expect(dialog.getByText('구독 신청이 완료됐습니다.')).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ source: 'popup' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBe('subscribed');
  await page.reload();
  await page.clock.runFor(21_000);
  await expect(dialog).toHaveCount(0);
});

test('dedicated signup page never shows an overlapping popup', async ({ page }) => {
  await page.clock.install();
  await page.goto('/subscribe');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.clock.runFor(21_000);
  await expect(page.getByRole('dialog', { name: '오늘의 일 뉴스레터 안내' })).toHaveCount(0);
});

test('ordinary Escape dismissal suppresses the next visit', async ({ page }) => {
  await page.clock.install();
  await page.goto('/');
  await page.clock.runFor(21_000);
  const dialog = page.getByRole('dialog', { name: '오늘의 일 뉴스레터 안내' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate((k) => Number.isFinite(Date.parse(localStorage.getItem(k) ?? '')), key)).toBe(true);
  await page.reload();
  await page.clock.runFor(21_000);
  await expect(dialog).toHaveCount(0);
});
