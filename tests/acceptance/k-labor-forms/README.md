**8개 도구의 수락 시험 35건을 작성했습니다. 실행 건수는 0건입니다.** 작업 폴더가 읽기 전용이어서 기존 `out/result.md`를 갱신하거나 어댑터를 복사하지 못했습니다. 요청하신 대체 형식에 따라 아래에 `expected.md`와 `result.md`의 내용, 시험 파일 전체를 제공합니다.

## expected.md

기준일은 2026-12-08입니다. 아래 표의 ID는 시험 이름과 일치합니다. 금액이 없는 사례의 손계산은 집합 포함 여부, 날짜 차이, 글자 수 또는 파일 내용 비교로 표시했습니다.

### 판정 근거

| 기호 | 원문과 적용 범위 |
|---|---|
| P | [공개 인터페이스](<D:/Users/iceam/dev/_goals/klabor_tools_spec/b3_forms/tools.json>)와 [공개 호출 어댑터](<D:/Users/iceam/dev/_goals/klabor_tools_spec/b3_forms/public-call.ts>). 입력 형식, 파일 종류, 덮어쓰기 금지, 오류 전달은 제품 계약으로 판정합니다. |
| W | 2026년 적용 최저임금은 시간급 10,320원입니다. 2025년에 공포되어 2026년 전체에 적용되는 고시입니다. [고용노동부고시 제2025-47호 원문](https://www.law.go.kr/flDownload.do?flSeq=155278071#page=1) · [최저임금법 제6조 제1항](https://www.law.go.kr/LSW/lsInfoP.do?efYd=20261208&lsiSeq=285389) |
| L | 근로기준법 제17조 제1·2항은 임금 지급방법 등 서면에 명시할 사항을 정합니다. 제18조 제3항은 4주 평균 주 15시간 미만에 대한 적용 제외, 제55조 제1항과 시행령 제30조 제1항은 유급 주휴일과 개근 요건을 정합니다. [근로기준법](https://www.law.go.kr/LSW/lsInfoP.do?efYd=20261208&lsiSeq=285279) · [시행령 제30조](https://www.law.go.kr/LSW/lsSideInfoP.do?docCls=jo&joBrNo=00&joNo=0030&lsiSeq=270551&urlMode=lsScJoRltInfoR) |
| H | 난임치료휴가 신청 문서에는 사용하려는 날과 신청 연월일 등을 적습니다. 육아휴직 통합 신청서는 시행규칙 별지 제7호의2입니다. [남녀고용평등법 시행령 제9조의3](https://www.law.go.kr/LSW/lsSideInfoP.do?docCls=jo&joBrNo=03&joNo=0009&lsiSeq=288719&urlMode=lsScJoRltInfoR) · [시행령 제11조](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?lsJoLnkSeq=1021163211) · [시행규칙 제14조의3 및 별지 제7호의2](https://www.law.go.kr/LSW/lsInfoP.do?efYd=20260918&lsiSeq=288939) |
| B | 지사 시험은 공단이 공개한 관할구역 표의 종로구·중랑구 행을 사용합니다. 표의 기준일은 2025-02-24입니다. 전화·팩스 번호는 이 자료로 확정하지 않았습니다. [공단 본부 및 지사 현황](https://www.data.go.kr/data/15142232/fileData.do) · [공단 직제규정 시행규칙 제4조 제2항](https://www.nhis.or.kr/lm/lmxsrv/law/joHistoryContent.do?DATE_END=20260630&DATE_START=20260630&SEQ=132&SEQ_CONTENTS=21443719) |
| N | 건강보험 직장가입자 취득은 별지 제6호, 상실은 별지 제8호입니다. 퇴직에 따른 직장가입자 자격 변동일은 사용관계가 끝난 다음 날입니다. [국민건강보험법 제9조 제1항](https://law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1032090461) · [국민건강보험법 시행규칙 별지 제6·8호](https://www.law.go.kr/LSW/lsInfoP.do?ancYnChk=0&chrClsCd=010202&efYd=20260928&lsiSeq=290599) · [별지 제6호 취득부호표](https://www.law.go.kr/LSW/flDownload.do?bylClsCd=110202&flSeq=160135169&gubun=#page=1) |
| D | 근로기준법 제11조 및 시행령 별표 1은 5명 경계의 적용 범위를, 제93조는 10명 이상 사업장의 취업규칙 작성·신고 의무를 정합니다. [근로기준법 제11조](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029728399) · [시행령 별표 1](https://www.law.go.kr/flDownload.do?bylClsCd=110201&flSeq=150839883#page=1) · [근로기준법 제93조](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029728883) |

### 계약 점검과 계약서 파일

계약 점검의 공통 입력은 성인, 수습 없음, 무기계약, 동일한 주간 일정, 기본시급 한 항목입니다. 월급을 시급으로 역산할 때 생기는 반올림 문제를 제외했습니다. `MINWAGE` 이외의 미공개 규칙 코드는 기대값으로 정하지 않았습니다.

| ID | 입력 | 기대값과 손계산 | 근거 |
|---|---|---|---|
| C1 | 시급 12,000원, 임금 지급방법만 누락 | 기재해야 하는 지급방법 1개에서 실제 기재 0개를 빼면 누락 1개. 해당 지적이 있어야 함 | L 제17조, P |
| C2 | 시급 10,319원 | 10,319 − 10,320 = −1원. `MINWAGE` 지적 있음 | W |
| C3 | 시급 10,320원 | 10,320 − 10,320 = 0원. `MINWAGE` 미달 지적 없음. 다른 지적 수는 제한하지 않음 | W |
| C4 | 월~금 매일 3시간, 유급 주휴일 없음 | 3 × 5 = 주 15시간. 같은 일정을 4주 유지하면 평균도 15시간. 개근해도 유급 주휴일을 주지 않는 계약에 주휴 관련 지적 | L 제17·18·55조, 시행령 제30조 |
| C5 | `contract`에 빈 문자열 | 문자열은 객체·객체 배열 어느 쪽에도 속하지 않아 입력 거절 | P |
| K1 | 월 3,000,000원, `formats` 생략 | 기본 형식 3종. XLSX·HWPX·PDF 각각에서 합성 사업체명·근로자명·장소·업무 확인 | P, L 제17조 |
| K2 | 월~금 근무, 주휴일 토요일, HWPX 지정 | 근무요일과 주휴일의 교집합 0일. 요청 파일 1개를 열어 네 입력값 확인 | P |
| K3 | K2에서 주휴일만 금요일 | 교집합 `{금}` 1일. 거절되고 산출 파일 0개 | P |
| K4 | 지정 HWPX 경로에 기존 파일 1개 | 재호출 뒤 그 경로의 바이트가 호출 전과 동일. 충돌 시 오류 문구는 미지정 | P |

### 인사 서식

난임치료휴가 사례는 2026-12-01 신청, 2026-12-08 하루 사용을 기본으로 합니다. 실제 입력 키는 같은 공개 목록 도구의 `fields[].key`에서 가져옵니다. 목록에서 입력 칸을 식별할 수 없으면 시험 준비 오류로 표시합니다.

| ID | 입력 | 기대값과 손계산 | 근거 |
|---|---|---|---|
| L1 | 목록 필터 생략 | 공개 열거 13개에 대응하는 서식이 모두 목록에 있음 | P |
| L2 | `integrated-leave-application` | 선택한 통합 신청서 1종. 명칭·별지 번호와 채울 칸 확인 | H 시행규칙 제14조의3, P |
| L3 | `infertility-leave` | 난임치료휴가 신청서 1종. 신청일·사용일을 구별할 수 있는 칸 확인 | H 시행령 제9조의3, P |
| L4 | 빈 `formId` | 빈 문자열은 열거 13개에 없어 거절 | P |
| H1 | 기본 신청 | 사용기간은 12월 8일부터 같은 날까지 1일. 차단 사유 0개, 원고에 합성 신청인 표시 | H, P |
| H2 | H1에서 사용일 하나를 `2026/12/08`로 변경 | 달력상 같은 날이어도 `YYYY-MM-DD` 형식 위반 1개. `problems`에 차단 사유 있음 | P |
| H3 | 유효한 서식 ID, `values={}` | 법정 신청일·사용일을 포함해 기재값 0개. `problems`가 비어 있으면 실패 | H, P |
| H4 | 한 입력값을 한글 1,001자로 변경 | 1,001 − 1,000 = 1자 초과. 입력 거절 또는 파일 생성 차단 사유 | P |
| M1 | 기본 신청, 새 파일명 | HWPX 1개. 본문에 합성 신청인 표시, 미치환 편집 토큰 없음 | H, P |
| M2 | 같은 신청, 확장자를 제외한 파일명 120자 | 120 = 공개 상한. 해당 이름의 HWPX를 열어 본문 확인 | P |
| M3 | 파일명 121자 | 121 − 120 = 1자 초과. 거절, 파일 0개 | P |
| M4 | 기존 HWPX와 같은 이름 | 두 번째 신청 뒤 첫 파일의 바이트가 동일 | P |

### 지사·공단 서식·사업주 의무

공단 서식은 합성 근로자 1명만 사용합니다. 식별번호는 행정안전부·한국조폐공사 안내서에서 **가상주민등록번호**로 표시한 시험값입니다. 해당 안내서는 합성 입력의 출처로만 사용합니다. 도구에는 명단 파일의 경로만 전달합니다. [테스트베드 안내서](https://dev.mobileid.go.kr/resources/file/usetestbedguide.pdf#page=16)

| ID | 입력 | 기대값과 손계산 | 근거 |
|---|---|---|---|
| B1 | 서울특별시 종로구 + 합성 상세주소 | 관할구역 표에서 서울특별시 종로구와 일치하는 행 → 종로지사 | B, P |
| B2 | 서울특별시 중랑구 + 같은 합성 상세주소 | 구만 바꾸면 일치하는 행 → 중랑지사 | B, P |
| B3 | `address`에 정수 | 정수는 문자열 스키마를 충족하지 않아 거절. 사업자번호 없음 | P |
| N1 | 지역가입자에서 직장가입자로 변경, 취득부호 `07`, 지연 사유 300자 | `07`은 별지 제6호의 허용 부호. 300 = 상한. PDF 한 파일에 취득 신고와 확인서, 합성 사업체·성명·지연 사유 확인 | N, P |
| N2 | N1의 지연 사유만 301자 | 301 − 300 = 1자 초과. 거절되고 PDF 없음 | P |
| N3 | 퇴직 `01`, 마지막 근무일 2026-01-31, 보수 2,400,000원, 당해 연도 1개월 | 1 ≤ 1 ≤ 1. 상실일은 1월 31일 + 1일 = **2월 1일**. 상실 신고와 확인서를 같은 PDF에서 확인 | N 제9조, P |
| N4 | N3의 개월 수만 2로 변경 | 2 > 마지막 근무월 1. 거절되고 PDF 없음 | P |
| N5 | N3의 상실부호만 `04`로 변경 | `04`는 이 도구의 상실 허용 집합 `{01,02,16}` 밖. 거절되고 PDF 없음 | P |
| N6 | N1의 취득부호만 `99`로 변경 | `99`는 별지 제6호와 공개 설명의 취득부호 집합 밖. 거절되고 PDF 없음 | N, P |
| D1 | 상시 4명 | 1 ≤ 4 ≤ 4. 응답에 1~4명 규모 표시 | D 제11조, P |
| D2 | 상시 5명 | 5 ≤ 5 ≤ 9. 응답에 5~9명 규모 및 연차유급휴가 관련 내용 | D 제11·60조, P |
| D3 | 상시 9명 | 5 ≤ 9 ≤ 9. 5~9명 규모 및 다음 규모에서 생기는 취업규칙 안내 | D 제93조, P |
| D4 | 상시 10명 | 10 ≤ 10 ≤ 29. 10~29명 규모 및 취업규칙 안내 | D 제93조, P |
| D5 | 상시 −1명 | −1 < 스키마 최솟값 0. 거절 | P |

## result.md

| 도구 | 작성 사례 수 |
|---|---:|
| `check_contract` | 5 |
| `make_contract_files` | 4 |
| `list_hr_forms` | 4 |
| `check_hr_form` | 4 |
| `make_hr_form` | 4 |
| `find_branch` | 3 |
| `make_form` | 6 |
| `list_employer_duties` | 5 |
| **합계** | **35** |

**검증 상태.** 공개 인터페이스와 공식 원문을 대조했습니다. 구현 열람, 대상 도구 호출, 외부 발송, 파일 저장은 0건입니다. 아래 코드는 미실행 상태입니다. 실행 시 공개 어댑터의 Vitest 연결 설정, `acceptance/public-call.ts` 원본 사본, 로컬 Python의 `openpyxl`·`PyMuPDF`가 필요합니다. 이미지로만 작성된 PDF는 한국어 Tesseract 데이터도 필요합니다.

| 보류 또는 명세 결함 후보 | 이유 |
|---|---|
| `check_contract`의 주 15시간 미만 음성 판정 | 주휴 부여 의무 위반과 휴일 조항의 기재 누락은 다른 판단입니다. 두 규칙의 공개 코드가 없어 14시간대 응답에서 모든 주휴 언급이 사라져야 한다고 단언할 수 없습니다. |
| `check_contract`의 빈 계약 | 생략·`{}`·`[]` 중 어디까지 빈 양식 요청으로 해석하는지 불명확합니다. C5는 스키마에서 명백히 제외되는 문자열을 사용합니다. |
| `make_contract_files`의 필수 정보 | 설명은 사업체명·근무장소·업무가 필요하다고 하지만 세 필드 모두 `required`에서 빠졌습니다. 급여 유형별 금액 필수 조건도 스키마에 없습니다. |
| `check_hr_form`·`make_hr_form`의 필드 메타데이터 | `fields[].key`는 공개되어 있지만 칸 이름·종류·선택지의 응답 속성명과 각 서식의 실제 키는 정적 명세에 없습니다. 시험은 공개 목록으로 입력을 준비하며, 식별 실패를 제품의 법률 판정 실패와 구별합니다. |
| `find_branch`의 빈 입력·번호 조회·연락처 | 스키마가 `{}`를 허용하고 `pick`에는 최솟값이 없습니다. 주소와 번호를 함께 주었을 때의 우선순위도 없습니다. 번호 조회는 외부 전송을 일으킵니다. 확인한 관할표에는 자격 담당 전화·팩스의 현재 번호가 없어 번호값은 보류했습니다. |
| `make_form`의 사업장 입력·지연 사유 | `mgmtNo` 형식과 `peopleFile` 내부 구조가 JSON Schema로 제공되지 않습니다. 사유 300자 제한도 설명에만 있습니다. N2·N4·N5는 설명이 정한 제한을 검증합니다. |
| `list_employer_duties`의 0명 및 현재·예고 구분 | 스키마는 0명을 허용하지만 설명은 1명부터 구분합니다. 현재 의무와 다음 규모 안내의 결과 속성명도 없습니다. D3·D4는 규모와 주제의 존재까지 검증합니다. 9명에게 취업규칙을 *현재 의무*로 잘못 표시하는 결함까지 판별하려면 섹션 구분 계약이 필요합니다. |
| 파일의 편집 안내와 법정 안내 | 시험은 미치환 토큰과 입력을 요구하는 편집 문구를 검사합니다. 공단 원본 서식에 인쇄된 작성방법·유의사항은 정상 문구입니다. 모든 템플릿의 고유 자리표시자 목록은 공개되어 있지 않습니다. |

### `acceptance/forms.test.ts` 전체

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

// Only look up documented field names. The transport's outer JSON layout
// is unspecified, so a result may wrap a single record or several records.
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
    // A missing adapter, timeout or broken pipe must fail the test.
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
  // mkdtemp creates an exclusively owned directory under this test folder.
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
        for page in doc:
            text = page.get_text()
            if not text.strip() or sys.argv[2] == "ocr":
                layer = page.get_textpage_ocr(language="kor+eng", dpi=300, full=True)
                text = page.get_text(textpage=layer)
            pages.append(text)
else:
    raise ValueError(f"Unsupported file type: {path.suffix}")
print(json.dumps(pages, ensure_ascii=True))
`

function documentText(path: string, mode: "text" | "ocr"): string {
  const raw = execFileSync(process.env.QA_PYTHON ?? "python",
    ["-B", "-c", reader, path, mode],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: 90_000 })
  const pages: unknown = JSON.parse(raw)
  if (!Array.isArray(pages) || !pages.every(p => typeof p === "string")) {
    throw new Error("Independent reader returned invalid text")
  }
  return compact(pages.join("\n"))
}

function verifyFile(path: string, needles: string[], patterns: RegExp[] = []): void {
  const check = (text: string) =>
    needles.every(s => text.includes(compact(s))) && patterns.every(p => p.test(text))
  let text = documentText(path, "text")
  if (path.endsWith(".pdf") && !check(text)) {
    text = documentText(path, "ocr")
  }
  for (const s of needles) expect(text.includes(compact(s)), `Missing ${s}`).toBe(true)
  for (const p of patterns) expect(p.test(text), `Missing ${p.source}`).toBe(true)
  expect(text).not.toMatch(
    /\{\{[^{}]{1,100}\}\}|\$\{[^{}]{1,100}\}|<<[^<>]{1,80}>>|(?:성명|사업장명|업무내용)을?입력하세요|\[(?:성명|사업장명|근무장소|업무내용)입력\]/u,
  )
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
    expect((await findings(contract(rate))).some(f => f.code === "MINWAGE")).toBe(below)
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
      // Unidentified optional fields can remain absent. A new required
      // field should surface as a fixture problem during baseline preflight.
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
// Public mobile-ID testbed example, labelled as a virtual identifier.
// Only peopleFile's path is passed through the public tool interface.
const virtualId = "701003-1000091"
const person = { name: applicant, rrn: virtualId }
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
  const patterns = [
    new RegExp(`자격${title}신고서`, "u"),
    /(?:사업주|사업장|사용자).{0,30}확인서|지연.{0,30}확인서/u,
  ]
  if (kind === "loss") {
    patterns.push(/2026(?:년|[./-])?0?2(?:월|[./-])?0?1(?:일|[^\d]|$)/u)
  }
  verifyFile(outPath, [company, applicant, reasonPrefix], patterns)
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