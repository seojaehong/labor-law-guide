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
});
