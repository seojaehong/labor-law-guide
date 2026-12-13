import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';
import { FAQ_CATEGORIES, categoryToSlug } from '@/lib/faq-categories';
import { BLOG_CATEGORIES } from '@/lib/blog-categories';

// 2026-12-13 미리보기 실측: /faq/없는값 이 notFound() 화면을 그리면서도 응답은 200 이었다.
// 정해진 카테고리 목록 밖은 미들웨어에서 404 로 끊는다.

const req = (path: string) =>
  new NextRequest(`https://yellowenvelope.kr${path}`, { headers: { host: 'yellowenvelope.kr', accept: 'text/html' } });

describe('없는 FAQ·글 카테고리는 404', () => {
  it('없는 값·잘못된 인코딩·끝 슬래시는 404, 검색 차단 헤더', () => {
    for (const p of ['/faq/nope-category', '/faq/%E0%A4', '/blog/category/nope', '/blog/category/nope/']) {
      const res = middleware(req(p));
      expect(res.status, p).toBe(404);
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    }
  });

  it('있는 카테고리는 통과', () => {
    for (const c of FAQ_CATEGORIES) expect(middleware(req(`/faq/${categoryToSlug(c)}`)).status, c).toBe(200);
    for (const c of BLOG_CATEGORIES) expect(middleware(req(`/blog/category/${encodeURIComponent(c)}`)).status, c).toBe(200);
  });

  it('FAQ 첫 화면과 하위가 아닌 경로는 건드리지 않는다', () => {
    expect(middleware(req('/faq')).status).toBe(200);
    expect(middleware(req('/blog/category')).status).toBe(200);
  });
});
