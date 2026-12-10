// QA-side port. Supply this in Vitest setup after binding the published MCP only.
export interface Finding {
  line: number
  column: number
}
export interface Occurrence {
  side: "before" | "after"
  line: number
  start: number
  end: number
  value: string
  excerpt: string
}
export interface Candidate extends Occurrence {
  companionChanges?: Array<{ before: Occurrence, after: Occurrence }>
}
export interface AmountChange {
  literal: string
  // Zero-based offset of the reported amount on its own side, or null if unresolved.
  offset: number | null
  ambiguous?: true
  candidates?: Candidate[]
}
export interface PublicQA {
  check(tool: "check_norms", prose: string): Promise<{ comma: Finding[] }>
  compare(tool: "check_rewrite", before: string, after: string, observeChange?: (change: Record<string, unknown>) => void): Promise<{
    added: AmountChange[]
    removed: AmountChange[]
  }>
  extract(tool: "extract_xlsx_rows_bytes", file: Uint8Array, sheet?: string): Promise<{
    text: string
    headers: string[]
    // Raw response mapping for the first data row. Never re-key by address.
    cells: Record<string, { address: string, raw: unknown, cachedValue?: unknown }>
  }>
  fill(tool: "fill_xlsx_template_bytes", file: Uint8Array, sheet: string, target: string, value: string): Promise<{
    text: string
    file: Uint8Array
    // Keep the server's objects unchanged, including arrays if it returns arrays.
    merges: { before: Record<string, unknown>, after: Record<string, unknown> }
  }>
}
// 전역 이름(qaSpecMcp·qaBaselineMcp)은 다른 수락 묶음(k-labor-remote-xlsx)도 다른 타입으로 선언한다 — 여기서는 지역 타입으로 읽는다
const qaGlobals = globalThis as unknown as { qaSpecMcp?: PublicQA, qaBaselineMcp?: PublicQA }
export function mcp(): PublicQA {
  if (!qaGlobals.qaSpecMcp) throw new Error("Missing public MCP transport in Vitest setup")
  return qaGlobals.qaSpecMcp
}

export function baselineMcp(): PublicQA {
  if (!qaGlobals.qaBaselineMcp) throw new Error("Missing 43b51d78 public MCP transport")
  return qaGlobals.qaBaselineMcp
}
