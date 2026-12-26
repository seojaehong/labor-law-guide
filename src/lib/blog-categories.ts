// 글 카테고리 목록. 페이지와 미들웨어(없는 카테고리 404)가 같이 쓴다.
export const BLOG_CATEGORIES = ['노동법', '판례분석', '뉴스해설', '뉴스브리핑', '실무가이드'] as const;

export function isBlogCategory(cat: string): boolean {
  return (BLOG_CATEGORIES as readonly string[]).includes(cat);
}
