import { expect, test } from '@playwright/test';

const promo = 'a[href="/laws/2027"]';

for (const path of ['/', '/tools', '/laws/2027']) {
  test(`new year promotion expires at midnight KST on ${path}`, async ({ page }) => {
    await page.clock.install({ time: new Date('2027-01-31T14:55:00Z') });
    await page.goto(path);
    const desktop = page.locator('.editorial-desktop-links').locator(promo);
    const main = page.locator('#site-main').locator(promo);
    await expect(desktop).toHaveText('2027 달라지는 법');
    if (path === '/') {
      await expect(main).toContainText('2027년 새해 달라지는 노동관계법령');
      await expect(main).toContainText(/핵심 \d+건 · 시행일·할 일 · PPT로 받기/);
      await expect(page.locator(`#site-main ${promo} + a[href="/subscribe"]`)).toHaveCount(1);
    } else if (path === '/tools') {
      await expect(page.locator('.tools-dir__item').first()).toHaveAttribute('href', '/laws/2027');
    } else {
      await expect(desktop).toHaveAttribute('aria-current', 'page');
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '추가 메뉴 열기' }).click();
    const drawer = page.locator('#mobile-navigation');
    await expect(drawer.locator('a').first()).toHaveAttribute('href', '/laws/2027');
    if (path === '/laws/2027') {
      await expect(drawer.locator(promo)).toHaveAttribute('aria-current', 'page');
      await expect(drawer.locator('a[href="/laws"]')).not.toHaveAttribute('aria-current');
    }
    await page.clock.fastForward('05:00');
    await expect(page.locator('nav.glass-nav').locator(promo)).toHaveCount(0);
    if (path !== '/laws/2027') await expect(main).toHaveCount(0);
    await expect(drawer.locator('a').first()).toHaveAttribute('href', '/subscribe');
  });
}
