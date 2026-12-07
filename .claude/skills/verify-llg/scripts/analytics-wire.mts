import { readFileSync } from 'node:fs';
import type { Page, Request } from 'playwright';

const tagScript = 'https://www.googletagmanager.com/gtag/js?id=G-GKKFCZ235H';
const endEvent = 'verify_batch_end';

export function isAnalyticsBatch(raw: string): boolean {
  const url = new URL(raw);
  return url.origin === 'https://analytics.google.com' && url.pathname === '/g/collect';
}

export function containsDocument(request: Request, markers: readonly string[], bytes?: Buffer) {
  const body = request.postDataBuffer();
  return Boolean(bytes && body?.includes(bytes)) ||
    [request.url(), ...Object.values(request.headers()), body?.toString() ?? ''].some(field => hasFixtureMarker(field, markers));
}

export function isColdAsset(raw: string, method: string, base: string): boolean {
  const url = new URL(raw);
  if (url.origin !== new URL(base).origin) return false;
  if (/^\/hwp-editor\/index\.[a-f0-9]{16}\.html$/.test(url.pathname)) {
    return (method === 'HEAD' || method === 'GET') && url.search === '?chrome=embed&lang=ko';
  }
  if (method !== 'GET' || url.search) return false;
  return /^\/toego-editor-worker\.[a-f0-9]{16}\.js$/.test(url.pathname)
    || /^\/_next\/static\/chunks\/[\w./%~-]+\.js$/.test(url.pathname)
    || /^\/hwp-editor\/(?:theme-init\.js|locale-init\.js|favicon\.ico|assets\/(?:index|rhwp_bg|canvaskit(?:-renderer)?)-[\w-]+\.(?:js|css|wasm)|fonts\/Noto(?:Sans|Serif)KR-(?:Regular|Bold)\.woff2|images\/icon_small_ko(?:_dark)?\.svg|icons\/icon-256\.png)$/.test(url.pathname);
}

function batchEvents(raw: string, body: string) {
  return body.split(/\r?\n/).map(line => {
    const params = new URLSearchParams(new URL(raw).search);
    for (const [key, value] of new URLSearchParams(line)) params.set(key, value);
    return params;
  });
}

export function onlyFlush(raw: string, body: string, marker: string): boolean {
  return isAnalyticsBatch(raw) && batchEvents(raw, body).every(event => event.get('en') === marker);
}

export async function interceptColdReview(page: Page, base: string, markers: readonly string[], bytes: Buffer, selected: Promise<void>, engineHeld: () => void) {
  const origin = new URL(base).origin;
  const finishAnalytics = await interceptAnalytics(page, base, markers);
  await page.context().route('**/*', async route => {
    const request = route.request();
    if (containsDocument(request, markers, bytes)) return route.fulfill({ status: 204 });
    const asset = new URL(request.url());
    if (asset.origin === origin && request.resourceType() === 'script' && asset.pathname.startsWith('/_next/static/chunks/')) {
      const response = await route.fetch({ maxRedirects: 0 });
      try {
        const code = await response.text();
        if (code.includes('NORMS_CHECK_FAILED') && code.includes('PROSE_CHECK_FAILED')) {
          engineHeld();
          await selected;
        }
        await route.fulfill({ response });
      } finally { await response.dispose(); }
      return;
    }
    return route.fallback();
  });
  return finishAnalytics;
}

let script: Promise<Buffer> | undefined;
function tagBytes(): Promise<Buffer> {
  const path = process.env.LLG_VERIFY_GTAG_JS;
  if (path) return Promise.resolve(readFileSync(path));
  // Fetch just the public library. No browser cookies, referrer or request parameters are copied.
  return script ??= fetch(tagScript, { redirect: 'error', signal: AbortSignal.timeout(20_000) }).then(async response => {
    if (!response.ok) throw new Error(`GA script returned ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  });
}

export async function interceptAnalytics(page: Page, base: string, markers: readonly string[] = []) {
  const origin = new URL(base).origin;
  const events: URLSearchParams[] = [];
  let markerRequests = 0;
  let end: (() => void) | undefined;
  let flushNumber = 0;
  let barrier = endEvent;
  const context = page.context();
  await context.routeWebSocket('**/*', socket => {
    const url = new URL(socket.url());
    if (url.host === new URL(base).host && url.pathname.startsWith('/_next/')) socket.connectToServer();
    else socket.close();
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (markers.length) {
      const fields = [url.href, request.postData() ?? '', ...Object.values(await request.allHeaders())];
      if (fields.some(field => hasFixtureMarker(field, markers))) {
        markerRequests++;
        if (!isAnalyticsBatch(url.href)) return route.fulfill({ status: 204 });
      }
    }
    if (isAnalyticsBatch(url.href)) {
      for (const params of batchEvents(url.href, request.postData() ?? '')) {
        if (params.get('en') === 'tool_usage') events.push(params);
        if (params.get('en') === barrier) end?.();
      }
    } else if (url.href === tagScript && request.resourceType() === 'script') {
      return route.fulfill({ contentType: 'application/javascript', body: await tagBytes() });
    } else if (url.origin === origin && !/\/(?:g\/)?collect\/?$/.test(url.pathname)) {
      return route.continue();
    } else if (url.href.startsWith('https://static.cloudflareinsights.com/beacon.min.js') && request.resourceType() === 'script') {
      // 운영 도메인에 클라우드플레어가 붙이는 비콘 스크립트는 무결성(integrity) 값이 있어
      // 빈 응답으로 바꾸면 콘솔 오류가 난다 — 스크립트만 그대로 받고, 비콘 전송은 아래에서 막는다.
      return route.continue();
    }
    // All other destinations, including unknown collection hosts, receive a local response.
    return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  return async () => {
    if (flushNumber++) barrier = endEvent + '_' + flushNumber;
    const finished = new Promise<void>(resolve => { end = resolve; });
    // A trailing marker in the real GA queue gives the last save time to reach the collector.
    await page.evaluate(name => {
      const ga = (window as Window & { gtag?: (command: string, event: string) => void }).gtag;
      if (!ga) throw new Error('Google tag was not initialized');
      ga('event', name);
    }, barrier);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([finished, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Blocked GA collector did not receive the final batch')), 25_000);
      })]);
    } finally { clearTimeout(timer); }
    return { events, markerRequests, barrier };
  };
}

export function hasFixtureMarker(field: string, markers: readonly string[]): boolean {
  let value = field;
  for (let depth = 0; depth < 4; depth++) {
    if (markers.some(marker => value.includes(marker))) return true;
    const decoded = value.replace(/(?:%[\da-f]{2})+/gi, encoded => Buffer.from(encoded.replaceAll('%', ''), 'hex').toString('utf8')).replaceAll('+', ' ');
    if (decoded === value) break;
    value = decoded;
  }
  return false;
}
