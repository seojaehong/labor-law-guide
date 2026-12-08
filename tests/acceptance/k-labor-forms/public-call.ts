// QA 공통 포트 — 공개 MCP 도구를 이름으로 부른다. 연결부는 Claude 가 따로 만든다(이 폴더 밖).
export interface ToolResult {
  text: string                     // 응답 본문 텍스트 전체
  data: Record<string, unknown>    // 본문 JSON 을 파싱한 객체(ok:false 도 그대로)
  isError: boolean                 // MCP isError
}
export interface PublicCall {
  call(tool: string, args: Record<string, unknown>): Promise<ToolResult>
}
declare global {
  var qaToolCall: PublicCall | undefined
}
export function tools(): PublicCall {
  if (!globalThis.qaToolCall) throw new Error("Missing public MCP transport in Vitest setup")
  return globalThis.qaToolCall
}
