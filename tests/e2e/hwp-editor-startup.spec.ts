import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { HwpDocument, initSync } from '@rhwp/core';

function fixture() {
  const require = createRequire(resolve('package.json'));
  initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) });
  const doc = HwpDocument.createEmpty();
  try {
    doc.insertText(0, 0, 0, '가다 .');
    return { name: 'startup.hwpx', mimeType: 'application/octet-stream', buffer: Buffer.from(doc.exportHwpx()) };
  } finally { doc.free(); }
}

const hashed = /\/hwp-editor\/index\.[a-f0-9]{16}\.html/;
test('without AbortSignal.any an unresponsive hashed iframe recovers once and sends the review to the worker', async ({ page }) => {
  test.setTimeout(90_000);
  const frames: string[] = [];
  page.on('request', request => {
    if (request.isNavigationRequest() && /\/hwp-editor\/index[.]/.test(request.url())) frames.push(new URL(request.url()).pathname);
  });
  await page.addInitScript(() => {
    if (window === window.parent) Object.defineProperty(AbortSignal, 'any', { value: undefined });
    Worker.prototype.postMessage = new Proxy(Worker.prototype.postMessage, {
      apply(method, worker, args) {
        if (args[0]?.input) performance.mark('review-worker-check');
        return Reflect.apply(method, worker, args);
      },
    });
  });
  await page.route(hashed, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Offline</title>' }));
  await page.goto('/hwp-editor');
  await expect(page.locator('[data-engine-ready=true]')).toBeVisible({ timeout: 30_000 });
  await page.locator('input[type=file]').setInputFiles(fixture());
  await expect(page.locator('.he-card-main')).toHaveCount(1, { timeout: 25_000 });
  expect(frames).toEqual([expect.stringMatching(hashed), '/hwp-editor/index.html']);
  await expect(page.locator('.he-host iframe')).toHaveCount(1);
  const workerChecks = () => page.evaluate(() => performance.getEntriesByName('review-worker-check').length);
  const initial = await workerChecks();
  expect(initial).toBeGreaterThan(0);
  await page.frameLocator('.he-host iframe').getByLabel('문서 편집 입력').focus();
  await page.keyboard.insertText('추가 문장 .');
  await expect.poll(workerChecks).toBeGreaterThan(initial);
});

test('the legacy iframe opens and saves while the review engine is unavailable', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route(hashed, route => route.fulfill({ status: 404, body: '' }));
  await page.route(/\/_next\/static\/chunks\/[^/?]*engine_bundle[^/?]*\.js/, route => route.abort());
  await page.addInitScript(() => {
    if (window !== window.parent) Object.defineProperty(window, 'llgReviewV2', { set() {} });
  });
  await page.goto('/hwp-editor');
  await expect(page.locator('.he-review-retry')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.he-bar button').first()).toBeEnabled();
  await page.locator('.he-review-title button').click();
  await page.locator('input[type=file]').setInputFiles(resolve('tests/fixtures/laws/sample-rules.hwpx'));
  await expect(page.locator('.he-file')).toContainText('sample-rules.hwpx', { timeout: 25_000 });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'hwpx 로 저장' }).click();
  expect((await download).suggestedFilename()).toBe('sample-rules_수정.hwpx');
});
