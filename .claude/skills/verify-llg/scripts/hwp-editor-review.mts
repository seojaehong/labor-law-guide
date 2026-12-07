import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Locator, Page, Request } from 'playwright';
import { HwpDocument, initSync } from '@rhwp/core';
import JSZip from 'jszip';
import { containsDocument, interceptColdReview, isColdAsset, onlyFlush, isAnalyticsBatch } from './analytics-wire.mts';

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

// Exercise a fresh tab separately so the warm-start request and telemetry checks keep their original windows.
export async function verifyColdReview(p: Page, url: string, step: Step, assets: ReadonlySet<string>) {
  initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) });
  const sample = fixture(doc => doc.insertText(0, 0, 0, '합성표지글'));
  sample.name = 'cold-review.hwpx';
  const markers = ['합성표지글', sample.name, sample.buffer.toString('base64')];
  const requests: Request[] = [];
  const record = (request: Request) => { requests.push(request); };
  let release!: () => void;
  const selected = new Promise<void>(resolve => { release = resolve; });
  const context = p.context();
  let engineHeld!: () => void;
  const held = new Promise<void>(resolve => { engineHeld = resolve; });
  const finishAnalytics = await interceptColdReview(p, url, markers, sample.buffer, selected, engineHeld);
  const workerRequest = (r: Request) => /^\/toego-editor-worker\.[a-f0-9]{16}\.js$/.test(new URL(r.url()).pathname);
  // Hold the first worker request until an edit invalidates it, independently of machine speed.
  await p.addInitScript(() => {
    if (window !== window.parent) return;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = new Proxy(post, { apply(method, worker, args) {
      if (args[0]?.input && !performance.getEntriesByName('first-review-pending').length) {
        performance.mark('first-review-pending');
        window.addEventListener('release-first-review', () => Reflect.apply(method, worker, args), { once: true });
        return;
      }
      return Reflect.apply(method, worker, args);
    } });
  });
  try {
    context.on('request', record);
    await p.goto(url, { waitUntil: 'commit' });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([held, new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Cold engine chunk was not intercepted')), 45_000);
      })]);
    } finally { clearTimeout(timeout); }
    const file = p.locator('input[type=file]');
    await p.locator('.he-btn-primary').first().waitFor();
    step('즉시 열기 시 엔진 준비 전', /^false$/, String(await p.locator('.he-review').getAttribute('data-engine-ready')));
    await p.waitForFunction(() => typeof (window as Window & { gtag?: unknown }).gtag === 'function');
    await finishAnalytics();
    step('파일 선택 전 Worker 요청', /^0$/, String(requests.filter(workerRequest).length));
    const selection = requests.length;
    await file.setInputFiles(sample);
    release();
    await p.waitForFunction(() => performance.getEntriesByName('first-review-pending').length > 0, undefined, { timeout: 90_000 });
    const bootstrapCount = requests.length;
    const bootstrap = requests.slice(selection, bootstrapCount);
    step('파일 선택 뒤 시작한 Worker 요청', /^1$/, String(bootstrap.filter(workerRequest).length));
    step('파일 선택 뒤 허용 목록 밖 기동 요청', /^$/, bootstrap.filter(r => !assets.has(r.url()) || !isColdAsset(r.url(), r.method(), url)).map(r => r.url()).join(', '));
    await p.frameLocator('.he-host iframe').getByLabel('문서 편집 입력').focus();
    await p.keyboard.press('End');
    await p.keyboard.insertText('이다 .');
    await p.evaluate(() => window.dispatchEvent(new Event('release-first-review')));
    await p.locator('.he-card-main').filter({ hasText: '마침표' }).waitFor({ timeout: 90_000 });
    step('첫 점검 중 입력부터 재점검까지 전체 요청', /^0$/, String(requests.length - bootstrapCount));
    const documentRequests = () => requests.filter(request => containsDocument(request, markers, sample.buffer)).length;
    step('즉시 열기·입력·재점검 중 본문·파일명 포함 요청', /^0$/, String(documentRequests()));
    const { events, markerRequests, barrier } = await finishAnalytics();
    const afterEdit = requests.slice(bootstrapCount);
    const controls = afterEdit.filter(r => onlyFlush(r.url(), r.postData() ?? '', barrier));
    step('검수 종료 표식만 담은 분석 요청', /^1$/, String(controls.length));
    step('입력부터 마지막 배치까지 검수 표식 외 전체 요청', /^0$/, String(afterEdit.length - controls.length));
    step('재점검이 대기열에 넣은 퇴고 이벤트', /^0$/, String(events.filter(event => event.get('ep.tool_id') === 'hwp-editor-review').length));
    step('마지막 분석 배치까지 본문·파일명 포함 요청', /^0$/, String(documentRequests() + markerRequests));
  } finally { release(); context.off('request', record); }
}

export async function hwpReviewJourney(p: Page, step: Step, out: string) {
  initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) });
  const file = p.locator('input[type=file]');
  const panel = p.getByRole('complementary', { name: '퇴고', exact: true });
  const cards = panel.locator('.he-card-main');
  const change = panel.locator('.he-replace');
  const open = p.locator('.he-btn-primary').first();
  await open.waitFor();
  await p.locator('.he-review[data-engine-ready="true"]').waitFor();
  const ready = await panel.getAttribute('data-engine-ready');
  step('파일 선택 전 퇴고 준비', /^true$/, String(ready));
  const origin = new URL(p.url()).origin;
  const workers = p.workers().map(w => new URL(w.url()));
  step('파일 선택 전 같은 출처 퇴고 Worker', /^1$/, String(workers.filter(url =>
    url.origin === origin && /^\/toego-editor-worker\.[a-f0-9]{16}\.js$/.test(url.pathname)).length));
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
  p.context().on('request', record);
  await file.setInputFiles(fixture(doc => {
    doc.insertText(0, 0, 0, '합성표지글 공사장에 살수 차량을 배치한다 .');
  }));
  await cards.first().waitFor({ timeout: 90000 });
  const editorFrames = p.frames().map(frame => new URL(frame.url() || 'about:blank'));
  step('같은 출처의 빌드별 편집기', /^1$/, String(editorFrames.filter(url =>
    url.origin === origin && /^\/hwp-editor\/index\.[a-f0-9]{16}\.html$/.test(url.pathname)).length));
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
  p.context().off('request', record);
  const urls = (rs: Request[]) => rs.map(r => new URL(r.url()).pathname).join(', ');
  const bootstrap = requests.filter(r => r.timing().startTime < opened);
  step('편집기 기동 요청 (파일 선택부터 열림까지)', /^\d+건/, `${bootstrap.length}건 ${urls(bootstrap)}`);
  step('파일 열림부터 최초 점검·교정·재점검 전체 요청', /^0$/, String(requests.filter(r => r.timing().startTime >= opened).length));
  step('파일 선택부터 본문·파일명 포함 요청', /^0$/, String(requests.filter(r => containsDocument(r, editorMarkers)).length));
  // 운영 도메인에서는 클라우드플레어가 방문 통계 비콘(static.cloudflareinsights.com/beacon.min.js)을 덧붙인다
  const analytics = [/^https:\/\/www\.googletagmanager\.com\//, /^https:\/\/[a-z0-9.-]*google-analytics\.com\//,
    /^https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/, /^https:\/\/[a-z0-9.-]+\/cdn-cgi\/rum/];
  const own = requests.filter(r => !isAnalyticsBatch(r.url()) && !analytics.some(a => a.test(r.url())));
  step('파일 선택부터 외부 출처 요청(방문 통계 제외)', /^$/, urls(own.filter(r => new URL(r.url()).origin !== new URL(p.url()).origin)));
  step('파일 선택부터 퇴고 청크 요청', /^$/, urls(own.filter(r => /toego.*engine|engine.bundle/i.test(r.url()))));
  step('파일 열림부터 최초 점검·교정·재점검 요청(방문 통계 제외)', /^$/, urls(own.filter(r => r.timing().startTime >= opened)));
  // Pin the permitted asset URLs to this build's clean startup. Later cold
  // requests must also pass the origin, method and path checks.
  const pageResources = await p.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name));
  const assets = new Set([...pageResources, ...workers.map(url => url.href), ...bootstrap.map(r => r.url())]);
  const isolated = await p.context().browser()!.newPage({ serviceWorkers: 'block' });
  try { await verifyColdReview(isolated, p.url(), step, assets); }
  finally { await isolated.close(); }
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
  const covered = await card.evaluate(el => {
    const menu = document.querySelector('.editorial-nav')!.getBoundingClientRect();
    window.scrollBy({ top: el.getBoundingClientRect().bottom - menu.bottom + 6, behavior: 'instant' });
    return el.getBoundingClientRect().bottom < menu.bottom && document.activeElement === el;
  });
  await p.keyboard.press('Enter');
  const uncovered = await card.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return document.activeElement === el && rect.top >= document.querySelector('.editorial-nav')!.getBoundingClientRect().bottom
      && rect.bottom <= innerHeight && el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  });
  step('667×375 메뉴에 가려진 카드에서 Enter', /^true /, `${covered && uncovered} covered=${covered} uncovered=${uncovered}`);
  await p.keyboard.press('Tab');
  step('667×375 Tab 후 바꾸기', /^true$/, String(await p.locator('.he-replace').evaluate(el => el === document.activeElement)));
  await p.keyboard.press('Tab');
  const show = p.getByRole('button', { name: '본문 위치 보기' });
  step('667×375 다음 Tab은 본문 위치 보기', /^true$/, String(await show.evaluate(el => el === document.activeElement)));
  await p.keyboard.press('Enter');
  await checkHostLine(p, highlight, step, '667×375 본문 위치 보기 후 선택 줄');
}

async function verifyMissingSelection(p: Page, card: Locator, view: Locator, step: Step) {
  const input = p.frameLocator('.he-host iframe').getByLabel('문서 편집 입력');
  await input.press('Control+Home');
  await input.press('Shift+ArrowRight');
  const selectedText = () => input.evaluate(el => {
    el.focus({ preventScroll: true });
    const clipboardData = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
    return clipboardData.getData('text/plain');
  });
  const previous = await selectedText();
  const scroll = () => view.evaluate(el => [el.scrollLeft, el.scrollTop].join(','));
  const innerBefore = await scroll();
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
  const innerAfter = await scroll();
  const current = await selectedText();
  step('빈 선택 표시 거부와 편집 범위·스크롤 보존', /^true /,
    `${previous === '안' && current === previous && before === after && innerBefore === innerAfter && !selected} ${before} → ${after}, inner=${innerBefore} → ${innerAfter}, text=${previous} → ${current}`);
  await hidden.evaluate(el => el.remove());
  await hidden.dispose();
}

async function verifyFitBoundary(p: Page, step: Step) {
  const frame = p.frameLocator('.he-host iframe');
  const view = frame.locator('#scroll-container');
  const file = p.locator('input[type=file]');
  const card = p.locator('.he-card-main').filter({ hasText: '마침표' });
  const boundary = fixture(doc => doc.insertText(0, 0, 0, '문장이다 .'));
  const line = frame.locator('.selection-highlight:visible').first();
  const doc = new HwpDocument(boundary.buffer);
  let info: { width: number; height: number; bodyLeft: number; bodyRight: number };
  try { info = JSON.parse(doc.getPageInfo(0)); } finally { doc.free(); }
  for (const width of [860, 861]) {
    await p.setViewportSize({ width, height: 844 });
    if (width === 861) {
      await p.getByRole('complementary', { name: '퇴고', exact: true }).getByRole('button', { name: '접기' }).click();
      await p.getByRole('button', { name: '퇴고 열기' }).click();
      await card.waitFor();
      await line.evaluate(el => {
        const view = el.closest('#scroll-container')!;
        view.scrollTop += el.getBoundingClientRect().top - view.getBoundingClientRect().top - view.clientTop - 2;
      });
      const mark = (await line.boundingBox())!;
      const menu = (await p.locator('.editorial-nav').boundingBox())!;
      await p.evaluate(delta => window.scrollBy({ top: delta, behavior: 'instant' }), mark.y + mark.height - menu.y - menu.height + 4);
      const before = await p.evaluate(() => scrollY);
      const hidden = (await line.boundingBox())!;
      await card.click();
      const after = await p.evaluate(() => scrollY);
      const selected = await p.locator('.he-review-card.selected .he-card-main').count();
      step('861px 두 칸에서 같은 문서의 카드 클릭', /^true /,
        `${before > 0 && hidden.y + hidden.height <= menu.y + menu.height && selected === 1 && before === after} ${before} → ${after}, lineBottom=${hidden.y + hidden.height}, menuBottom=${menu.y + menu.height}`);
    }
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
    if (width === 860) {
      await card.click();
      await card.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const hidden = (await line.boundingBox())!;
      const menu = (await p.locator('.editorial-nav').boundingBox())!;
      const before = await p.evaluate(() => scrollY);
      await card.click();
      const after = await p.evaluate(() => scrollY);
      step('860px 한 칸에서 카드 클릭으로 가려진 줄로 이동', /^true /,
        `${hidden.y + hidden.height <= menu.y + menu.height && after < before} ${before} → ${after}, lineBottom=${hidden.y + hidden.height}`);
      await checkHostLine(p, line, step, '860px 카드 클릭 뒤 선택 줄');
    }
  }
}

async function checkHostLine(p: Page, line: Locator, step: Step, name: string) {
  const mark = await line.boundingBox();
  const menu = await p.locator('.editorial-nav').boundingBox();
  const viewport = await p.evaluate(() => {
    const v = window.visualViewport;
    return { top: v?.offsetTop ?? 0, bottom: v ? v.offsetTop + v.height : window.innerHeight };
  });
  const inner = await line.evaluate(el => {
    const view = el.closest('#scroll-container')!;
    const rect = el.getBoundingClientRect();
    const bounds = view.getBoundingClientRect();
    const top = rect.top - bounds.top - view.clientTop;
    const left = rect.left - bounds.left - view.clientLeft;
    return { top, left, width: rect.width, height: rect.height, viewWidth: view.clientWidth, viewHeight: view.clientHeight };
  });
  const visible = mark && menu && mark.y >= Math.max(menu.y + menu.height, viewport.top) && mark.y + mark.height <= viewport.bottom
    && inner.top >= -1 && inner.top + inner.height <= inner.viewHeight + 1
    && inner.left >= -1 && inner.left + Math.min(inner.width, inner.viewWidth) <= inner.viewWidth + 1;
  step(name, /^true /, `${Boolean(visible)} ${JSON.stringify({ mark, menu, viewport, inner })}`);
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

  await verifyLongInput(p, step, open);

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

async function verifyLongInput(p: Page, step: Step, open: (name: string, buffer: Buffer) => Promise<void>) {
  const frame = p.frameLocator('.he-host iframe');
  const punctuation = p.locator('.he-card-main').filter({ hasText: '마침표' });
  const lines = Array.from({ length: 10000 }, (_, i) => `제${i}조 근로자가 정해진 절차에 따라 서류를 제출`);
  step('장문 입력 전 본문 글자 수', /^298889$/, String(lines.join('\n').length));
  // Expand a real HWPX paragraph to avoid repaginating 10,000 times while building the fixture.
  const template = fixture(doc => {
    doc.insertText(0, 0, 0, lines[0]);
    doc.insertParagraph(0, 1);
    doc.insertText(0, 1, 0, 'BODY');
  });
  const zip = await JSZip.loadAsync(template.buffer);
  const section = 'Contents/section0.xml';
  const xml = await zip.file(section)!.async('string');
  const para = xml.match(/<hp:p id="1"[^>]*>[\s\S]*?<\/hp:p>/)?.[0];
  if (!para?.includes('<hp:t>BODY</hp:t>')) throw new Error('Missing long-document fixture paragraph');
  zip.file(section, xml.replace(para, lines.slice(1).map((line, i) =>
    para.replace('id="1"', `id="${i + 1}"`).replace('>BODY<', `>${line}<`)).join('')));
  await open('장문 입력.hwpx', await zip.generateAsync({ type: 'nodebuffer' }));
  await p.getByText('공개 규칙에 걸린 표현이 없어요.', { exact: true }).waitFor({ timeout: 90_000 });
  await frame.getByLabel('문서 편집 입력').focus();
  const observation = await p.evaluateHandle(() => {
    if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) throw new Error('Long Tasks API unavailable');
    const durations: number[] = [];
    const observer = new PerformanceObserver(list => durations.push(...list.getEntries().map(e => e.duration)));
    observer.observe({ type: 'longtask' });
    return { observer, durations };
  });
  const editRequests: Request[] = [];
  const recordEdit = (r: Request) => { editRequests.push(r); };
  p.context().on('request', recordEdit);
  try {
    await p.keyboard.press('End');
    await p.keyboard.insertText('합성표지글');
    await p.keyboard.insertText('이다 . ');
    await punctuation.filter({ hasText: '다 .' }).waitFor({ timeout: 90_000 });
    const durations = await observation.evaluate(async ({ observer, durations }) => {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      durations.push(...observer.takeRecords().map(e => e.duration));
      observer.disconnect();
      return durations;
    });
    const max = Math.max(0, ...durations);
    step('장문 입력부터 재점검 표시까지 메인 스레드 longtask ≤ 200ms', /^true /, `${max <= 200} max=${max}ms tasks=${durations.length}`);
    step('장문 입력·재점검 전체 요청', /^0$/, String(editRequests.length));
    step('장문 입력·재점검 중 본문·파일명 포함 요청', /^0$/, String(editRequests.filter(r => containsDocument(r, [...editorMarkers, lines[0], '장문 입력.hwpx'])).length));
  } finally {
    p.context().off('request', recordEdit);
    await observation.dispose();
  }
}
