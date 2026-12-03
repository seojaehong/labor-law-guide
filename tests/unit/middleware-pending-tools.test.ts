import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';
import { PENDING_TOOLS } from '@/content/tools-registry';

// 🔴 2026-12-03 실측. #355 는 page.tsx 에서 notFound() 를 불렀는데 운영 응답은 **200** 이었다.
//   본문은 「찾을 수 없음」 화면으로 바뀌었지만 <title>·설명·OG 문구가 그대로 나갔고,
//   Accept: text/markdown 요청은 제목을 담은 마크다운을 돌려줬다(soft 404).
//   게시 대기 경로는 미들웨어에서 운영 배포일 때 404 로 끊는다 — 화면·마크다운 둘 다.

const req = (path: string, accept = 'text/html') =>
  new NextRequest(`https://yellowenvelope.kr${path}`, { headers: { host: 'yellowenvelope.kr', accept } });

afterEach(() => vi.unstubAllEnvs());

describe('게시 대기 도구 — 운영 배포는 미들웨어에서 404', () => {
  const paths = Object.keys(PENDING_TOOLS);

  it('게시 대기 경로가 하나 이상 있다', () => {
    expect(paths.length).toBeGreaterThan(0);
  });

  it('운영: 화면 요청·마크다운 요청·끝 슬래시 모두 404, 검색 차단 헤더', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    for (const p of paths) {
      for (const r of [req(p), req(p, 'text/markdown'), req(`${p}/`)]) {
        const res = middleware(r);
        expect(res.status, `${p} ${r.headers.get('accept')}`).toBe(404);
        expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      }
    }
  });

  it('미리보기·로컬: 그대로 통과(검수용)', () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    for (const p of paths) expect(middleware(req(p)).status).toBe(200);
  });

  it('운영이라도 다른 도구는 통과', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(middleware(req('/tools/severance')).status).toBe(200);
    expect(middleware(req('/tools/retirement-plan-x')).status).toBe(200);
  });
});
