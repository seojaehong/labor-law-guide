// 에이전트별 연결 안내 — `k-labor setup <에이전트>` 와 사이트 /ai-tools 「다른 AI 앱에 연결하기」가 같은 자료를 쓴다.
// ★ 사용자 기기의 설정 파일을 직접 바꾸지 않는다. 붙여 넣을 명령·설정만 보여 준다.
// ★ 「확인」 칸: 공식 문서로 확인한 것(docs)과 확인하지 못한 것(unverified)을 나눠 적는다. 확인 못 한 앱은 안내 끝에 그 사실을 함께 보여 준다.
//   조사 261213 — 출처는 docs/office/agent-onboarding-261213.md.

export const SITE = 'https://yellowenvelope.kr';
/** 공개 끝점 — 계산·계약서 점검·서식 도구, 로그인 없음, 입력은 저장하지 않음 */
export const REMOTE_PUBLIC_URL = `${SITE}/api/mcp/mcp`;
/** 문서 도구 끝점 — 위 도구 + 문서 올리기·읽기·고치기·쪽 그림, 로그인(OAuth) 필요. #405 배포 뒤 열린다 */
export const REMOTE_FILES_URL = `${SITE}/api/mcp/files`;
export const LOCAL_CMD = ['npx', '-y', 'k-labor', 'mcp'];

/** 미리보기 수준 — 앱 안에서 한글 쪽 그림을 어떻게 보게 되나 */
export const PREVIEW = {
  app: '대화 안 뷰어(넘겨 보기)',
  image: '도구 결과 그림(앱이 그림을 보여 주거나 첨부)',
  link: '링크(쪽 그림 링크·일의 무늬 편집기)',
};

const q = (s) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
const localArgs = (groups) => [...LOCAL_CMD.slice(1), ...(groups ? ['--groups', groups] : [])];
const json = (o) => JSON.stringify(o, null, 2);

/**
 * @typedef {{ title: string, code: string, lang?: string }} Snippet
 * @typedef {{
 *   id: string, name: string, aliases: string[], vendor: string,
 *   remote?: (o: { url: string, files: boolean }) => { steps: string[], snippets: Snippet[] },
 *   local?: (o: { groups?: string }) => { steps: string[], snippets: Snippet[] },
 *   preview: keyof typeof PREVIEW, previewNote: string,
 *   verified: 'docs' | 'unverified', note?: string,
 * }} Agent
 */

/** @type {Agent[]} */
export const AGENTS = [
  {
    id: 'claude', name: 'Claude(웹·데스크톱·휴대폰)', aliases: ['claude.ai', 'claude-web', '클로드'], vendor: 'Anthropic',
    remote: ({ url, files }) => ({
      steps: [
        'Claude 에서 설정 → 커넥터를 엽니다.',
        '「커스텀 커넥터 추가」를 누르고 아래 주소를 붙여 넣습니다.',
        files ? '추가하면 일의 무늬 로그인 창이 뜹니다. 이메일로 받은 6자리 코드를 넣으면 연결됩니다.' : 'OAuth 칸은 비워 둔 채 추가합니다.',
      ],
      snippets: [{ title: '커넥터 주소', code: url }],
    }),
    preview: 'app', previewNote: 'MCP Apps 지원 — doc_preview 결과 아래에 쪽을 넘겨 보는 화면이 뜹니다.',
    verified: 'docs',
  },
  {
    id: 'duet', name: 'Claude Duet', aliases: ['듀엣', 'claude-duet'], vendor: 'Anthropic',
    remote: ({ url, files }) => ({
      steps: [
        'Claude Duet 은 같은 Claude 계정의 커넥터를 씁니다. claude.ai 설정 → 커넥터에서 「커스텀 커넥터 추가」로 아래 주소를 넣습니다.',
        files ? '일의 무늬 로그인 창에서 이메일 코드를 넣으면 연결됩니다.' : 'OAuth 칸은 비워 둡니다.',
        'Duet 대화에서 「k-labor 로 이 한글 파일 미리 보여 줘」처럼 부탁합니다.',
      ],
      snippets: [{ title: '커넥터 주소', code: url }],
    }),
    preview: 'image', previewNote: 'Duet 은 에이전트가 답글로 결과를 전해 줍니다. 쪽 그림을 받아 그림으로 첨부하거나 편집기 링크를 보여 줍니다.',
    verified: 'unverified', note: 'Duet 에 커스텀 커넥터가 그대로 넘어오는지, 대화 안 뷰어가 뜨는지는 아직 확인하지 못했습니다.',
  },
  {
    id: 'claude-desktop', name: 'Claude 데스크톱(PC 설치판)', aliases: ['claude-desktop-local'], vendor: 'Anthropic',
    local: ({ groups }) => ({
      steps: [
        'Node.js 20 이상을 설치합니다.',
        'Claude 데스크톱 → 설정 → 개발자 → 「설정 편집」으로 claude_desktop_config.json 을 엽니다(맥: ~/Library/Application Support/Claude/, 윈도: %APPDATA%\\Claude\\).',
        '아래 내용을 mcpServers 에 넣고 앱을 다시 엽니다. 윈도에서 npx 를 못 찾으면 command 를 "cmd", args 맨 앞에 "/c" 를 넣습니다.',
      ],
      snippets: [{ title: 'claude_desktop_config.json', lang: 'json', code: json({ mcpServers: { 'k-labor': { command: 'npx', args: localArgs(groups) } } }) }],
    }),
    preview: 'app', previewNote: 'MCP Apps 를 지원하는 데스크톱이면 대화 안 뷰어로, 아니면 결과 그림으로 보입니다(PC 연결에서 뷰어가 뜨는지는 아직 시험 전). 파일은 이 PC 에만 씁니다.',
    verified: 'docs',
  },
  {
    id: 'claude-code', name: 'Claude Code', aliases: ['cc', '클로드코드'], vendor: 'Anthropic',
    remote: ({ url, files }) => ({
      steps: ['터미널에서 아래 명령을 실행합니다.', ...(files ? ['Claude Code 에서 /mcp 를 열어 k-labor-files 로그인을 마칩니다.'] : [])],
      snippets: [{ title: '명령', lang: 'sh', code: `claude mcp add --scope user --transport http ${files ? 'k-labor-files' : 'k-labor-remote'} ${url}` }],
    }),
    local: ({ groups }) => ({
      steps: ['터미널에서 아래 명령을 실행합니다.'],
      snippets: [{ title: '명령', lang: 'sh', code: `claude mcp add --scope user k-labor -- ${[LOCAL_CMD[0], ...localArgs(groups)].map(q).join(' ')}` }],
    }),
    preview: 'image', previewNote: '터미널이라 그림을 화면에 띄우지 않습니다. 모델은 그림을 보고, 쪽 그림 파일·링크를 알려 줍니다.',
    verified: 'docs',
  },
  {
    id: 'chatgpt', name: 'ChatGPT(dots 포함)', aliases: ['dots', 'dot', '도츠', '닷츠', 'openai'], vendor: 'OpenAI',
    remote: ({ url, files }) => ({
      steps: [
        'ChatGPT 에서 + 버튼 → 「Add custom MCP server」를 고릅니다.',
        `주소에 아래를 넣고 인증은 ${files ? 'OAuth' : '없음'}으로 둔 뒤 「Create as a plugin」으로 만듭니다.`,
        '설치한 뒤 대화에서 @ 로 불러 씁니다. dots 에서 쓰려면 dot 설정에서 이 플러그인을 켭니다.',
      ],
      snippets: [{ title: 'MCP 서버 주소', code: url }],
    }),
    preview: 'app', previewNote: 'ChatGPT 는 MCP Apps 를 지원해 대화 안 뷰어가 뜹니다. dots 에서도 뜨는지는 아직 확인하지 못해 그림·링크로 보일 수 있습니다.',
    verified: 'docs', note: '개인 커스텀 플러그인을 dot 이 바로 쓸 수 있는지는 공식 문서에 없습니다(dot 설정에서 확인).',
  },
  {
    id: 'hermes', name: 'Hermes Agent', aliases: ['에르메스', '헤르메스', 'nous'], vendor: 'Nous Research',
    remote: ({ url, files }) => ({
      steps: ['아래 명령을 실행하면 도구 목록을 확인하고 ~/.hermes/config.yaml 에 저장합니다.', ...(files ? ['hermes mcp login k-labor-files 로 로그인합니다.'] : []), '돌고 있는 대화에서는 /reload mcp 로 다시 읽습니다.'],
      snippets: [
        { title: '명령', lang: 'sh', code: `hermes mcp add ${files ? 'k-labor-files' : 'k-labor-remote'} --url ${url}${files ? ' --auth oauth' : ''}` },
        { title: '또는 ~/.hermes/config.yaml', lang: 'yaml', code: `mcp_servers:\n  ${files ? 'k-labor-files' : 'k-labor-remote'}:\n    url: "${url}"${files ? '\n    auth: oauth' : ''}` },
      ],
    }),
    local: ({ groups }) => ({
      steps: ['아래 명령을 실행합니다(--args 는 맨 끝에).'],
      snippets: [
        { title: '명령', lang: 'sh', code: `hermes mcp add k-labor --command npx --args ${localArgs(groups).map(q).join(' ')}` },
        { title: '또는 ~/.hermes/config.yaml', lang: 'yaml', code: `mcp_servers:\n  k-labor:\n    command: "npx"\n    args: [${localArgs(groups).map((a) => `"${a}"`).join(', ')}]` },
      ],
    }),
    preview: 'image', previewNote: 'Hermes 는 결과 그림을 이미지 캐시에 저장하고(MEDIA: 경로) 그림을 보는 모델에 붙입니다. 메신저 쪽으로 그림을 보내는지는 연결 방식에 따라 다릅니다.',
    verified: 'docs',
  },
  {
    id: 'openclaw', name: 'OpenClaw', aliases: ['오픈클로', 'claw'], vendor: 'OpenClaw',
    remote: ({ url, files }) => ({
      steps: ['아래 명령으로 저장합니다(~/.openclaw/openclaw.json 의 mcp.servers).', ...(files ? ['openclaw mcp login k-labor-files 가 주는 주소에서 로그인하고, 받은 코드를 --code 로 넘깁니다.'] : []), 'openclaw mcp doctor 로 확인합니다.'],
      snippets: [{ title: '명령', lang: 'sh', code: `openclaw mcp add ${files ? 'k-labor-files' : 'k-labor-remote'} --url ${url} --transport streamable-http${files ? ' --auth oauth' : ''}` }],
    }),
    local: ({ groups }) => ({
      steps: ['아래 명령으로 저장합니다.'],
      snippets: [{ title: '명령', lang: 'sh', code: `openclaw mcp add k-labor --command npx ${localArgs(groups).map((a) => `--arg ${q(a)}`).join(' ')}` }],
    }),
    preview: 'link', previewNote: 'MCP 결과 그림을 채팅 채널로 보내는지는 공식 문서에서 확인하지 못했습니다. 쪽 그림 링크·편집기 링크로 보여 주게 됩니다.',
    verified: 'docs',
  },
  {
    id: 'muse', name: 'Meta Muse', aliases: ['뮤즈', 'meta-muse'], vendor: 'Meta',
    remote: ({ url, files }) => ({
      steps: [
        'Muse 앱에는 MCP 서버 추가 화면이 없습니다. 아래 메시지를 Muse 에게 보내면 Muse 가 연결을 만들고 기술(skill)로 저장합니다.',
        '전송 방식을 물으면 HTTP, 인증을 물으면 「없음」이라고 답합니다.',
        ...(files ? ['로그인이 필요한 문서 도구 주소는 Muse 앱에서 아직 확인하지 못해 공개 주소부터 권합니다.'] : []),
        'Muse Code(터미널판)는 ~/.config/muse/settings.json 에 주소를 넣습니다.',
      ],
      snippets: [
        { title: 'Muse 에 보낼 메시지', code: `MCP 서버 「k-labor」(${files ? REMOTE_PUBLIC_URL : url})에 streamable HTTP 로 연결해 줘. 인증은 없어. 도구 목록을 보여 주고 check_min_wage 를 한 번 시험한 뒤, 이 연결을 다시 쓸 수 있는 기술로 저장해 줘.` },
        { title: 'Muse Code ~/.config/muse/settings.json', lang: 'json', code: json({ schema_version: 1, mcpServers: { 'k-labor': { url } } }) },
      ],
    }),
    preview: 'link', previewNote: '도구 결과 그림을 앱 화면에 보여 주는지는 확인하지 못했습니다. 링크로 보여 주게 됩니다.',
    verified: 'unverified', note: '근거가 제3자 안내문(2026-09)뿐입니다. Muse 는 미국·성인만 쓸 수 있습니다.',
  },
  {
    id: 'codex', name: 'OpenAI Codex CLI', aliases: ['codex-cli'], vendor: 'OpenAI',
    remote: ({ url, files }) => ({
      steps: ['아래 명령을 실행합니다.', ...(files ? ['codex mcp login k-labor-files 로 로그인합니다.'] : [])],
      snippets: [{ title: '명령', lang: 'sh', code: `codex mcp add ${files ? 'k-labor-files' : 'k-labor-remote'} --url ${url}` }],
    }),
    local: ({ groups }) => ({
      steps: ['아래 명령을 실행합니다(~/.codex/config.toml 에 저장).'],
      snippets: [{ title: '명령', lang: 'sh', code: `codex mcp add k-labor -- npx ${localArgs(groups).map(q).join(' ')}` }],
    }),
    preview: 'image', previewNote: '모델은 그림을 보고, 화면에는 파일·링크로 알려 줍니다.',
    verified: 'unverified',
  },
  {
    id: 'cursor', name: 'Cursor', aliases: [], vendor: 'Anysphere',
    remote: ({ url }) => ({ steps: ['~/.cursor/mcp.json(전체) 또는 프로젝트의 .cursor/mcp.json 에 넣습니다.'], snippets: [{ title: 'mcp.json', lang: 'json', code: json({ mcpServers: { 'k-labor': { url } } }) }] }),
    local: ({ groups }) => ({ steps: ['~/.cursor/mcp.json 에 넣습니다.'], snippets: [{ title: 'mcp.json', lang: 'json', code: json({ mcpServers: { 'k-labor': { command: 'npx', args: localArgs(groups) } } }) }] }),
    preview: 'image', previewNote: '모델은 그림을 보고, 쪽 그림 파일·링크를 알려 줍니다.',
    verified: 'unverified',
  },
  {
    id: 'vscode', name: 'VS Code(Copilot)', aliases: ['code', 'copilot'], vendor: 'Microsoft',
    remote: ({ url }) => ({ steps: ['작업 폴더의 .vscode/mcp.json 에 넣거나 명령 팔레트 「MCP: Add Server」로 추가합니다.'], snippets: [{ title: '.vscode/mcp.json', lang: 'json', code: json({ servers: { 'k-labor': { type: 'http', url } } }) }] }),
    local: ({ groups }) => ({ steps: ['작업 폴더의 .vscode/mcp.json 에 넣습니다.'], snippets: [{ title: '.vscode/mcp.json', lang: 'json', code: json({ servers: { 'k-labor': { type: 'stdio', command: 'npx', args: localArgs(groups) } } }) }] }),
    preview: 'app', previewNote: 'MCP Apps 지원(2026-01 Insiders 부터) — 대화 안 뷰어가 뜹니다.',
    verified: 'docs',
  },
  {
    id: 'gemini', name: 'Gemini CLI', aliases: ['gemini-cli', '제미나이'], vendor: 'Google',
    remote: ({ url }) => ({ steps: ['~/.gemini/settings.json 의 mcpServers 에 넣습니다.'], snippets: [{ title: '~/.gemini/settings.json', lang: 'json', code: json({ mcpServers: { 'k-labor': { httpUrl: url } } }) }] }),
    local: ({ groups }) => ({ steps: ['~/.gemini/settings.json 의 mcpServers 에 넣습니다.'], snippets: [{ title: '~/.gemini/settings.json', lang: 'json', code: json({ mcpServers: { 'k-labor': { command: 'npx', args: localArgs(groups) } } }) }] }),
    preview: 'image', previewNote: '모델은 그림을 보고, 파일·링크로 알려 줍니다.',
    verified: 'unverified',
  },
  {
    id: 'generic', name: '그 밖의 MCP 앱', aliases: ['other', 'json'], vendor: '',
    remote: ({ url, files }) => ({
      steps: [`앱의 MCP(커넥터) 설정에 streamable HTTP 주소를 넣습니다${files ? '. OAuth 로그인(동적 클라이언트 등록)을 지원해야 합니다' : ''}.`],
      snippets: [{ title: '주소', code: url }, { title: 'mcpServers 꼴 설정', lang: 'json', code: json({ mcpServers: { 'k-labor': { url } } }) }],
    }),
    local: ({ groups }) => ({ steps: ['앱이 stdio MCP 를 받으면 아래 명령을 등록합니다.'], snippets: [{ title: 'mcpServers 꼴 설정', lang: 'json', code: json({ mcpServers: { 'k-labor': { command: 'npx', args: localArgs(groups) } } }) }] }),
    preview: 'link', previewNote: 'MCP Apps 를 지원하면 뷰어, 그림 콘텐츠를 지원하면 그림, 아니면 링크로 보입니다.',
    verified: 'docs',
  },
];

/** 이름·별칭(한글 포함)으로 찾기 */
export function findAgent(name) {
  const k = String(name ?? '').trim().toLowerCase();
  if (!k) return null;
  return AGENTS.find((a) => a.id === k || a.aliases.some((x) => x.toLowerCase() === k)) ?? null;
}

/**
 * 한 에이전트의 안내를 만든다.
 * @param {Agent} agent
 * @param {{ mode?: 'remote'|'local', files?: boolean, groups?: string }} [o]
 * @returns {{ ok: true, agent: string, name: string, mode: 'remote'|'local', steps: string[], snippets: Snippet[], preview: string, previewNote: string, verified: string, note?: string } | { ok: false, error: string }}
 */
export function setupFor(agent, { mode, files = false, groups } = {}) {
  const m = mode ?? (agent.remote ? 'remote' : 'local');
  const make = m === 'remote' ? agent.remote : agent.local;
  if (!make) {
    const other = m === 'remote' ? 'local' : 'remote';
    return { ok: false, error: `${agent.name} 은(는) ${m === 'remote' ? '원격 주소' : 'PC 설치판'} 연결 안내가 없습니다. --${other} 로 보세요.` };
  }
  const body = m === 'remote' ? make({ url: files ? REMOTE_FILES_URL : REMOTE_PUBLIC_URL, files }) : make({ groups });
  const notes = [];
  if (m === 'remote' && files) notes.push('문서 도구 주소(/api/mcp/files)는 배포 뒤에 열립니다. 그 전에는 공개 주소나 PC 설치판을 쓰세요.');
  if (agent.note) notes.push(agent.note);
  return {
    ok: true, agent: agent.id, name: agent.name, mode: m, ...body,
    preview: PREVIEW[agent.preview], previewNote: agent.previewNote, verified: agent.verified,
    ...(notes.length ? { note: notes.join(' ') } : {}),
  };
}

/** 터미널용 글 */
export function renderSetup(r) {
  if (!r.ok) return r.error;
  const lines = [`# ${r.name} — ${r.mode === 'remote' ? '원격 주소로 연결' : 'PC 설치판(npx)으로 연결'}`, ''];
  r.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  for (const s of r.snippets) lines.push('', `[${s.title}]`, s.code);
  lines.push('', `미리보기: ${r.preview} — ${r.previewNote}`);
  if (r.verified !== 'docs') lines.push('확인: 공식 문서로 확인하지 못한 부분이 있습니다.');
  if (r.note) lines.push(`참고: ${r.note}`);
  lines.push('', '이 명령은 아무 설정 파일도 바꾸지 않습니다. 위 내용을 직접 붙여 넣으세요.');
  return lines.join('\n');
}

/** 목록 글 */
export function renderAgentList() {
  const lines = ['k-labor setup <에이전트> [--remote|--local] [--files] [--groups 묶음] [--json]', '', '에이전트:'];
  for (const a of AGENTS) {
    const ways = [a.remote && '원격', a.local && 'PC'].filter(Boolean).join('·');
    lines.push(`  ${a.id.padEnd(15)} ${a.name}${a.aliases.length ? ` (${a.aliases.join(', ')})` : ''} — ${ways} · 미리보기 ${PREVIEW[a.preview]}`);
  }
  lines.push('', `공개 주소: ${REMOTE_PUBLIC_URL}`, `문서 도구 주소(로그인): ${REMOTE_FILES_URL}`, `PC 설치판: ${LOCAL_CMD.join(' ')}`);
  return lines.join('\n');
}
