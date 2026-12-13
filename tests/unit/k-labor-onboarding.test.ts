// 에이전트별 연결 안내(k-labor setup) — 모든 에이전트가 안내를 내고, 주소·명령이 맞고, 설정을 바꾸는 말이 없다.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AGENTS, REMOTE_FILES_URL, REMOTE_PUBLIC_URL, findAgent, renderAgentList, renderSetup, setupFor } from '../../tools/k-labor/lib/onboarding.mjs';

describe('에이전트 연결 안내', () => {
  it('사용자 표기(듀엣·뮤즈·dots·에르메스)로 찾는다', () => {
    expect(findAgent('듀엣')!.id).toBe('duet');
    expect(findAgent('뮤즈')!.id).toBe('muse');
    expect(findAgent('dots')!.id).toBe('chatgpt');
    expect(findAgent('에르메스')!.id).toBe('hermes');
    expect(findAgent('OpenClaw')!.id).toBe('openclaw');
    expect(findAgent('없는앱')).toBeNull();
  });
  it('모든 에이전트·방식이 단계와 붙여 넣을 내용을 낸다, JSON 조각은 JSON 이다', () => {
    for (const a of AGENTS) {
      for (const mode of ['remote', 'local'] as const) {
        if (!(mode === 'remote' ? a.remote : a.local)) continue;
        for (const files of [false, true]) {
          const r = setupFor(a, { mode, files });
          expect(r.ok, `${a.id} ${mode}`).toBe(true);
          if (!r.ok) continue;
          expect(r.steps.length).toBeGreaterThan(0);
          expect(r.snippets.length).toBeGreaterThan(0);
          for (const s of r.snippets) if (s.lang === 'json') expect(() => JSON.parse(s.code)).not.toThrow();
          const all = r.snippets.map((s) => s.code).join('\n');
          if (mode === 'remote' && a.id !== 'muse') expect(all).toContain(files ? REMOTE_FILES_URL : REMOTE_PUBLIC_URL);
          if (mode === 'local') expect(all).toMatch(/k-labor/);
          expect(renderSetup(r)).toContain('설정 파일도 바꾸지 않습니다');
          // 공개 문구 금지어
          expect(JSON.stringify(r)).not.toMatch(/포괄|대신|대행|대리|지도/);
        }
      }
    }
  });
  it('없는 방식은 거절하고 다른 방식을 알려 준다, --groups 가 실린다', () => {
    const r = setupFor(findAgent('muse')!, { mode: 'local' });
    expect(r.ok).toBe(false);
    const cc = setupFor(findAgent('claude-code')!, { mode: 'local', groups: 'files,calc' });
    expect(cc.ok && cc.snippets[0].code).toBe('claude mcp add --scope user k-labor -- npx -y k-labor mcp --groups files,calc');
    const h = setupFor(findAgent('hermes')!, { mode: 'remote', files: true });
    expect(h.ok && h.snippets[0].code).toBe(`hermes mcp add k-labor-files --url ${REMOTE_FILES_URL} --auth oauth`);
    expect(h.ok && h.note).toContain('배포 뒤');
  });
  it('목록에 모든 에이전트와 주소가 있다', () => {
    const t = renderAgentList();
    for (const a of AGENTS) expect(t).toContain(a.id);
    expect(t).toContain(REMOTE_PUBLIC_URL);
  });
});

describe.skipIf(!existsSync('tools/k-labor/dist/server.mjs'))('k-labor setup 명령(묶은 판)', () => {
  const run = (...args: string[]) => execFileSync('node', ['tools/k-labor/dist/server.mjs', 'setup', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  it('목록·안내·JSON', () => {
    expect(run()).toContain('hermes');
    expect(run('에르메스', '--local')).toContain('hermes mcp add k-labor --command npx --args -y k-labor mcp');
    const j = JSON.parse(run('dots', '--json'));
    expect(j).toMatchObject({ ok: true, agent: 'chatgpt', mode: 'remote' });
  });
  it('모르는 에이전트는 종료 코드 2', () => {
    expect(() => run('nope')).toThrow();
  });
});
