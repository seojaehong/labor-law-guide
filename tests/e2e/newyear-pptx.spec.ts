import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';

const fixture = readFileSync('tests/fixtures/office/newyear-company.pptx');
const dialog = (page: Page) => page.getByRole('dialog');
async function upload(page: Page, buffer: Buffer = fixture) {
  await page.locator('input[accept=".pptx"]').setInputFiles({
    name: 'sample.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer,
  });
  await expect(dialog(page)).toBeVisible({ timeout: 15000 });
}

async function download(page: Page, name = '이대로 만들기') {
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.getByRole('button', { name, exact: true }).click(),
  ]);
  const zip = await JSZip.loadAsync(readFileSync(await file.path()));
  const slides = zip.file(/^ppt\/slides\/slide\d+\.xml$/);
  expect(slides.length).toBeGreaterThan(15);
  return { zip, name: file.suggestedFilename(), body: await zip.file('ppt/slides/slide2.xml')!.async('string') };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/laws/2027');
  await expect(page.getByRole('button', { name: 'PPT 내려받기' })).toBeEnabled();
});

test('11 downloads the selected style and font from the rendered form', async ({ page }) => {
  await expect(page.getByLabel('보고서형', { exact: true })).toBeChecked();
  await expect(page.getByLabel('프리젠테이션체')).toBeChecked();
  await page.getByLabel('공공 보고서형(블루)').check();
  await page.getByLabel('나눔스퀘어 네오').check();
  const { name, zip, body } = await download(page, 'PPT 내려받기');
  expect(name).toContain('공공 보고서형(블루)_나눔스퀘어 네오');
  expect(zip.file(/\.fntdata$/)).toHaveLength(2);
  expect(body).toContain('YE Deck Square');
  expect(await zip.file('ppt/slides/slide3.xml')!.async('string')).toContain('AnnualBlueBand');
});

test('06 automatic fallback and manual recovery for a missing cover image', async ({ page }) => {
  const donor = await JSZip.loadAsync(fixture);
  donor.remove('ppt/media');
  const bytes = await donor.generateAsync({ type: 'nodebuffer' });
  await upload(page, bytes);
  const automatic = await download(page);
  expect(automatic.body).not.toContain('Example One');
  await upload(page, bytes);
  await page.getByText('다른 장 고르기').click();
  await page.getByLabel('본문틀 장 번호').selectOption('3');
  await page.getByText('이대로 만들기').click();
  await expect(dialog(page).getByText(/만들지 못했어요/)).toBeVisible();
  const fallback = await download(page, '기본 PPT로 받기');
  expect(fallback.name).toContain('보고서형_프리젠테이션체');
});

test('07 selects three slides without a recommendation', async ({ page }) => {
  const donor = await JSZip.loadAsync(fixture);
  const path = 'ppt/presentation.xml';
  let index = 0;
  donor.file(path, (await donor.file(path)!.async('string')).replace(/<p:sldId [^>]+\/>/g,
    tag => [1, 2, 5].includes(++index) ? tag : ''));
  await upload(page, await donor.generateAsync({ type: 'nodebuffer' }));
  for (const [i, role] of ['표지', '본문틀', '끝장'].entries()) {
    await page.getByLabel(role + ' 장 번호').selectOption(String(i + 1), { timeout: 3000 });
  }
  expect((await download(page)).body).toContain('Example One');
});

test('08 uses system font after a failed Bold request', async ({ page }) => {
  await page.route('**/*-Bold.fntdata', route => route.fulfill({ status: 404 }));
  const deck = await download(page, 'PPT 내려받기');
  expect(deck.name).toContain('맑은 고딕');
  expect(deck.body).toContain('맑은 고딕');
  expect(deck.zip.file(/\.fntdata$/)).toHaveLength(0);
  await expect(page.getByText(/맑은 고딕/)).toBeVisible();
});

test('09 11 edits repeated text and downloads a clone without font requests', async ({ page }) => {
  const fonts: string[] = [];
  page.on('request', request => { if (request.url().endsWith('.fntdata')) fonts.push(request.url()); });
  await upload(page);
  await expect(dialog(page).getByText('유지되는 반복 문구')).toBeVisible();
  await expect(page.getByLabel('ACME secret draft')).not.toBeChecked();
  await page.getByLabel('Fixed Ltd').uncheck();
  const { body } = await download(page);
  expect(body).not.toContain('Fixed Ltd');
  expect(body).not.toContain('ACME secret draft');
  expect(body).toContain('Example One');
  expect(fonts).toEqual([]);
});

test('10 mobile picker targets are at least 44px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await upload(page);
  await page.getByText('다른 장 고르기').click();
  const targets = dialog(page).locator('select, button[aria-label="닫기"]');
  await expect(targets).toHaveCount(4);
  for (const target of await targets.all()) {
    const box = await target.boundingBox();
    expect.soft(box!.height).toBeGreaterThanOrEqual(44);
    expect.soft(box!.width).toBeGreaterThanOrEqual(44);
  }
});
