import { describe, expect, it } from 'vitest';

import { splitAtMiddleHeading } from '@/lib/split-article';

const body = (n: number) => Array.from({ length: n }, (_, i) => `문단 ${i}`).join('\n');

describe('splitAtMiddleHeading', () => {
  it('가운데에 가장 가까운 ## 에서 자른다', () => {
    const content = [body(14), '## 가운데', body(14)].join('\n');
    const out = splitAtMiddleHeading(content);
    expect(out).not.toBeNull();
    expect(out!.tail.startsWith('## 가운데')).toBe(true);
    expect(out!.head).not.toContain('## 가운데');
    // 합치면 원문이 그대로다 — 글자를 잃지 않는다
    expect(`${out!.head}\n${out!.tail}`.replace(/\s+/g, '')).toBe(content.replace(/\s+/g, ''));
  });

  it('제목이 없으면 자르지 않는다 — 본문을 깨뜨리느니 상자를 포기한다', () => {
    expect(splitAtMiddleHeading(body(60))).toBeNull();
  });

  it('짧은 글은 자르지 않는다', () => {
    expect(splitAtMiddleHeading(['## 하나', '짧다'].join('\n'))).toBeNull();
  });

  it('머리·꼬리에 너무 붙은 제목은 고르지 않는다', () => {
    const content = ['## 맨 앞', body(40), '## 맨 뒤'].join('\n');
    const out = splitAtMiddleHeading(content);
    // 가운데 제목이 없으므로 양 끝 제목은 minLines 조건에 걸려 null
    expect(out).toBeNull();
  });

  it('🔴 코드펜스 안의 ## 은 제목으로 보지 않는다', () => {
    const content = [body(14), '```', '## 가짜 제목', '```', body(14), '## 진짜', body(14)].join('\n');
    const out = splitAtMiddleHeading(content);
    expect(out).not.toBeNull();
    expect(out!.tail.startsWith('## 진짜')).toBe(true);
  });

  it('빈 본문은 null', () => {
    expect(splitAtMiddleHeading('')).toBeNull();
  });

  // 🔴 2026-12-21 — 아래 셋이 이 고침의 대조군이다.
  //   고치기 전에는 실제 블로그 글(HTML)에서 후보가 늘 0 이라 상자가 한 번도 안 나왔다.
  //   이 시험들은 **고침 없이 돌리면 붉어진다**(앞 둘은 null, 셋째는 다른 줄을 고른다).

  it('🔴 HTML <h2> 제목에서도 자른다 — 블로그 본문은 마크다운이 아니라 HTML 이다', () => {
    const html = (n: number) =>
      Array.from({ length: n }, (_, i) => `<p>문단 ${i}</p>`).join('\n');
    const content = [html(14), '<h2>가운데</h2>', html(14)].join('\n');
    const out = splitAtMiddleHeading(content);
    expect(out).not.toBeNull();
    expect(out!.tail.startsWith('<h2>가운데</h2>')).toBe(true);
  });

  it('🔴 <h3>·속성이 붙은 제목도 센다', () => {
    const html = (n: number) =>
      Array.from({ length: n }, (_, i) => `<p>문단 ${i}</p>`).join('\n');
    const content = [html(14), '<h3 class="x">가운데</h3>', html(14)].join('\n');
    const out = splitAtMiddleHeading(content);
    expect(out).not.toBeNull();
    expect(out!.tail.startsWith('<h3 class="x">가운데</h3>')).toBe(true);
  });

  it('🔴 줄 수가 아니라 글자 수로 중앙을 고른다 — 한 줄이 아주 길 수 있다', () => {
    // 글 앞쪽에 아주 긴 줄 하나를 둔다. 그러면 글자 기준 중앙은 그 줄 바로 뒤로 당겨져
    // **앞 제목**이 가까워지는데, 줄 수로 세면 **뒤 제목**이 가깝다. 둘이 갈리는 자리다.
    //   줄 41개 · 줄 중앙 20.5 → |13−20.5|=7.5, |27−20.5|=6.5 → 줄 기준은 뒤
    //   글자 4,488 · 중앙 2,244 → |4152−2244|=1908, |4320−2244|=2076 → 글자 기준은 앞
    const short = (n: number) => Array.from({ length: n }, () => '<p>짧다</p>').join('\n');
    const huge = `<p>${'가'.repeat(4000)}</p>`;
    const content = [short(5), huge, short(7), '<h2>앞</h2>', short(13), '<h2>뒤</h2>', short(13)].join(
      '\n',
    );
    const out = splitAtMiddleHeading(content);
    expect(out).not.toBeNull();
    expect(out!.tail.startsWith('<h2>앞</h2>')).toBe(true);
  });
});
