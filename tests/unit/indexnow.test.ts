import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildIndexNowPayload, INDEXNOW_MAX_URLS, INDEXNOW_PUBLIC_KEY } from '@/lib/indexnow';

// 🔴 네트워크를 타는 시험은 두지 않는다. submitToIndexNow 는 fetch 를 부르므로
//    여기서는 몸통 만들기만 본다(단위 시험에서 외부 호출 금지).
const SITE = 'https://yellowenvelope.kr';
const KEY = 'a'.repeat(32);

describe('buildIndexNowPayload', () => {
  it('키 위치를 사이트 주소 바로 아래로 적는다', () => {
    const p = buildIndexNowPayload([`${SITE}/blog/a`], KEY, SITE)!;
    expect(p.host).toBe('yellowenvelope.kr');
    expect(p.keyLocation).toBe(`${SITE}/${KEY}.txt`);
    expect(p.key).toBe(KEY);
  });

  it('호스트가 다른 주소는 뺀다 — 섞이면 규격상 전부 거절된다', () => {
    const p = buildIndexNowPayload(
      [`${SITE}/blog/a`, 'https://example.com/b', 'https://node.pe.kr/c'],
      KEY, SITE,
    )!;
    expect(p.urlList).toEqual([`${SITE}/blog/a`]);
  });

  it('같은 주소를 두 번 보내지 않는다', () => {
    const p = buildIndexNowPayload([`${SITE}/x`, `${SITE}/x`, ` ${SITE}/x `], KEY, SITE)!;
    expect(p.urlList).toEqual([`${SITE}/x`]);
  });

  it('상한을 넘으면 잘라 보낸다', () => {
    const many = Array.from({ length: INDEXNOW_MAX_URLS + 5 }, (_, i) => `${SITE}/p/${i}`);
    expect(buildIndexNowPayload(many, KEY, SITE)!.urlList).toHaveLength(INDEXNOW_MAX_URLS);
  });

  it('보낼 것이 없거나 키가 없으면 만들지 않는다', () => {
    expect(buildIndexNowPayload([], KEY, SITE)).toBeNull();
    expect(buildIndexNowPayload(['https://example.com/a'], KEY, SITE)).toBeNull();
    expect(buildIndexNowPayload([`${SITE}/a`], '', SITE)).toBeNull();
    expect(buildIndexNowPayload([`${SITE}/a`], KEY, 'not-a-url')).toBeNull();
  });

  it('빈 문자열과 공백만 있는 줄을 거른다', () => {
    expect(buildIndexNowPayload(['', '   ', `${SITE}/a`], KEY, SITE)!.urlList).toEqual([`${SITE}/a`]);
  });
});

// 🔴 키 파일과 소스가 어긋나면 **조용히 아무 일도 안 일어난다** — 그 자리를 시험이 지킨다.
//    네트워크를 타지 않고 파일만 본다.
describe('키 파일', () => {
  it('public 에 같은 이름의 파일이 있고 내용이 키와 같다', () => {
    const path = `public/${INDEXNOW_PUBLIC_KEY}.txt`;
    expect(existsSync(path), path).toBe(true);
    expect(readFileSync(path, 'utf8').trim()).toBe(INDEXNOW_PUBLIC_KEY);
  });

  it('키는 32자리 16진수다 — 규격이 요구하는 모양', () => {
    expect(INDEXNOW_PUBLIC_KEY).toMatch(/^[0-9a-f]{32}$/);
  });
});
