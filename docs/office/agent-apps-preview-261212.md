# 에이전트 앱별 연결과 한글 미리보기 (261212)

목표: 문서 도구(`/api/mcp/files`, 로그인)를 쓰는 앱마다 **쪽 그림을 대화 안에서 보여 줄 수 있으면 보여 주고, 못 하면 일의 무늬 편집기 링크로 넘긴다.**

## 결론

| 방식 | 언제 | 무엇이 나가나 |
|---|---|---|
| `app` 대화 안 뷰어 | MCP Apps 를 그리는 앱(Claude 웹·데스크톱·휴대폰, ChatGPT, VS Code Copilot, Cursor 2.6+, Goose, M365 Copilot) | 도구 `_meta.ui.resourceUri = ui://k-labor/doc-preview.html`, 결과 `structuredContent.pages[].url`(서명 GET 15분). 뷰어에서 쪽 넘기기·편집기 열기·내려받기 |
| `link` 편집기 링크 | 그 밖의 앱 전부, **이름을 모르는 앱 포함**(Claude Code, Codex CLI, Gemini CLI, Windsurf, Zed, JetBrains, Cline, Le Chat, Perplexity …) | 쪽 그림을 만들지 않는다. 한글이면 `editorUrl`(일의 무늬 편집기), 아니면 `downloadUrl` |
| `image` 그림 블록 | **자동으로는 고르지 않는다.** `view:"image"` 로 부를 때만 | PNG `image` 블록(합계 3MB 까지, 넘으면 link) |

그림 블록을 자동 방식에서 뺀 이유: 그림 블록을 **사용자 화면에** 보여 준다고 문서로 약속한 앱이 없다. Claude Code 는 모델만 본다고 적혀 있고, ChatGPT·Claude 데스크톱·Cursor 는 화면에 안 뜨거나 빈 값이 된다는 보고가 있다. 사용자가 봐야 하는 것은 MCP Apps 로, 그 밖에는 링크로 준다.

## 앱 판정

- 서버는 요청마다 새로 뜨는 무상태 서버라 `initialize` 의 `clientInfo`·`capabilities` 를 도구 호출 때 볼 수 없다.
- 그래서 **OAuth 동적 등록 때 앱이 밝힌 `client_name`** 을 액세스 토큰(`cn`)에 실어 둔다(`src/lib/mcp/oauth.ts`). `tools/k-labor/lib/agent-display.mjs` 의 `CLIENT_RULES` 가 이름 → 방식을 정한다.
- 스스로 밝힌 이름이라 믿을 값은 아니다. 틀려도 보여 주는 방식만 바뀔 뿐 권한·저장 칸에는 영향이 없다.
- MCP Apps 를 그리는 앱은 판정이 link 여도 도구 `_meta` 를 보고 뷰어를 띄운다. 그때 뷰어는 쪽 그림 없이 편집기 버튼만 보인다. 판정이 틀린 경우의 안전망이다.
- 다음 규격판(2026-07-28)은 요청마다 `params._meta["io.modelcontextprotocol/clientCapabilities"]` 를 싣는다. 그 값이 오면 이름보다 그 값을 먼저 보도록 바꾼다(후속 작업).

## 앱별 표 (조사 261212)

확인 정도: **V** = 공식 문서·소스로 확인 · **C** = 커뮤니티·포럼·이슈 · **U** = 확인하지 못함.

| 앱 | 연결 | 원격 HTTP·OAuth | 대화 안 뷰어(MCP Apps) | 그림 블록이 사용자 화면에 | 우리 방식 |
|---|---|---|---|---|---|
| Claude 웹·데스크톱 | 설정 → 커넥터 → 사용자 지정 커넥터 추가 | 예, DCR·CIMD (V) | 예 (V). `_meta.ui.domain` = sha256(서버 주소) 앞 32자 + `.claudemcpcontent.com` 요구 (V) | 일정하지 않음 (C) | app |
| Claude 휴대폰 | 웹·데스크톱에서 추가한 커넥터 | 예 (V) | 예, WebView (V) | U | app |
| Claude Code | `claude mcp add --transport http` → `/mcp` 로그인 | 예 (V) | 아니오, `ui://` 를 숨김 (V) | 모델만 봄 (V) | link |
| ChatGPT | 설정 → 앱과 커넥터 → 고급 → 개발자 모드 | 예, DCR (V, 검색 요약으로만 확인) | 예. `_meta.ui.resourceUri` 표준 키 (V, 검색 요약으로만 확인) | 빈 값 보고 (C) | app |
| Codex CLI | `~/.codex/config.toml` `[mcp_servers.x] url=` → `codex mcp login` | 예 (V) | 아니오 | U | link |
| Gemini CLI | `~/.gemini/settings.json` `httpUrl` → `/mcp auth` | 예, DCR (V) | 아니오 (V, 소스) | U | link |
| Gemini 앱 | 맞춤 앱에 MCP 주소 (C) | U | U | U | link |
| M365 Copilot / Copilot Studio | 선언형 에이전트 / Tools → MCP 추가 | 예, 관리자 배포 (V) | M365 는 예 (V). Studio 는 U | U | app / link |
| VS Code Copilot | `.vscode/mcp.json` `type:"http"` | 예, DCR (V) | 예. initialize 에 `io.modelcontextprotocol/ui` 를 늘 알림 (V, 소스) | U | app |
| Cursor | `~/.cursor/mcp.json` `url` | 예 (U) | 2.6 이상 예. 3.10~3.11 에서 깨졌다가 3.12 에서 고쳐졌다는 보고 (C) | 깨진 판 보고 (C) | app |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` `serverUrl` | 예 (V) | 아니오 (U) | U | link |
| Zed | `settings.json` `context_servers` | 예 (V) | 아니오 (V) | U | link |
| JetBrains AI | 설정 → AI Assistant → MCP | HTTP 예, OAuth 는 문서에 없음 → `mcp-remote` (C) | 아니오 (U) | U | link |
| Le Chat | 커넥터 → 사용자 지정 MCP | 예, DCR (C) | U | U | link |
| Perplexity | 설정 → 커넥터 → 원격 (C) | U | U | U | link |
| Goose | `goose configure` → 원격 확장 | 예 (C) | 예 (V) | U | app |
| Cline | `cline_mcp_settings.json` `type:"streamableHttp"` | 예 (V) | 아니오 | U | link |

stdio 만 되거나 OAuth 가 없는 앱은 `npx mcp-remote https://yellowenvelope.kr/api/mcp/files` 로 잇는다.

## MCP Apps 요점 (규격 2026-01-26, 확장 id `io.modelcontextprotocol/ui`)

- 화면: `ui://…` 리소스, `mimeType: text/html;profile=mcp-app`, `_meta.ui.csp.{resourceDomains,connectDomains}`, `prefersBorder`, `domain`
- 도구: `_meta.ui.resourceUri`. 결과의 `structuredContent` 는 화면으로 가고 모델 문맥에는 넣지 않는다. 글 `content` 는 늘 함께 준다.
- 통로: iframe postMessage JSON-RPC
  - 보기 → 앱: `ui/initialize`, `ui/notifications/initialized`, `ui/open-link`, `ui/notifications/size-changed`
  - 앱 → 보기: `ui/notifications/tool-result`, `ui/resource-teardown`
- 뷰어는 SDK(`@modelcontextprotocol/ext-apps`) 없이 손으로 짰다. 외부 스크립트·글꼴이 없고, 그림은 `<img>` 로만 받는다. CSP 는 저장소 호스트(`resourceDomains`)만 연다.

## S3 와의 관계

- 쪽 그림 키는 `files/<사람 칸>/<무작위>-p<N>`. 역할 권한(`files/*`)·수명 규칙·1시간 청소 안에 든다.
- 뷰어의 `<img>` 는 CORS 가 필요 없다. 버킷 CORS 는 편집기(`/hwp-editor`)의 `fetch` 때문에만 연다.

## 확인 못 한 것 · 다음 작업

- 실제 앱에서 띄워 보지 않았다. 배포 뒤 Claude·ChatGPT·VS Code 에서 뷰어가 뜨는지, 각 앱이 보내는 `client_name` 이 실제로 무엇인지 기록해 `CLIENT_RULES` 를 고친다(로그에 이름만 남기는 것을 검토).
- Claude 의 `_meta.ui.domain` 계산식은 문서에서 옮겼다. 실제로 맞는지 배포 뒤 확인한다.
- 뷰어 통로는 가짜 앱 페이지(Playwright)로만 시험했다: 초기화 → 결과 받기 → 쪽 넘기기 → 편집기 열기.

## 출처

- 규격: https://github.com/modelcontextprotocol/ext-apps (specification/2026-01-26/apps.mdx)
- 클라이언트 지원표: https://github.com/modelcontextprotocol/modelcontextprotocol (docs/extensions/client-matrix.mdx)
- Claude: https://claude.com/docs/connectors/building/mcp-apps/getting-started · https://claude.com/docs/connectors/custom/add-unlisted · https://code.claude.com/docs/en/mcp
- ChatGPT: https://developers.openai.com/apps-sdk/mcp-apps-in-chatgpt · https://help.openai.com/en/articles/12584461
- Codex: https://developers.openai.com/codex/mcp · Gemini CLI: https://geminicli.com/docs/tools/mcp-server/
- Microsoft: https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/plugin-mcp-apps
- VS Code: https://code.visualstudio.com/docs/copilot/customization/mcp-servers
- Cursor: https://forum.cursor.com/t/cursor-2-6-mcp-apps/153482
- Windsurf: https://docs.windsurf.com/windsurf/cascade/mcp · Zed: https://zed.dev/docs/ai/mcp · JetBrains: https://www.jetbrains.com/help/ai-assistant/2026.1/mcp.html
- Goose: https://block.github.io/goose/docs/tutorials/building-mcp-apps/ · Cline: https://docs.cline.bot/mcp/connecting-to-a-remote-server
