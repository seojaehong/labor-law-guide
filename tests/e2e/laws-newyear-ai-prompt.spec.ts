import { readFileSync } from 'node:fs';
import { newYearEdition } from '../../src/content/laws-newyear';
import { buildNewYear } from '../../src/lib/laws/newyear';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00+09:00') });
  await page.goto('/laws/2027');
  await expect(page.getByRole('region', { name: 'AI에게 맡기기' })).toBeVisible();
});

test('shows the legal basis on each of the 15 cards', async ({ page }) => {
  const { items } = buildNewYear(newYearEdition(2027)!, JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')));
  await expect(page.locator('article.ny-card')).toHaveCount(15);
  for (const item of items) {
    await expect(page.locator('#' + item.id).getByText('근거 ' + item.basisText, { exact: true })).toBeVisible();
  }
});

test('shares all three company fields across formats and isolates sender details', async ({ page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  const panel = page.getByRole('region', { name: 'AI에게 맡기기' });
  const summary = panel.locator('summary');
  const copy = panel.getByRole('button', { name: '프롬프트 복사' });
  const manual = panel.getByLabel('직접 복사할 프롬프트');
  await summary.click();
  await panel.getByLabel('업종').fill(' 제조업 ');
  await panel.getByLabel('상시 근로자 수').fill('35명');
  await panel.getByLabel('기존 규정·관행').fill('시차 출퇴근제 운영');
  await summary.click();
  await expect.soft(summary).toContainText('제조업 · 35명 입력됨');
  await expect(panel.getByText(/발표 자료가 필요하면/)).toBeVisible();
  await expect(panel.getByRole('radio')).toHaveCount(3);
  await panel.getByRole('radio', { name: /할 일 점검표/ }).check();
  await expect(summary).toContainText('제조업 · 35명 입력됨');
  await copy.click();
  await expect(manual).toHaveValue(/- 업종: 제조업\n- 상시 근로자 수: 35명\n- 기존 규정·관행: 시차 출퇴근제 운영/);
  await expect(manual).not.toHaveValue(/보내는 곳/);
  await summary.click();
  await expect(panel.getByLabel('업종')).toHaveValue(' 제조업 ');
  await expect(panel.getByLabel('상시 근로자 수')).toHaveValue('35명');
  await expect(panel.getByLabel('기존 규정·관행')).toHaveValue('시차 출퇴근제 운영');
  await panel.getByLabel('업종').fill('서비스업');
  await summary.click();
  for (const name of [/할 일 점검표/, /회사 맞춤 PPT/]) {
    await panel.getByRole('radio', { name }).check();
    await expect(summary).toContainText('서비스업 · 35명 입력됨');
    await copy.click();
    await expect(manual).toHaveValue(/- 업종: 서비스업\n- 상시 근로자 수: 35명\n- 기존 규정·관행: 시차 출퇴근제 운영/);
    await expect(manual).not.toHaveValue(/보내는 곳/);
  }
  await panel.getByRole('radio', { name: /고객사 안내문/ }).check();
  await copy.click();
  await expect(manual).toHaveValue(/보내는 곳/);
  await expect(manual).toHaveValue(/- 업종: 서비스업\n- 상시 근로자 수: 35명\n- 기존 규정·관행: 시차 출퇴근제 운영\n/);
  await expect(manual).not.toHaveValue(/PPT/);
});

test('uses the control border for all three inputs in both themes', async ({ page }) => {
  const panel = page.getByRole('region', { name: 'AI에게 맡기기' });
  await panel.locator('summary').click();
  for (const dark of [false, true]) {
    await page.evaluate(value => document.documentElement.classList.toggle('dark', value), dark);
    const border = await panel.evaluate(el => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-control-border)';
      el.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    const inputs = panel.getByRole('textbox');
    await expect(inputs).toHaveCount(3);
    for (const input of await inputs.all()) await expect(input).toHaveCSS('border-top-color', border);
  }
});

test('shows a busy button and status while clipboard permission is pending', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => new Promise<void>(resolve => {
        window.addEventListener('allow-copy', () => resolve(), { once: true });
      }) },
    });
  });
  const panel = page.getByRole('region', { name: 'AI에게 맡기기' });
  const button = panel.getByRole('button');
  const status = panel.getByRole('status');
  await button.click();
  await expect(button).toBeDisabled();
  await expect(button).toHaveText('복사 중…');
  await expect(button).toHaveCSS('cursor', 'wait');
  await expect(button).not.toHaveCSS('opacity', '1');
  await expect(status).toContainText('복사 중');
  await expect(status).not.toContainText('붙여 넣으세요');
  await page.evaluate(() => window.dispatchEvent(new Event('allow-copy')));
  await expect(button).toBeEnabled();
  await expect(status).toContainText('복사됨');
});
