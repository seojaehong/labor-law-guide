작업공간이 읽기 전용이어서 `qa2/result.md`에 저장하거나 35건을 재실행하지 못했습니다. 아래는 `result.md` 전문입니다. N3의 날짜 정규식은 다음 칸이 공백·줄바꿈 뒤 숫자로 시작하는 경우와 `2026.02.10`을 구별하는지 별도로 확인했습니다.

```ts
import { expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { tools, type ToolResult } from "./public-call"

type Args = Record<string, unknown>
const here = fileURLToPath(new URL(".", import.meta.url))
const applicant = "가상누리"
const company = "가상별빛공방"
const location = "합성다온작업실"
const duty = "합성도안검수"
const formId = "infertility-leave"
const compact = (s: string) => s.normalize("NFC").replace(/\s+/gu, "")

function object(x: unknown): x is Args {
  return typeof x === "object" && x !== null && !Array.isArray(x)
}

function strings(x: unknown): string[] {
  if (typeof x === "string") return [x]
  if (Array.isArray(x)) return x.flatMap(strings)
  return object(x) ? Object.values(x).flatMap(strings) : []
}

// The transport can wrap a single record or several records.
function named(x: unknown, key: string): unknown[] {
  if (Array.isArray(x)) return x.flatMap(v => named(v, key))
  if (!object(x)) return []
  return Object.entries(x).flatMap(([k, v]) => k === key ? [v] : named(v, key))
}

async function success(name: string, args: Args): Promise<ToolResult> {
  const r = await tools().call(name, args)
  expect(r.isError).toBe(false)
  expect(r.data.ok).not.toBe(false)
  return r
}

async function rejected(name: string, args: Args): Promise<void> {
  let r: ToolResult
  try {
    r = await tools().call(name, args)
  } catch (error: unknown) {
    const code = object(error) ? error.code : undefined
    const message = error instanceof Error ? error.message : String(error)
    if (code === -32602 || /\b(?:invalid (?:params|arguments)|schema validation)\b/i.test(message)) {
      return
    }
    throw error
  }
  if (/missing public MCP transport|ECONNREFUSED|ETIMEDOUT|broken pipe/i.test(r.text)) {
    throw new Error("Public transport unavailable")
  }
  const blocked = named(r.data, "problems")
    .some(v => Array.isArray(v) && v.length > 0)
  expect(r.isError || r.data.ok === false || blocked).toBe(true)
}

async function fresh(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(here, "forms-qa-"))
  try {
    await run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: false })
  }
}

const reader = String.raw`
import json
import pathlib
import sys
import xml.etree.ElementTree as ET
import zipfile

path = pathlib.Path(sys.argv[1])
pages = []
if path.suffix.lower() == ".hwpx":
    import re
    with zipfile.ZipFile(path) as archive:
        sections = sorted(n for n in archive.namelist()
                          if re.fullmatch(r"Contents/section\d+\.xml", n))
        if not sections:
            raise ValueError("HWPX contains no body section")
        for section in sections:
            root = ET.fromstring(archive.read(section))
            for paragraph in root.iter():
                if paragraph.tag.rsplit("}", 1)[-1] == "p":
                    pages.append("".join(
                        "".join(t.itertext()) for t in paragraph.iter()
                        if t.tag.rsplit("}", 1)[-1] == "t"))
elif path.suffix.lower() == ".xlsx":
    import openpyxl
    book = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        for sheet in book.worksheets:
            if sheet.sheet_state == "visible":
                for row in sheet.values:
                    pages.extend(str(v) for v in row if v is not None)
    finally:
        book.close()
elif path.suffix.lower() == ".pdf":
    import fitz
    with fitz.open(path) as doc:
        if not doc.is_pdf or doc.page_count == 0:
            raise ValueError("Invalid or empty PDF")
        pages = [page.get_text() for page in doc]
        if not any(text.strip() for text in pages):
            pages = []
            for page in doc:
                layer = page.get_textpage_ocr(language="kor+eng", dpi=300, full=True)
                pages.append(page.get_text(textpage=layer))
            if not any(text.strip() for text in pages):
                raise ValueError("PDF has no text layer and OCR returned no text")
else:
    raise ValueError(f"Unsupported file type: {path.suffix}")
print(json.dumps(pages, ensure_ascii=True))
`

function documentText(path: string): string {
  const raw = execFileSync(process.env.QA_PYTHON ?? "python",
    ["-B", "-c", reader, path],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 90_000 })
  const pages: unknown = JSON.parse(raw)
  if (!Array.isArray(pages) || !pages.every(p => typeof p === "string")) {
    throw new Error("Independent reader returned invalid text")
  }
  return pages.join("\n").normalize("NFC")
}

function verifyFile(path: string, needles: string[], patterns: RegExp[] = []): string {
  const source = documentText(path)
  const text = compact(source)
  for (const s of needles) expect(text.includes(compact(s)), `Missing ${s}`).toBe(true)
  for (const p of patterns) expect(p.test(text), `Missing ${p.source}`).toBe(true)
  expect(text).not.toMatch(
    /\{\{[^{}]{1,100}\}\}|\$\{[^{}]{1,100}\}|<<[^<>]{1,80}>>|(?:성명|사업장명|업무내용)을?입력하세요|\[(?:성명|사업장명|근무장소|업무내용)입력\]/u,
  )
  return source
}

function contract(rate: number, short = false) {
  return {
    workplace: { name: company, employee_count_5plus: true },
    employee: { name: applicant, hire_date: "2026-11-02", is_minor: false },
    period: { start_date: "2026-11-02", indefinite: true, probation: { applied: false } },
    job: { location, duty },
    work_time: {
      days_per_week: 5, start: "09:00", end: short ? "12:00" : "18:00",
      breaks: short ? [] : [{ minutes: 60 }], night_work: false,
    },
    wage: {
      pay_type: "hourly", payday: "매월 10일",
      payment_method: "본인 계좌 이체" as string | null,
      items: [{ code: "BASE", label: "기본시급", amount: rate, basis_hours: 1,
        basis_text: "시간당 기본급", includes_weekly_holiday: false }],
    },
    holidays_leave: {
      weekly_rest: short ? "개근해도 유급 주휴일 없음" : "매주 일요일 유급",
      weekly_rest_day_specified: !short, annual_leave_clause: "근로기준법에 따름",
    },
    signatures: { written_date: "2026-11-02", employer_signed: true,
      employee_signed: true, copy_delivered_confirmed: true },
  }
}

async function findings(c: ReturnType<typeof contract>): Promise<Args[]> {
  const r = await success("check_contract", { contract: c, terms: "legal" })
  const lists = named(r.data, "findings")
  expect(lists.length).toBeGreaterThan(0)
  const items: Args[] = []
  for (const list of lists) {
    if (!Array.isArray(list)) throw new Error("findings must be an array")
    for (const item of list) {
      if (!object(item) || typeof item.code !== "string") throw new Error("Missing finding code")
      expect(["critical", "major", "minor", "info"]).toContain(item.severity)
      items.push(item)
    }
  }
  return items
}

// tools.json names code and severity but does not name the verdict field.
// Match complete verdict values so rule explanations cannot trigger a violation.
function minWageViolation(items: Args[]): boolean {
  const matches = items.filter(item => item.code === "MINWAGE")
  expect(matches, "Expected one MINWAGE finding for one contract").toHaveLength(1)
  const states = new Set<boolean>()
  for (const [key, value] of Object.entries(matches[0])) {
    if (key === "code" || key === "severity") continue
    if (typeof value === "boolean" && /^(?:is_?violation|violation|violated|위반여부)$/iu.test(key)) {
      states.add(value)
    }
    if (typeof value !== "string") continue
    const token = compact(value).toLowerCase().replace(/[-_]/gu, "")
    if (/^(?:위반|위반임|위반있음|위반확인|violation|violated|fail|failed|noncompliant)$/u.test(token)) {
      states.add(true)
    }
    if (/^(?:문제없음|위반없음|위반아님|정상|적합|준수|충족|이상없음|자료부족|정보부족|판단불가|해당없음|ok|pass|passed|compliant|noviolation|noissue|unknown|insufficient(?:data|info|information)?|notapplicable)$/u.test(token)) {
      states.add(false)
    }
  }
  expect(states.size, `Missing or conflicting MINWAGE verdict: ${JSON.stringify(matches[0])}`).toBe(1)
  return states.has(true)
}

it("C1 지급방법 누락", async () => {
  const c = contract(12000)
  c.wage.payment_method = null
  const result = await findings(c)
  expect(result.some(f => /지급(?:방[법식]|수단)/u.test(compact(strings(f).join(" "))))).toBe(true)
})
for (const [id, rate, below] of [
  ["C2", 10319, true], ["C3", 10320, false],
] as const) {
  it(`${id} 시급 ${rate}`, async () => {
    expect(minWageViolation(await findings(contract(rate)))).toBe(below)
  })
}
it("C4 주 15시간 유급 주휴 배제", async () => {
  const result = await findings(contract(12000, true))
  expect(result.some(f => /주휴|유급휴일/u.test(compact(strings(f).join(" "))))).toBe(true)
})
it("C5 계약 타입 위반", () => rejected("check_contract", { contract: "" }))

function fileContract(outDir: string): Args {
  return {
    outDir, fileBase: "합성계약", workplaceName: company, employeeName: applicant,
    ownerName: "가상대표", location, duty, startDate: "2026-11-02",
    writtenDate: "2026-11-02", payType: "monthly", monthlyTotal: 3000000,
    workDays: ["월", "화", "수", "목", "금"], start: "09:00", end: "18:00",
    breakMinutes: 60, weeklyRestDay: "일", fivePlus: true,
  }
}
for (const [id, subset] of [["K1", false], ["K2", true]] as const) {
  it(`${id} 계약서 파일 본문`, () => fresh(async dir => {
    const args = fileContract(dir)
    if (subset) Object.assign(args, { formats: ["hwpx"], weeklyRestDay: "토" })
    await success("make_contract_files", args)
    const exts = subset ? ["hwpx"] : ["hwpx", "pdf", "xlsx"]
    for (const ext of exts) {
      verifyFile(join(dir, `합성계약.${ext}`), [company, applicant, location, duty])
    }
    const produced = readdirSync(dir).filter(n => /\.(?:hwpx|pdf|xlsx)$/iu.test(n))
    expect(produced).toHaveLength(exts.length)
  }), 180_000)
}
it("K3 근무일과 주휴일 중복", () => fresh(async dir => {
  await rejected("make_contract_files", {
    ...fileContract(dir), formats: ["hwpx"], weeklyRestDay: "금",
  })
  expect(readdirSync(dir)).toHaveLength(0)
}))
it("K4 기존 계약서 보존", () => fresh(async dir => {
  const path = join(dir, "합성계약.hwpx")
  const prior = Buffer.from("existing-contract-qa")
  writeFileSync(path, prior, { flag: "wx" })
  const r = await tools().call("make_contract_files", {
    ...fileContract(dir), formats: ["hwpx"],
  })
  expect(typeof r.isError).toBe("boolean")
  expect(readFileSync(path).equals(prior)).toBe(true)
}))

const forms: ReadonlyArray<readonly [string, RegExp]> = [
  ["childcare-leave", /육아휴직신청/u],
  ["short-childcare-leave", /단기육아휴직/u],
  ["spouse-maternity-leave", /배우자출산(?:전후)?휴가/u],
  ["infertility-leave", /난임치료휴가/u],
  ["childcare-leave-approval", /육아휴직허용/u],
  ["short-leave-reschedule", /시기변경/u],
  ["integrated-leave-application", /통합신청/u],
  ["maternity-leave", /출산전후휴가/u],
  ["pregnancy-hours-reduction", /임신기근로시간단축/u],
  ["childcare-hours-reduction", /육아기근로시간단축/u],
  ["childcare-hours-terms", /단축근로조건/u],
  ["family-care-leave", /가족돌봄휴직/u],
  ["family-care-vacation", /가족돌봄휴가/u],
]
it("L1 전체 목록", async () => {
  const r = await success("list_hr_forms", {})
  const body = compact(r.text)
  for (const [id, title] of forms) {
    const exactId = new RegExp(`(^|[^a-z-])${id}($|[^a-z-])`, "u")
    expect(exactId.test(body) || title.test(body), id).toBe(true)
  }
})

async function fields(id: string): Promise<{ body: string; rows: Args[] }> {
  const r = await success("list_hr_forms", { formId: id })
  const groups = named(r.data, "fields")
  if (groups.length !== 1 || !Array.isArray(groups[0])) {
    throw new Error(`Expected one public fields list for ${id}`)
  }
  const rows = groups[0].map((v: unknown) => {
    if (!object(v) || typeof v.key !== "string" || !v.key) {
      throw new Error(`Invalid fields[].key for ${id}`)
    }
    return v
  })
  expect(rows.length).toBeGreaterThan(0)
  expect(new Set(rows.map(row => row.key)).size).toBe(rows.length)
  return { body: compact(r.text), rows }
}
it("L2 별지 제7호의2 단건", async () => {
  const { body } = await fields("integrated-leave-application")
  expect(body).toMatch(/통합신청/u)
  expect(body).toMatch(/(?:별지)?제?7호의2/u)
})
it("L3 난임치료휴가 단건", async () => {
  const { body, rows } = await fields(formId)
  expect(body).toMatch(/난임치료휴가/u)
  const fixture = hrValues(rows)
  expect(fixture.useKey).not.toBe(fixture.applicationKey)
})
it("L4 목록에 없는 빈 ID", () => rejected("list_hr_forms", { formId: "" }))

function hrValues(rows: Args[]) {
  const values: Record<string, string> = {}
  let useKey = ""
  let applicationKey = ""
  let personKey = ""
  for (const row of rows) {
    const key = String(row.key)
    const desc = compact(strings(row).join(" ")).toLowerCase()
    let value: string
    if (/신청(?:연월일|일자|일시|일)|작성(?:연월일|일자|일)|applicationdate|appliedat|requestdate/u.test(desc)) {
      value = "2026-12-01"
      applicationKey = key
    } else if (/생년월일|birthday|birthdate/u.test(desc)) {
      value = "1990-05-04"
    } else if (/시작일|개시일|종료일|예정일|사용일자|사용일|치료일|휴가일자|휴가일(?!수)|startdate|enddate|leavedate|^date$/u.test(desc)) {
      value = "2026-12-08"
      useKey ||= key
    } else if (/일수|횟수|number|daysused/u.test(desc)) {
      value = "1"
    } else if (/사업장|사업체|회사명|company|workplace/u.test(desc)) {
      value = company
    } else if (/성명|신청인이름|근로자이름|employeename|applicantname/u.test(desc)) {
      value = applicant
      personKey = key
    } else if (/사유|목적|reason/u.test(desc)) {
      value = "합성 난임치료 일정"
    } else if (/부서|소속|department/u.test(desc)) {
      value = "합성설계부"
    } else if (/직위|직급|직책|position/u.test(desc)) {
      value = "합성연구원"
    } else {
      continue
    }
    values[key] = value
  }
  if (!useKey || !applicationKey || !personKey) {
    throw new Error("Fixture binding: identify applicant, application date and leave date in public field metadata")
  }
  return { values, useKey, applicationKey, personKey }
}
async function hrFixture() {
  return hrValues((await fields(formId)).rows)
}
function problems(r: ToolResult): unknown[] {
  const groups = named(r.data, "problems")
  if (groups.length !== 1 || !Array.isArray(groups[0])) {
    throw new Error("Expected a single problems array")
  }
  return groups[0]
}
async function validHrFixture() {
  const fixture = await hrFixture()
  const r = await success("check_hr_form", { formId, values: fixture.values })
  expect(problems(r), "Baseline HR input must be valid").toHaveLength(0)
  return { ...fixture, r }
}
it("H1 하루 신청", async () => {
  const { r } = await validHrFixture()
  const drafts = named(r.data, "markdown")
  expect(drafts.some(s => typeof s === "string" && compact(s).includes(applicant))).toBe(true)
})
it("H2 날짜 구분자 오류", async () => {
  const { values, useKey } = await validHrFixture()
  const r = await tools().call("check_hr_form", {
    formId, values: { ...values, [useKey]: "2026/12/08" },
  })
  expect(problems(r).length).toBeGreaterThan(0)
})
it("H3 빈 필수 칸", async () => {
  const r = await tools().call("check_hr_form", { formId, values: {} })
  expect(problems(r).length).toBeGreaterThan(0)
})
it("H4 값 길이 초과", async () => {
  const { values, personKey } = await validHrFixture()
  await rejected("check_hr_form", { formId, values: { ...values, [personKey]: "가".repeat(1001) } })
})

for (const [id, base] of [["M1", "합성신청"], ["M2", "a".repeat(120)]] as const) {
  it(`${id} 신청서 본문`, () => fresh(async dir => {
    const { values } = await validHrFixture()
    await success("make_hr_form", { formId, values, outDir: dir, fileBase: base })
    verifyFile(join(dir, `${base}.hwpx`), [applicant, "난임치료휴가"])
  }), 60_000)
}
it("M3 파일명 121자", () => fresh(async dir => {
  const { values } = await validHrFixture()
  await rejected("make_hr_form", { formId, values, outDir: dir, fileBase: "a".repeat(121) })
  expect(readdirSync(dir)).toHaveLength(0)
}))
it("M4 같은 이름의 기존 신청서 보존", () => fresh(async dir => {
  const { values, personKey } = await validHrFixture()
  const args = { formId, values, outDir: dir, fileBase: "보존시험" }
  const path = join(dir, "보존시험.hwpx")
  await success("make_hr_form", args)
  verifyFile(path, [applicant])
  const prior = readFileSync(path)
  await tools().call("make_hr_form", {
    ...args, values: { ...values, [personKey]: "가상다른이" },
  })
  expect(readFileSync(path).equals(prior)).toBe(true)
}), 60_000)

for (const [id, district, branch] of [
  ["B1", "종로구", "종로지사"], ["B2", "중랑구", "중랑지사"],
] as const) {
  it(`${id} ${district} 주소 전용`, async () => {
    const r = await success("find_branch", { address: `서울특별시 ${district} 합성시험로 81` })
    expect(compact(r.text)).toContain(branch)
  })
}
it("B3 주소 타입 위반", () => rejected("find_branch", { address: 123 }))

const biz = {
  mgmtNo: "00000000000", name: company, addr: "서울특별시 종로구 합성시험로 81",
  ownerName: "가상대표",
}
const reasonPrefix = "합성자료대조지연"
const reason300 = reasonPrefix + "가".repeat(300 - reasonPrefix.length)
// February 31 makes this fixture unusable as a real date of birth.
const person = { name: applicant, rrn: "990231-1234567" }
const acq = { ...person, acqDate: "2026-01-02", monthlyPay: 2400000, nhisCode: "07", ceo: false }
const loss = {
  ...person, lastWorkDay: "2026-01-31", nhisCode: "01", payCur: 2400000, monthsCur: 1,
}
async function insurance(
  dir: string, kind: "acq" | "loss", row: Args, reason: string, valid: boolean,
) {
  const peopleFile = join(dir, "synthetic-people.json")
  const outPath = join(dir, "합성신고.pdf")
  writeFileSync(peopleFile, JSON.stringify([row]), { flag: "wx", encoding: "utf8" })
  const args = { kind, biz, peopleFile, reason, outPath }
  if (!valid) {
    await rejected("make_form", args)
    expect(existsSync(outPath)).toBe(false)
    return
  }
  await success("make_form", args)
  const title = kind === "acq" ? "취득" : "상실"
  const source = verifyFile(outPath, [company, applicant, reasonPrefix], [
    new RegExp(`자격${title}신고서`, "u"),
    /(?:사업주|사업장|사용자).{0,30}확인서|지연.{0,30}확인서/u,
  ])
  if (kind === "loss") {
    expect(source, "Missing loss date 2026-02-01 in PDF text").toMatch(
      /(?<!\d)2026\s*(?:년|[./-])?\s*0?2\s*(?:월|[./-])?\s*0?1(?:일|(?!\d))/u,
    )
  }
  expect(readdirSync(dir).filter(n => n.endsWith(".pdf"))).toHaveLength(1)
}
it("N1 취득 07, 사유 300자", () => fresh(dir =>
  insurance(dir, "acq", acq, reason300, true)), 180_000)
it("N2 사유 301자", () => fresh(dir =>
  insurance(dir, "acq", acq, reason300 + "나", false)))
it("N3 1월 말일 퇴직, 1개월", () => fresh(dir =>
  insurance(dir, "loss", loss, reasonPrefix, true)), 180_000)
it("N4 1월 퇴직, 2개월", () => fresh(dir =>
  insurance(dir, "loss", { ...loss, monthsCur: 2 }, reasonPrefix, false)))
it("N5 도구가 지원하지 않는 상실 부호", () => fresh(dir =>
  insurance(dir, "loss", { ...loss, nhisCode: "04" }, reasonPrefix, false)))
it("N6 취득 부호 99", () => fresh(dir =>
  insurance(dir, "acq", { ...acq, nhisCode: "99" }, reason300, false)))

function rangeText(lo: number, hi: number): RegExp {
  return new RegExp(`${lo}(?:인|명)?(?:이상)?(?:[~～∼–—-]|부터)${hi}(?:인|명)?`, "u")
}
for (const [id, count, lo, hi, topic] of [
  ["D1", 4, 1, 4, undefined],
  ["D2", 5, 5, 9, /연차/u],
  ["D3", 9, 5, 9, /취업규칙/u],
  ["D4", 10, 10, 29, /취업규칙/u],
] as const) {
  it(`${id} 상시 ${count}명`, async () => {
    const r = await success("list_employer_duties", { headcount: count })
    const body = compact(r.text)
    expect(body).toMatch(rangeText(lo, hi))
    if (topic) expect(body).toMatch(topic)
  })
}
it("D5 음수 인원", () => rejected("list_employer_duties", { headcount: -1 }))
```

| 사례 | 보정 내용 |
|---|---|
| C2 · 시급 10,319원 | `MINWAGE` 결과가 정확히 1건이고 그 판정이 **위반**이어야 통과한다. `tools.json`에 판정 필드명이 없어 항목의 값 전체가 판정 표현과 일치하는지 검사한다. |
| C3 · 시급 10,320원 | 같은 방식으로 결과 1건을 확인하고 **위반 아님**을 요구한다. 판정값이 누락되거나 상충하면 실패한다. |
| N2 · 지연 사유 301자 | 입력 거절과 PDF 미생성을 요구하는 일반 시험을 유지했다. 검수에서 관찰한 대로 PDF가 생성되면 **제품 결함으로 실패**한다. |
| N3 · 자격상실일 | PDF 원문의 공백과 줄바꿈을 보존해 `2026.02.01` 뒤에 오는 다음 칸 숫자를 구별한다. PDF 전체의 텍스트 층이 비었을 때만 OCR을 호출한다. OCR 오류나 빈 판독 결과는 실패한다. |
| N1–N6 · 공통 인적사항 | `make_form` 공개 설명에는 `rrn`의 생년월일 유효성 검사 조건이 없어 2월 31일 합성번호 `990231-1234567`로 교체했다. 실제 도구의 수용 여부는 재실행 전이다. |