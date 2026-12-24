// 팝업 가입이 **어느 화면에서 눌렸는지**를 남기는 배선이 PC·모바일 양쪽에 다 있는지 본다.
//
// 🔴 2026-12-17. 모바일 쪽이 빠져 있었다. #430 이 PC 팝업에 `sourceSlug` 를 붙였는데,
//   모바일에서는 팝업이 창이 아니라 **띠(SubscribeBanner)** 로 뜨고 그 띠가 폼에 값을 안 넘겼다.
//   증거 — 팝업으로 들어온 가입 2건의 `source_slug` 가 비어 있어, ChatGPT 에서 유입된
//   첫 가입(12-14)이 **어느 글을 보고 왔는지 끝내 알 수 없다.** 글 하단·판정례 하단은 찍히는데
//   팝업만 안 찍혔다.
//
// ⚠ **이 시험은 소스를 읽는다. 동작을 보는 게 아니다.**
//   띠는 「구독하기」를 눌러야 폼이 생기고 모달은 타이머·스크롤로 열리는데, 이 레포에는
//   DOM 하네스(jsdom)가 없어 렌더만으로는 두 경로 다 닿지 않는다. 그래서 배선이 **있는지**만 본다 —
//   **값이 실제로 DB 까지 가는지는 이 시험이 보장하지 않는다.** 같은 이유로 소스를 읽는 선례가
//   `subscribe-sources.test.ts` 에 있다(「타입은 컴파일 때, 허용목록은 런타임에 본다」).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');

/** 주석은 지우고 읽는다 — 설명에 적힌 코드가 통과 근거가 되면 안 된다. */
function sourceOf(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '');
}

describe('팝업 가입 출처(source_slug) 배선', () => {
  it('모바일 띠가 폼에 sourceSlug 를 넘긴다', () => {
    const banner = sourceOf('src/components/SubscribeBanner.tsx');
    const form = banner.match(/<SubscribeForm\b[^>]*\/>/);
    expect(form, '<SubscribeForm /> 호출을 못 찾았다').not.toBeNull();
    expect(form![0]).toMatch(/\bsourceSlug=\{/);
  });

  it('모바일 띠가 sourceSlug 를 받는 자리를 갖는다', () => {
    expect(sourceOf('src/components/SubscribeBanner.tsx')).toMatch(/sourceSlug\??\s*:/);
  });

  it('모달이 띠에 경로를 넘긴다', () => {
    const modal = sourceOf('src/components/SubscribeModal.tsx');
    const call = modal.match(/<SubscribeBanner\b[^>]*\/>/);
    expect(call, '<SubscribeBanner /> 호출을 못 찾았다').not.toBeNull();
    expect(call![0]).toMatch(/\bsourceSlug=\{/);
  });

  it('PC 창 쪽 배선은 그대로다(회귀 방지)', () => {
    const modal = sourceOf('src/components/SubscribeModal.tsx');
    const forms = [...modal.matchAll(/<SubscribeForm\b[^>]*\/>/g)].map((m) => m[0]);
    expect(forms.length).toBeGreaterThan(0);
    for (const f of forms) expect(f).toMatch(/\bsourceSlug=\{/);
  });

  it('넘기는 값은 글 번호가 아니라 경로다 — 양쪽이 같은 규칙을 쓴다', () => {
    // 글이 아닌 화면에서도 팝업이 뜨므로 글 번호로는 다 담기지 않는다.
    // 앞의 `/` 가 article-footer 의 슬러그와 같은 칸에서 섞이지 않게 한다.
    const modal = sourceOf('src/components/SubscribeModal.tsx');
    expect(modal).toMatch(/sourceSlug=\{pathname\s*\?\?\s*undefined\}/);
    expect([...modal.matchAll(/sourceSlug=\{pathname\s*\?\?\s*undefined\}/g)].length).toBe(2);
  });
});
