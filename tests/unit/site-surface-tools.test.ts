import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 261224 마케팅 — 도구 화면 본문이 첫 HTML 의 <main> 안에 있어야 검색 수집기가 읽는다.
describe('SiteSurface 의 Suspense 경계', () => {
  const src = readFileSync('src/components/SiteSurface.tsx', 'utf8');
  it('계산·점검 도구(/tools, /tools/*)는 경계 밖에 그린다', () => {
    expect(src).toContain("pathname === '/tools'");
    expect(src).toContain("pathname.startsWith('/tools/')");
  });
  it('새해 법령 페이지(/laws/연도)는 경계 밖, /laws 목록은 경계 안이다', () => {
    expect(src).toContain(String.raw`/^\/laws\/\d{4}$/.test(pathname)`);
    const pattern = /^\/laws\/\d{4}$/;
    expect(pattern.test('/laws/2027')).toBe(true);
    expect(pattern.test('/laws')).toBe(false);
    expect(pattern.test('/laws/2027/x')).toBe(false);
  });
  it('판례 목록(/cases)과 판례·행정해석 상세는 경계 밖이고, 상세에 따로 loading 경계가 없다', () => {
    expect(src).toContain("pathname === '/cases'");
    expect(src).toContain("pathname.startsWith('/decisions/')");
    expect(src).toContain("pathname.startsWith('/interpretations/')");
    expect(existsSync('src/app/decisions/[id]/loading.tsx')).toBe(false);
  });
  it('글 목록과 글 화면은 경계 밖, 글 분류 화면은 경계 안이다', () => {
    expect(src).toContain("pathname === '/blog'");
    expect(src).toContain("pathname.startsWith('/blog/') && !pathname.startsWith('/blog/category/')");
  });
  it('노란봉투법 해석지침(/guide)은 경계 밖이다', () => {
    expect(src).toContain("const guideView = pathname === '/guide';");
    expect(src).toContain('|| guideView');
  });
  it('홈(/)은 경계 밖이다', () => {
    // 261230 — #548 뒤에 남은 마지막 한 곳. 첫 HTML 의 <main> 이 0자였다.
    expect(src).toContain("const homeView = pathname === '/';");
    expect(src).toContain('|| homeView;');
  });
  it('판정례 목록과 사건 화면은 종전대로 경계 밖이다', () => {
    expect(src).toContain("pathname === '/decisions'");
    expect(src).toContain("pathname.startsWith('/cases/')");
  });
});
