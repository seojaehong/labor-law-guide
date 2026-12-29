// utm_content 가 **수집 → API → DB 까지 네 자리 전부** 이어지는지 본다.
//
// ⚠ **이 시험은 소스를 읽는다. 동작을 보는 게 아니다.** 이 레포에는 DOM 하네스(jsdom)가
//   없어 `captureFirstTouch()` 를 실제로 돌려 sessionStorage 를 볼 수 없고, Supabase 에
//   붙어 insert 결과를 볼 수도 없다. 그래서 **값이 실제로 DB 까지 가는지는 이 시험이
//   보장하지 않는다.** 선례는 `tests/unit/subscribe-sources.test.ts` 와 같다 —
//   타입은 컴파일 때, 실제 전달은 런타임에 갈리므로 소스를 읽어 대조한다.
//
// 🔴 왜 네 자리를 다 보나. 2026-12-17 에 세어 보니 구독자 28명 중 utm_campaign 이 채워진
//   사람이 **0명**이었다. 한 자리만 빠져도 값은 조용히 사라지고 숫자로는 안 보인다.
//
// 🔴 그리고 **저장 칸이 먼저 있어야 한다.** 칸 없이 route.ts 가 보내면 insert 가 통째로
//   실패해 가입 자체가 깨진다. 그래서 이사(migration) 파일이 있는지도 함께 본다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('utm_content — 수집부터 저장까지', () => {
  it('① FirstTouch 타입에 utm_content 가 있다', () => {
    const s = read('src/lib/first-touch.ts');
    expect(s).toMatch(/utm_content:\s*string\s*\|\s*null/);
  });

  it('② 세션 첫 로드에서 utm_content 를 실제로 읽는다', () => {
    const s = read('src/lib/first-touch.ts');
    // p.get('utm_content') 호출이 있어야 한다 — 타입만 있고 안 읽으면 영원히 null 이다
    expect(s).toMatch(/p\.get\(['"]utm_content['"]\)/);
  });

  it('③ 빈 값(EMPTY)에도 utm_content 가 있다 — 없으면 옛 세션에서 undefined 가 샌다', () => {
    const s = read('src/lib/first-touch.ts');
    const empty = s.match(/const EMPTY: FirstTouch = \{[\s\S]*?\};/);
    expect(empty).not.toBeNull();
    expect(empty![0]).toContain('utm_content');
  });

  it('④ API 가 utm_content 를 본문에서 꺼낸다', () => {
    const s = read('src/app/api/subscribers/route.ts');
    // 본문을 구조분해하는 그 줄 안에 있어야 한다. 타입 선언에만 있으면 값은 안 들어온다.
    const line = s.split('\n').find(l => l.includes('const {') && l.includes('utm_campaign'));
    expect(line, '본문 구조분해 줄을 못 찾았다 — 시험이 낡았다').toBeTruthy();
    expect(line).toContain('utm_content');
  });

  it('⑤ DB 로 쓰는 자리 **전부**에 utm_content 가 있다 (insert·update 둘 다)', () => {
    const s = read('src/app/api/subscribers/route.ts');
    const camp = (s.match(/utm_campaign:\s*trim\(/g) || []).length;
    const cont = (s.match(/utm_content:\s*trim\(/g) || []).length;
    // utm_campaign 을 쓰는 자리가 곧 「구독자를 저장하는 자리」다. 그 수만큼 있어야 한다.
    expect(camp).toBeGreaterThanOrEqual(2);   // 신규 insert + 기존 update
    expect(cont).toBe(camp);
  });

  it('⑥ 저장 칸을 만드는 이사 파일이 있다 — 칸 없이 올리면 가입이 깨진다', () => {
    const sql = read('supabase/migrations/20261217_subscribers_utm_content.sql');
    expect(sql).toMatch(/alter\s+table\s+public\.subscribers\s+add\s+column\s+if\s+not\s+exists\s+utm_content/i);
  });
});
