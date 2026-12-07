import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Page, Route } from 'playwright';
import { recordBrowserToolUsage } from '../../src/lib/browser-tool-usage';
import { interceptColdReview, isColdAsset, onlyFlush, isAnalyticsBatch } from '../../.claude/skills/verify-llg/scripts/analytics-wire.mjs';

afterEach(() => vi.unstubAllGlobals());

it('B7 cold startup accepts only editor assets and identifies pure flush requests', () => {
  const base = 'https://example.test/hwp-editor';
  const worker = base.replace('/hwp-editor', '/toego-editor-worker.0123456789abcdef.js');
  expect(isColdAsset(worker, 'GET', base)).toBe(true);
  expect(isColdAsset(worker + '?doc=x', 'GET', base)).toBe(false);
  expect(isColdAsset(worker, 'POST', base)).toBe(false);
  expect(isColdAsset(base + '/send.js', 'GET', base)).toBe(false);
  expect(isColdAsset('https://other.test/_next/static/chunks/123.js', 'GET', base)).toBe(false);
  const collector = 'https://analytics.google.com/g/collect';
  expect(onlyFlush(collector, 'en=verify_batch_end_2', 'verify_batch_end_2')).toBe(true);
  expect(onlyFlush(collector, 'en=tool_usage\nen=verify_batch_end_2', 'verify_batch_end_2')).toBe(false);
});

describe('local tool usage', () => {
  it('serves the analytics script and intercepts its collector during cold review', async () => {
    const handlers: ((route: Route) => Promise<unknown>)[] = [];
    const context = {
      route: (_pattern: string, handler: typeof handlers[number]) => handlers.unshift(handler),
      routeWebSocket: vi.fn(),
    };
    async function intercept(url: string, resourceType: string) {
      const request = { url: () => url, resourceType: () => resourceType, headers: () => ({}),
        allHeaders: async () => ({}), postData: () => null, postDataBuffer: () => null };
      const fulfill = vi.fn();
      const chain = [...handlers];
      const route = { request: () => request, fulfill, fetch: async () => ({
        text: async () => 'NORMS_CHECK_FAILED PROSE_CHECK_FAILED', dispose: vi.fn(),
      }), fallback: (): Promise<unknown> => next() };
      function next(): Promise<unknown> {
        const handler = chain.shift();
        if (!handler) throw new Error('Request escaped interception');
        return handler(route as unknown as Route);
      }
      await next();
      return fulfill.mock.calls[0]?.[0];
    }
    const collector = 'https://analytics.google.com/g/collect';
    const page = { context: () => context,
      evaluate: () => intercept(collector + '?en=verify_batch_end', 'ping') };
    vi.stubEnv('LLG_VERIFY_GTAG_JS', '');
    vi.stubGlobal('fetch', async () => new Response('tag fixture'));
    try {
      let release!: () => void;
      const selection = new Promise<void>(resolve => { release = resolve; });
      let started!: () => void;
      const held = new Promise<void>(resolve => { started = resolve; });
      const finish = await interceptColdReview(page as unknown as Page, 'https://example.test/hwp-editor',
        ['fixture.hwpx'], Buffer.from('fixture bytes'), selection, started);
      let engineLoaded = false;
      const engine = intercept('https://example.test/_next/static/chunks/engine.js', 'script')
        .then(() => { engineLoaded = true; });
      await held;
      expect(engineLoaded).toBe(false);
      release();
      await engine;
      expect(engineLoaded).toBe(true);
      const tag = await intercept('https://www.googletagmanager.com/gtag/js?id=G-GKKFCZ235H', 'script');
      expect(tag).toMatchObject({ contentType: 'application/javascript', body: Buffer.from('tag fixture') });
      expect(await intercept(collector + '?en=tool_usage&ep.tool_id=hwp-editor-review', 'ping')).toMatchObject({ status: 204 });
      const { events } = await finish();
      expect(events.map(event => event.get('ep.tool_id'))).toEqual(['hwp-editor-review']);
    } finally { vi.unstubAllEnvs(); }
  });

  it('recognizes the measured HTTPS GA batch endpoint only', () => {
    expect(isAnalyticsBatch('https://analytics.google.com/g/collect?v=2')).toBe(true);
    for (const url of [
      'https://unrelated.test/g/collect', 'https://analytics.google.com.invalid/g/collect',
      'https://stats.g.doubleclick.net/g/collect', 'http://analytics.google.com/g/collect',
      'https://analytics.google.com/other', 'https://analytics.google.com:8443/g/collect',
    ]) expect(isAnalyticsBatch(url)).toBe(false);
  });

  it.each([
    ['toego', '/tools/toego', '', ''],
    ['checklist', '/checklist', '', ''],
    ['hwp-editor-review', '/hwp-editor', '', ''],
    ['exit', '/exit', '?last=2099-10-10', ''],
    ['exit-employer', '/exit-employer', '?exit=2099-10-10', '#fixture'],
  ] as const)('hands off %s with fixed context even with a filename-only referrer', (tool, path, search, hash) => {
    const gtag = vi.fn();
    vi.stubGlobal('window', { gtag, location: { pathname: '/fixture-name.hwpx', search, hash } });
    vi.stubGlobal('document', { referrer: 'https://example.test/fixture-referrer.hwpx' });
    const handedOff = recordBrowserToolUsage(tool, 'ok');
    expect(gtag.mock.calls).toEqual([['event', 'tool_usage', {
      tool_id: tool, result: 'ok', page_location: 'https://yellowenvelope.kr' + path,
      page_referrer: 'https://yellowenvelope.kr/',
    }]]);
    expect(handedOff).toBe(true);
  });

  it('reports no handoff for invalid identifiers and missing or broken GA', () => {
    const gtag = vi.fn();
    vi.stubGlobal('window', { gtag });
    // @ts-expect-error Unknown tool ID.
    expect(recordBrowserToolUsage('synthetic-canary', 'ok')).toBe(false);
    // @ts-expect-error Unknown outcome.
    expect(recordBrowserToolUsage('toego', 'synthetic-canary')).toBe(false);
    expect(gtag).not.toHaveBeenCalled();
    vi.stubGlobal('window', {});
    expect(recordBrowserToolUsage('toego', 'ok')).toBe(false);
    vi.stubGlobal('window', { gtag: () => { throw new Error('tracking unavailable'); } });
    expect(recordBrowserToolUsage('toego', 'error')).toBe(false);
  });
});
