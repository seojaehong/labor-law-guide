import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordBrowserToolUsage } from '../../src/lib/browser-tool-usage';
import { isAnalyticsBatch } from '../../.claude/skills/verify-llg/scripts/analytics-wire.mjs';

afterEach(() => vi.unstubAllGlobals());

describe('local tool usage', () => {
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
