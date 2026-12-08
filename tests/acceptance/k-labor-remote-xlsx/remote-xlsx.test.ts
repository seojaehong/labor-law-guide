import { expect, it } from "vitest"
import * as XLSX from "xlsx"
import { baselineMcp, mcp } from "./public-mcp"

// February 31 is impossible. The two strings differ only in the masked suffix.
const H = "990231" + "1234567"
const J = "990231" + "1765432"
const hyphen = (s: string): string => s.slice(0, 6) + "-" + s.slice(6)
const plain = "평가표"
const digestLike = "a".repeat(25) + H + "b".repeat(26)
type Book = ReturnType<typeof XLSX.utils.book_new>

function bytes(book: Book): Uint8Array {
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }))
}

function single(headers: string[], row: (string | number)[], name = plain): Book {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([headers, row]), name)
  return book
}

function expectMaskedText(text: string): void {
  expect(text.length).toBeGreaterThan(0)
  const normalized = text.normalize("NFKC")
    .replace(/(990231)[ \u2010\u2011\u2212-](?=\d{7})/gu, "$1")
  for (const number of [H, J]) expect(normalized).not.toContain(number)
}

type Extraction = Awaited<ReturnType<ReturnType<typeof mcp>["extract"]>>

function expectColumns(out: Extraction, markers: readonly string[]): void {
  expectMaskedText(out.text)
  expectMaskedText(JSON.stringify([out.headers, out.cells]))
  expect(out.headers).toHaveLength(markers.length)
  const cells = Object.values(out.cells)
  expect(cells).toHaveLength(markers.length)
  for (const [i, raw] of markers.entries()) {
    const address = XLSX.utils.encode_cell({ r: 1, c: i })
    expect(cells.filter(cell => cell.address === address)).toEqual([
      expect.objectContaining({ raw }),
    ])
  }
}

it("X0 단독 머리글을 가리고 원래 열을 보존", async () => {
  for (const head of [H, J]) {
    const out = await mcp().extract("extract_xlsx_rows_bytes", bytes(single([head], ["합성표지"])), plain)
    expectColumns(out, ["합성표지"])
    expect(out.headers[0].trim().length).toBeGreaterThan(0)
  }
})

it("X1 문자열·숫자·수식 캐시와 일반 수량", async () => {
  const book = single(["문자", "숫자", "수식", "수량"], [H, Number(H), 0, 42], H)
  book.Sheets[H].C2 = { t: "n", v: Number(H), f: H + "+0" }
  const out = await mcp().extract("extract_xlsx_rows_bytes", bytes(book))
  expectMaskedText(out.text)
  expect(out.headers).toEqual(["문자", "숫자", "수식", "수량"])
  const content = [out.cells.문자.raw, out.cells.숫자.raw, out.cells.수식.raw, out.cells.수식.cachedValue]
  for (const value of content) {
    expect(typeof value).toBe("string")
    expect(String(value).trim().length).toBeGreaterThan(0)
    expectMaskedText(String(value))
  }
  expect(out.cells.수량.raw).toBe(42)
})

it.each([
  { id: "X2a", heads: [H, H + "#C", H, "항목"] },
  { id: "X2b", heads: [H + "#C", H, H] },
  { id: "X2c", heads: [H, J, "항목"] },
  { id: "X2d", heads: ["항목", "항목#C", "항목", "비고"] },
])("$id 머리글마다 원래 주소와 값을 반환", async ({ heads }) => {
  const markers = heads.map((_, i) => "합성표지-" + (i + 1))
  const out = await mcp().extract("extract_xlsx_rows_bytes", bytes(single(heads, markers)), plain)
  expectColumns(out, markers)
})

it.each([
  { id: "X5a", head: Array.from(H, digit => String.fromCharCode(digit.charCodeAt(0) + 0xfee0)).join("") },
  { id: "X5b", head: H.slice(0, 6) + "\u00a0" + H.slice(6) },
  { id: "X5c", head: H.slice(0, 6) + "\u2011" + H.slice(6) },
])("$id 변형 머리글의 가림과 열 보존", async ({ head }) => {
  const markers = ["왼쪽 표지", "오른쪽 표지"]
  const out = await mcp().extract("extract_xlsx_rows_bytes", bytes(single([head, "비고"], markers)), plain)
  expectColumns(out, markers)
})

function preservationBook(siblings: string[]): Book {
  const book = single(["항목", "비고", "문자", "숫자", "수식"], ["원래 값", "", H, Number(H), 0])
  const sheet = book.Sheets[plain]
  sheet["!merges"] = [XLSX.utils.decode_range("A3:B3")]
  sheet.A3 = { t: "s", v: "합성 병합" }
  sheet["!ref"] = "A1:E3"
  sheet.D2.z = "0000000000000"
  sheet.E2 = { t: "n", v: Number(H), f: "D2+0" }
  for (const [i, name] of siblings.entries()) {
    const sibling = XLSX.utils.aoa_to_sheet([["합성"], [i + 1]])
    sibling["!merges"] = Array.from({ length: i + 2 }, (_, j) =>
      XLSX.utils.decode_range("C" + (j + 1) + ":D" + (j + 1)))
    sibling["!ref"] = "A1:D" + (i + 2)
    XLSX.utils.book_append_sheet(book, sibling, name)
  }
  book.Workbook = { Names: [{ Name: "QA_" + H, Ref: "'평가표'!$D$2" }] }
  return book
}

it.each([
  { id: "X3a", siblings: [] as string[] },
  { id: "X3b", siblings: ["합성-" + hyphen(H)] },
  { id: "X3c", siblings: [H, J] },
  { id: "X5d", siblings: [H, J].map(n => "가".repeat(17) + hyphen(n)) },
])("$id 일반 시트명 조회와 반환 파일 보존", async ({ siblings }) => {
  const input = bytes(preservationBook(siblings))
  const out = await mcp().fill("fill_xlsx_template_bytes", input, plain, "A2", "채움 완료")
  expectMaskedText(out.text)
  const { before, after } = out.merges
  for (const entries of [before, after]) {
    expect(Array.isArray(entries)).toBe(false)
    expect(Object.keys(entries)).toHaveLength(1 + siblings.length)
    expect(entries[plain]).toBeDefined()
    expect(entries[plain]).not.toBeNull()
    expectMaskedText(JSON.stringify(entries))
  }
  expect(after).toEqual(before)
  // Compare sensitive sheets against the same workbook under harmless aliases.
  const aliases = siblings.map((_, i) => "합성대조" + (i + 1))
  const reference = await baselineMcp().fill("fill_xlsx_template_bytes",
    bytes(preservationBook(aliases)), plain, "A2", "채움 완료")
  for (const stage of ["before", "after"] as const) {
    const actual = out.merges[stage]
    const control = reference.merges[stage]
    expect(actual[plain]).toEqual(control[plain])
    const siblingsOnly = Object.keys(actual).filter(key => key !== plain)
    const controlValues = aliases.map(name => {
      expect(control[name]).toBeDefined()
      return JSON.stringify(control[name])
    })
    expect(siblingsOnly.map(key => JSON.stringify(actual[key])).sort()).toEqual(controlValues.sort())
    // Detect a vacuous preservation map with the same entry for every sheet.
    expect(new Set([plain, ...aliases].map(name => JSON.stringify(control[name]))).size)
      .toBe(1 + aliases.length)
  }

  const read = (file: Uint8Array): Book => XLSX.read(file, { type: "array", cellNF: true })
  const original = read(input)
  const returned = read(out.file)
  // Read formula-only cells even when no cached numeric value exists.
  const probe = XLSX.read(out.file, { type: "array", cellNF: true, sheetStubs: true, bookFiles: true }) as
    Book & { files: Record<string, { content: Uint8Array }> }
  const xml = new TextDecoder().decode(probe.files["xl/workbook.xml"].content)
  expect(xml).toMatch(/<(?:[\w.-]+:)?calcPr\b[^>]*?\sfullCalcOnLoad\s*=\s*(?:"(?:1|true)"|'(?:1|true)')/u)
  const formula = probe.Sheets[plain].E2
  expect(formula?.f).toBe(original.Sheets[plain].E2.f)
  expect(formula?.z).toBe(original.Sheets[plain].E2.z)
  expect(returned.SheetNames).toEqual([plain, ...siblings])
  expect(returned.Workbook?.Names).toEqual(original.Workbook?.Names)
  expect(returned.Sheets[plain].A2.v).toBe("채움 완료")
  for (const name of returned.SheetNames) {
    const source = original.Sheets[name]
    const target = returned.Sheets[name]
    const compareAddress = (key: string): boolean => !key.startsWith("!") && !(name === plain && key === "E2")
    const addresses = Object.keys(source).filter(compareAddress).sort()
    expect(Object.keys(target).filter(compareAddress).sort()).toEqual(addresses)
    for (const address of addresses) {
      if (name === plain && address === "A2") continue
      const { t, v, f, z } = source[address]
      expect(target[address]).toMatchObject({ t, v })
      expect(target[address].f).toBe(f)
      expect(target[address].z).toBe(z)
    }
    expect(target["!merges"]).toEqual(source["!merges"])
  }
})

it("X4 문서에서 읽은 64자리 16진 문자열 안의 합성 번호", async () => {
  const book = single(["합성 문자열", "대조 값"], [digestLike, "c".repeat(64)])
  const out = await mcp().extract("extract_xlsx_rows_bytes", bytes(book), plain)
  expectMaskedText(out.text)
  expect(out.cells["합성 문자열"].address).toBe("A2")
  expect(out.cells["대조 값"].raw).toBe("c".repeat(64))
})
