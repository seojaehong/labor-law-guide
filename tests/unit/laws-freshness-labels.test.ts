import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import LawDataFreshness from '@/app/laws/LawDataFreshness';

describe('/laws 공개 데이터 날짜', () => {
  it.each(['2026-12-16', '2027-01-01'])('수집 기준일 %s만 항상 한 줄로 렌더한다', generated => {
    const html = renderToStaticMarkup(createElement(LawDataFreshness, { generated }));
    expect(html).toBe('<div class="lr-eyebrow">현재 공개 데이터의 수집 기준일: ' + generated + '</div>');
    expect(html).not.toContain('마지막 수집 확인일');
    expect(html).not.toContain('마지막 데이터 반영일');
    expect(html).not.toContain('별도 확인 기록 없음');
    expect(html).not.toContain('갱신');
  });
});
