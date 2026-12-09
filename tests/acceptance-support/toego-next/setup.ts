import { resolve } from "node:path"
import { createJiti } from "jiti"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { afterAll } from "vitest"
import type { AmountChange, Candidate, Occurrence, PublicQA } from "../../acceptance/toego-next/public-mcp"

type Fields = Record<string, unknown>

function object(value: unknown, field: string): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Expected object at ${field}`)
  return value as Fields
}

function array(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Expected array at ${field}`)
  return value
}

function string(value: unknown, field: string): string {
  if (typeof value !== "string") throw new Error(`Expected string at ${field}`)
  return value
}

function coordinate(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`Missing coordinate at ${field}`)
  return value
}

function occurrence(entry: Fields, side: Occurrence["side"], field: string): Occurrence {
  if (entry.side !== side) throw new Error(`Expected ${side} at ${field}.side`)
  const line = coordinate(entry.line, `${field}.line`)
  const start = coordinate(entry.start, `${field}.start`)
  const end = coordinate(entry.end, `${field}.end`)
  if (line < 1 || start < 0 || end <= start) throw new Error(`Invalid occurrence range at ${field}`)
  return {
    side, line, start, end,
    value: string(entry.value, `${field}.value`),
    excerpt: string(entry.excerpt, `${field}.excerpt`),
  }
}

function candidate(value: unknown, side: Occurrence["side"], index: number): Candidate {
  const field = `candidates[${index}]`
  const entry = object(value, field)
  const position = occurrence(entry, side, field)
  if (!Object.hasOwn(entry, "companionChanges")) return position
  const pairs = array(entry.companionChanges, `${field}.companionChanges`)
  if (pairs.length === 0) throw new Error(`Expected companion changes at ${field}.companionChanges`)
  const companionChanges = pairs.map((value, index) => {
    const path = `${field}.companionChanges[${index}]`
    const pair = object(value, path)
    return {
      before: occurrence(object(pair.before, `${path}.before`), "before", `${path}.before`),
      after: occurrence(object(pair.after, `${path}.after`), "after", `${path}.after`),
    }
  })
  return { ...position, companionChanges }
}

// Restrict the search to the reported line and the exact visible excerpt.
// A repeated literal inside that excerpt does not identify an occurrence.
function amount(change: Fields, side: "before" | "after", source: string): AmountChange {
  const literal = string(object(change.value, "value")[side], `value.${side}`)
  if (Object.hasOwn(change, "ambiguous") || Object.hasOwn(change, "candidates")) {
    if (change.ambiguous !== true || change.kind !== (side === "before" ? "removed" : "added")) {
      throw new Error(`Invalid ambiguous ${side} amount slot`)
    }
    const candidates = array(change.candidates, "candidates").map((value, index) => candidate(value, side, index))
    if (candidates.length < 2) throw new Error(`Expected multiple candidates for ${side} amount`)
    return { literal, offset: null, ambiguous: true, candidates }
  }
  const context = string(change[side], side).replace(/^…|…$/gu, "")
  const line = coordinate(object(change.line, "line")[side], `line.${side}`)
  const lines = Array.from(source.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/gu))
  const reported = lines[line - 1]
  const start = reported?.[0].indexOf(context) ?? -1
  const within = context.indexOf(literal)
  if (!literal || !context || !reported || start < 0 || within < 0 || reported[0].indexOf(context, start + 1) >= 0) {
    throw new Error(`Cannot locate reported ${side} context for ${JSON.stringify({ literal, line, context })}`)
  }
  const offset = context.indexOf(literal, within + 1) >= 0 ? null : reported.index + start + within
  return { literal, offset }
}

type Register = (server: McpServer) => void

async function endpoint(register: Register, name: string) {
  const server = new McpServer({ name, version: "qa" })
  register(server)
  const client = new Client({ name: "acceptance", version: "1" })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  afterAll(async () => {
    await client.close()
    await server.close()
  })
  return async (tool: string, args: Fields) => {
    const response = await client.callTool({ name: tool, arguments: args })
    const text = array(response.content, "content")
      .map(block => object(block, "content[]"))
      .filter(block => block.type === "text")
      .map(block => string(block.text, "content[].text")).join("\n")
    if (response.isError) throw new Error(`${tool}: ${text}`)
    const data = object(JSON.parse(text), tool)
    if (data.ok !== true) throw new Error(`${tool}: ${text}`)
    return { text, data }
  }
}

async function bind(root: string): Promise<PublicQA> {
  const load = createJiti(resolve(root, "package.json"), {
    alias: { "@": resolve(root, "src") }, fsCache: false,
  })
  const docs = await load.import<{ registerDocs: Register }>("./tools/k-labor/groups/docs.mjs")
  const office = await load.import<{ registerRemote: Register }>("./tools/k-labor/remote.mjs")
  const local = await endpoint(docs.registerDocs, "k-labor")
  const remote = await endpoint(office.registerRemote, "yellowenvelope")
  return {
    async check(tool, prose) {
      const { data } = await local(tool, { text: prose, checks: ["comma"] })
      const hits = array(object(data.comma, "comma").hits, "comma.hits")
      return { comma: hits.map(hit => {
        const h = object(hit, "comma.hits[]")
        return { line: coordinate(h.line, "line"), column: coordinate(h.col, "col") }
      }) }
    },
    async compare(tool, before, after, observeChange) {
      const { data } = await local(tool, { before, after })
      const numbers = object(object(data.items, "items").numbers, "items.numbers")
      const added: AmountChange[] = []
      const removed: AmountChange[] = []
      for (const entry of array(numbers.changes, "items.numbers.changes")) {
        const change = object(entry, "numbers.changes[]")
        observeChange?.(change)
        switch (change.kind) {
          case "added": added.push(amount(change, "after", after)); break
          case "removed": removed.push(amount(change, "before", before)); break
          case "changed":
            removed.push(amount(change, "before", before))
            added.push(amount(change, "after", after))
            break
          default: throw new Error(`Unsupported public amount change: ${change.kind}`)
        }
      }
      return { added, removed }
    },
    async extract(tool, file, sheet) {
      const { text, data } = await remote(tool, { base64: Buffer.from(file).toString("base64"), sheet })
      const headers = array(data.headers, "headers").map(h => string(h, "headers[]"))
      const row = object(array(data.rows, "rows")[0], "rows[0]")
      const cells = Object.fromEntries(Object.entries(object(row.cells, "rows[0].cells")).map(([key, value]) => {
        const cell = object(value, "cell entry")
        if (!Object.hasOwn(cell, "raw")) throw new Error(`Missing raw at cells[${JSON.stringify(key)}]`)
        return [key, { ...cell, address: string(cell.cell, "cell"), raw: cell.raw }] as const
      }))
      return { text, headers, cells }
    },
    async fill(tool, file, sheet, target, value) {
      const { text, data } = await remote(tool, {
        base64: Buffer.from(file).toString("base64"), cells: [{ sheet, cell: target, value }],
      })
      const merges = object(object(data.preserved, "preserved").merges, "preserved.merges")
      // The port declares maps, but its acceptance test must see arrays too.
      for (const stage of ["before", "after"]) {
        if (!merges[stage] || typeof merges[stage] !== "object") throw new Error(`Missing preserved.merges.${stage}`)
      }
      return { text, file: Buffer.from(string(data.base64, "base64"), "base64"),
        merges: merges as { before: Fields, after: Fields } }
    },
  }
}

const baselineRoot = resolve(process.env.QA_BASELINE_ROOT || "D:/Users/iceam/dev/_wt/toego-baseline-1bcb6f0f")
globalThis.qaBaselineMcp = await bind(baselineRoot)
globalThis.qaSpecMcp = process.env.QA_SPEC_TARGET === "baseline" ? globalThis.qaBaselineMcp : await bind(process.cwd())
