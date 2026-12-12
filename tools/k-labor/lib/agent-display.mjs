// 에이전트 앱마다 쪽 그림을 어떻게 보여 줄지 — 원격 doc_preview 가 쓴다.
//
//   app   대화 안 뷰어(MCP Apps: 도구의 _meta.ui.resourceUri → ui:// 화면). 쪽을 넘겨 보고 편집기로 넘어갈 수 있다.
//   image 도구 결과의 image 블록(PNG). ★ 사용자 화면에 보인다고 문서로 약속한 앱이 없다(모델만 보는 앱이 많다) —
//         자동으로는 고르지 않고 view:'image' 로 부를 때만 쓴다(그림을 모델이 직접 봐야 할 때).
//   link  대화 안에 그림을 그리지 못하는 앱(터미널 등). 쪽 그림 링크(서명 10분)와 일의 무늬 편집기 링크(한글)·내려받기 링크를 준다.
//
// 어느 앱인지는 OAuth 동적 등록 때 앱이 밝힌 client_name 으로 가린다(액세스 토큰의 cn). 스스로 밝힌 이름이라 믿을 값은 아니지만
// 틀려도 「보여 주는 방식」만 달라질 뿐 권한·저장 칸에는 영향이 없다. 모르는 앱은 link(그림 바이트로 대화를 채우지 않고 링크로만 건넨다).
// 앱 목록과 근거는 docs/office/agent-apps-preview-261212.md. 화면용 설치 안내는 src/content/agent-apps.ts.

export const DISPLAY_MODES = /** @type {const} */ (['app', 'image', 'link']);

/**
 * client_name 맞춤 규칙. 위에서부터 처음 맞는 것. 이름은 앱 판마다 바뀔 수 있어 넓게 잡는다.
 * @type {{ id: string, match: RegExp, display: 'app' | 'image' | 'link' }[]}
 */
export const CLIENT_RULES = [
  // Claude Code — 터미널. MCP Apps(ui://)를 숨기고 그림 블록은 모델만 본다(code.claude.com/docs/en/mcp). Claude 보다 먼저 본다
  { id: 'claude-code', match: /claude[-_ ]?code/i, display: 'link' },
  // Claude 웹·데스크톱·모바일 — MCP Apps 를 대화 안에 그린다(claude.com/docs/connectors/building/mcp-apps)
  { id: 'claude', match: /claude|anthropic/i, display: 'app' },
  // Codex CLI — 화면에 그림을 못 보인다. openai 규칙보다 먼저 본다
  { id: 'codex', match: /codex/i, display: 'link' },
  // ChatGPT(개발자 모드 앱) — MCP Apps 를 그린다(_meta.ui.resourceUri 표준 키)
  { id: 'chatgpt', match: /chatgpt|openai/i, display: 'app' },
  // M365 Copilot — MCP Apps 를 그린다. Copilot Studio 는 확인 못 함 → 링크
  { id: 'copilot-studio', match: /copilot studio|^mcs$/i, display: 'link' },
  // VS Code(GitHub Copilot) — initialize 에 io.modelcontextprotocol/ui 를 늘 알린다
  { id: 'vscode', match: /visual studio code|vs ?code|copilot/i, display: 'app' },
  // Cursor 2.6+ — MCP Apps. 3.10~3.11 에 깨졌다가 3.12 에서 고쳐졌다는 보고가 있다
  { id: 'cursor', match: /cursor/i, display: 'app' },
  // Goose — MCP Apps 를 그린다
  { id: 'goose', match: /goose/i, display: 'app' },
  // MCP Apps 가 없는 앱 — 링크
  { id: 'gemini', match: /gemini|antigravity/i, display: 'link' },
  { id: 'windsurf', match: /windsurf|codeium/i, display: 'link' },
  { id: 'zed', match: /^zed\b/i, display: 'link' },
  { id: 'jetbrains', match: /jetbrains|intellij/i, display: 'link' },
  { id: 'cline', match: /cline/i, display: 'link' },
];

/** @param {string | undefined} clientName @returns {{ id: string, display: 'app' | 'image' | 'link' }} */
export function displayFor(clientName) {
  const name = String(clientName ?? '').trim();
  if (name) for (const r of CLIENT_RULES) if (r.match.test(name)) return { id: r.id, display: r.display };
  return { id: 'unknown', display: 'link' };
}

/** 도구 인자 view(auto·app·image·link)와 앱 판정으로 실제 방식을 정한다 */
export function chooseDisplay(view, clientName) {
  if (view && view !== 'auto' && DISPLAY_MODES.includes(view)) return { id: 'requested', display: view };
  return displayFor(clientName);
}
