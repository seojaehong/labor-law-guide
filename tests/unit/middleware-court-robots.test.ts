import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

// 원문 없는 법원 판례는 메타 noindex 를 낸다. 같은 응답에 X-Robots-Tag: all 이 엇갈려 붙지 않게 한다(2026-12-25).
const req = (path: string, accept = 'text/html') =>
  new NextRequest(`https://yellowenvelope.kr${path}`, { headers: { host: 'yellowenvelope.kr', accept } });

describe('법원 판례 응답 헤더', () => {
  it('법원 판례 화면·마크다운에는 X-Robots-Tag all 을 붙이지 않는다', () => {
    expect(middleware(req('/decisions/bc_fa7ad0ba')).headers.get('X-Robots-Tag')).toBeNull();
    expect(middleware(req('/decisions/bc_fa7ad0ba', 'text/markdown')).headers.get('X-Robots-Tag')).toBeNull();
  });

  it('판정례·다른 화면은 그대로 all', () => {
    expect(middleware(req('/decisions/id_414099')).headers.get('X-Robots-Tag')).toBe('all');
    expect(middleware(req('/tools/leave')).headers.get('X-Robots-Tag')).toBe('all');
  });
});
