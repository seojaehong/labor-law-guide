import { expect, it } from "vitest"
import * as XLSX from "xlsx"
import { baselineMcp, mcp } from "./public-mcp"

// 1차 3각 검수(아스트라·페이블·오푸스) 회귀 입력. 주민번호가 아닌 일반 값은 기준본 43b51d78 과 같은 응답이어야 한다.

function bytes(book: ReturnType<typeof XLSX.utils.book_new>): Uint8Array {
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }))
}

function oneRow(cells: Record<string, unknown>): Uint8Array {
  const book = XLSX.utils.book_new()
  const heads = Object.keys(cells)
  const sheet = XLSX.utils.aoa_to_sheet([heads, heads.map(() => null)])
  heads.forEach((_, i) => {
    const v = cells[heads[i]]
    const addr = XLSX.utils.encode_cell({ r: 1, c: i })
    sheet[addr] = typeof v === "object" && v !== null ? v : { t: typeof v === "number" ? "n" : "s", v }
  })
  XLSX.utils.book_append_sheet(book, sheet, "일반")
  return bytes(book)
}

async function rawOf(target: "current" | "baseline", file: Uint8Array) {
  const out = await (target === "current" ? mcp() : baselineMcp()).extract("extract_xlsx_rows_bytes", file, "일반")
  return Object.values(out.cells).map(c => [c.address, c.raw, c.cachedValue])
}

it.each([
  ["XG1 소수 수식 계산값", { 출근율: { t: "n", f: "1/9", v: 1 / 9 }, 비율: { t: "n", f: "11/18", v: 11 / 18 } }],
  ["XG2 금액 나눗셈 소수", { 일평균: { t: "n", f: "2101231/92*92", v: 2101231.5555555555 } }],
  ["XG3 14·16·17·20자리 숫자열", { 계좌: "11012012345678", 카드: "1001011234567890", 시각: "20260101123456789", 일련: "20240315123456789012" }],
  ["XG4 17자리 숫자 셀", { 시각숫자: 20160101123456788 }],
  ["XG5 날짜로 시작하는 접수번호", { 접수1: "20240315-1234567", 접수2: "20240315 1234567", 주문: "2024031512345678" }],
])("%s — 기준본과 같은 값·자료형", async (_id, cells) => {
  const file = oneRow(cells as Record<string, unknown>)
  expect(await rawOf("current", file)).toEqual(await rawOf("baseline", file))
})
