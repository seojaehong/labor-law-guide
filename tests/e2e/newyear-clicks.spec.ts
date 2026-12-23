import { expect, test, type Page } from '@playwright/test';

// 기록 주소가 막혀도 받기와 복사는 끝나고, 보낸 내용은 버튼 이름과 성공 여부뿐이다.
async function open(page: Page) {
  const sent: unknown[] = [];
  await page.route('**/api/laws/usage', route => {
    sent.push(route.request().postDataJSON());
    return route.abort();
  });
  await page.goto('/laws/2027');
  await expect(page.getByRole('button', { name: 'PPT 내려받기' })).toBeEnabled();
  return sent;
}

test('counts PPT downloads and copies even when recording fails', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const sent = await open(page);
  await page.getByLabel('카드형', { exact: true }).check();
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.getByRole('button', { name: 'PPT 내려받기' }).click(),
  ]);
  expect(file.suggestedFilename()).toContain('카드형');
  await page.getByRole('button', { name: '전체 복사' }).click();
  await expect(page.getByText('출처와 함께 복사했습니다.')).toBeVisible();
  await page.locator('article.ny-card').first().getByRole('button', { name: '복사' }).click();
  await expect.poll(() => sent).toEqual([
    { action: 'ppt-toss-present', ok: true }, { action: 'copy-all', ok: true }, { action: 'copy-item', ok: true },
  ]);
});

test('counts how far a company template got', async ({ page }) => {
  const sent = await open(page);
  const input = page.locator('input[accept=".pptx"]');
  await input.setInputFiles({ name: 'broken.pptx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a pptx') });
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).click();
  await input.setInputFiles('tests/fixtures/office/newyear-company.pptx');
  await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.getByRole('button', { name: '이대로 만들기', exact: true }).click(),
  ]);
  await expect.poll(() => sent).toEqual([
    { action: 'ppt-company-open', ok: false }, { action: 'ppt-company-open', ok: true }, { action: 'ppt-company-3', ok: true },
  ]);
});

test('counts prompt copies without the company details typed in', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.install({ time: new Date('2027-01-01T00:00:00+09:00') });
  const sent = await open(page);
  const panel = page.getByRole('region', { name: 'AI에게 맡기기' });
  await panel.locator('summary').click();
  await panel.getByLabel('업종').fill('제조업');
  await panel.getByRole('radio', { name: /할 일 점검표/ }).check();
  await panel.getByRole('button', { name: '프롬프트 복사' }).click();
  await expect(panel.getByText('복사됨')).toBeVisible();
  await expect.poll(() => sent).toEqual([{ action: 'prompt-checklist', ok: true }]);
});
