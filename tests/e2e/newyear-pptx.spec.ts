import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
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
    page.waitForEvent('download', { timeout: 20000 }),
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

for (const failure of ['404', 'timeout']) {
  test('08 uses system font after a failed Bold request, ' + failure, async ({ page }) => {
    await page.route('**/*-Bold.fntdata', route => {
      if (failure === '404') return route.fulfill({ status: 404 });
      // Leave the request pending until the client's ten-second deadline.
    });
    const start = Date.now();
    const deck = await download(page, 'PPT 내려받기');
    if (failure === 'timeout') expect(Date.now() - start).toBeGreaterThanOrEqual(10000);
    expect(deck.name).toContain('맑은 고딕');
    expect(deck.body).toContain('맑은 고딕');
    expect(deck.zip.file(/\.fntdata$/)).toHaveLength(0);
    await expect(page.getByText(/맑은 고딕/)).toBeVisible();
  });
}

test('09 rejects an 81 MiB file before preview', async ({ page }) => {
  await page.locator('input[accept=".pptx"]').evaluate(input => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(81 * 1024 ** 2)], 'large.pptx'));
    (input as HTMLInputElement).files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(page.getByText(/80MB 이하의 PPTX/)).toBeVisible();
  await expect(dialog(page)).not.toBeVisible();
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

test('R3-1 respects unchecked body artwork in automatic and manual fallback', async ({ page }) => {
  const png = await (await JSZip.loadAsync(fixture)).file(/^ppt\/media\/[^/]+$/)[0].async('nodebuffer');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  for (const title of ['Start', 'One', 'End']) {
    const slide = pptx.addSlide();
    slide.addText(title, { x: 0.6, y: 0.3, w: 12, h: 0.8, fontSize: 24 });
    slide.addImage({ data: 'data:image/png;base64,' + png.toString('base64'), x: 12, y: 6.9, w: 1, h: 0.5 });
  }
  const donor = await JSZip.loadAsync(await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
  const cover = 'ppt/slides/slide1.xml';
  donor.file(cover, (await donor.file(cover)!.async('string')).replace(/r:embed="[^"]+"/, 'r:embed="missing"'));
  const bytes = await donor.generateAsync({ type: 'nodebuffer' });
  for (const mode of ['checked', 'unchecked', 'manual']) {
    await upload(page, bytes);
    const logo = page.getByLabel('본문 로고 1');
    await expect(logo).toBeChecked();
    if (mode !== 'checked') await logo.uncheck();
    if (mode === 'manual') {
      await page.getByLabel('본문틀 장 번호').selectOption('3');
      await page.getByLabel('본문틀 장 번호').selectOption('2');
      await page.getByText('이대로 만들기').click();
      await expect(dialog(page).getByRole('alert')).toBeVisible();
    }
    const { zip, name } = await download(page, mode === 'manual' ? '회사 장식과 색상만 적용하기' : undefined);
    const media = zip.file(/^ppt\/media\/[^/]+$/);
    expect(media).toHaveLength(mode === 'checked' ? 1 : 0);
    if (mode === 'checked') expect(await media[0].async('nodebuffer')).toEqual(png);
    expect(name).toContain(mode === 'checked' ? '_회사장식' : '_회사색상');
  }
});

for (const variant of ['20/22/24pt', 'Contents']) {
  test('R3-2 clones the initial 1/2/5 selection without a recommendation, ' + variant, async ({ page }) => {
    const donor = await JSZip.loadAsync(fixture);
    for (const i of [2, 3, 4]) {
      const path = 'ppt/slides/slide' + i + '.xml';
      const slide = await donor.file(path)!.async('string');
      donor.file(path, variant === 'Contents'
        ? slide.replace(/<a:t>(One|Two|Three)<\/a:t>/, '<a:t>Contents</a:t>')
        : slide.replaceAll('sz="2000"', 'sz="' + (1600 + 200 * i) + '"'));
    }
    await upload(page, await donor.generateAsync({ type: 'nodebuffer' }));
    const body = page.getByLabel('본문틀 장 번호');
    await expect(body).toHaveValue('2');
    if (variant !== 'Contents') {
      await body.selectOption('3');
      await body.selectOption('2');
    }
    await expect(page.getByLabel('Fixed Ltd')).toBeChecked();
    await expect(page.getByLabel('ACME secret draft')).not.toBeChecked();
    const { zip, name } = await download(page);
    expect(name).toContain('_회사양식');
    const count = zip.file(/^ppt\/slides\/slide\d+\.xml$/).length;
    expect(count).toBe(26);
    for (let i = 2; i < count; i++) {
      expect(contents(await zip.file('ppt/slides/slide' + i + '.xml')!.async('string')).text).toContain('Fixed Ltd');
    }
  });
}

test('previews the original A4 proportions and explains portrait fallback', async ({ page }) => {
  const bytes = readFileSync('tests/fixtures/office/newyear-a4.pptx');
  await upload(page, bytes);
  const thumb = dialog(page).getByRole('img').first();
  const ratio = await thumb.evaluate(el => {
    const box = (el as SVGSVGElement).viewBox.baseVal;
    return box.width / box.height;
  });
  expect(ratio).toBeCloseTo(9906000 / 6858000);
  const { zip, name } = await download(page);
  expect(name).toContain('회사양식');
  const path = 'ppt/presentation.xml';
  expect(await zip.file(path)!.async('string')).toContain('cx="9906000" cy="6858000" type="A4"');
  const donor = await JSZip.loadAsync(bytes);
  donor.file(path, (await donor.file(path)!.async('string')).replace('cx="9906000" cy="6858000"', 'cx="6858000" cy="9906000"'));
  await upload(page, await donor.generateAsync({ type: 'nodebuffer' }));
  await expect(dialog(page)).toContainText('세로 양식은 아직 지원하지 않아요');
  await expect(dialog(page)).not.toContainText('장 구성을 찾지 못했어요');
});

test('keeps the picker open instead of downloading colors when no body title is usable', async ({ page }) => {
  const donor = await JSZip.loadAsync(fixture);
  for (const i of [2, 3, 4]) {
    const path = 'ppt/slides/slide' + i + '.xml';
    donor.file(path, (await donor.file(path)!.async('string')).replace(/<p:sp>[\s\S]*?<\/p:sp>/g, ''));
  }
  await upload(page, await donor.generateAsync({ type: 'nodebuffer' }));
  await expect(dialog(page).locator('select')).toHaveCount(3);
  await page.getByRole('button', { name: '이대로 만들기' }).click();
  await expect(dialog(page).getByRole('alert')).toBeVisible();
  await expect(dialog(page).getByText('회사 장식과 색상만 적용하기')).toBeVisible();
});
