// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// 기준판에 띠가 없어도 나머지 시험을 수집할 수 있도록 동적으로 불러온다.
async function renderBanner(): Promise<string> {
  const { default: SubscribeBanner } = await import('@/components/SubscribeBanner');
  return renderToStaticMarkup(createElement(SubscribeBanner, { onClose: () => {} }));
}

// 주석에 남은 코드나 설명이 소스 검사에 영향을 주지 않도록 제거한다.
function modalSource(): string {
  return readFileSync('src/components/SubscribeModal.tsx', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '');
}

const buttons = /<button\b[^>]*>[\s\S]*?<\/button>/gi;

// 화면에 표시되는 문구만 추출한다.
// 태그 속성, 스타일, 아이콘은 안내 문구의 길이에 포함하지 않는다.
function visibleText(html: string): string {
  return html
    .replace(/<(style|script|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(?:x27|39);/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('모바일 뉴스레터 안내', () => {
  it('B1 대화상자 없이 이름이 있는 안내 영역을 렌더한다', async () => {
    const html = await renderBanner();

    expect(html).not.toMatch(/<dialog\b/i);

    // 두 접근성 속성이 동일한 바깥 section에 있어야 한다.
    const section = html.match(/<section\b[^>]*>/i)?.[0] ?? '';

    expect(section).toMatch(/\srole="region"/);
    expect(section).toMatch(/\saria-label="뉴스레터 안내"/);
  });

  it('B2 접힌 상태에는 입력칸 없이 구독하기와 닫기 단추가 따로 있다', async () => {
    const html = await renderBanner();

    expect(html).not.toMatch(/<input\b/i);

    const controls = html.match(buttons) ?? [];
    const close = controls.find((button) =>
      /^<button\b[^>]*\saria-label="뉴스레터 안내 닫기"/i.test(button),
    );

    expect(close).toBeDefined();

    const subscribe = controls.find(
      (button) => button !== close && visibleText(button) === '구독하기',
    );

    expect(subscribe).toBeDefined();
  });

  it('B3 내부 용어가 없고 접힌 한 줄 안내 문구는 40자 이하이다', async () => {
    const html = await renderBanner();

    // 단추를 포함해 띠 전체에 내부 용어가 노출되지 않아야 한다.
    expect(visibleText(html)).not.toMatch(/\.jsonl|팝업|모달/i);

    // 안내 문구 길이를 잴 때 구독하기와 닫기 단추는 제외한다.
    const copy = html.replace(buttons, '');

    expect(copy).not.toMatch(/<br\b/i);

    const length = Array.from(visibleText(copy)).length;

    // 빈 안내 문구가 길이 제한만으로 통과하는 경우를 막는다.
    expect(length).toBeGreaterThan(0);
    expect(length).toBeLessThanOrEqual(40);
  });

  it('B4 MOBILE_QUERY의 모바일 화면 상한은 639px이다', async () => {
    const prompt = await import('@/lib/subscribe-prompt');

    expect(prompt).toHaveProperty('MOBILE_QUERY', '(max-width: 639px)');
  });

  it('B5 모바일에서는 띠를 선택하고 showModal 호출은 PC로 제한한다', () => {
    const source = modalSource();
    const query =
      /window\s*\.\s*matchMedia\s*\(\s*MOBILE_QUERY\s*\)\s*\.\s*matches/;

    expect(source).toMatch(query);
    expect(source).toMatch(/<SubscribeBanner\b/);

    // 직접 판별식과 모바일 상태 변수를 같은 표기로 읽는다.
    const code = source
      .replace(new RegExp(query.source, 'g'), 'mobile')
      .replace(/\b[\w.]+\s*===?\s*['"](?:mobile|banner)['"]/g, 'mobile')
      .replace(/\b[\w.]+\s*!==?\s*['"](?:desktop|dialog)['"]/g, 'mobile')
      .replace(/\b(?:isMobile|mobileView|isMobileView)\b/g, 'mobile')
      .replace(/\s+/g, ' ');

    // 모바일 조건에 따른 조기 반환, 삼항식, 조건부 렌더링을 허용한다.
    const bannerBranch =
      /(?:\bif\s*\(\s*mobile\s*\)\s*\{?\s*return|\bmobile\s*(?:\?|&&))\s*\(?\s*<SubscribeBanner\b/;

    expect(code).toMatch(bannerBranch);

    // typeof element.showModal 같은 메서드 존재 확인은 호출에서 제외한다.
    const calls = Array.from(
      code.matchAll(/\bshowModal\s*(?:\?\.)?\s*\(/g),
    );

    // PC의 기존 대화상자를 실제로 여는 호출도 남아 있어야 한다.
    expect(calls.length).toBeGreaterThan(0);

    for (const call of calls) {
      const before = code.slice(0, call.index);
      const scope = before.slice(
        Math.max(0, before.lastIndexOf('useEffect(')),
      );

      // 같은 효과 안에서 모바일이면 먼저 반환하는 형태를 인정한다.
      const guards = scope.matchAll(
        /\bif\s*\(([^;{}]+?)\)\s*\{?\s*return\b/g,
      );

      const exitsOnMobile = Array.from(guards).some(([, condition]) =>
        condition.split('||').some((term) => term.trim() === 'mobile'),
      );

      // PC 조건문 안에서만 호출하는 형태도 인정한다.
      const pcOnly =
        /(?:if\s*\([^;{}]*!\s*mobile\b[^;{}]*\)\s*\{?|!\s*mobile\s*&&)[^{}]*$/;

      expect(
        exitsOnMobile || pcOnly.test(scope),
        'showModal 호출 전에 모바일 화면을 제외해야 합니다.',
      ).toBe(true);
    }
  });

  it('B6 닫으면 14일 뒤에 다시 표시하고 구독하면 영구히 숨긴다', async () => {
    const {
      shouldShowSubscribePrompt,
      rememberSubscribePrompt,
    } = await import('@/lib/subscribe-prompt');

    const values = new Map<string, string>();

    const localStorage = {
      getItem(key: string): string | null {
        return values.get(key) ?? null;
      },
      setItem(key: string, value: string): void {
        values.set(key, String(value));
      },
    };

    const key = 'nl_modal_v1';
    const start = Date.UTC(2026, 0, 1);
    const day = 86_400_000;

    vi.useFakeTimers();

    try {
      // Node 환경에서 globalThis.window와 localStorage를 흉내 낸다.
      // 기존 전역 속성을 정확히 복원하기 위해 Vitest의 전역 대체 기능을 쓴다.
      vi.stubGlobal('window', { localStorage });
      vi.setSystemTime(start);

      // 저장 기록이 없는 첫 방문에서는 안내를 표시한다.
      expect(shouldShowSubscribePrompt()).toBe(true);

      // 닫으면 기존 저장 키에 닫은 시각을 기록한다.
      rememberSubscribePrompt(false);

      expect(localStorage.getItem(key)).toBe(
        new Date(start).toISOString(),
      );
      expect(shouldShowSubscribePrompt()).toBe(false);

      // 14일이 되기 직전까지는 표시하지 않는다.
      vi.setSystemTime(start + 14 * day - 1);
      expect(shouldShowSubscribePrompt()).toBe(false);

      // 정확히 14일이 되는 순간부터 다시 표시한다.
      vi.setSystemTime(start + 14 * day);
      expect(shouldShowSubscribePrompt()).toBe(true);

      // 구독 성공은 기존 닫기 기록보다 우선한다.
      rememberSubscribePrompt(true);

      expect(localStorage.getItem(key)).toBe('subscribed');
      expect(shouldShowSubscribePrompt()).toBe(false);

      // 구독 기록에는 14일 만료 규칙을 적용하지 않는다.
      vi.setSystemTime(start + 365 * day);
      expect(shouldShowSubscribePrompt()).toBe(false);

      // 구독 후 닫기를 눌러도 구독 기록을 덮어쓰지 않는다.
      rememberSubscribePrompt(false);

      expect(localStorage.getItem(key)).toBe('subscribed');

      vi.setSystemTime(start + 3650 * day);
      expect(shouldShowSubscribePrompt()).toBe(false);
    } finally {
      // 시험 도중 검증이 실패하더라도 전역 객체와 시계를 원복한다.
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('B7 PC 대화상자에 나중에 문구와 닫기 단추의 이름이 남아 있다', () => {
    const source = modalSource();
    const dialog = source.match(/<dialog\b[\s\S]*?<\/dialog>/)?.[0] ?? '';

    expect(dialog).toMatch(/<dialog\b/);
    expect(dialog).toMatch(/>\s*나중에\s*<\/button>/);
    expect(dialog).toMatch(/\saria-label\s*=\s*["']안내 창 닫기["']/);
  });
});

/*
기준판 RED/GREEN 예상표 (실행 전)

기준   예상    근거
B1     RED     SubscribeBanner 파일 없음
B2     RED     SubscribeBanner 파일 없음
B3     RED     SubscribeBanner 파일 없음
B4     RED     MOBILE_QUERY 내보내기 없음
B5     RED     모바일 판별과 띠 분기 없음
B6     GREEN   기존 14일 경계와 구독 영구 저장 동작 유지
B7     GREEN   기존 PC 대화상자와 두 문구 유지

합계   RED 5건 / GREEN 2건
*/
