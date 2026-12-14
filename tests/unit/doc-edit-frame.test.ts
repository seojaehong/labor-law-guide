// 대화 안 편집 — /doc-edit 와 편집기 정적 파일만 정한 앱 화면 안에 iframe 으로 뜬다. 사이트의 나머지는 그대로 DENY.
import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';
import { EMBED_FRAME_ANCESTORS, embedFrameAncestors } from '@/lib/hwp/embed-frame';
import { EMBED_APPS } from '../../tools/k-labor/lib/remote-files.mjs';

type Rule = { source: string; headers: { key: string; value: string }[] };

describe('frame-ancestors', () => {
  it('목록은 https 출처만, 넓은 와일드카드 없이', () => {
    for (const a of EMBED_FRAME_ANCESTORS) expect(a).toMatch(/^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/);
    expect(embedFrameAncestors()).toBe(`frame-ancestors 'self' ${EMBED_FRAME_ANCESTORS.join(' ')}`);
    expect(embedFrameAncestors()).toContain('https://*.claudemcpcontent.com');
    expect(embedFrameAncestors()).toContain('https://claude.ai');
    expect([...EMBED_APPS].sort()).toEqual(['chatgpt', 'claude']);
  });
  it('next.config — /doc-edit·/hwp-editor/* 에만 붙고 전체는 DENY 그대로', async () => {
    const rules = (await nextConfig.headers!()) as Rule[];
    const get = (source: string, key: string) => rules.find((r) => r.source === source)?.headers.find((h) => h.key === key)?.value;
    expect(get('/:path*', 'X-Frame-Options')).toBe('DENY');
    expect(get('/doc-edit', 'Content-Security-Policy')).toBe(embedFrameAncestors());
    expect(get('/doc-edit', 'Referrer-Policy')).toBe('no-referrer');
    expect(get('/hwp-editor/:path+', 'Content-Security-Policy')).toBe(embedFrameAncestors());
    // /hwp-editor 페이지 자체(전체 화면 편집기)는 열지 않는다
    expect(rules.some((r) => r.source === '/hwp-editor')).toBe(false);
    // 전체 규칙보다 뒤에 있어야 같은 머리줄 키를 이긴다
    const at = (source: string) => rules.findIndex((r) => r.source === source);
    expect(at('/doc-edit')).toBeGreaterThan(at('/:path*'));
    expect(at('/hwp-editor/:path+')).toBeGreaterThan(at('/:path*'));
  });
});
