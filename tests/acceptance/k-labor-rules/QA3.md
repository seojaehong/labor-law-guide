```ts
import { execFileSync } from "node:child_process";
import {
  existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync,
  realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { tools, type ToolResult } from "./public-call";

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
                            if sheet.sheet_state != "visible":
                                continue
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
  if (!Array.isArray(v.events)) throw new Error("개정 목록의 events 배열 누락");
  return v.events;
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
  const count = v.count;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
    throw new Error(`개정 전체 건수가 올바르지 않음: ${json(count)}`);
  }
  expect(rows).toHaveLength(Math.min(count, limit));
  if (count > limit) expect(v.truncated).toEqual(expect.stringMatching(/\S/u));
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

async function produce(
  dir: string, extra: Obj = {}, checkReply?: (data: Obj) => void,
): Promise<Artifact[]> {
  const dest = join(dir, "out");
  const data = good(await call(forms, formArgs(dest, extra)));
  checkReply?.(data);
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

function comparisonDocument(a: Artifact, expected = changes): void {
  const markers = expected.flatMap(c => [c.article, c.before, c.after, c.note]);
  for (const marker of markers) expect(compact(a.text)).toContain(compact(marker));
  ordered(a.text, expected.map(c => c.before));
  ordered(a.text, expected.map(c => c.after));
  if (a.ext === ".pdf") return;

  const relevant = a.tables.flatMap(t => t.filter(row =>
    expected.some(c => row.some(cell => compact(cell).includes(compact(c.after)))),
  ));
  expect(relevant.length, "변경 건의 데이터 행").toBe(expected.length);
  for (const [i, c] of expected.entries()) {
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
    const data = good(await call(revisions, { ...common, detail: true }));
    expect(data.count).toBe(157);
    const rows = revisionRange(data, from, to, common.limit);
    for (const row of rows) {
      expect(isObj(row)).toBe(true);
      expect(values(row, /^summary$/i).length).toBeGreaterThan(0);
      expect(values(row, /^changes$/i).some(Array.isArray)).toBe(true);
    }
  });
  it("R2 하루의 양 끝 포함", async () => {
    const sample = revisionRange(good(await call(revisions, common)), from, to, common.limit);
    const day = effectiveDay(sample[0]);
    const data = good(await call(revisions, { ...common, from: day, to: day }));
    const rows = revisionRange(data, day, day, common.limit);
    expect(rows.length).toBeGreaterThan(0);
  });
  it("R3 실시간 조회와 묶은 자료 대체", async () => {
    const data = good(await call(revisions, { ...common, live: true }));
    const rows = revisionRange(data, from, to, common.limit);
    const live = data.live;
    if (live === undefined) return;
    if (!isObj(live)) throw new Error("live 조회 결과가 객체여야 합니다");

    if (live.error != null) {
      expect(live.error).toEqual(expect.stringMatching(/\S/u));
      const bundled = good(await call(revisions, common));
      expect(rows).toEqual(revisionRange(bundled, from, to, common.limit));
      expect(data.count).toBe(bundled.count);
    } else {
      // The public contract does not name individual live success fields.
      expect(Object.entries(live).some(([key, value]) =>
        key !== "error" && value != null,
      ), "실시간 조회 결과").toBe(true);
    }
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
    }, ({ skipped }) => {
      const entries: unknown[] = Array.isArray(skipped) ? skipped : [skipped];
      expect(entries.some(entry => {
        const notice = json(entry);
        return /대비표|대조표|compar(?:e|ison)|diff/iu.test(notice) && /pdf/iu.test(notice) &&
          /글꼴|폰트|font|glyph|한자|이모지|지원.{0,10}(?:문자|글자)|(?:문자|글자).{0,12}(?:지원|표현|출력)/iu.test(notice);
      }), `대비표 PDF 생략 사유: ${json(skipped)}`).toBe(true);
    });
    formatSet(docs, formats.map(s => `.${s}`));
    for (const ext of formats.map(s => `.${s}`)) {
      const group = docs.filter(d => d.ext === ext);
      const comparisons = group.filter(d => compact(d.text).includes(compact(changes[0].after)));
      if (ext === ".pdf") {
        expect(comparisons).toHaveLength(0);
        expect(group.some(d => /대비표|대조표/u.test(basename(d.path)))).toBe(false);
      } else {
        expect(comparisons.length).toBeGreaterThan(0);
        for (const doc of comparisons) comparisonDocument(doc);
      }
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
    const printable = changes.map(c => ({
      ...c, before: c.before.replace(symbols, "가상표식 보라"), disadvantage: false,
    }));
    const docs = await produce(dir, {
      kind: "change", changes: printable,
    });
    formatSet(docs, [".pdf", ".hwpx"]);
    for (const ext of [".pdf", ".hwpx"]) {
      const text = formatText(docs, ext);
      checkFiling(text);
      expect(consentHeading(text)).toBe(false);
      const comparisonFile = docs.find(d =>
        d.ext === ext && compact(d.text).includes(compact(printable[0].after)));
      if (!comparisonFile) throw new Error(`${ext} 대비표 누락`);
      comparisonDocument(comparisonFile, printable);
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

| 사례 | 보정한 판정 |
|---|---|
| M2 · 엑셀 대비표 | `sheet_state === "visible"`인 시트에서만 본문과 표를 읽습니다. 보이는 변경 행이 정확히 2개인지, 각 행에 현행·개정안·비고가 있는지 검사합니다. |
| R3 · 법령 개정 목록 | `LAW_OC` 강제 설정을 제거했습니다. 모든 응답에서 `events` 배열과 `count`를 먼저 검사합니다. `live.error`가 있으면 묶은 자료와 행·건수를 대조합니다. 성공 시에는 공개 명세가 내부 필드명을 지정하지 않아, `live` 객체에 조회 결과 값이 있는지 검사합니다. |

시험 31건을 포함한 전체 파일의 구문 검사를 통과했습니다. 보임·숨김·매우 숨김 시트에 각각 같은 2행을 넣은 XLSX에서도 판독 결과는 정확히 2행이었습니다. 작업 폴더가 읽기 전용이어서 `qa3/result.md` 저장과 31건의 실제 도구 연동 시험은 수행하지 못했습니다.