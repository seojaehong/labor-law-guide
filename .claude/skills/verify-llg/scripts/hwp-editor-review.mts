import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Locator, Page, Request } from 'playwright';
import { HwpDocument, initSync } from '@rhwp/core';
import { isAnalyticsBatch } from './analytics-wire.mts';

const require = createRequire(import.meta.url);
type Step = (name: string, expected: RegExp, actual: string) => void;

export const editorMarkers = ['합성표지글', '연습.hwp', '합성 각주', '각주와 글자모양', '쪽 계산', '배포 표식', '긴 문단', '합성마지막본문'];

function fixture(fill: (doc: HwpDocument) => void, hwp = false) {
  const doc = HwpDocument.createEmpty();
  try {
    fill(doc);
    return { name: hwp ? '연습.hwp' : '연습.hwpx', mimeType: 'application/octet-stream',
      buffer: Buffer.from(hwp ? doc.exportHwp() : doc.exportHwpx()) };
  } finally { doc.free(); }
}

export async function hwpReviewJourney(p: Page, step: Step, out: string) {
  initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) });
  const file = p.locator('input[type=file]');
  const panel = p.getByRole('complementary', { name: '퇴고', exact: true });
  const cards = panel.locator('.he-card-main');
  const change = panel.locator('.he-replace');
  const open = p.locator('.he-btn-primary').first();
  await open.waitFor();
  await p.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.he-btn-primary')?.disabled);
  const ready = await panel.getAttribute('data-engine-ready');
  step('파일 선택 전 퇴고 준비', /^true$/, String(ready));
  await p.evaluate(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelector('.he-file')) {
        performance.mark('llg-test-file-open');
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  const requests: Request[] = [];
  const record = (r: Request) => requests.push(r);
  p.on('request', record);
  await file.setInputFiles(fixture(doc => {
    doc.insertText(0, 0, 0, '합성표지글 공사장에 살수 차량을 배치한다 .');
  }));
  await cards.first().waitFor({ timeout: 90000 });
  step('문서 종류', /^일반$/, await panel.locator('.he-genre b').innerText());
  step('살수와 마침표', /^2$/, String(await cards.count()));
  const spacing = cards.filter({ hasText: '살수' });
  await spacing.scrollIntoViewIfNeeded();
  if (p.viewportSize()?.width === 1280) {
    await spacing.evaluate(el => window.scrollBy({ top: el.getBoundingClientRect().top - innerHeight / 3, behavior: 'instant' }));
  }
  const pageY = await p.evaluate(() => window.scrollY);
  await spacing.click();
  if (p.viewportSize()?.width === 1280) {
    step('PC 카드 선택 전후 페이지 위치', /^true /,
      await p.evaluate(before => `${before > 0 && window.scrollY === before} ${before} → ${window.scrollY}`, pageY));
  }
  step('살수는 안내만', /^0$/, String(await change.count()));
  const punctuation = cards.filter({ hasText: '마침표' });
  await punctuation.focus();
  await p.keyboard.press('Enter');
  const cardFocus = await punctuation.evaluate(el => el === document.activeElement);
  step('Enter 후 카드 포커스', /^true$/, String(cardFocus));
  if (cardFocus) {
    await p.keyboard.press('Tab');
    step('Tab 후 바꾸기 포커스', /^true$/, String(await change.evaluate(el => el === document.activeElement)));
  }
  await p.evaluate(() => document.documentElement.classList.add('dark'));
  const colors = await change.evaluate(el => {
    const expected = document.createElement('span');
    expected.style.color = 'var(--color-on-accent-ink)';
    el.append(expected);
    const matches = getComputedStyle(expected).color === getComputedStyle(el).color;
    expected.remove();
    return matches;
  });
  step('다크 모드 버튼 글자색', /^true$/, String(colors));
  await p.evaluate(() => document.documentElement.classList.remove('dark'));
  await change.click();
  await punctuation.waitFor({ state: 'detached' });
  await cards.first().waitFor();
  step('교정 뒤 안내 카드', /^1$/, String(await cards.count()));
  const opened = await p.evaluate(() => performance.timeOrigin + performance.getEntriesByName('llg-test-file-open')[0].startTime);
  p.off('request', record);
  const urls = (rs: Request[]) => rs.map(r => new URL(r.url()).pathname).join(', ');
  const bootstrap = requests.filter(r => r.timing().startTime < opened);
  step('편집기 기동 요청 (파일 선택부터 열림까지)', /^\d+건/, `${bootstrap.length}건 ${urls(bootstrap)}`);
  // Include GA batches in the text and filename check below.
  // 운영 도메인에서는 클라우드플레어가 방문 통계 비콘(static.cloudflareinsights.com/beacon.min.js)을 덧붙인다
  const analytics = [/^https:\/\/www\.googletagmanager\.com\//, /^https:\/\/[a-z0-9.-]*google-analytics\.com\//,
    /^https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/, /^https:\/\/[a-z0-9.-]+\/cdn-cgi\/rum/];
  const own = requests.filter(r => !isAnalyticsBatch(r.url()) && !analytics.some(a => a.test(r.url())));
  step('파일 선택부터 외부 출처 요청(방문 통계 제외)', /^$/, urls(own.filter(r => new URL(r.url()).origin !== new URL(p.url()).origin)));
  step('파일 선택부터 퇴고 청크 요청', /^$/, urls(own.filter(r => /toego.*engine|engine.bundle/i.test(r.url()))));
  step('파일 열림부터 최초 점검·교정·재점검 요청(방문 통계 제외)', /^$/, urls(own.filter(r => r.timing().startTime >= opened)));
  // Re-open a clean document through the file picker after making an edit.
  const accept = (dialog: import('playwright').Dialog) => dialog.accept();
  p.removeAllListeners('dialog');
  p.on('dialog', accept);
  await file.setInputFiles(fixture(doc => doc.insertText(0, 0, 0, '할수 있다')));
  const oldCard = cards.filter({ hasText: '할수' });
  await oldCard.click();
  const oldElement = await oldCard.elementHandle();
  await file.setInputFiles(fixture(doc => doc.insertText(0, 0, 0, '할수박')));
  await panel.getByText('공개 규칙에 걸린 표현이 없어요.', { exact: true }).waitFor();
  step('이전 문서에서 선택한 카드 제거', /^false$/, String(await oldElement?.evaluate(el => el.isConnected)));
  await oldElement?.dispose();
  step('다른 파일의 첫 점검 뒤 이전 카드', /^0$/, String(await cards.count()));
  await file.setInputFiles(fixture(doc => {
    doc.insertText(0, 0, 0, '가다 . 뒤');
    doc.createHeaderFooter(0, true, 0);
    doc.insertTextInHeaderFooter(0, true, 0, 0, 0, '900101-' + '1234567');
  }, true));
  const stopped = panel.getByText(/주민등록번호 모양의 숫자가 있어 멈췄습니다/);
  await stopped.or(cards.first()).first().waitFor();
  step('머리말 모양 검사', /^true$/, String(await stopped.isVisible()));
  await panel.getByRole('button', { name: '접기' }).click();
  await p.getByRole('button', { name: '퇴고 열기' }).click();
  await stopped.or(cards.first()).first().waitFor();
  step('머리말 재점검', /^true$/, String(await stopped.isVisible()));
  await file.setInputFiles(fixture(doc => {
    doc.insertText(0, 0, 0, '본문');
    const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, 1, 1));
    doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, '가다 .');
    doc.setCellProperties(0, paraIdx, controlIdx, 0, JSON.stringify({ cellProtect: true }));
  }, true));
  await punctuation.click();
  step('보호 셀 바꾸기 단추', /^0$/, String(await change.count()));
  if (p.viewportSize()?.width === 390) await verifyMobileLayout(p, step, out);
  await verifyReviewEditing(p, step);
}

async function verifyMobileLayout(p: Page, step: Step, out: string) {
  const frame = p.frameLocator('.he-host iframe');
  const file = p.locator('input[type=file]');
  // Reopen after choosing fit-page to exercise restoration of a prior view.
  await frame.locator('#sb-zoom-fit').click();
  const card = p.locator('.he-card-main').filter({ hasText: '마침표' });
  const view = frame.locator('#scroll-container');
  for (const narrowBody of [true, false]) {
    const name = narrowBody ? '비대칭 여백.hwpx' : '가로 선택.hwpx';
    const sample = fixture(doc => {
      if (narrowBody) doc.setPageDef(0, JSON.stringify({ marginLeft: 18000, marginRight: 14000 }));
      doc.insertText(0, 0, 0, '안내 문장이다' + ' '.repeat(88) + '.');
    });
    const saved = new HwpDocument(sample.buffer);
    let info: { width: number; bodyLeft: number; bodyRight: number; firstLine: { y: number; height: number } };
    try {
      info = { ...JSON.parse(saved.getPageInfo(0)), firstLine: JSON.parse(saved.getCursorRect(0, 0, 0)) };
    } finally { saved.free(); }
    await file.setInputFiles({ ...sample, name });
    await p.locator('.he-file').filter({ hasText: name }).waitFor();
    await card.waitFor();
    const geometry = await view.evaluate((el, info) => {
      const page = el.querySelector('.document-page-canvas')!.getBoundingClientRect();
      const zoom = page.width / info.width;
      const bodyWidth = info.bodyRight - info.bodyLeft;
      const offset = page.left + info.bodyLeft * zoom - el.getBoundingClientRect().left - el.clientLeft;
      const lineTop = page.top + info.firstLine.y * zoom - el.getBoundingClientRect().top - el.clientTop;
      const lineVisible = lineTop >= 0 && lineTop + info.firstLine.height * zoom <= el.clientHeight;
      return { offset, lineVisible, bodyWidth, viewport: el.clientWidth, scaledWidth: bodyWidth * zoom,
        fontPx: 10 * 96 / 72 * zoom, scrollLeft: el.scrollLeft, scrollable: el.scrollWidth > el.clientWidth };
    }, info);
    const fits = narrowBody
      ? Math.abs(geometry.offset + geometry.scaledWidth - geometry.viewport) <= 1 && geometry.fontPx > 9
      : geometry.scaledWidth > geometry.viewport && Math.abs(geometry.fontPx - 9) < 0.01 && geometry.scrollable;
    step(narrowBody ? '비대칭 여백 문서의 본문 폭 맞춤' : '10pt 최소 크기와 가로 스크롤',
      /^true /, `${fits && geometry.lineVisible && Math.abs(geometry.offset - 8) <= 1} ${JSON.stringify(geometry)}`);
  }
  const gaps = await frame.locator('#status-bar').evaluate(el => {
    const [page, section, mode] = ['#sb-page', '#sb-section', '#sb-mode'].map(id => el.querySelector(id)!.getBoundingClientRect());
    return [section.left - page.right, mode.left - section.right];
  });
  step('쪽·구역·입력 상태 간격', /^true /, String(gaps.every(gap => gap >= 6)) + ' ' + gaps.join(', '));
  mkdirSync(out, { recursive: true });
  await p.locator('.he-frame').evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 120));
  await p.screenshot({ path: join(out, 'mobile-fit-390.png') });
  await frame.locator('#sb-zoom-display').click();
  await frame.locator('.zoom-dialog input[value="custom"]').check();
  const percent = frame.locator('input[aria-describedby="zoom-dialog-custom-error"]');
  await percent.fill('120');
  await percent.press('Enter');
  await frame.locator('#sb-zoom-val').filter({ hasText: '120%' }).waitFor();
  await card.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const cardPageY = await p.evaluate(() => window.scrollY);
  await p.screenshot({ path: join(out, 'mobile-card-390.png') });
  await card.click();
  const highlight = frame.locator('.selection-highlight:visible').first();
  const edges = await highlight.evaluate(el => {
    const view = el.closest('#scroll-container')!;
    const rect = el.getBoundingClientRect();
    const bounds = view.getBoundingClientRect();
    const offset = rect.left - bounds.left;
    return { visible: offset >= -1 && offset + Math.min(rect.width, view.clientWidth) <= view.clientWidth + 1
      && rect.top >= bounds.top - 1 && rect.bottom <= bounds.top + view.clientHeight + 1,
      offset, width: rect.width, viewport: view.clientWidth, top: rect.top - bounds.top };
  });
  step('확대 후 선택 구절의 시작과 표시 가능한 폭', /"visible":true/, JSON.stringify(edges));
  const viewport = p.viewportSize()!;
  const selectedPageY = await p.evaluate(() => window.scrollY);
  step('카드에서 본문으로 페이지 이동', /^true /, `${selectedPageY < cardPageY} ${cardPageY} → ${selectedPageY}`);
  await checkHostLine(p, highlight, step, '390px 메뉴 아래 선택 시작 줄');
  await p.screenshot({ path: join(out, 'mobile-selection-390.png') });
  await verifyKeyboardAndLandscape(p, card, highlight, step);
  await verifyMissingSelection(p, card, view, step);
  await verifyFitBoundary(p, step);
  await p.setViewportSize(viewport);
}

async function verifyKeyboardAndLandscape(p: Page, card: Locator, highlight: Locator, step: Step) {
  const frame = p.frameLocator('.he-host iframe');
  // With more vertical room, keyboard selection can keep both targets on screen.
  await p.setViewportSize({ width: 390, height: 1080 });
  await card.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await card.focus();
  await p.keyboard.press('Enter');
  await checkHostLine(p, highlight, step, '390×1080 Enter 후 선택 줄');
  const cardFits = await card.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return document.activeElement === el && rect.top >= document.querySelector('.editorial-nav')!.getBoundingClientRect().bottom
      && rect.bottom <= innerHeight;
  });
  step('390×1080 Enter 후 카드도 표시', /^true$/, String(cardFits));
  await p.setViewportSize({ width: 667, height: 375 });
  const toolbar = frame.locator('#icon-toolbar');
  if (await toolbar.isVisible()) {
    await frame.getByLabel('문서 편집 입력').press('Control+F1');
    await card.click();
  }
  step('667×375 도구 상자 접힘', /^true$/, String(await toolbar.isHidden() && await frame.locator('#style-bar').isHidden()));
  // Position the selected line just inside the editor, where centering the frame hides it.
  await highlight.evaluate(el => {
    const view = el.closest('#scroll-container')!;
    view.scrollTop += el.getBoundingClientRect().top - view.getBoundingClientRect().top - 2;
  });
  await card.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await card.click();
  await checkHostLine(p, highlight, step, '667×375 카드 클릭 후 메뉴 아래 선택 줄');
  await card.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await p.locator('.he-replace').focus();
  await p.keyboard.press('Shift+Tab');
  const focusY = await p.evaluate(() => scrollY);
  await p.keyboard.press('Enter');
  const focus = await card.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const list = el.closest('.he-review-items')!.getBoundingClientRect();
    const top = Math.max(rect.top, list.top, document.querySelector('.editorial-nav')!.getBoundingClientRect().bottom);
    const bottom = Math.min(rect.bottom, list.bottom, innerHeight);
    return { active: document.activeElement === el, visible: rect.top >= top - 1 && rect.bottom <= bottom + 1 &&
      el.contains(document.elementFromPoint(rect.x + rect.width / 2, (top + bottom) / 2)), top, bottom, cardHeight: rect.height };
  });
  const enterY = await p.evaluate(() => scrollY);
  step('667×375 Enter 후 보이는 카드 포커스', /^true /, `${focus.active && focus.visible && enterY === focusY} ${JSON.stringify(focus)} ${focusY} → ${enterY}`);
  await p.keyboard.press('Tab');
  step('667×375 Tab 후 바꾸기', /^true$/, String(await p.locator('.he-replace').evaluate(el => el === document.activeElement)));
  await p.keyboard.press('Tab');
  const show = p.getByRole('button', { name: '본문 위치 보기' });
  step('667×375 다음 Tab은 본문 위치 보기', /^true$/, String(await show.evaluate(el => el === document.activeElement)));
  await p.keyboard.press('Enter');
  await checkHostLine(p, highlight, step, '667×375 본문 위치 보기 후 선택 줄');
}

async function verifyMissingSelection(p: Page, card: Locator, view: Locator, step: Step) {
  // A valid caret alone cannot make an invisible selection navigable.
  const hidden = await view.evaluateHandle(el => {
    const style = el.ownerDocument.createElement('style');
    style.textContent = '.selection-highlight { width: 0 !important; height: 0 !important; }';
    return el.ownerDocument.head.appendChild(style);
  });
  await card.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const before = await p.evaluate(() => scrollY);
  await card.click();
  const after = await p.evaluate(() => scrollY);
  const selected = await p.locator('.he-review-card.selected').count();
  step('빈 선택 표시 거부와 페이지 위치 보존', /^true /, `${before === after && !selected} ${before} → ${after}, selected=${selected}`);
  await hidden.evaluate(el => el.remove());
  await hidden.dispose();
}

async function verifyFitBoundary(p: Page, step: Step) {
  const frame = p.frameLocator('.he-host iframe');
  const view = frame.locator('#scroll-container');
  const file = p.locator('input[type=file]');
  const card = p.locator('.he-card-main').filter({ hasText: '마침표' });
  const boundary = fixture(doc => doc.insertText(0, 0, 0, '문장이다 .'));
  const doc = new HwpDocument(boundary.buffer);
  let info: { width: number; height: number; bodyLeft: number; bodyRight: number };
  try { info = JSON.parse(doc.getPageInfo(0)); } finally { doc.free(); }
  for (const width of [860, 861]) {
    await p.setViewportSize({ width, height: 844 });
    await frame.locator('#sb-zoom-fit').click();
    const name = `경계-${width}.hwpx`;
    await file.setInputFiles({ ...boundary, name });
    await p.locator('.he-file').filter({ hasText: name }).waitFor();
    await card.waitFor();
    const geometry = await view.evaluate((el, info) => {
      const page = el.querySelector('.document-page-canvas')!.getBoundingClientRect();
      const zoom = page.width / info.width;
      const left = page.left + info.bodyLeft * zoom - el.getBoundingClientRect().left - el.clientLeft;
      const right = left + (info.bodyRight - info.bodyLeft) * zoom;
      return { left, right, width: el.clientWidth, zoom, fitPage: Math.min((el.clientWidth - 40) / info.width, (el.clientHeight - 20) / info.height) };
    }, info);
    const fits = width === 860 ? Math.abs(geometry.left - 8) <= 1 && Math.abs(geometry.right - geometry.width) <= 1
      : Math.abs(geometry.zoom - geometry.fitPage) < 0.001;
    step(`${width}px 문서 다시 열기 배율`, /^true /, `${fits} ${JSON.stringify(geometry)}`);
  }
}

async function checkHostLine(p: Page, line: Locator, step: Step, name: string) {
  const mark = await line.boundingBox();
  const menu = await p.locator('.editorial-nav').boundingBox();
  const height = p.viewportSize()!.height;
  step(name, /^true /, `${mark !== null && menu !== null && mark.y >= menu.y + menu.height && mark.y + mark.height <= height} ${JSON.stringify({ mark, menu, height })}`);
}

async function verifyReviewEditing(p: Page, step: Step) {
  const file = p.locator('input[type=file]');
  const cards = p.locator('.he-card-main');
  const punctuation = cards.filter({ hasText: '마침표' });
  const change = p.locator('.he-replace');
  const frame = p.frameLocator('.he-host iframe');
  async function open(name: string, buffer: Buffer) {
    await file.setInputFiles({ name, buffer, mimeType: 'application/octet-stream' });
    await p.locator('.he-file').filter({ hasText: name }).waitFor({ timeout: 90_000 });
  }

  const compact = fixture(doc => {
    doc.insertText(0, 0, 0, '할수 있다');
    const { paraIdx, controlIdx } = JSON.parse(doc.createTable(0, 0, 0, 1, 1));
    doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, '문장이다 .');
  }, true);
  await open('쪽 계산.hwp', compact.buffer);
  const following = cards.filter({ hasText: '할수' });
  const paragraphY = async () => {
    await following.click();
    return frame.locator('.selection-highlight:visible').first().evaluate(el => parseFloat((el as HTMLElement).style.top));
  };
  const compactY = await paragraphY();
  await punctuation.click();
  await frame.getByLabel('문서 편집 입력').focus();
  await p.keyboard.insertText('다' + ' '.repeat(171) + '.');
  await p.waitForFunction(() => Array.from(document.querySelectorAll('.he-card-main s')).some(el => /다 {171}\./.test(el.textContent ?? '')));
  const expandedY = await paragraphY();
  await punctuation.click();
  await change.click();
  await punctuation.waitFor({ state: 'detached' });
  const correctedY = await paragraphY();
  step('셀 줄바꿈과 교정 뒤 다음 문단 세로 위치', /^true /,
    String(expandedY > compactY && Math.abs(compactY - correctedY) < 1) + ' (' + [compactY, expandedY, correctedY].join(' → ') + ')');

  const protectedDoc = fixture(doc => doc.insertText(0, 0, 0, '가다 .'), true);
  // Same host ViewText signature as the hwp-edit-doc regression fixture.
  await open('배포 표식.hwp', Buffer.concat([protectedDoc.buffer, Buffer.from('ViewText', 'utf16le')]));
  await p.getByRole('alert').filter({ hasText: '배포용' }).waitFor();
  await punctuation.click();
  step('ViewText 저장 잠금', /^true$/, String(await p.getByRole('button', { name: 'hwp 로 저장', exact: true }).isDisabled()));
  step('ViewText 바꾸기 단추', /^0$/, String(await change.count()));

  const large = fixture(doc => doc.insertText(0, 0, 0, '합성마지막본문 ' + '설명 '.repeat(55_000) + ' 다 .'.repeat(500)));
  await open('긴 문단.hwpx', large.buffer);
  await cards.nth(499).waitFor({ timeout: 90_000 });
  step('167,000자 한 문단의 화면 카드', /^500$/, String(await cards.count()));

  // The synthetic fixture supplies distinct, registered character styles.
  const styled = new HwpDocument(readFileSync(new URL('../../../../tests/fixtures/laws/table-rules.hwpx', import.meta.url)));
  const para = styled.getParagraphCount(0);
  let original: Buffer;
  try {
    styled.insertParagraph(0, para);
    styled.insertText(0, para, 0, '가다 . 뒤');
    const { controlIdx } = JSON.parse(styled.insertFootnote(0, para, 2));
    styled.insertTextInFootnote(0, para, controlIdx, 0, 0, '합성 각주');
    styled.setCharShapeId(0, para, 0, 6, 0);
    styled.setCharShapeId(0, para, 3, 4, 2);
    original = Buffer.from(styled.exportHwp());
  } finally { styled.free(); }
  await open('각주와 글자모양.hwp', original);
  await punctuation.filter({ hasText: '다 .' }).first().click();
  await change.click();
  await p.keyboard.insertText('끝');
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: 'hwp 로 저장', exact: true }).click(),
  ]);
  step('마지막 파일 저장', /^각주와 글자모양_수정\.hwp$/, download.suggestedFilename());
  const savedPath = await download.path();
  if (!savedPath) throw new Error('교정본을 내려받지 못했습니다');
  const saved = new HwpDocument(readFileSync(savedPath));
  try {
    const length = saved.getParagraphLength(0, para);
    step('교정 직후 입력 위치', /^가다\. 끝뒤$/, saved.getTextRange(0, para, 0, length));
    step('교정본 각주 위치', /^\[2\]$/, saved.getControlTextPositions(0, para));
    step('교정본 각주 내용', /합성 각주/, saved.getFootnoteInfo(0, para, 0));
    const runs: { startOffset: number; endOffset: number; charShapeId: number }[] = JSON.parse(saved.getCharShapeRuns(0, para, 0, length));
    step('마침표만 가진 서식', /^true$/, String(runs.some(run =>
      run.startOffset === 2 && run.endOffset === 3 && run.charShapeId === 2)));
  } finally { saved.free(); }

  await p.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.he-btn-primary')?.disabled);
}
