// 공개 MCP 도구 범용 연결부 — 빌드된 k-labor 서버(dist/server.mjs)를 stdio 로 띄워 이름으로 부른다.
// QA_TOOLS_SERVER 로 다른 판(기준본 등)의 server.mjs 를 지정할 수 있다.
import { resolve } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js"
import { afterAll, beforeAll } from "vitest"
import type { PublicCall, ToolResult } from "../../acceptance/k-labor-calc/public-call"

const server = resolve(process.env.QA_TOOLS_SERVER ?? "tools/k-labor/dist/server.mjs")
let client: Client | undefined

beforeAll(async () => {
  client = new Client({ name: "acceptance", version: "1" })
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [server], cwd: resolve(server, "../.."), stderr: "ignore",
  }))
}, 60_000)

afterAll(async () => { await client?.close() })

const call: PublicCall = {
  async call(tool, args): Promise<ToolResult> {
    if (!client) throw new Error("MCP client not connected")
    const response = await client.callTool({ name: tool, arguments: args })
    const blocks = Array.isArray(response.content) ? response.content : []
    const text = blocks
      .filter((b): b is { type: "text", text: string } => (b as { type?: string }).type === "text")
      .map(b => b.text).join("\n")
    let data: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(text)
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed as Record<string, unknown>
    } catch { /* 본문이 JSON 이 아니면 data 는 빈 객체 */ }
    return { text, data, isError: response.isError === true }
  },
}
globalThis.qaToolCall = call
