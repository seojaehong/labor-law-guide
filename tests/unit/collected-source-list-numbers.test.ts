import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectedSourceBody from '@/components/CollectedSourceBody';

const html = (text: string) => renderToStaticMarkup(createElement(CollectedSourceBody, { text }));
const values = (out: string) => [...out.matchAll(/<li(?: value="(\d+)")?>/g)].map((m) => m[1] ?? '-');

describe('수집 본문 번호 목록 — 비평 반례', () => {
  it('글 앞 BOM 이 있어도 적힌 번호를 읽는다', () => {
    expect(values(html('﻿1. A\n5. B\n6. C'))).toEqual(['1', '5', '6']);
  });

  it('번호를 직접 붙인 목록은 모든 항목에 번호를 단다(HTML 항목이 끼어도 뒤 번호가 밀리지 않게)', () => {
    const out = html('1. A\n3. B\n   <li>C</li>\n4. D');
    expect(out).toContain('<li value="4">');
    expect(values(out).filter((v) => v !== '-')).toEqual(['1', '3', '4']);
  });

  it('순서대로인 목록에는 번호 속성을 달지 않는다', () => {
    expect(values(html('1. A\n2. B\n3. C'))).toEqual(['-', '-', '-']);
    expect(values(html('3. A\n4. B'))).toEqual(['-', '-']);
  });
});
