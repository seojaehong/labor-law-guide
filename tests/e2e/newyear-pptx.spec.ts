import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { SaxesParser } from 'saxes';

function contents(xml: string) {
  const text: string[] = [], metadata: string[] = [];
  const parser = new SaxesParser({ xmlns: true });
  let inText = false;
  parser.on('opentag', tag => {
    inText = tag.local === 't' && tag.uri === 'http://schemas.openxmlformats.org/drawingml/2006/main';
    if (tag.local === 'cNvPr') {
      for (const key of ['name', 'descr', 'title']) metadata.push(tag.attributes[key]?.value ?? '');
    }
  });
  parser.on('text', value => { if (inText) text.push(value); });
  parser.on('closetag', () => { inText = false; });
  parser.write(xml).close();
  return { text, metadata };
}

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
  const { text, metadata } = contents((await download(page)).body);
  expect(text).toContain('Fixed Ltd');
  expect(text).not.toContain('Example One');
  expect(metadata).not.toContain('Example One');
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
  const { text, metadata } = contents(body);
  expect(text).toContain('바뀌는 숫자');
  for (const label of ['Fixed Ltd', 'ACME secret draft', 'Example One']) {
    expect(text).not.toContain(label);
    expect(metadata).not.toContain(label);
  }
  expect(fonts).toEqual([]);
});

test('10 mobile picker targets are at least 44px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await upload(page);
  await page.getByText('다른 장 고르기').click();
  expect(await dialog(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const targets = dialog(page).locator('select, button[aria-label="닫기"]');
  await expect(targets).toHaveCount(4);
  for (const target of await targets.all()) {
    const box = await target.boundingBox();
    expect.soft(box!.height).toBeGreaterThanOrEqual(44);
    expect.soft(box!.width).toBeGreaterThanOrEqual(44);
  }
});

test('R2-4 preserves a full-page picture cover when initial values are unchanged', async ({ page }) => {
  const donor = await JSZip.loadAsync(fixture);
  const path = 'ppt/slides/slide1.xml';
  donor.file(path, (await donor.file(path)!.async('string')).replace(/<p:sp>[\s\S]*?<\/p:sp>/g, '')
    .replace(/<a:off [^>]+\/>/g, '<a:off x="0" y="0"/>')
    .replace(/<a:ext cx="[^"]+" cy="[^"]+"\/>/g, '<a:ext cx="12192000" cy="6858000"/>'));
  await upload(page, await donor.generateAsync({ type: 'nodebuffer' }));
  await expect(dialog(page).getByLabel('표지 장 번호')).toHaveValue('1');
  const { zip, name } = await download(page);
  expect(name).toContain('회사장식');
  expect(await zip.file(path)!.async('string')).toContain('<p:pic>');
  expect(await zip.file(/^ppt\/media\/[^/]+$/)[0].async('nodebuffer'))
    .toEqual(await donor.file(/^ppt\/media\/[^/]+$/)[0].async('nodebuffer'));
});

test('R2-7 reports both missing template and failed font in message and filename', async ({ page }) => {
  await page.route('**/*-Bold.fntdata', route => route.fulfill({ status: 404 }));
  const donor = await JSZip.loadAsync(fixture);
  donor.remove('ppt/media');
  await upload(page, await donor.generateAsync({ type: 'nodebuffer' }));
  const deck = await download(page);
  expect.soft(deck.name).toContain('_회사색상_맑은 고딕');
  expect(contents(deck.body).text).not.toContain('Fixed Ltd');
  expect(deck.zip.file(/\.fntdata$/)).toHaveLength(0);
  await expect(page.getByText(/회사 장표를 복제.*맑은 고딕/)).toBeVisible();
});

test('R2 keyboard navigation returns focus to the template button on Escape', async ({ page }) => {
  const trigger = page.getByRole('button', { name: '우리 회사 양식으로 받기' });
  await trigger.focus();
  await upload(page);
  await expect(dialog(page).getByLabel('닫기')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog(page).getByRole('checkbox').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test('R2-4 offers decoration-only recovery after a manual clone fails', async ({ page }) => {
  const donor = await JSZip.loadAsync(fixture);
  donor.remove('ppt/media');
  await upload(page, await donor.generateAsync({ type: 'nodebuffer' }));
  await page.getByText('다른 장 고르기').click();
  await page.getByLabel('본문틀 장 번호').selectOption('3');
  await page.getByText('이대로 만들기').click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: '회사 장식과 색상만 적용하기' })).toBeVisible();
  const deck = await download(page, '회사 장식과 색상만 적용하기');
  expect(deck.name).toContain('_회사색상');
  expect(contents(deck.body).text).not.toContain('Fixed Ltd');
});
