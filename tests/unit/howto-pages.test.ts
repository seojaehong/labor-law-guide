import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bannedHits } from '@/lib/tool-kit/banned';
import { AI_PACKAGES } from '@/content/ai-tools';
import { publishedCatalog } from './k-labor-published';

// /howto/* — 도구 안내 정적 페이지(261119). 두 페이지가 공통 디자인(howto.css·howto.js)을 함께 쓴다.
const PAGES = ['gov-login', 'k-labor'];
const read = (slug: string) => readFileSync(join(process.cwd(), 'public/howto', slug, 'index.html'), 'utf8');
const text = (html: string) => html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');

const release = await publishedCatalog();

describe('도구 안내 페이지', () => {
  it('건강보험 명단과 원격 오피스 파일의 전송 범위를 안내한다', () => {
    const html = read('k-labor');
    const fine = /<p class="fine">([^<]*)/.exec(html)?.[1];
    expect(fine).toMatch(/건강보험 신고서 명단.*내 PC/);
    expect(html).not.toContain('주민등록번호는 PC 안에서만');
    const office = /<h3>오피스 문서<\/h3>[\s\S]*?<\/article>/.exec(html)?.[0];
    const privacy = /<h4>원격 주소로 쓸 때<\/h4>[\s\S]*?<\/p>/.exec(html)?.[0];
    for (const section of [office, privacy]) {
      expect(section).toMatch(/파일 (?:내용 )?전체.*서버로 전송/);
      expect(section).toContain('합성 표본·작은 서식 맛보기용');
      expect(section).toMatch(/고객 파일은.*(?:내 PC|로컬)/);
    }
  });

  it('개인정보 안내에 응답 텍스트의 가림 범위와 반환 파일의 원본 셀 값을 명시한다', () => {
    const privacy = /<section id="privacy"[\s\S]*?<\/section>/.exec(read('k-labor'))?.[0];
    expect(privacy).toContain('문자열 값에서는 주민등록번호 모양을 가립니다');
    expect(privacy).toContain('시트 이름이나 열 제목');
    expect(privacy).toContain('숫자로 저장한 셀과 수식의 계산 결과');
    expect(privacy).not.toContain('응답 텍스트에서만 가립니다');
    expect(privacy).toMatch(/돌려받은 엑셀 파일에는[^<.]*원본 셀 값이 그대로 남습니다/);
  });

  it('공개 원격 및 법제처 전송 경계를 설명하고 비저장 단정을 하지 않는다', () => {
    const html = read('k-labor');
    const doc = readFileSync(join(process.cwd(), 'tools/k-labor/README.md'), 'utf8');
    expect(html).not.toMatch(/저장하지 않습니다|일의 무늬는 입력값을 저장하거나 모으지 않습니다/);
    expect(doc).not.toContain('입력은 서버로 전송되지만 저장하지 않습니다');
    for (const source of [html, doc]) {
      expect(source).toContain('고객 문서·개인정보');
      expect(source).toContain('64 KiB');
      expect(source).toContain('45 KiB');
      expect(source).toContain('5 MiB');
      expect(source).toContain('법제처 API');
      expect(source).toContain('일반화한 법률 쟁점만');
    }
  });

  it('연결 방법 첫 문단에서 설치판 경로와 원격 문서 입출력을 구분한다', () => {
    const intro = /id="ways-h"[^<]*<\/h2><p>([^<]*)/.exec(read('k-labor'))?.[1];
    expect(intro).toMatch(/설치판.*파일 경로/);
    expect(intro).toMatch(/원격.*전달받은 내용.*문서를 읽거나 만/);
  });

  it.each(PAGES)('%s — 공통 디자인 파일을 쓴다', (slug) => {
    const html = read(slug);
    expect(html).toContain('href="/howto/howto.css"');
    expect(html).toContain('src="/howto/howto.js"');
    expect(html).toContain(`<link rel="canonical" href="https://yellowenvelope.kr/howto/${slug}">`);
  });

  it.each(PAGES)('%s — 다른 도구 띠가 있고 자기 자신을 표시한다', (slug) => {
    const html = read(slug);
    for (const s of PAGES) expect(html).toContain(`href="/howto/${s}"`);
    expect(html).toContain(`<a href="/howto/${slug}" aria-current="page">`);
  });

  it.each(PAGES)('%s — 사이트 안 링크는 실제 주소다', (slug) => {
    const html = read(slug);
    const hrefs = [...html.matchAll(/href="(\/[^"#?]*)"/g)].map((m) => m[1]).filter((h) => h !== '/' && !h.startsWith('/howto/howto.'));
    for (const h of hrefs) {
      const ok = existsSync(join(process.cwd(), 'src/app', h, 'page.tsx')) || existsSync(join(process.cwd(), 'public', h, 'index.html'));
      expect(ok, h).toBe(true);
    }
  });

  it.each(PAGES)('%s — 목차의 #주소는 페이지 안에 있다', (slug) => {
    const html = read(slug);
    for (const [, id] of html.matchAll(/href="#([\w-]+)"/g)) expect(html, id).toContain(`id="${id}"`);
  });

  it.each(PAGES)('%s — 문구에 금지어가 없다', (slug) => {
    expect(bannedHits(text(read(slug)))).toEqual([]);
  });

  const keys = () =>
    [...read('k-labor').matchAll(/data-g="([\w-]+)" data-n="(\d+)" data-r="(\d+)"/g)].map(([, g, n, r]) => ({ g, n: Number(n), r: Number(r) }));

  it('게시 태그의 묶음별 도구 이름과 원격 수가 안내와 일치한다', () => {
    const html = read('k-labor');
    const lists = [...html.matchAll(/<details data-tools="([\w-]+)">([\s\S]*?)<\/details>/g)];
    expect(Object.keys(release.groups).length).toBeGreaterThan(0);
    expect(lists.map(([, group]) => group)).toEqual(Object.keys(release.groups));
    expect(keys().map(({ g }) => g)).toEqual(Object.keys(release.groups));
    for (const [, group, body] of lists) {
      const published = release.groups[group];
      const names = [...body.matchAll(/<code>(\w+)<\/code>/g)].map(([, name]) => name);
      expect(names.sort(), group).toEqual([...published].sort());
      const remote = published.filter((name) => release.remote.includes(name));
      expect(keys().find(({ g }) => g === group)).toEqual({ g: group, n: published.length, r: remote.length });
      expect(html).toContain(`--groups ${group} · 도구 ${published.length}개</span>`);
    }
  });

  it('k-labor 히어로 숫자가 묶음 합과 같다', () => {
    const html = read('k-labor');
    const n = keys().reduce((s, k) => s + k.n, 0);
    const r = keys().reduce((s, k) => s + k.r, 0);
    expect(html).toContain(`<b>${n}개</b><span>${keys().length}개 묶음`);
    expect(html).toContain(`<b>${r}개</b>`);
    expect(r).toBe(release.remote.length);
    expect(r).toBe(AI_PACKAGES.find((p) => p.id === 'k-labor')!.remoteTools);
  });

  it('k-labor 원격 도구 수는 본문 어디서나 같다', () => {
    const t = text(read('k-labor'));
    const said = [...t.matchAll(/(?:<dd>|도구 |계산·점검 도구 )(\d+)개(?: —|가 붙|만)/g)].map((m) => Number(m[1]));
    const dd = [...read('k-labor').matchAll(/<dd>(\d+)개 —/g)].map((m) => Number(m[1]));
    expect([...said, ...dd].length).toBeGreaterThanOrEqual(3);
    for (const n of [...said, ...dd]) expect(n).toBe(release.remote.length);
  });

  it('레지스트리 소스의 그룹 선택 안내에 게시된 모든 묶음이 있다', () => {
    const server = JSON.parse(readFileSync(join(process.cwd(), 'tools/k-labor/server.json'), 'utf8'));
    const desc = server.packages[0].environmentVariables.find((v: { name: string }) => v.name === 'LLG_MCP_GROUPS').description;
    const groups = desc.match(/쉼표 구분: (.*?)\)/)?.[1].split(', ');
    expect(groups).toEqual(Object.keys(release.groups));
  });

  it('k-labor 「묶음 이름」 안내에 모든 묶음이 있다', () => {
    const html = read('k-labor');
    const qa = /묶음 이름은 ([\s\S]*?)입니다\./.exec(html)![1];
    for (const g of Object.keys(release.groups)) expect(qa, g).toContain(`<code>${g}</code>`);
  });

  it('next.config 가 /howto/:slug 를 정적 index.html 로 열고 /howto 는 도구 모음으로 보낸다', () => {
    const cfg = readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8');
    expect(cfg).toContain("{ source: '/howto/:slug', destination: '/howto/:slug/index.html' }");
    expect(cfg).toMatch(/\{ source: '\/howto', destination: '\/gov-tools', permanent: false \}/);
  });
});
