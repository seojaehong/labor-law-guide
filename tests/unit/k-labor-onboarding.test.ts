// 에이전트 앱별 연결 안내 — 사이트(src/content/agent-apps.ts)와 `k-labor setup` 이 같은 자료(tools/k-labor/lib/agent-apps.mjs)를 쓴다.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { agentApps, findAgentApp, renderAgentList, renderAgentSetup } from '../../tools/k-labor/lib/agent-apps.mjs';
import { CLIENT_RULES } from '../../tools/k-labor/lib/agent-display.mjs';
import { AGENT_APPS, FILES_MCP_URL } from '@/content/agent-apps';

const FILES = 'https://yellowenvelope.kr/api/mcp/files';

describe('에이전트 앱 자료', () => {
  it('사이트 목록 = 공용 자료(사이트 주소만 다름)', () => {
    expect(AGENT_APPS.map((a) => a.id)).toEqual(agentApps().map((a) => a.id));
    expect(FILES_MCP_URL.endsWith('/api/mcp/files')).toBe(true);
  });
  it('사용자 표기(듀엣·뮤즈·dots·에르메스·오픈클로)로 찾는다', () => {
    expect(findAgentApp('듀엣')!.id).toBe('duet');
    expect(findAgentApp('뮤즈')!.id).toBe('muse');
    expect(findAgentApp('dots')!.id).toBe('chatgpt');
    expect(findAgentApp('에르메스')!.id).toBe('hermes');
    expect(findAgentApp('오픈클로')!.id).toBe('openclaw');
    expect(findAgentApp('없는앱')).toBeNull();
  });
  it('id 가 겹치지 않고, 모든 앱에 연결 방법이 있다, JSON 설정은 JSON 이다', () => {
    const apps = agentApps();
    expect(new Set(apps.map((a) => a.id)).size).toBe(apps.length);
    for (const a of apps) {
      expect(a.code || a.steps, a.id).toBeTruthy();
      for (const c of [a.code, a.local]) {
        if (!c || !c.trimStart().startsWith('{')) continue;
        expect(() => JSON.parse(c.replace(/\n\/\/[\s\S]*$/, '')), a.id).not.toThrow();
      }
      if (a.code && !a.code.trimStart().startsWith('"')) expect(a.code, a.id).toContain(FILES);
      if (a.local) expect(a.local, a.id).toMatch(/k-labor/);
      expect(JSON.stringify(a), a.id).not.toMatch(/포괄|대신|대행|대리|지도/);
    }
  });
  it('미리보기 값이 서버 판정 규칙과 맞다(규칙이 있는 앱만)', () => {
    for (const a of agentApps()) {
      const rule = CLIENT_RULES.find((r) => r.id === a.id);
      if (!rule) continue;
      expect(rule.display === 'app' ? 'viewer' : 'link', a.id).toBe(a.preview);
    }
  });
  it('안내 글 — 원격·PC, 없는 방식은 거절, 설정을 바꾸지 않는다는 말', () => {
    const h = renderAgentSetup(findAgentApp('hermes')!);
    expect(h.ok).toBe(true);
    expect(h.text).toContain(`hermes mcp add k-labor-files --url ${FILES} --auth oauth`);
    expect(renderAgentSetup(findAgentApp('hermes')!, { local: true }).text).toContain('hermes mcp add k-labor --command npx --args -y k-labor mcp');
    expect(renderAgentSetup(findAgentApp('openclaw')!, { local: true }).text).toContain('openclaw mcp add k-labor --command npx --arg -y --arg k-labor --arg mcp');
    expect(renderAgentSetup(findAgentApp('muse')!, { local: true }).ok).toBe(false);
    expect(renderAgentSetup(findAgentApp('zed')!).text).toContain('시험하지 않았습니다');
    for (const a of agentApps()) expect(renderAgentSetup(a).text).toContain('설정 파일을 바꾸지 않습니다');
    const list = renderAgentList();
    for (const a of agentApps()) expect(list).toContain(a.id);
  });
});

describe.skipIf(!existsSync('tools/k-labor/dist/server.mjs'))('k-labor setup 명령(묶은 판)', () => {
  const run = (...args: string[]) => execFileSync('node', ['tools/k-labor/dist/server.mjs', 'setup', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  it('목록·안내·JSON', () => {
    expect(run()).toContain('hermes');
    expect(run('에르메스', '--local')).toContain('hermes mcp add k-labor --command npx');
    expect(JSON.parse(run('dots', '--json'))).toMatchObject({ ok: true, id: 'chatgpt' });
  });
  it('모르는 앱·없는 방식은 종료 코드 2', () => {
    expect(() => run('nope')).toThrow();
    expect(() => run('muse', '--local')).toThrow();
  });
});
