// 에이전트 앱별 연결 안내 — 문서 도구(/api/mcp/files, 로그인 필요)와 쪽 그림 미리보기가 그 앱에서 어떻게 보이는지.
// 근거·확인 정도는 docs/office/agent-apps-preview-261212.md(261212 조사). 앱 화면 이름은 판마다 바뀐다 — 고칠 때 그 문서도 고친다.
// 보여 주는 방식의 서버 쪽 판정은 tools/k-labor/lib/agent-display.mjs(CLIENT_RULES) — 여기 preview 값과 맞춘다.
import { SITE_URL } from '@/lib/constants';

export const FILES_MCP_URL = `${SITE_URL}/api/mcp/files`;

/** viewer = 대화 안 뷰어(쪽 넘기기·편집기 버튼) · link = 일의 무늬 편집기 링크로 넘어감 */
export type PreviewIn = 'viewer' | 'link';

export type AgentApp = {
  id: string;
  /** 1 = 1차 지원(안내·시험 대상) · 2 = 조사만 한 앱(화면에서는 접어 둔다) */
  tier: 1 | 2;
  name: string;
  /** 연결하는 곳(한 줄) */
  where: string;
  /** 차례(화면에서 누르는 순서) */
  steps?: string[];
  /** 설정 파일·명령 */
  code?: string;
  preview: PreviewIn;
  /** 요금제·관리자 조건 등 */
  note?: string;
};

export const AGENT_APPS: AgentApp[] = [
  {
    id: 'claude',
    tier: 1,
    name: 'Claude (웹·데스크톱·휴대폰)',
    where: '설정 → 커넥터 → 사용자 지정 커넥터 추가',
    steps: ['이름은 「일의 무늬 문서」, 주소는 위 주소를 붙여 넣습니다.', '추가하면 로그인 창이 뜹니다. 이메일로 온 6자리 코드를 넣습니다.', '휴대폰 앱은 웹·데스크톱에서 추가한 커넥터를 그대로 씁니다.'],
    preview: 'viewer',
    note: 'Team·Enterprise 는 조직 소유자가 커넥터를 추가합니다.',
  },
  {
    id: 'chatgpt',
    tier: 1,
    name: 'ChatGPT',
    where: '설정 → 앱과 커넥터 → 고급 → 개발자 모드 켜기 → 앱 만들기',
    steps: ['주소를 넣고 인증은 OAuth 로 둡니다.', '로그인 창에서 이메일 코드를 넣습니다.'],
    preview: 'viewer',
    note: '개발자 모드는 요금제·워크스페이스 관리자 설정에 따라 보이지 않을 수 있습니다.',
  },
  {
    id: 'claude-code',
    tier: 1,
    name: 'Claude Code',
    where: '터미널',
    code: `claude mcp add --transport http k-labor-files ${FILES_MCP_URL}\n# 그다음 Claude Code 안에서 /mcp → k-labor-files → 로그인`,
    preview: 'link',
  },
  {
    id: 'cursor',
    tier: 1,
    name: 'Cursor',
    where: '~/.cursor/mcp.json',
    code: `{\n  "mcpServers": {\n    "k-labor-files": { "url": "${FILES_MCP_URL}" }\n  }\n}`,
    preview: 'viewer',
    note: '대화 안 뷰어는 Cursor 2.6 이상에서 보입니다. 안 보이면 doc_preview 결과의 편집기 링크를 엽니다.',
  },
  {
    id: 'vscode',
    tier: 1,
    name: 'VS Code (GitHub Copilot)',
    where: '.vscode/mcp.json 또는 사용자 설정',
    code: `{\n  "servers": {\n    "k-labor-files": { "type": "http", "url": "${FILES_MCP_URL}" }\n  }\n}`,
    preview: 'viewer',
  },
  {
    id: 'codex',
    tier: 1,
    name: 'Codex CLI',
    where: '~/.codex/config.toml',
    code: `[mcp_servers.k-labor-files]\nurl = "${FILES_MCP_URL}"\n\n# 그다음: codex mcp login k-labor-files`,
    preview: 'link',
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

export const PREVIEW_LABEL: Record<PreviewIn, string> = {
  viewer: '대화 안에서 쪽 그림을 넘겨 봅니다',
  link: '쪽 그림 링크와 일의 무늬 편집기 링크를 받습니다',
};
