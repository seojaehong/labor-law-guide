import { describe, expect, it } from "vitest"
import { mcp, type AmountChange } from "./public-mcp"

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
    id: "R4 같은 꼬리말과 살아남은 값의 표기 변경",
    before: "식대 지급액 1,000원, 간식비 지급액 1000원", after: "간식비 지급액 1,000원",
    removed: [["식대 지급액", "1,000원"]], added: [],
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
