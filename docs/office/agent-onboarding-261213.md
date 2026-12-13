# 에이전트 온보딩·앱 안 한글 미리보기 (261213)

목표: k-labor(한글·엑셀·PPT 문서 도구)를 여러 에이전트 앱에 쉽게 붙이고, 한글 문서를 앱 안에서 바로 보게 한다. #405(통합 문서 도구) 위에 쌓는다.

## 1. 앱별 연결 방식·미리보기 수준

| 앱(사용자 표기) | 정체 | 연결 | 로그인(OAuth) | 한글 미리보기 | 근거 |
|---|---|---|---|---|---|
| Claude 웹·데스크톱 | Anthropic | 설정 → 커넥터 → 커스텀 커넥터(원격 주소) · 데스크톱은 stdio 설정 파일도 | 됨(DCR) | **대화 안 뷰어**(MCP Apps) | MCP Apps 발표(2026-01-26) |
| 듀엣 | Claude Duet (Anthropic) | 같은 Claude 계정 커넥터 | 계정 커넥터와 같음 | 에이전트가 그림 첨부·링크로 전달 | **미확인** — 커스텀 커넥터가 Duet 에 그대로 넘어오는지, 뷰어가 뜨는지 시험 필요 |
| dots | ChatGPT dots (OpenAI, 2026-09-29) | ChatGPT + → Add custom MCP server → Create as a plugin | OAuth 2.1 + PKCE 만(키 불가) | ChatGPT 는 **뷰어**(MCP Apps, `openai/outputTemplate` 별칭). dots 안에서는 **미확인** | developers.openai.com/plugins/build/chatgpt-ui, apidog 글 |
| 에르메스 | Hermes Agent (Nous Research) | `hermes mcp add … --url … [--auth oauth]` 또는 `~/.hermes/config.yaml` `mcp_servers` · stdio `--command npx --args …` | 됨(`auth: oauth`, DCR) | **그림** — 이미지 캐시에 저장(`MEDIA:` 경로), 그림 보는 모델에 붙임(결과당 4장) | hermesagent.com/docs/user-guide/features/mcp |
| OpenClaw | OpenClaw | `openclaw mcp add … --url … --transport streamable-http --auth oauth` · `~/.openclaw/openclaw.json` `mcp.servers` | 됨(`openclaw mcp login`) | **링크**(결과 그림을 채널로 보내는지 문서에 없음) | docs.openclaw.ai/cli/mcp |
| 뮤즈 | Meta Muse (2026-09-08, 미국·성인) | 앱에 추가 화면 없음 — Muse 에게 주소를 주면 연결을 만들어 기술로 저장 · Muse Code 는 `~/.config/muse/settings.json` | 앱은 미확인(없음·Bearer), Muse Code 는 `muse mcp login` | **링크**(미확인) | parallel.ai 안내문(제3자) |
| Instinct | — | — | — | — | 정체 미확인(사용자에게 확인 필요) |
| Claude Code · Codex · Cursor · Gemini CLI | — | 명령·설정 파일 | 됨 | 모델은 그림을 봄, 화면은 파일·링크 | 각 도구 문서 |
| VS Code(Copilot) | Microsoft | `.vscode/mcp.json` | 됨 | **뷰어**(MCP Apps) | MCP Apps 발표 |

`npx -y k-labor setup <앱>` 이 위 표대로 붙여 넣을 명령·설정을 보여 준다(설정 파일은 바꾸지 않음). 사이트 /ai-tools 「개발자용 → 에이전트 앱별 연결」도 같은 자료(`tools/k-labor/lib/onboarding.mjs`)를 쓴다.

## 2. 미리보기 설계 — 한 도구, 세 겹

`doc_preview` 결과 하나에 세 가지를 함께 싣고, 앱이 보여 줄 수 있는 가장 좋은 것을 쓰게 한다.

1. **대화 안 뷰어(MCP Apps)** — 도구 `_meta.ui.resourceUri = ui://k-labor/doc-viewer-v1.html`(옛 키 `ui/resourceUri`, ChatGPT 별칭 `openai/outputTemplate` 함께). 자원 mime `text/html;profile=mcp-app`. 뷰어는 쪽 넘기기·모두 보기·편집기 열기·내려받기 버튼. `structuredContent.preview.pages[]` 가 `{page, image: n}`(결과의 n 번째 그림 칸) 또는 `{page, src: 서명 주소}` 를 가리킨다 — 같은 그림 바이트를 두 번 싣지 않는다.
2. **그림 콘텐츠** — 앞쪽 `images`(기본 2, 최대 4, 합쳐 약 900KB) 쪽을 `{type:'image', mimeType:'image/png'}` 로 싣는다. 뷰어가 없는 앱도 모델이 그림을 보고 사용자에게 첨부하거나 보여 줄 수 있다.
3. **링크** — 원격판은 쪽마다 서명 그림 링크(10분)와 한글이면 일의 무늬 편집기 링크(`/hwp-editor#open=…`, 15분). 그림·뷰어를 못 쓰는 앱은 이 링크를 보여 준다.

### PC 판(stdio)
- 그림은 data 로 결과에 실린다. 뷰어 CSP 는 외부 호스트 없음(`resourceDomains: []`).

### 원격판(`/api/mcp/files`, 로그인)
- 새 도구 `doc_preview(fileId, pages?, scale?, images?, name?)` — 서울 Lambda 작업자의 `doc.preview` 가 쪽 PNG 를 S3 의 그 사람 칸(`files/<칸>/<uuid>.pNNN.png`)에 쓰고, 도구가 서명 GET 링크를 만든다. 보관은 다른 파일과 같다(올릴 때 쓸기·하루 한 번 크론·버킷 1일 수명).
- 뷰어 CSP `resourceDomains = ["https://<버킷>.s3.ap-northeast-2.amazonaws.com"]`(서명 그림 주소만). `connectDomains` 는 비움 — 뷰어는 요청을 보내지 않는다.
- 기본 앞 6쪽(작업자 상한 20).

### 결정·한계
- 공식 SDK `@modelcontextprotocol/ext-apps` 2.x 는 MCP SDK v2 를 요구해 1.x 인 이 패키지에 묶지 않았다. 뷰어는 필요한 메시지(`ui/initialize`(protocolVersion 2026-01-26) → `ui/notifications/initialized`, `ui/notifications/tool-result` 받기, `ui/notifications/size-changed`, `ui/open-link`)만 손으로 쓴 7KB HTML 이다.
- 실제 앱(Claude·ChatGPT)에서 뷰어가 뜨는지는 배포 뒤 확인해야 한다(여기서는 가짜 DOM 시험과 SDK 클라이언트로 자원·결과 모양만 확인).
- 그림은 나눔고딕으로 바꿔 그린 근사본이다(줄바꿈·쪽 나눔이 한글과 다를 수 있음).
- Duet·dots·Muse 안에서 무엇이 보이는지는 실제로 붙여 봐야 안다. 지금은 그림 → 링크로 내려가도록 결과에 모두 실었다.

## 3. 출처
- MCP Apps 발표 — https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/
- SEP-1865 — https://modelcontextprotocol.io/seps/1865-mcp-apps-interactive-user-interfaces-for-mcp.md
- ChatGPT UI — https://developers.openai.com/plugins/build/chatgpt-ui.md
- ChatGPT dots — https://apidog.com/blog/what-are-chatgpt-dots/
- Hermes Agent MCP — https://hermesagent.com/docs/user-guide/features/mcp
- OpenClaw MCP — https://docs.openclaw.ai/ko/cli/mcp.md
- Meta Muse — https://parallel.ai/articles/meta-muse-custom-integrations.md
- `@modelcontextprotocol/ext-apps` 2.0.4 패키지의 schema.json(메시지·필드 이름)
