import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CollectedSourceBody from '@/components/CollectedSourceBody';

const html = (text: string, sourceLines?: boolean) =>
  renderToStaticMarkup(createElement(CollectedSourceBody, { text, sourceLines }));
const plain = (out: string) => out.replace(/<[^>]+>/g, '');

describe('행정해석 원문 줄바꿈 보존(sourceLines)', () => {
  it('「가.」「○」 줄이 앞 문단에 붙지 않고 줄을 바꿔 보인다', () => {
    const out = html('질의 내용\n가. 첫째 사항\n○ 둘째 사항', true);
    expect(out).toMatch(/질의 내용<br\/?>\s*가\. 첫째 사항<br\/?>\s*○ 둘째 사항/);
  });

  it('「* 」로 시작하는 주석 줄은 목록이 되지 않고 「*」 기호가 그대로 보인다', () => {
    const out = html('본문\n* 가스계량기는 제외', true);
    expect(out).not.toContain('<ul');
    expect(plain(out)).toContain('* 가스계량기는 제외');
  });

  it('「-----」 줄은 윗줄을 제목으로 만들지 않고 글자로 보인다', () => {
    const out = html('윗줄\n-----\n아랫줄', true);
    expect(out).not.toMatch(/<h[1-6]/);
    expect(out).not.toContain('<hr');
    expect(plain(out)).toContain('-----');
  });

  it('「1.」 번호 목록과 빈 줄 문단은 그대로 동작한다', () => {
    const out = html('1. 첫째\n2. 둘째\n\n다음 문단', true);
    expect(out).toContain('<ol');
    expect(out).toMatch(/<p>다음 문단<\/p>/);
  });

  it('줄바꿈은 <br> 하나뿐 — 뒤에 개행 글자를 붙이지 않아 복사·내려받기에서 빈 줄이 생기지 않는다', () => {
    const out = html('가\n나', true);
    expect(out).toMatch(/가<br\/?>나/);
  });

  it('HTML 태그·표 줄·코드 울타리가 든 글은 지금 동작 그대로 그린다(역슬래시 노출·표 행 유실 방지)', () => {
    for (const t of ['가 <b>굵게</b>\n* 주석', '|구분|\n|---|\n* 주석 | 예외', '~~~\n* 주석\n-----\n~~~']) {
      expect(html(t, true)).toBe(html(t));
    }
  });

  it('sourceLines 를 주지 않으면 지금 동작 그대로다(관리 입력 본문 보호)', () => {
    expect(html('가\n나')).not.toContain('<br');
    expect(html('* 항목')).toContain('<ul');
  });
});
