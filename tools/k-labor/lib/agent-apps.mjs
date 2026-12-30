// 에이전트 앱별 연결 안내 — 사이트 /ai-tools(src/content/agent-apps.ts)와 `k-labor setup <앱>` 이 같은 자료를 쓴다.
// 근거·확인 정도는 docs/office/agent-apps-preview-261212.md. 앱 화면 이름은 판마다 바뀐다 — 고칠 때 그 문서도 고친다.
// 보여 주는 방식의 서버 쪽 판정은 agent-display.mjs(CLIENT_RULES) — 여기 preview 값과 맞춘다.
// ★ 사용자 기기의 설정 파일을 바꾸지 않는다. 붙여 넣을 명령·설정만 만든다.

export const DEFAULT_SITE = 'https://yellowenvelope.kr';
/** PC 설치판(stdio) — 이 PC 에서 파일을 읽고 쓴다 */
export const LOCAL_ARGV = ['-y', 'k-labor', 'mcp'];

/**
 * @typedef {'viewer' | 'link'} PreviewIn  viewer = 대화 안 뷰어 · link = 일의 무늬 편집기 링크
 * @typedef {{
 *   id: string, aliases?: string[], tier: 1 | 2, name: string, where: string,
 *   steps?: string[], code?: string, local?: string, preview: PreviewIn, note?: string,
 * }} AgentApp  code = 문서 도구 주소(로그인) 연결, local = PC 설치판(npx) 연결
 */

/** @param {string} [siteUrl] @returns {AgentApp[]} */
export function agentApps(siteUrl = DEFAULT_SITE) {
  const origin = new URL(siteUrl).origin;
  const FILES_MCP_URL = `${origin}/api/mcp/files`;
  const PUBLIC_MCP_URL = `${origin}/api/mcp/mcp`;
  const LOCAL = `npx ${LOCAL_ARGV.join(' ')}`;
  const LOCAL_ARGS = JSON.stringify(LOCAL_ARGV);
  return [
  {
    id: 'claude',
    aliases: ['claude.ai', '클로드'],
    tier: 1,
    name: 'Claude (웹·데스크톱·휴대폰)',
    where: '설정 → 커넥터 → 사용자 지정 커넥터 추가',
    steps: ['이름은 「일의 무늬 문서」, 주소는 위 주소를 붙여 넣습니다.', '추가하면 로그인 창이 뜹니다. 이메일로 온 6자리 코드를 넣습니다.', '휴대폰 앱은 웹·데스크톱에서 추가한 커넥터를 그대로 씁니다.'],
    preview: 'viewer',
    note: 'Team·Enterprise 는 조직 소유자가 커넥터를 추가합니다.',
  },
  {
    id: 'chatgpt',
    aliases: ['dots', 'dot', '도츠', '닷츠', 'openai'],
    tier: 1,
    name: 'ChatGPT',
    where: '설정 → 앱과 커넥터 → 고급 → 개발자 모드 켜기 → 앱 만들기',
    steps: ['주소를 넣고 인증은 OAuth 로 둡니다.', '로그인 창에서 이메일 코드를 넣습니다.'],
    preview: 'viewer',
    note: '개발자 모드는 요금제·워크스페이스 관리자 설정에 따라 보이지 않을 수 있습니다. dots(ChatGPT 의 상시 에이전트)는 ChatGPT 에 추가한 앱을 dot 설정에서 켜서 씁니다 — dot 안에서 뷰어가 뜨는지는 아직 시험하지 않았습니다.',
  },
  {
    id: 'claude-code',
    aliases: ['cc', '클로드코드'],
    local: `claude mcp add --scope user k-labor -- ${LOCAL}`,
    tier: 1,
    name: 'Claude Code',
    where: '터미널',
    code: `claude mcp add --transport http k-labor-files ${FILES_MCP_URL}\n# 그다음 Claude Code 안에서 /mcp → k-labor-files → 로그인`,
    preview: 'link',
  },
  {
    id: 'cursor',
    local: `{\n  "mcpServers": {\n    "k-labor": { "command": "npx", "args": ${LOCAL_ARGS} }\n  }\n}`,
    tier: 1,
    name: 'Cursor',
    where: '~/.cursor/mcp.json',
    code: `{\n  "mcpServers": {\n    "k-labor-files": { "url": "${FILES_MCP_URL}" }\n  }\n}`,
    preview: 'viewer',
    note: '대화 안 뷰어는 Cursor 2.6 이상에서 보입니다. 안 보이면 doc_preview 결과의 편집기 링크를 엽니다.',
  },
  {
    id: 'vscode',
    aliases: ['code', 'copilot'],
    local: `{\n  "servers": {\n    "k-labor": { "type": "stdio", "command": "npx", "args": ${LOCAL_ARGS} }\n  }\n}`,
    tier: 1,
    name: 'VS Code (GitHub Copilot)',
    where: '.vscode/mcp.json 또는 사용자 설정',
    code: `{\n  "servers": {\n    "k-labor-files": { "type": "http", "url": "${FILES_MCP_URL}" }\n  }\n}`,
    preview: 'viewer',
  },
  {
    id: 'codex',
    local: `codex mcp add k-labor -- ${LOCAL}`,
    tier: 1,
    name: 'Codex CLI',
    where: '~/.codex/config.toml',
    code: `[mcp_servers.k-labor-files]\nurl = "${FILES_MCP_URL}"\n\n# 그다음: codex mcp login k-labor-files`,
    preview: 'link',
  },
  // ── 사용자가 쓰는 에이전트 앱(261213 조사, docs/office/agent-apps-preview-261212.md 「에이전트 앱」) ──
  {
    id: 'duet',
    aliases: ['듀엣', 'claude-duet'],
    tier: 1,
    name: 'Claude Duet',
    where: 'Claude 계정의 커넥터(claude.ai 설정 → 커넥터 → 사용자 지정 커넥터 추가)',
    steps: ['claude.ai 에서 위 Claude 와 같이 커넥터를 추가합니다.', 'Duet 대화에서 「일의 무늬 문서 도구로 이 한글 파일 미리 보여 줘」처럼 부탁합니다.'],
    preview: 'link',
    note: 'Duet 은 에이전트가 답글로 결과를 전합니다. 커스텀 커넥터가 Duet 에 그대로 넘어오는지, 대화 안 뷰어가 뜨는지는 아직 시험하지 않았습니다 — 그 전에는 편집기 링크로 봅니다.',
  },
  {
    id: 'hermes',
    aliases: ['에르메스', '헤르메스', 'hermes-agent', 'nous'],
    tier: 1,
    name: 'Hermes Agent (Nous Research)',
    where: '터미널 또는 ~/.hermes/config.yaml',
    code: `hermes mcp add k-labor-files --url ${FILES_MCP_URL} --auth oauth\n# 그다음: hermes mcp login k-labor-files, 돌고 있는 대화는 /reload mcp`,
    local: `hermes mcp add k-labor --command npx --args ${LOCAL_ARGV.join(' ')}`,
    preview: 'link',
    note: 'Hermes 는 결과 그림을 이미지 캐시(MEDIA: 경로)에 두고 그림을 보는 모델에 붙입니다. 메신저로 그림이 가는지는 연결 방식마다 달라 편집기 링크로 안내합니다.',
  },
  {
    id: 'openclaw',
    aliases: ['오픈클로', 'claw'],
    tier: 1,
    name: 'OpenClaw',
    where: '터미널(~/.openclaw/openclaw.json 의 mcp.servers 에 저장)',
    code: `openclaw mcp add k-labor-files --url ${FILES_MCP_URL} --transport streamable-http --auth oauth\nopenclaw mcp login k-labor-files   # 주는 주소에서 로그인한 뒤 --code 로 코드를 넘깁니다\nopenclaw mcp doctor k-labor-files --probe`,
    local: `openclaw mcp add k-labor --command npx ${LOCAL_ARGV.map((a) => `--arg ${a}`).join(' ')}`,
    preview: 'link',
  },
  {
    id: 'muse',
    aliases: ['뮤즈', 'meta-muse'],
    tier: 1,
    name: 'Meta Muse',
    where: 'Muse 앱 대화(추가 화면이 없어 Muse 에게 부탁합니다) · Muse Code 는 ~/.config/muse/settings.json',
    steps: [
      `Muse 에게 보냅니다: 「MCP 서버 k-labor(${PUBLIC_MCP_URL})에 streamable HTTP 로 연결해 줘. 인증은 없어. 도구 목록을 보여 주고 check_min_wage 를 한 번 시험한 뒤 다시 쓸 수 있는 기술로 저장해 줘.」`,
      '로그인이 필요한 문서 도구 주소는 Muse 앱에서 시험하지 않아, 공개 주소(계산·서식 도구)부터 붙입니다.',
    ],
    code: `{\n  "schema_version": 1,\n  "mcpServers": {\n    "k-labor-files": { "url": "${FILES_MCP_URL}" }\n  }\n}\n// Muse Code 그다음: muse mcp login k-labor-files`,
    preview: 'link',
    note: '근거가 제3자 안내문뿐입니다. Muse 는 미국·성인만 씁니다.',
  },
  {
    id: 'goose',
    tier: 2,
    name: 'Goose',
    where: 'goose configure → 원격 확장 추가(Streamable HTTP)',
    code: `extensions:\n  k-labor-files:\n    type: streamable_http\n    uri: ${FILES_MCP_URL}`,
    preview: 'viewer',
  },
  {
    id: 'gemini-cli',
    aliases: ['gemini', '제미나이'],
    local: `{\n  "mcpServers": {\n    "k-labor": { "command": "npx", "args": ${LOCAL_ARGS} }\n  }\n}`,
    tier: 2,
    name: 'Gemini CLI',
    where: '~/.gemini/settings.json',
    code: `{\n  "mcpServers": {\n    "k-labor-files": { "httpUrl": "${FILES_MCP_URL}" }\n  }\n}\n// 그다음: /mcp auth k-labor-files`,
    preview: 'link',
  },
  {
    id: 'windsurf',
    tier: 2,
    name: 'Windsurf',
    where: '~/.codeium/windsurf/mcp_config.json',
    code: `{\n  "mcpServers": {\n    "k-labor-files": { "serverUrl": "${FILES_MCP_URL}" }\n  }\n}`,
    preview: 'link',
  },
  {
    id: 'cline',
    tier: 2,
    name: 'Cline',
    where: 'cline_mcp_settings.json',
    code: `{\n  "mcpServers": {\n    "k-labor-files": { "type": "streamableHttp", "url": "${FILES_MCP_URL}" }\n  }\n}`,
    preview: 'link',
  },
  {
    id: 'zed',
    tier: 2,
    name: 'Zed',
    where: 'settings.json',
    code: `"context_servers": {\n  "k-labor-files": { "url": "${FILES_MCP_URL}" }\n}`,
    preview: 'link',
  },

  ];
}

/** 이름·별칭(한글 포함)으로 찾기 */
export function findAgentApp(name, apps = agentApps()) {
  const k = String(name ?? '').trim().toLowerCase();
  if (!k) return null;
  return apps.find((a) => a.id === k || (a.aliases ?? []).some((x) => x.toLowerCase() === k)) ?? null;
}

export const PREVIEW_LABEL = {
  viewer: '대화 안에서 쪽 그림을 넘겨 봅니다',
  link: '쪽 그림 링크와 일의 무늬 편집기 링크를 받습니다',
};

/**
 * 터미널용 안내 글(k-labor setup).
 * @param {AgentApp} a @param {{ local?: boolean, siteUrl?: string }} [o]
 */
export function renderAgentSetup(a, { local = false, siteUrl = DEFAULT_SITE } = {}) {
  const origin = new URL(siteUrl).origin;
  if (local && !a.local) return { ok: false, text: `${a.name} 은(는) PC 설치판 안내가 없습니다. --local 없이 보세요(문서 도구 주소로 연결).` };
  const lines = [`# ${a.name} — ${local ? 'PC 설치판(npx)으로 연결' : `문서 도구 주소(${origin}/api/mcp/files, 로그인)로 연결`}`, '', `어디서: ${local ? '터미널·설정 파일' : a.where}`];
  if (!local && a.steps) a.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  const code = local ? a.local : a.code;
  if (code) lines.push('', code);
  if (!local && !a.code && !a.steps) lines.push('', `${origin}/api/mcp/files`);
  lines.push('', `미리보기: ${local ? '쪽 그림 PNG 파일(doc_preview, images 를 주면 결과에 그림도)' : PREVIEW_LABEL[a.preview]}`);
  if (a.note) lines.push(`참고: ${a.note}`);
  if (a.tier === 2) lines.push('확인: 연결 방법만 조사했고 아직 시험하지 않았습니다.');
  lines.push('', '이 명령은 설정 파일을 바꾸지 않습니다. 위 내용을 직접 붙여 넣으세요.');
  return { ok: true, text: lines.join('\n') };
}

/** 앱 목록 글 */
export function renderAgentList(apps = agentApps(), siteUrl = DEFAULT_SITE) {
  const origin = new URL(siteUrl).origin;
  const lines = ['k-labor setup <앱> [--local] [--json]', '', '앱:'];
  for (const a of apps) lines.push(`  ${a.id.padEnd(12)} ${a.name}${a.aliases?.length ? ` (${a.aliases.join(', ')})` : ''}${a.local ? ' · PC 설치판도' : ''}${a.tier === 2 ? ' · 시험 전' : ''}`);
  lines.push('', `문서 도구 주소(로그인): ${origin}/api/mcp/files`, `공개 주소(계산·서식, 로그인 없음): ${origin}/api/mcp/mcp`, `PC 설치판: npx ${LOCAL_ARGV.join(' ')}`);
  return lines.join('\n');
}
