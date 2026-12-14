/**
 * 대화 안 편집 — 어느 앱 화면 안에 편집기를 iframe 으로 띄울 수 있게 하는지(next.config 의 frame-ancestors).
 *
 * 대화 안 뷰어(MCP Apps)는 앱이 정한 출처(Claude: <해시>.claudemcpcontent.com)의 샌드박스 iframe 에서 돌고, 그 안에서 우리 /doc-edit 를
 * 한 겹 더 iframe 으로 띄운다. frame-ancestors 는 맨 위 창까지 모든 조상을 보므로 앱의 화면 출처(claude.ai)와 샌드박스 출처를 함께 연다.
 * ★ 이 목록은 /doc-edit 와 편집기 정적 파일(/hwp-editor/*)에만 붙인다. 사이트의 나머지는 그대로 DENY 다.
 * ★ 넓히기 전에: 그 앱이 MCP Apps 뷰어를 그리는지, 화면·샌드박스 출처가 무엇인지 확인하고 tools/k-labor/lib/remote-files.mjs 의 EMBED_APPS 도 같이 고친다.
 */
export const EMBED_FRAME_ANCESTORS = [
  // Claude 웹·데스크톱 — 화면 claude.ai, 뷰어 샌드박스 <해시>.claudemcpcontent.com(claude.com/docs/connectors/building/mcp-apps)
  'https://claude.ai',
  'https://*.claudemcpcontent.com',
  // ChatGPT — 화면 chatgpt.com, 앱 샌드박스 *.oaiusercontent.com
  'https://chatgpt.com',
  'https://*.oaiusercontent.com',
] as const;

/** /doc-edit·편집기 정적 파일의 frame-ancestors 값 */
export const embedFrameAncestors = () => `frame-ancestors 'self' ${EMBED_FRAME_ANCESTORS.join(' ')}`;
