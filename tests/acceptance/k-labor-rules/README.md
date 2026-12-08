`tools.json`에 있는 **7개 도구에 대해 수락 시험 31건**을 작성했습니다. 파일시스템이 읽기 전용이어서 `result.md`도 저장할 수 없어, 아래에 `expected.md`와 `tools.test.ts` 전문을 제공합니다. 시험 코드는 마지막 `// END OF FILE`까지 한 블록입니다.

구현은 열지 않았습니다. 공개 호출 인터페이스의 타입 선언만 확인했습니다. 독립 판독기는 메모리에서 만든 DOCX·XLSX·PDF로 점검했습니다. HWPX 실물 판독과 Vitest 전체 실행은 미검증입니다.

## expected.md

### 시험 조건

- 같은 폴더의 `public-call.ts`가 제공하는 `tools().call(name, args)`로만 대상 도구를 호출한다.
- 실행 환경은 외부망이 차단된 로컬 러너로 한다. 시험은 `LAW_OC`를 비우고, 문서 점검에는 `refresh:false`를 사용한다. 신고 서류에 `lawRef`를 넣지 않는다.
- 파일 시험은 사례마다 `tools-qa-` 전용 폴더를 만들고 `finally`에서 삭제한다. Python 판독기의 임시 경로도 이 폴더로 지정한다. 로컬 실행 의존성은 Vitest, Python, `python-docx`, `openpyxl`, PyMuPDF다.
- 문서의 내용은 실제 파일을 다시 열어 확인한다. PDF에서는 텍스트 층을 읽는다. ZIP 문서는 CRC, 중복 엔트리, XML 구문, 필수 부품을 검사한다. 생성기가 돌려준 성공 표시나 파일명만으로 통과시키지 않는다.
- 법령 조회의 성공 응답은 구조를 검사한다. 원문 문구, 개정 건수, 특정 시점의 실시간 응답을 고정하지 않는다. 호출기 자체의 예외를 망 차단에 대한 정상 응답으로 인정하지 않는다.

### 사례 표

| ID | 도구·입력 | 기대 | 근거 |
|---|---|---|---|
| D1 | `list_employer_duties`, 50명·의무교육 | 교육 의무가 있고 현재 목록의 분야 표시가 있으면 필터와 일치 | `group`, 규모별 의무 설명 |
| D2 | 같은 도구, 9명과 10명 | 현재 의무에서 취업규칙 작성·신고가 10명부터 확인됨 | 근로기준법 제93조 |
| D3 | 같은 도구, 29명과 30명 | 근로조건 결정권이 있는 단일 사업장을 전제로 30명부터 현재 의무에 노사협의회가 나타남 | 근로자참여법 제4조 제1항 |
| D4 | 같은 도구, −1명 | 입력 오류 | `headcount.minimum=0` |
| R1 | `list_law_revisions`, 고정 기간·`live:false`·`detail:true`·상한 | 목록 구조, 시행일 범위와 순서, 상한 준수 | 양 끝 포함·시행일 순·`limit` |
| R2 | 같은 도구, 시작일과 종료일 동일 | 해당 날짜의 항목만 허용. 빈 배열 허용 | 양 끝 포함 |
| R3 | 같은 도구, 같은 기간에 `live:false`와 자격 없는 `live:true` | 묶은 목록 보존, `live.error`에 실패 정보 | 설명에 명시된 대체 동작 |
| R4 | 같은 도구, `limit:0` | 입력 오류 | `exclusiveMinimum:0` |
| A1 | `get_law_article`, 근로자참여법 제6조, 2022-12-10 | 본문을 담은 응답 또는 명시적인 조회 오류 | 개정 시행 전날 |
| A2 | 같은 조문, 2022-12-11 | 동일한 구조 검사. 신법 문언을 응답 스냅숏으로 고정하지 않음 | 법률 제18927호 제6조·부칙 제2조 |
| A3 | 같은 도구, 존재하지 않는 합성 법령명 | 찾지 못한 경우 `candidates` 배열 또는 명시적인 조회 오류 | 유사 이름 안내, 오프라인 오류 |
| A4 | 같은 도구, `article` 누락 | 입력 오류 | 필수 입력 |
| C1 | `compare_law_versions`, 제6조·2022-12-10 ↔ 12-11 | 성공 시 변경 목록과 변경 전후 구조, 오프라인이면 조회 오류 | 제6조 개정, 조문별 비교 설명 |
| C2 | 같은 법·조문·동일 날짜 | 성공 시 변경 목록이 비어 있음 | 같은 판을 같은 판과 대조 |
| C3 | `dateB` 생략·`limit:1` | 성공 시 최대 한 건, 오프라인이면 조회 오류 | 가장 늦은 판과 비교하는 기본값 |
| C4 | 같은 도구, `limit:0` | 입력 오류 | `exclusiveMinimum:0` |
| W1 | `check_work_rules_revisions`, 배우자 출산휴가 10일 문안·2025-02-23 기준 | 신고용 변경 항목에 배우자 출산휴가와 20일 문안 | 남녀고용평등법 제18조의2 제1항, 법률 제20521호 |
| W2 | 같은 문안, 2025-02-22까지만 조회한 경우 및 02-23을 최종 개정일로 한 경우 | 두 기간 모두 02-23 시행 개정이 신고용 변경 항목에 들어가지 않음 | `lastRevised` 다음 날부터 `asOf`까지 |
| W3 | `text:""`와 본문 생략 | 두 입력에서 같은 기간 문안 확인 | 빈 본문은 문안 묶음 |
| W4 | 긴 합성 문단 뒤에 W1 조문 배치 | 뒤쪽 조문도 찾아 신고용 변경 항목에 반영 | 본문 입력·조문 대조 설명 |
| W5 | `lastRevised` 누락 | 입력 오류 | 필수 입력 |
| F1 | `check_work_rules_file`, 시험에서 만든 DOCX | 독립 판독으로 두 문장 순서와 2행 2열 확인. 파일과 본문 점검의 신고용 변경 항목 일치 | DOCX 지원, 같은 대조 엔진 |
| F2 | 생성 도구가 만든 HWPX 대비표 | 합성 변경 두 건을 독립 판독하고, 그 본문을 직접 넣은 결과와 파일 점검 결과 대조 | **의존** `make_work_rules_report_forms` → 독립 판독 → 파일·본문 점검 |
| F3 | 텍스트 1쪽과 이미지 전용 1쪽을 가진 합성 PDF | 독립 판독에서 두 쪽 구별. 도구가 읽지 못한 쪽을 알림 | 스캔 PDF 쪽 안내 |
| F4 | 특수문자·한자·이모지·전각이 있는 UTF-8 TXT | 파일과 본문 점검 결과 일치, 원본 바이트 보존 | TXT 지원·읽기 전용 |
| F5 | 전용 폴더의 존재하지 않는 DOCX | 파일 오류 | 실제 로컬 파일 입력 |
| M1 | `make_work_rules_report_forms`, 최초 신고·노조 없음 | 기본 PDF·HWPX에 신고서와 의견청취 서류. 합성 사업장 정보 보존 | 기본 형식, 최초 신고, 근로기준법 제94조 제1항 |
| M2 | 변경신고·불리한 변경·과반수 노조·네 형식 | 의견·동의 서류와 노조명, 네 형식의 대비표에 두 변경 전후 문장·비고·순서 보존. 구조화 문서에서 데이터 행과 열 확인 | 도구 설명, 제94조 제1항 단서 |
| M3 | 변경신고·불리한 변경 없음·노조 없음 | 대비표와 의견 서류 생성, 별도 동의서 없음 | `disadvantage` 조건 |
| M4 | 사업장명과 의견청취일 누락 | 두 누락 항목 안내, 파일 0개 | 설명에 명시된 생성 중단 조건 |
| M5 | 같은 이름으로 다시 생성, 내용은 변경 | 기존 파일 경로별 바이트 보존. 별도 이름을 썼다면 새 파일도 실제로 열림 | 기존 파일 덮어쓰기 금지 |

### 법령 근거

- 취업규칙 작성·신고의 경계는 상시 10명이다. 의견 청취와 불리한 변경의 동의는 서로 다른 요건이다. [근로기준법 제93조](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1029728883) · [근로기준법 제94조](https://www.law.go.kr/법령/근로기준법/제94조)
- 노사협의회 설치는 근로조건 결정권이 있는 사업이나 사업장 단위로 판단한다. 제6조 제2항의 개정은 2022년 12월 11일 이후 근로자위원을 새로 선출하는 경우부터 적용한다. [근로자참여법 제4조](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1017129235) · [제6조 및 법률 제18927호 부칙](https://www.law.go.kr/lsInfoP.do?efYd=20221211&lsiSeq=243063)
- 배우자 출산휴가 기간을 10일에서 20일로 확대한 개정을 2025년 경계 시험에 사용한다. W1·W2는 취업규칙 점검 기간을 시험하며 개인별 휴가 잔여일을 산정하지 않는다. [법률 제20521호 개정문](https://www.law.go.kr/lsInfoP.do?lsiSeq=265999&viewCls=lsRvsDocInfoR)

### 보류 및 모호한 점

1. `record_council_history`, `export_council_vault`, `import_council_minutes`는 이 폴더의 목록에 없다. 공개 호출 인자와 저장물 형식을 확인할 수 없어 해당 도구의 저장·복원·덮어쓰기 시험은 보류했다. PPTX도 이 묶음의 지원 형식에 없다.
2. `check_work_rules_file`은 추출한 원문 전체를 반환한다고 약속하지 않는다. F1·F2에서 원문 보존은 독립 판독으로, 공개 도구의 읽기 결과는 본문 경로와의 대조로 확인한다. F1에는 빈 파일을 읽고도 두 경로가 우연히 같아지는 경우를 잡는 양성 검사가 있다.
3. 출력 JSON 스키마가 없다. 코드의 목록 판독기는 공개 용어와 의미가 같은 키를 찾는다. 응답 구조를 식별하지 못하면 `QA 판독 불가`로 실패시킨다. 이를 도구의 법령 판정 오류로 해석하려면 실제 응답과 대조해야 한다.
4. 규모별 의무는 현재 규모와 다음 규모를 함께 반환한다. D2·D3에서 전체 JSON을 문자열 검색하면 잘못 통과할 수 있다. 상시 0명은 입력 스키마에 허용되지만 설명의 첫 구간은 1명부터여서 0명의 의무 목록은 고정하지 않았다.
5. `list_law_revisions`는 자격이 없을 때도 묶은 자료를 제공한다고 별도로 약속한다. R3은 이 약속을 검사한다. 나머지 실시간 조회 두 도구는 명시적인 오류 응답을 허용한다.
6. 신고 서류의 고정 파일명, 한 파일에 여러 서식을 묶는 방식, 서명 빈 줄 수, 장식 열 수는 공개되지 않았다. 표는 입력 두 건이 두 데이터 행을 이루고 현행·개정안·비고가 서로 다른 열에 들어가는지 확인한다. PDF는 텍스트 층을 기준으로 검사한다. 서명용 빈칸과 정식 신고서의 법정 안내문은 허용한다.
7. 최초 신고의 정확한 서식 외관, HWP 바이너리 입력, 10MB의 십진·이진 경계, 법령 원문 삽입 성공은 이번 시험에서 검증하지 않는다.

## tools.test.ts

```ts
import { execFileSync } from "node:child_process";
import {
  existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { tools, type ToolResult } from "./public-call";

vi.hoisted(() => vi.stubEnv("LAW_OC", ""));
afterAll(() => vi.unstubAllEnvs());

type Obj = Record<string, unknown>;
type View = { text: string; tables: string[][][]; pages: string[] };
type Artifact = View & { path: string; ext: string };

const here = dirname(fileURLToPath(import.meta.url));
const duties = "list_employer_duties";
const revisions = "list_law_revisions";
const article = "get_law_article";
const compare = "compare_law_versions";
const rules = "check_work_rules_revisions";
const fileCheck = "check_work_rules_file";
const forms = "make_work_rules_report_forms";
const law = "근로자참여 및 협력증진에 관한 법률";
const previous = "2022-12-10";
const effective = "2022-12-11";
const period = {
  lastRevised: "2025-02-22", asOf: "2025-02-23",
  includeOk: true, refresh: false,
};
const oldRule =
  "제40조(배우자 출산휴가)\n회사는 근로자가 배우자의 출산을 이유로 휴가를 청구하면 10일의 유급휴가를 준다.";
const symbols = '가상표식 & <별> "漢字" 🧪 ＡＢＣ';
const changes = [
  {
    article: "제71조(합성가)",
    before: `가현행 ${symbols}\n가둘째줄 끝.`,
    after: "가개정 새 문장 끝.",
    note: "가비고 연보라.",
  },
  {
    article: "제72조(합성나)",
    before: "나현행 이전 문장 끝.",
    after: "나개정 새 문장 끝.",
    note: "나비고 청록.",
  },
];
const workplace = {
  name: "합성은하작업장", businessType: "가상도형제작업",
  ownerName: "합성대표갑", bizNo: "0000000000",
  address: "가상시 합성로 101", tel: "000-0000-0000",
  workers: 17, male: 8, female: 9, unionMembers: 0,
};
const office = "합성지방고용노동관서";
const union = "가상은하과반수노동조합";

const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const json = (v: unknown): string => JSON.stringify(v) ?? "";
const compact = (s: string): string => s.replace(/\s/gu, "");
const norm = (s: string): string => s.replace(/\r\n?/g, "\n");

function objects(v: unknown): Obj[] {
  if (Array.isArray(v)) return v.flatMap(objects);
  if (!isObj(v)) return [];
  return [v, ...Object.values(v).flatMap(objects)];
}

function values(v: unknown, key: RegExp): unknown[] {
  return objects(v).flatMap(o =>
    Object.entries(o).filter(([k]) => key.test(k)).map(([, x]) => x),
  );
}

function list(v: unknown, key: RegExp, label: string): unknown[] {
  const found = values(v, key).find(Array.isArray);
  if (!Array.isArray(found)) throw new Error(`QA 판독 불가 — ${label}: ${json(v).slice(0, 450)}`);
  return found;
}

function ordered(text: string, parts: string[]): void {
  const source = compact(text);
  let pos = 0;
  for (const part of parts) {
    const needle = compact(part);
    const at = source.indexOf(needle, pos);
    expect(at, `문장 누락 또는 순서 변경: ${part}`).toBeGreaterThanOrEqual(pos);
    pos = at + needle.length;
  }
}

async function call(name: string, args: Obj): Promise<ToolResult> {
  const reply = await tools().call(name, args);
  expect(typeof reply.isError).toBe("boolean");
  expect(typeof reply.text).toBe("string");
  expect(isObj(reply.data)).toBe(true);
  expect(reply.text).not.toMatch(/method not found|unknown tool|도구를 찾을 수 없/i);
  return reply;
}

function failed(r: ToolResult): boolean {
  return r.isError || r.data.ok === false ||
    (Boolean(r.data.error) && r.data.ok !== true);
}

function good(r: ToolResult): Obj {
  expect(failed(r), r.text).toBe(false);
  expect(Object.keys(r.data).length, r.text).toBeGreaterThan(0);
  return r.data;
}

function diagnostic(r: ToolResult): void {
  expect(failed(r), r.text).toBe(true);
  expect(r.data.ok === false || Boolean(r.text.trim()) || Boolean(r.data.error)).toBe(true);
}

async function invalid(name: string, args: Obj, cause: RegExp): Promise<void> {
  let reply: ToolResult;
  try {
    reply = await tools().call(name, args);
  } catch (e: unknown) {
    // Some public clients reject invalid arguments before constructing ToolResult.
    const message = e instanceof Error ? e.message : String(e);
    expect(message).not.toMatch(/unknown tool|method not found|ECONN|timeout|not implemented/i);
    expect(message).toMatch(cause);
    return;
  }
  diagnostic(reply);
  expect(`${reply.text} ${json(reply.data)}`).not.toMatch(/method not found|unknown tool/i);
}

async function isolated(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(here, "tools-qa-"));
  try {
    await run(dir);
  } finally {
    const target = realpathSync(dir);
    expect(dirname(target)).toBe(realpathSync(here));
    expect(basename(target)).toMatch(/^tools-qa-/);
    expect(lstatSync(dir).isSymbolicLink()).toBe(false);
    rmSync(target, { recursive: true });
  }
}

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const p = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`예상하지 않은 링크: ${p}`);
    return entry.isDirectory() ? files(p) : [p];
  }).sort();
}

// Python is used only to create fixtures and independently read local bytes.
function python(dir: string, program: string, args: Obj): string {
  return execFileSync("python", ["-B", "-X", "utf8", "-c", program], {
    cwd: dir, input: JSON.stringify(args), encoding: "utf8",
    env: { ...process.env, TMP: dir, TEMP: dir, TMPDIR: dir, PYTHONIOENCODING: "utf-8" },
    maxBuffer: 32 * 1024 * 1024, timeout: 45_000,
  });
}

const inspector = String.raw`
import io, json, re, sys, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
import fitz
from openpyxl import load_workbook

def local(e: ET.Element) -> str:
    return e.tag.rsplit("}", 1)[-1]

def visible(e: ET.Element) -> str:
    tag = local(e)
    parts = [e.text or ""] if tag == "t" else []
    if tag in ("br", "lineBreak", "tab"):
        parts.append("\t" if tag == "tab" else "\n")
    for child in e:
        parts.append(visible(child))
        if tag == "t" and child.tail:
            parts.append(child.tail)
    if tag in ("p", "tc", "tr"):
        parts.append("\n")
    return "".join(parts)

def inspect_file(data: bytes, ext: str) -> dict:
    tables: list = []
    sections: list[str] = []
    if ext == ".pdf":
        with fitz.open(stream=data, filetype="pdf") as pdf:
            assert pdf.page_count and not pdf.needs_pass and not pdf.is_repaired
            pages = [p.get_text("text", sort=False) for p in pdf]
        return dict(text="\n".join(pages), pages=pages, tables=[])
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = z.namelist()
        assert len(set(names)) == len(names) and z.testzip() is None
        roots = {n: ET.fromstring(z.read(n)) for n in names
                 if n.endswith((".xml", ".rels", ".hpf"))}
        if ext == ".hwpx":
            assert z.read("mimetype") == b"application/hwp+zip"
            for n in ("version.xml", "META-INF/container.xml", "Contents/content.hpf",
                      "Contents/header.xml", "Contents/section0.xml"):
                assert n in roots, f"missing HWPX part: {n}"
            package = roots["Contents/content.hpf"]
            items = {e.get("id"): e.get("href", "") for e in package.iter()
                     if local(e) == "item"}
            names = []
            for ref in (e for e in package.iter() if local(e) == "itemref"):
                href = items[ref.attrib["idref"]].lstrip("/")
                part = href if href in roots else f"Contents/{href}"
                if re.search(r"(?:^|/)section\d+\.xml$", part):
                    assert part in roots, part
                    names.append(part)
            assert names and set(names) == {n for n in roots
                        if re.fullmatch(r"Contents/section\d+\.xml", n)}
        else:
            assert {"[Content_Types].xml", "_rels/.rels"} <= roots.keys()
            main = [e.attrib["Target"].lstrip("/") for e in roots["_rels/.rels"]
                    if e.get("Type", "").endswith("/officeDocument")]
            assert len(main) == 1 and main[0] in roots
            if ext == ".xlsx":
                assert main[0] == "xl/workbook.xml" and "xl/_rels/workbook.xml.rels" in roots
                with io.BytesIO(data) as stream:
                    book = load_workbook(stream, read_only=True, data_only=False)
                    try:
                        assert book.worksheets
                        for sheet in book.worksheets:
                            tables.append([["" if c is None else str(c) for c in row]
                                           for row in sheet.values])
                    finally:
                        book.close()
                return dict(text="\n".join("\t".join(r) for t in tables for r in t),
                            pages=[], tables=tables)
            assert ext == ".docx" and local(roots[main[0]]) == "document"
            names = main
        for n in names:
            root = roots[n]
            sections.append(visible(root))
            for table in (e for e in root.iter() if local(e) == "tbl"):
                tables.append([[visible(c).strip() for c in row if local(c) == "tc"]
                               for row in table if local(row) == "tr"])
    return dict(text="\n".join(sections), pages=[], tables=tables)

path = Path(json.load(sys.stdin)["path"])
print(json.dumps(inspect_file(path.read_bytes(), path.suffix.lower()), ensure_ascii=True))
`;

function inspect(dir: string, path: string): Artifact {
  const view: View = JSON.parse(python(dir, inspector, { path }));
  return { ...view, path, ext: extname(path).toLowerCase() };
}

function reportChanges(v: unknown): unknown[] {
  return list(v, /^reportChanges$/i, "신고용 변경 항목");
}

function spouseRows(v: unknown): unknown[] {
  return reportChanges(v).filter(row => /배우자.*출산/u.test(compact(json(row))));
}

async function checkedText(text: string, dates: Obj = {}): Promise<Obj> {
  return good(await call(rules, { ...period, text, ...dates }));
}

async function matchedFile(path: string, text: string, positive = false): Promise<void> {
  const bytes = readFileSync(path);
  const direct = await checkedText(text);
  const fromFile = good(await call(fileCheck, { ...period, filePath: path }));
  expect(reportChanges(fromFile)).toEqual(reportChanges(direct));
  if (positive) expect(json(spouseRows(fromFile))).toMatch(/20\s*일/);
  expect(readFileSync(path).equals(bytes)).toBe(true);
}

function currentDuties(data: Obj): unknown[] {
  const skip = /next|upcoming|future|다음|예고/i;
  const sections = (v: unknown): unknown[] => {
    if (Array.isArray(v)) return v.flatMap(sections);
    if (!isObj(v)) return [];
    const rows: unknown[] = [];
    for (const [key, value] of Object.entries(v)) {
      if (skip.test(key)) continue;
      if (Array.isArray(value) && /duties|obligations|^current$|^items$|현재의무|적용의무/i.test(key)) {
        rows.push(...value);
      } else {
        rows.push(...sections(value));
      }
    }
    return rows;
  };
  const rows = sections(data);
  if (!rows.length) throw new Error(`QA 판독 불가 — 현재 의무 목록: ${json(data).slice(0, 450)}`);
  return rows;
}

function revisionRows(v: Obj): unknown[] {
  return list(v, /^(revisions|items|results|entries|laws|amendments|versions|개정목록)$/i, "개정 목록");
}

function effectiveDay(row: unknown): string {
  if (!isObj(row)) throw new Error("QA 판독 불가 — 개정 행");
  const entry = Object.entries(row).find(([k]) =>
    /^(effective(Date|On|At|Day)?|enforce(ment)?(Date|On)|efYd|시행일|date)$/i.test(k),
  );
  const m = String(entry?.[1] ?? "").match(/^(\d{4})[-.]?(\d{2})[-.]?(\d{2})/);
  if (!m) throw new Error(`QA 판독 불가 — 시행일: ${json(row)}`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function revisionRange(v: Obj, from: string, to: string, limit: number): unknown[] {
  const rows = revisionRows(v);
  expect(rows.length).toBeLessThanOrEqual(limit);
  const days = rows.map(effectiveDay);
  expect(days).toEqual([...days].sort());
  for (const day of days) expect(day >= from && day <= to, day).toBe(true);
  return rows;
}

function articleShape(r: ToolResult): void {
  if (failed(r)) return diagnostic(r);
  const content = values(good(r), /^(text|articleText|content|body|paragraphs|clauses|조문내용|본문)$/i);
  expect(content.some(v =>
    (typeof v === "string" && v.trim().length > 0) ||
    (Array.isArray(v) && v.length > 0 && Boolean(json(v).match(/[가-힣]/))),
  ), "조문 본문을 담은 응답").toBe(true);
}

function comparison(r: ToolResult): unknown[] | undefined {
  if (failed(r)) {
    diagnostic(r);
    return undefined;
  }
  const rows = list(good(r), /^(changes|diffs|articles|items|results|differences|변경조문)$/i, "변경 조문");
  for (const row of rows) {
    expect(isObj(row)).toBe(true);
    expect(values(row, /^(type|kind|status|changeType|changeKind|구분|유형)$/i).length).toBeGreaterThan(0);
    // Insertions and deletions may omit the empty side.
    const sides = values(row, /before|after|old|new|이전|이후|개정전|개정후/i);
    expect(sides.some(v => v !== null && json(v).length > 2)).toBe(true);
  }
  return rows;
}

function formArgs(outDir: string, extra: Obj = {}): Obj {
  return {
    outDir, fileBase: "합성신고", kind: "new", workplace, office,
    opinionDate: "2025-03-03", writtenDate: "2025-03-04", ...extra,
  };
}

async function produce(dir: string, extra: Obj = {}): Promise<Artifact[]> {
  const dest = join(dir, "out");
  good(await call(forms, formArgs(dest, extra)));
  const paths = files(dest);
  expect(paths.length).toBeGreaterThan(0);
  return paths.map(path => {
    const a = inspect(dir, path);
    expect(a.text.trim(), basename(path)).not.toBe("");
    expect(compact(a.text), basename(path)).not.toMatch(/\{\{[^{}]*\}\}|입력하세요|여기에작성하세요/u);
    return a;
  });
}

function formatSet(docs: Artifact[], expected: string[]): void {
  expect([...new Set(docs.map(d => d.ext))].sort()).toEqual([...expected].sort());
}

function formatText(docs: Artifact[], ext: string): string {
  return docs.filter(d => d.ext === ext).map(d => d.text).join("\n");
}

function consentHeading(text: string): boolean {
  return norm(text).split("\n").some(line =>
    /^(?:.*(?:취업규칙|불리한변경|불이익변경|노동조합|근로자).*)?동의서(?:\([^)]*\))?$/u
      .test(compact(line)),
  );
}

function checkFiling(text: string): void {
  const s = compact(text);
  for (const x of [workplace.name, workplace.businessType, workplace.ownerName, workplace.address, office]) {
    expect(s).toContain(compact(x));
  }
  expect(s).toMatch(/취업규칙.*신고/u);
  expect(s).toMatch(/의견(?:청취)?서|의견청취/u);
  expect(s.replace(/[-()]/g, "")).toContain(workplace.bizNo);
}

function comparisonDocument(a: Artifact): void {
  const markers = changes.flatMap(c => [c.article, c.before, c.after, c.note]);
  for (const marker of markers) expect(compact(a.text)).toContain(compact(marker));
  ordered(a.text, changes.map(c => c.before));
  ordered(a.text, changes.map(c => c.after));
  if (a.ext === ".pdf") return;

  const relevant = a.tables.flatMap(t => t.filter(row =>
    changes.some(c => row.some(cell => compact(cell).includes(compact(c.after)))),
  ));
  expect(relevant.length, "两个 변경 건의 데이터 행").toBe(changes.length);
  for (const [i, c] of changes.entries()) {
    const row = relevant[i];
    const cols = [c.before, c.after, c.note].map(piece =>
      row.findIndex(cell => compact(cell).includes(compact(piece))),
    );
    expect(cols.every(n => n >= 0)).toBe(true);
    expect(new Set(cols).size, "현행·개정안·비고의 데이터 열").toBe(3);
    if (c.before.includes("\n")) {
      const cell = norm(row[cols[0]]);
      const [first, second] = c.before.split("\n");
      expect(cell).toMatch(/\n/);
      const lines = cell.split("\n");
      const lineA = lines.findIndex(line => compact(line).includes(compact(first)));
      const lineB = lines.findIndex(line => compact(line).includes(compact(second)));
      expect(lineA).toBeGreaterThanOrEqual(0);
      expect(lineB).toBeGreaterThan(lineA);
    }
  }
}

const suite = { timeout: 120_000 };

describe.sequential("사업장 의무", suite, () => {
  it("D1 50명 의무교육", async () => {
    const rows = currentDuties(good(await call(duties, { headcount: 50, group: "의무교육" })));
    expect(json(rows)).toMatch(/교육/u);
    const groups = values(rows, /^group$/).filter((x): x is string => typeof x === "string");
    for (const group of groups) expect(group).toBe("의무교육");
  });
  it("D2 취업규칙 9명과 10명", async () => {
    for (const n of [9, 10]) {
      const rows = currentDuties(good(await call(duties, { headcount: n })));
      expect(rows.some(row => /취업규칙/u.test(json(row)) && /작성|신고/u.test(json(row)))).toBe(n === 10);
    }
  });
  it("D3 협의회 29명과 30명", async () => {
    for (const n of [29, 30]) {
      const rows = currentDuties(good(await call(duties, { headcount: n })));
      expect(rows.some(row => /노사협의회/u.test(compact(json(row))))).toBe(n === 30);
    }
  });
  it("D4 음수", () => invalid(duties, { headcount: -1 }, /headcount|minimum|근로자|이상|invalid/i));
});

describe.sequential("법령 개정 목록", suite, () => {
  const from = "2025-01-01";
  const to = "2025-12-31";
  const common = { from, to, live: false, limit: 5 };
  it("R1 묶은 목록의 기간·순서·상한", async () => {
    const rows = revisionRange(good(await call(revisions, { ...common, detail: true })), from, to, 5);
    for (const row of rows) {
      expect(isObj(row)).toBe(true);
      expect(values(row, /^summary$/i).length).toBeGreaterThan(0);
      expect(values(row, /^changes$/i).some(Array.isArray)).toBe(true);
    }
  });
  it("R2 하루의 양 끝 포함", async () => {
    revisionRange(good(await call(revisions, { ...common, from: effective, to: effective })),
      effective, effective, 5);
  });
  it("R3 자격 없는 live의 대체 목록", async () => {
    const bundled = good(await call(revisions, common));
    const fallback = good(await call(revisions, { ...common, live: true }));
    expect(revisionRows(fallback)).toEqual(revisionRows(bundled));
    const live = fallback.live;
    expect(isObj(live) && Boolean(live.error)).toBe(true);
  });
  it("R4 상한 0", () => invalid(revisions, { ...common, limit: 0 }, /limit|positive|greater|양수|invalid/i));
});

describe.sequential("법령 조문", suite, () => {
  it("A1 개정 전날 제6조", async () => {
    articleShape(await call(article, { law, article: "제6조", date: previous }));
  });
  it("A2 개정 시행일 제6조", async () => {
    articleShape(await call(article, { law, article: "제6조", date: effective }));
  });
  it("A3 합성 법령명", async () => {
    const r = await call(article, { law: "합성은하칠각법률", article: "제1조" });
    const candidates = values(r.data, /^candidates$/);
    if (candidates.length) expect(candidates.some(Array.isArray)).toBe(true);
    else diagnostic(r);
  });
  it("A4 필수 조문 누락", () => invalid(article, { law }, /article|required|조문|필수|invalid/i));
});

describe.sequential("두 시점 비교", suite, () => {
  it("C1 개정 경계", async () => {
    const rows = comparison(await call(compare, { law, dateA: previous, dateB: effective, article: "제6조" }));
    if (rows) {
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        for (const side of [/before|old|개정전|이전/i, /after|new|개정후|이후/i]) {
          expect(values(row, side).some(v => v != null && json(v).length > 2)).toBe(true);
        }
      }
    }
  });
  it("C2 동일 시점", async () => {
    const rows = comparison(await call(compare, { law, dateA: effective, dateB: effective, article: "제6조" }));
    if (rows) expect(rows).toHaveLength(0);
  });
  it("C3 뒤 시점 생략", async () => {
    const rows = comparison(await call(compare, { law, dateA: previous, limit: 1 }));
    if (rows) expect(rows.length).toBeLessThanOrEqual(1);
  });
  it("C4 상한 0", () => invalid(compare, { law, dateA: previous, limit: 0 }, /limit|positive|greater|양수|invalid/i));
});

describe.sequential("취업규칙 본문", suite, () => {
  it("W1 2025-02-23 개정 반영", async () => {
    expect(json(spouseRows(await checkedText(oldRule)))).toMatch(/20\s*일/);
  });
  it("W2 기간 왼쪽 제외·오른쪽 포함", async () => {
    for (const dates of [
      { lastRevised: "2025-02-21", asOf: "2025-02-22" },
      { lastRevised: "2025-02-23", asOf: "2025-02-24" },
    ]) {
      expect(spouseRows(await checkedText(oldRule, dates))).toHaveLength(0);
    }
  });
  it("W3 빈 문자열과 생략", async () => {
    const empty = await checkedText("");
    const absent = good(await call(rules, period));
    for (const result of [empty, absent]) {
      expect(compact(json(result))).toMatch(/배우자.{0,80}출산/u);
      expect(compact(json(result))).toMatch(/20일/);
    }
    const suggestions = (v: Obj) => values(v, /^(after|proposed|suggested|recommendation|바꿀문안)$/i);
    expect(suggestions(empty)).toEqual(suggestions(absent));
  });
  it("W4 긴 문단 뒤의 조문", async () => {
    const text = `제1조(합성)\n${symbols.repeat(1800)}\n${oldRule}`;
    expect(json(spouseRows(await checkedText(text)))).toMatch(/20\s*일/);
  });
  it("W5 최종 개정일 누락", () => invalid(rules, { text: oldRule }, /lastRevised|required|개정일|필수|invalid/i));
});

describe.sequential("취업규칙 파일", suite, () => {
  it("F1 DOCX 생성·독립 판독·점검 왕복", () => isolated(async dir => {
    const path = join(dir, "source.docx");
    const cells = [["합성왼쪽", symbols], ["합성아래", "두 줄\n한 칸"]];
    python(dir, String.raw`
import json, sys
from docx import Document
a = json.load(sys.stdin)
d = Document()
for line in a["text"].splitlines():
    d.add_paragraph(line)
t = d.add_table(rows=2, cols=2)
for i, row in enumerate(a["cells"]):
    for j, value in enumerate(row):
        t.cell(i, j).text = value
d.save(a["path"])
`, { path, text: oldRule, cells });
    const doc = inspect(dir, path);
    expect(doc.tables).toEqual([cells]);
    ordered(doc.text, [...oldRule.split("\n"), ...cells.flat()]);
    await matchedFile(path, doc.text, true);
  }));

  it("F2 생성한 HWPX 대비표의 읽기 왕복", () => isolated(async dir => {
    const docs = await produce(dir, { kind: "change", formats: ["hwpx"], changes });
    const source = docs.find(d => compact(d.text).includes(compact(changes[0].after)));
    if (!source) throw new Error("HWPX 대비표 누락");
    comparisonDocument(source);
    await matchedFile(source.path, source.text);
  }));

  it("F3 PDF의 텍스트 쪽과 이미지 전용 쪽", () => isolated(async dir => {
    const path = join(dir, "mixed.pdf");
    python(dir, String.raw`
import json, sys, fitz
a = json.load(sys.stdin)
with fitz.open() as src, fitz.open() as out:
    p = src.new_page()
    p.insert_text((70, 80), "SYNTHETIC IMAGE PAGE")
    image = p.get_pixmap().tobytes("png")
    out.new_page().insert_text((70, 80), "SYNTHETIC TEXT PAGE")
    p = out.new_page()
    p.insert_image(p.rect, stream=image)
    out.save(a["path"])
`, { path });
    const pdf = inspect(dir, path);
    expect(pdf.pages.map(s => s.trim())).toEqual(["SYNTHETIC TEXT PAGE", ""]);
    const result = await call(fileCheck, { ...period, filePath: path });
    const notice = `${result.text} ${json(result.data)}`;
    expect(notice).toMatch(/스캔|이미지|그림|텍스트\s*(?:층|없)|scanned|image.only|no.text/i);
    expect(notice).not.toMatch(/ENOENT|파일을 찾을 수 없/u);
    if (failed(result)) {
      expect(notice).toMatch(/쪽|페이지|page/i);
    }
  }));

  it("F4 UTF-8 TXT 원본과 직접 점검", () => isolated(async dir => {
    const path = join(dir, "text.txt");
    const text = `제1조(합성)\n${symbols}\n${oldRule}`;
    writeFileSync(path, text, "utf8");
    expect(readFileSync(path, "utf8")).toBe(text);
    await matchedFile(path, text, true);
  }));

  it("F5 존재하지 않는 입력", () => isolated(async dir => {
    await invalid(fileCheck, { ...period, filePath: join(dir, "absent.docx") },
      /ENOENT|not found|exist|파일|경로/i);
    expect(files(dir)).toEqual([]);
  }));
});

describe.sequential("신고 서류 생성", suite, () => {
  it("M1 최초 신고·기본 형식", () => isolated(async dir => {
    const docs = await produce(dir);
    formatSet(docs, [".pdf", ".hwpx"]);
    for (const ext of [".pdf", ".hwpx"]) {
      const text = formatText(docs, ext);
      checkFiling(text);
      expect(consentHeading(text)).toBe(false);
      expect(compact(text)).not.toMatch(/(?:신[·ㆍ]?구조문|신구조항)대비표$/mu);
    }
  }));

  it("M2 불리한 변경·과반수 노조·네 형식", () => isolated(async dir => {
    const formats = ["pdf", "hwpx", "docx", "xlsx"];
    const docs = await produce(dir, {
      kind: "change", formats, majorityUnion: union,
      workplace: { ...workplace, unionMembers: 12 },
      changes: changes.map((c, i) => ({ ...c, disadvantage: i === 0 })),
    });
    formatSet(docs, formats.map(s => `.${s}`));
    for (const ext of formats.map(s => `.${s}`)) {
      const group = docs.filter(d => d.ext === ext);
      const comparisons = group.filter(d => compact(d.text).includes(compact(changes[0].after)));
      expect(comparisons.length).toBeGreaterThan(0);
      for (const doc of comparisons) comparisonDocument(doc);
      if (ext === ".docx" || ext === ".xlsx") {
        expect(comparisons.length).toBe(group.length);
      } else {
        const text = formatText(docs, ext);
        checkFiling(text);
        expect(consentHeading(text)).toBe(true);
        const opinion = group.filter(d => /의견(?:청취)?서|의견청취/u.test(compact(d.text)));
        const consent = group.filter(d => consentHeading(d.text));
        for (const role of [opinion, consent]) {
          expect(role.some(d => compact(d.text).includes(union))).toBe(true);
        }
      }
    }
  }));

  it("M3 불리한 변경 없는 비교표", () => isolated(async dir => {
    const docs = await produce(dir, {
      kind: "change", changes: changes.map(c => ({ ...c, disadvantage: false })),
    });
    formatSet(docs, [".pdf", ".hwpx"]);
    for (const ext of [".pdf", ".hwpx"]) {
      const text = formatText(docs, ext);
      checkFiling(text);
      expect(consentHeading(text)).toBe(false);
      const comparisonFile = docs.find(d =>
        d.ext === ext && compact(d.text).includes(compact(changes[0].after)));
      if (!comparisonFile) throw new Error(`${ext} 대비표 누락`);
      comparisonDocument(comparisonFile);
    }
  }));

  it("M4 빈 칸 두 개를 알리고 미생성", () => isolated(async dir => {
    const dest = join(dir, "out");
    const args = formArgs(dest, { workplace: { ...workplace, name: "" } });
    delete args.opinionDate;
    const r = await call(forms, args);
    const lists = objects(r.data).flatMap(o => Object.values(o).filter(Array.isArray));
    const missing = lists.find(xs => {
      const s = json(xs);
      return /사업장명|사업장\s*이름|workplace[.]name|"name"/iu.test(s) &&
        /의견\s*청취일|opinionDate/iu.test(s);
    });
    expect(missing, r.text).toBeDefined();
    expect(files(dir)).toEqual([]);
  }));

  it("M5 재호출 후 기존 파일 바이트 보존", () => isolated(async dir => {
    const first = await produce(dir);
    const saved = new Map(first.map(d => [resolve(d.path), readFileSync(d.path)]));
    const dest = join(dir, "out");
    const result = await call(forms, formArgs(dest, {
      workplace: { ...workplace, name: "합성두번째작업장", ownerName: "합성대표을" },
    }));
    for (const [path, bytes] of saved) {
      expect(existsSync(path), path).toBe(true);
      expect(readFileSync(path).equals(bytes), path).toBe(true);
    }
    const added = files(dest).filter(p => !saved.has(resolve(p)));
    for (const p of added) {
      const doc = inspect(dir, p);
      expect(doc.text.trim()).not.toBe("");
      expect(compact(doc.text)).not.toMatch(/\{\{[^{}]*\}\}|입력하세요/u);
    }
    if (failed(result)) diagnostic(result);
  }));
});
// END OF FILE
```