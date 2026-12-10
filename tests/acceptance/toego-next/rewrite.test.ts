import { describe, expect, it } from "vitest"
import { baselineMcp, mcp, type AmountChange } from "./public-mcp"

type Edit = readonly [label: string, literal: string]
interface Example {
  id: string
  before: string
  after: string
  removed: Edit[]
  added: Edit[]
}

const cases: Example[] = [
  {
    id: "R1 사이에 다른 금액",
    before: "식대 1,000원, 교통비 20원, 간식비 1000원",
    after: "교통비 20원, 간식비 1000원",
    removed: [["식대", "1,000원"]], added: [],
  },
  {
    id: "R2 연속한 동일 금액",
    before: "식대 1,000원, 간식비 1000원", after: "간식비 1000원",
    removed: [["식대", "1,000원"]], added: [],
  },
  {
    id: "R3 유지한 가운데 항목",
    before: "식대 20원, 간식비 1,000원, 교통비 1000원", after: "간식비 1,000원",
    removed: [["식대", "20원"], ["교통비", "1000원"]], added: [],
  },
  {
    id: "R5 앞 금액 변경과 뒤 금액 추가",
    before: "식대 20원, 간식비 1,000원", after: "식대 10원, 간식비 1,000원, 주차비 1000원",
    removed: [["식대", "20원"]], added: [["식대", "10원"], ["주차비", "1000원"]],
  },
]

function expected(text: string, edits: Edit[]): AmountChange[] {
  return edits.map(([label, literal]) => {
    const prefix = label + " "
    const start = text.indexOf(prefix + literal)
    if (start < 0) throw new Error("Missing expected amount in fixture")
    return { literal, offset: start + prefix.length }
  })
}

function byOffset(values: AmountChange[]): AmountChange[] {
  return [...values].sort((a, b) => (a.offset ?? -1) - (b.offset ?? -1))
}

describe.each(cases)("$id", example => {
  it.each(["forward", "reverse"] as const)("%s", async direction => {
    const reverse = direction === "reverse"
    const before = reverse ? example.after : example.before
    const after = reverse ? example.before : example.after
    const delta = await mcp().compare("check_rewrite", before, after)
    expect(byOffset(delta.removed)).toEqual(expected(before, reverse ? example.added : example.removed))
    expect(byOffset(delta.added)).toEqual(expected(after, reverse ? example.removed : example.added))
  })
})

it.each(["forward", "reverse"] as const)("R4 같은 꼬리말과 살아남은 값의 표기 변경 %s", async direction => {
  const two = "식대 지급액 1,000원, 간식비 지급액 1000원"
  const one = "간식비 지급액 1,000원"
  const reverse = direction === "reverse"
  const before = reverse ? one : two
  const after = reverse ? two : one
  const side = reverse ? "after" : "before"
  const kind = reverse ? "added" : "removed"

  const baseline = baselineMcp()
  const original: Record<string, unknown>[] = []
  await baseline.compare("check_rewrite", before, after, slot => original.push(slot))
  expect(original).toHaveLength(1)
  expect(original[0]).toMatchObject({ kind, value: { [side]: "1000원" } })

  // The same source with both amounts exposed gives an independent excerpt for each spelling.
  const labels = "식대 지급액, 간식비 지급액"
  const excerpts = new Map<string, string>()
  await baseline.compare("check_rewrite", reverse ? labels : two, reverse ? two : labels, slot => {
    const excerpt = slot[side]
    if (slot.kind !== kind || typeof excerpt !== "string") throw new Error("Missing R4 reference excerpt")
    for (const value of ["1,000원", "1000원"]) {
      if (JSON.stringify(slot.value) === JSON.stringify({ [side]: value })) excerpts.set(value, excerpt)
    }
  })
  expect(excerpts.size).toBe(2)

  const candidates = [
    { side, line: 1, start: 7, end: 13, value: "1,000원", excerpt: excerpts.get("1,000원") },
    { side, line: 1, start: 23, end: 28, value: "1000원", excerpt: excerpts.get("1000원") },
  ]
  const legacySlots: Record<string, unknown>[] = []
  const delta = await mcp().compare("check_rewrite", before, after, slot => {
    const { ambiguous, candidates: published, ...legacy } = slot
    expect(ambiguous).toBe(true)
    expect(published).toStrictEqual(candidates)
    legacySlots.push(legacy)
  })
  expect(JSON.stringify(legacySlots)).toBe(JSON.stringify(original))
  expect(delta[kind]).toStrictEqual([{ literal: "1000원", offset: null, ambiguous: true, candidates }])
  expect(delta[reverse ? "removed" : "added"]).toEqual([])
})

it.each(["removed", "added"] as const)("R6 동일 항목의 위치 미확정 %s", async side => {
  const one = "지급액 1000원"
  const two = one + ", " + one
  const delta = await mcp().compare("check_rewrite", side === "added" ? one : two, side === "added" ? two : one)
  expect(delta[side]).toEqual([{ literal: "1000원", offset: null }])
  expect(delta[side === "added" ? "removed" : "added"]).toEqual([])
})

it("R7 금액과 항목이 유지된 경우", async () => {
  const prose = "식대 1,000원, 간식비 1000원"
  expect(await mcp().compare("check_rewrite", prose, prose)).toEqual({ added: [], removed: [] })
})
