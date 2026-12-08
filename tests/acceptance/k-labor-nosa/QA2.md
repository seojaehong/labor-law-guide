```ts
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tools } from "./public-call";

type Args = Record<string, unknown>;
type Job = (root: string) => Promise<void>;

const here = realpathSync(dirname(fileURLToPath(import.meta.url)));
const A = "assess_labor_council";
const M = "check_council_meeting";
const F = "make_labor_council_forms";
const D = "make_council_meeting_docs";
const E = "make_council_election_docs";
const R = "check_council_rules";
const H = "record_council_history";
const V = "export_council_vault";
const I = "import_council_minutes";
const C = "make_council_rules_comparison";
const day = "2026-04-20";
const shop = "합성별빛사업장";
const title1 = "합성안건 새벽등 교체";
const title2 = "합성안건 낮별함 점검";
const speech1 = "첫 발언은 합성창고를 다룹니다.";
const speech2 = "다음 발언은 합성보관함을 다룹니다.";
const special = '합성 & <각> "漢字" 🧪 ＡＢ';
const fake = "가상링크표적";
const formats = ["hwpx", "pdf"];
const timeout = 180_000;

function testCase(id: string, job: Job): void {
  it(id, async () => {
    const root = mkdtempSync(join(here, "tools-qa-"));
    try {
      await job(root);
    } finally {
      const actual = realpathSync(root);
      if (dirname(actual) !== here || !basename(actual).startsWith("tools-qa-")) {
        throw new Error(`Unexpected cleanup path ${actual}`);
      }
      rmSync(actual, { recursive: true, force: true, maxRetries: 3 });
    }
  }, timeout);
}

function sub(root: string, name: string): string {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  return path;
}

function files(root: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root).sort().flatMap(name => {
    const path = join(root, name);
    const st = lstatSync(path);
    if (st.isSymbolicLink()) throw new Error(`Unexpected link ${path}`);
    return st.isDirectory() ? files(path) : [path];
  });
}

const sha = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const utf = (path: string): string => readFileSync(path, "utf8").replace(/^\uFEFF/, "");
const json = (path: string): unknown => JSON.parse(utf(path));
const compact = (s: string): string => s.normalize("NFC").replace(/\s+/gu, "");
const clean = (s: string): void => {
  expect(compact(s)).not.toMatch(/\{\{[^{}]*\}\}|입력하세요/u);
};

function ordered(value: string, parts: readonly string[], layout = true): void {
  const norm = layout ? compact : (s: string) => s;
  const hay = norm(value);
  let from = 0;
  for (const part of parts) {
    const needle = norm(part);
    const at = hay.indexOf(needle, from);
    expect(at, `Missing or out of order: ${part.slice(0, 70)}`).toBeGreaterThanOrEqual(0);
    from = at + needle.length;
  }
}

function object(v: unknown): v is Args {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function parseText(s: string): unknown {
  if (!/^\s*[\[{]/u.test(s)) return s;
  try { return JSON.parse(s) as unknown; }
  catch { return s; } // Plain Markdown can also start with "[".
}

function unpack(v: unknown): unknown {
  if (typeof v === "string") return parseText(v);
  if (!object(v)) return v;
  if (v.isError === true || v.ok === false) return v;
  const pieces: unknown[] = [];
  if (v.structuredContent !== undefined) pieces.push(v.structuredContent);
  if (Array.isArray(v.content)) {
    for (const p of v.content) {
      if (object(p) && typeof p.text === "string") pieces.push(parseText(p.text));
    }
  }
  return pieces.length ? pieces : v;
}

function lines(v: unknown, key = ""): string[] {
  if (Array.isArray(v)) return v.flatMap(x => lines(x, key));
  if (object(v)) return Object.entries(v).flatMap(([k, x]) => lines(x, `${key}/${k}`));
  return [`${key} ${String(v)}`];
}

function strings(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(strings);
  if (object(v)) return Object.values(v).flatMap(strings);
  return typeof v === "string" ? [v] : [];
}

const display = (v: unknown): string => lines(v).join("\n");
const errorWords = /오류|필수|누락|빈\s*칸|입력.{0,16}(필요|확인|해\s*주|하세요)|유효하지|잘못|허용되지|불가|거절|미생성|일치하지|변경되었|바뀌|invalid|required|validation|expected|must be|mismatch|not allowed|already exists|기존 파일|이미 (있는|존재)/iu;
const infra = /ECONN|ENOTFOUND|MODULE_NOT_FOUND|ERR_MODULE|cannot find module|spawn .*ENOENT|timed? ?out|연결 실패|unknown tool|tool not found/iu;

function failure(v: unknown): boolean {
  if (Array.isArray(v)) return v.some(failure);
  if (!object(v)) return false;
  return v.ok === false || v.isError === true || v.success === false ||
    (v.error !== undefined && Boolean(v.error));
}

async function call(name: string, args: Args): Promise<unknown> {
  return unpack(await (await tools()).call(name, args));
}

async function good(name: string, args: Args): Promise<unknown> {
  const x = await call(name, args);
  expect(x).toBeDefined();
  expect(failure(x), display(x)).toBe(false);
  return x;
}

async function attempt(name: string, args: Args): Promise<{ value: unknown; thrown: boolean }> {
  try { return { value: await call(name, args), thrown: false }; }
  catch (e: unknown) {
    const s = e instanceof Error ? e.message : String(e);
    if (infra.test(s)) throw e;
    return { value: s, thrown: true };
  }
}

async function bad(name: string, args: Args, reason = errorWords): Promise<void> {
  const r = await attempt(name, args);
  const s = display(r.value);
  expect(s).not.toMatch(infra);
  expect(failure(r.value) || reason.test(s), s).toBe(true);
}

function snap(dir: string): Map<string, string> {
  return new Map(files(dir).map(p => [p, `${sha(p)}:${statSync(p).mtimeMs}`]));
}

function preserved(before: Map<string, string>, dir: string): void {
  const after = snap(dir);
  for (const [p, state] of before) expect(after.get(p), p).toBe(state);
}

async function collision(name: string, args: Args, dir: string): Promise<void> {
  const original = files(dir);
  expect(original.length).toBeGreaterThan(0);
  const old = new Date("2005-02-01T00:00:00Z");
  for (const p of original) utimesSync(p, old, old);
  const before = snap(dir);
  const r = await attempt(name, args);
  if (r.thrown || failure(r.value)) {
    expect(display(r.value)).toMatch(/중복|이미|있습니다|존재|덮어|충돌|기존|exists|duplicate|collision|overwrite|건너/iu);
  }
  preserved(before, dir);
}

function python(script: string, args: string[]): string {
  const r = spawnSync("python", ["-I", "-B", "-X", "utf8", "-c", script, ...args], {
    encoding: "utf8", maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`Independent reader failed\n${r.stderr}`);
  return r.stdout.replace(/^\uFEFF/, "");
}

interface Doc {
  path: string;
  text: string;
  tables: string[][][];
}

const reader = String.raw`
import json, posixpath, sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from urllib.parse import unquote

def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]

def attr(e: ET.Element, name: str) -> str:
    return next((v for k,v in e.attrib.items() if local(k)==name), "")

def nodes(e: ET.Element, name: str) -> list:
    return [n for n in e.iter() if local(n.tag)==name]

def content(e: ET.Element) -> str:
    tag=local(e.tag)
    if tag in ("br","cr","lineBreak"): return "\n"
    if tag=="tab": return "\t"
    if tag=="t":
        return (e.text or "")+"".join(content(c)+(c.tail or "") for c in e)
    value="".join(content(c) for c in e)
    return value+("\n" if tag in ("p","tc") else "")

def resolve_part(base: str, target: str, names: set, root_first: bool=False) -> str:
    target=unquote(target.split("#")[0])
    root=target.lstrip("/")
    relative=posixpath.normpath(posixpath.join(posixpath.dirname(base),target))
    choices=(root,relative) if root_first or target.startswith("/") else (relative,root)
    for part in choices:
        if part in names: return part
    raise ValueError(f"Missing part {base} -> {target}")

def inspect(path: str) -> dict:
    p=Path(path)
    ext=p.suffix.lower()
    result={"path":path,"text":"","tables":[]}
    if ext==".pdf":
        import fitz
        with fitz.open(path) as doc:
            assert doc.is_pdf and not doc.is_repaired and doc.page_count>0, path
            result["text"]="\n".join(page.get_text("text") for page in doc)
        assert result["text"].strip(), f"No PDF text layer: {path}"
        return result
    with ZipFile(path) as z:
        assert z.testzip() is None, path
        names=set(z.namelist())
        assert len(names)==len(z.namelist()), f"Duplicate ZIP entry in {path}"
        xml={k:ET.fromstring(z.read(k)) for k in names
             if k.lower().endswith((".xml",".rels",".hpf"))}
        bodies=[]
        if ext==".hwpx":
            assert z.read("mimetype").strip()==b"application/hwp+zip"
            container=xml["META-INF/container.xml"]
            package=next(attr(n,"full-path") for n in nodes(container,"rootfile")
                         if attr(n,"full-path").endswith(".hpf"))
            hpf=xml[package]
            manifest={attr(n,"id"):resolve_part(package,attr(n,"href"),names,True)
                      for n in nodes(hpf,"item")}
            parts=[manifest[attr(n,"idref")] for n in nodes(hpf,"itemref")]
            assert any(local(xml[k].tag)=="head" for k in manifest.values() if k in xml)
            assert "version.xml" in xml
            bodies=[xml[k] for k in parts if k in xml and local(xml[k].tag)=="sec"]
            assert bodies, f"Empty HWPX spine in {path}"
        else:
            ct=xml["[Content_Types].xml"]
            rel=next(n for n in xml["_rels/.rels"]
                     if attr(n,"Type").endswith("/officeDocument"))
            main=resolve_part("",attr(rel,"Target"),names)
            assert any(attr(n,"PartName").lstrip("/")==main for n in ct), main
            for rp,root in xml.items():
                if not rp.endswith(".rels"): continue
                base="" if rp=="_rels/.rels" else posixpath.join(
                    posixpath.dirname(posixpath.dirname(rp)),
                    posixpath.basename(rp)[:-5])
                for rel in root:
                    if attr(rel,"TargetMode")!="External" and attr(rel,"Target").split("#")[0]:
                        resolve_part(base,attr(rel,"Target"),names)
            if ext==".xlsx":
                from openpyxl import load_workbook
                assert local(xml[main].tag)=="workbook"
                wb=load_workbook(path,read_only=True,data_only=False)
                try:
                    for ws in wb.worksheets:
                        if ws.sheet_state != "visible":
                            continue
                        rows=[["" if c is None else str(c) for c in row]
                              for row in ws.values]
                        result["tables"].append(rows)
                        result["text"]+="\n".join("\t".join(row) for row in rows)+"\n"
                finally:
                    wb.close()
                assert result["tables"] and result["text"].strip()
                return result
            assert ext==".docx" and local(xml[main].tag)=="document"
            bodies=nodes(xml[main],"body")
            assert len(bodies)==1
        result["text"]="\n".join(content(b) for b in bodies)
        for b in bodies:
            for table in nodes(b,"tbl"):
                rows=[[content(cell).rstrip("\n") for cell in row if local(cell.tag)=="tc"]
                      for row in table if local(row.tag)=="tr"]
                if ext==".hwpx":
                    assert len(rows)==int(attr(table,"rowCnt")), path
                    width=int(attr(table,"colCnt"))
                    assert width>0
                    for cell in (c for row in table if local(row.tag)=="tr"
                                 for c in row if local(c.tag)=="tc"):
                        addr=next(iter(nodes(cell,"cellAddr")),None)
                        span=next(iter(nodes(cell,"cellSpan")),None)
                        if addr is not None and span is not None:
                            assert 0<=int(attr(addr,"colAddr"))<width
                            assert int(attr(addr,"colAddr"))+int(attr(span,"colSpan"))<=width
                            assert int(attr(addr,"rowAddr"))+int(attr(span,"rowSpan"))<=len(rows)
                result["tables"].append(rows)
    assert result["text"].strip(), path
    return result

sys.stdout.reconfigure(encoding="utf-8")
print(json.dumps([inspect(p) for p in sys.argv[1:]],ensure_ascii=False))
`;

function docs(dir: string): Doc[] {
  const inputs = files(dir).filter(p => /\.(hwpx|pdf|docx|xlsx)$/iu.test(p));
  if (!inputs.length) return [];
  const result: Doc[] = JSON.parse(python(reader, inputs));
  for (const d of result) clean(d.text);
  return result;
}

function of(ds: Doc[], ext: string): Doc[] {
  return ds.filter(d => extname(d.path).toLowerCase() === `.${ext}`);
}

function matching(ds: Doc[], ext: string, parts: string[]): Doc {
  const doc = of(ds, ext).find(d => parts.every(s => compact(d.text).includes(compact(s))));
  expect(doc, `${ext}: ${parts.map(p => p.slice(0, 35)).join(" / ")}`).toBeDefined();
  ordered(doc!.text, parts);
  return doc!;
}

function only(dir: string, suffix: string): string {
  const found = files(dir).filter(p => p.endsWith(suffix));
  expect(found, suffix).toHaveLength(1);
  return found[0];
}

function docx(path: string, paragraphs: string[], cells: string[][] = []): void {
  const build = String.raw`
import json, sys
from zipfile import ZipFile, ZIP_DEFLATED
from xml.sax.saxutils import escape
p,paragraphs,cells=sys.argv[1],json.loads(sys.argv[2]),json.loads(sys.argv[3])
def para(s: str) -> str:
    ts="<w:br/>".join("<w:t xml:space='preserve'>"+escape(line)+"</w:t>" for line in s.split("\n"))
    return "<w:p><w:r>"+ts+"</w:r></w:p>"
w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
rel="http://schemas.openxmlformats.org/package/2006/relationships"
office="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"
body="".join(para(s) for s in paragraphs)
if cells:
    grid="<w:tblGrid>"+"<w:gridCol w:w='2400'/>"*len(cells[0])+"</w:tblGrid>"
    body+="<w:tbl><w:tblPr/>"+grid+"".join("<w:tr>"+"".join(
        "<w:tc>"+para(s)+"</w:tc>" for s in row)+"</w:tr>" for row in cells)+"</w:tbl>"
with ZipFile(p,"x",ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml","<Types xmlns='http://schemas.openxmlformats.org/package/2006/content-types'><Default Extension='rels' ContentType='application/vnd.openxmlformats-package.relationships+xml'/><Override PartName='/word/document.xml' ContentType='application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'/></Types>")
    z.writestr("_rels/.rels",f"<Relationships xmlns='{rel}'><Relationship Id='r1' Type='{office}' Target='word/document.xml'/></Relationships>")
    z.writestr("word/document.xml",f"<w:document xmlns:w='{w}'><w:body>{body}<w:sectPr/></w:body></w:document>")
`;
  python(build, [path, JSON.stringify(paragraphs), JSON.stringify(cells)]);
}

const meeting = { kind: "정기", number: 1, date: day, noticeDate: "2026-04-10" };
const seats = { worker: 3, employer: 3 };
const attendance = { worker: 3, employer: 3 };
const workplace = { name: shop };
const decision = "합성등을 교체하기로 한다.";
const agenda = [
  {
    title: title1, type: "의결", article: "21-1", inFavor: 6, decision,
    discussion: [
      { side: "근로자위원", summary: speech1 },
      { side: "사용자위원", summary: speech2 },
    ],
  },
  { title: title2, type: "보고", article: "22-1" },
];

function minutes(outDir: string): Args {
  return {
    kind: "minutes", workplace, meeting, seats, attendance, agenda,
    writtenDate: day, outDir, formats, fileBase: "합성회의",
  };
}

async function seed(root: string): Promise<string> {
  const dir = sub(root, "native");
  await good(D, minutes(dir));
  return dir;
}

function records(dir: string, suffix: string): unknown[] {
  return utf(only(dir, suffix)).trimEnd().split(/\r?\n/u).map(s => JSON.parse(s) as unknown);
}

function field(v: unknown, key: string): unknown[] {
  if (Array.isArray(v)) return v.flatMap(x => field(x, key));
  if (!object(v)) return [];
  return Object.entries(v).flatMap(([k, x]) => k === key ? [x] : field(x, key));
}

function agendaId(dir: string): string {
  const v = json(only(dir, ".json"));
  const items = field(v, "agenda").find(Array.isArray);
  expect(Array.isArray(items)).toBe(true);
  const first: unknown = (items as unknown[])[0];
  expect(object(first) && first.title === title1).toBe(true);
  if (!object(first) || typeof first.id !== "string" || !first.id) {
    throw new Error("Structured minutes have no first agenda ID");
  }
  return first.id;
}

const key = "2026-정기-1차";
const action = "합성보관함의 표지를 교체한다.";
function impl(dir: string, id: string, extra: Args = {}): Args {
  return {
    dir, kind: "implementation",
    implementation: { date: day, agendaId: id, status: "진행", content: action, ...extra },
  };
}

function firstLineUnchanged(path: string, before: Buffer): void {
  const after = readFileSync(path);
  expect(after.length).toBeGreaterThan(before.length);
  expect(after.subarray(0, before.length).equals(before)).toBe(true);
}

function proposal(): Args {
  return {
    workplace, meeting: { kind: "정기", number: 1, date: day },
    seats, attendance, writtenDate: day,
    agenda: [{
      title: title1, type: "의결", result: "의결", article: "21-1", inFavor: 6,
      discussion: [{ side: "간사", summary: `합성발언 [[${fake}]]` }],
      decision,
    }],
  };
}

async function readPhase(dir: string, source: string, parts: string[]): Promise<string> {
  const before = snap(dir);
  const digest = sha(source);
  const v = await good(I, { dir, source });
  const values = strings(v);
  expect(values.some(s => s.toLowerCase().includes(digest))).toBe(true);
  ordered(values.join("\n"), parts);
  expect(snap(dir)).toEqual(before);
  expect(sha(source)).toBe(digest);
  return digest;
}

async function imported(root: string) {
  const dir = sub(root, "imported");
  const source = join(root, "합성원문.txt");
  const body = [
    shop, "정기 제1차", day, "정원 근로자 3명 사용자 3명", "출석 근로자 3명 사용자 3명",
    title1, "의결사항 제21조제1호, 찬성 6명", `간사 합성발언 [[${fake}]]`, decision,
  ].join("\n");
  writeFileSync(source, body, { flag: "wx" });
  const digest = await readPhase(dir, source, [shop, day, title1, decision]);
  const args = { dir, source, sourceSha256: digest, proposal: proposal(), fileBase: "합성가져옴" };
  await good(I, args);
  expect(utf(source)).toBe(body);
  expect(sha(source)).toBe(digest);
  return { dir, source, digest, args };
}

function decisionLine(
  v: unknown, label: RegExp, yes: RegExp, no: RegExp, positive: boolean,
): void {
  const candidates = lines(v).flatMap(s => s.split(/\r?\n/u)).filter(s => label.test(s));
  const ok = candidates.some(s => positive ? !no.test(s) && yes.test(s) : no.test(s));
  expect(ok, `Expected ${positive ? "positive" : "negative"} decision\n${display(v)}`).toBe(true);
}

const installLabel = /설치|의무|mandatory|obligat|required|install/iu;
const installYes = /true\b|대상|있음|있습니다|필요|설치해야|의무가?\s*있/iu;
const installNo = /false\b|미대상|비대상|대상.{0,5}아[님니]|면제|제외|없[음습다]|없어|의무.{0,6}아[님니]|불필요/iu;
const voteLabel = /의결|가결|표결|resolution|passed|approved|가부/iu;
const voteYes = /true\b|가결|의결됨|의결\s*성립|의결.{0,3}(가능|충족)|의결되었|통과/iu;
const voteNo = /false\b|부결|미의결|의결되지|의결.{0,3}(불성립|불가)|미충족|미달/iu;

describe(A, () => {
  testCase("A1", async () => {
    const v = await good(A, { headcount: 30, majorityUnion: true, today: day });
    decisionLine(v, installLabel, installYes, installNo, true);
    expect(display(v)).toMatch(/위촉|appoint/iu);
  });
  testCase("A2", async () => {
    decisionLine(await good(A, { headcount: 29, majorityUnion: true, today: day }),
      installLabel, installYes, installNo, false);
  });
  testCase("A3", async () => { await bad(A, { headcount: -1 }); });
});

describe(M, () => {
  const args = {
    kind: "임시", meetingDate: day, noticeDate: "2026-04-10",
    workerSeats: 3, employerSeats: 3, workerPresent: 3, employerPresent: 3, today: day,
  };
  for (const [id, votes] of [["M1", 4], ["M2", 3]] as const) {
    testCase(id, async () => {
      const v = await good(M, { ...args, agenda: [{ type: "의결", article: "21-1", inFavor: votes }] });
      decisionLine(v, voteLabel, voteYes, voteNo, votes === 4);
      if (votes === 3) expect(display(v)).toMatch(/중재|arbitrat/iu);
    });
  }
  testCase("M3", async () => { await bad(M, { ...args, workerSeats: 0 }); });
});

describe(F, () => {
  const base = {
    workplace, headcount: 40, workerMembers: 3, employerMembers: 3,
    majorityUnion: false, concurrentRep: false, formats, writtenDate: day,
  };
  for (const [id, union, count] of [["F1", false, 13], ["F2", true, 10]] as const) {
    testCase(id, async root => {
      const outDir = sub(root, "forms");
      const args = { ...base, majorityUnion: union, outDir };
      await good(F, args);
      const ds = docs(outDir);
      for (const ext of formats) {
        const set = of(ds, ext);
        expect(set).toHaveLength(count);
        matching(ds, ext, [shop]);
        const titles = set.map(d => compact(basename(d.path) + "\n" + d.text.slice(0, 170)));
        for (const form of ["선거관리규정", "선거인명부", "정족수확인서", "당선공고"]) {
          const standAlone = set.some(d => compact(basename(d.path)).includes(form) ||
            compact(d.text).slice(0, 60).includes(form));
          expect(standAlone, form).toBe(!union);
        }
        expect(titles.some(t => t.includes("위촉통지서"))).toBe(union);
      }
      if (!union) await collision(F, args, outDir);
    });
  }
  testCase("F3", async root => {
    const outDir = sub(root, "forms");
    const r = await attempt(F, { ...base, workplace: { name: "" }, outDir });
    expect(display(r.value)).toMatch(/사업장|사업체|workplace|사업장명|빈\s*칸/iu);
    expect(files(outDir)).toEqual([]);
  });
  testCase("F4", async root => {
    const outDir = sub(root, "forms");
    const r = await attempt(F, { ...base, employerMembers: 4, outDir });
    expect(display(r.value)).not.toMatch(infra);
    expect(files(outDir)).toEqual([]);
  });
});

describe(D, () => {
  testCase("D1", async root => {
    const dir = await seed(root);
    const ds = docs(dir);
    for (const ext of formats) {
      expect(of(ds, ext).length).toBeGreaterThanOrEqual(2);
      const detail = matching(ds, ext, [title1, speech1, speech2, decision]);
      ordered(detail.text, [title1, title2]);
    }
    const v = json(only(dir, ".json"));
    ordered(strings(v).join("\n"), [title1, title2], false);
    expect(strings(v)).toEqual(expect.arrayContaining([speech1, speech2, decision]));
    expect(agendaId(dir)).not.toBe("");
    clean(display(v));
    await collision(D, minutes(dir), dir);
  });
  testCase("D2", async root => {
    const outDir = sub(root, "materials");
    const long = "가".repeat(1995) + "끝문장확인";
    expect(long.length).toBe(2000);
    const second = '둘째 줄 漢字 Ａ "끝"';
    const result = await good(D, {
      ...minutes(outDir), kind: "materials", formats: ["hwpx", "pdf"],
      agenda: [{ title: title1, type: "협의", background: long, issues: `${special}\n${second}` }],
    });

    expect(files(outDir).filter(p => extname(p).toLowerCase() === ".pdf")).toHaveLength(0);
    const skipped = field(result, "skipped").flatMap(value => Array.isArray(value) ? value : [value]);
    const glyphReason = /글꼴|폰트|글리프|한자|이모지|font|glyph|unsupported.{0,24}(?:character|code\s*point)|(?:글자|문자).{0,24}(?:지원|표현|표시|출력)|(?:지원|표현|표시|출력).{0,24}(?:글자|문자)/iu;
    expect(skipped.some(entry => {
      const message = display(entry);
      return /pdf/iu.test(message) && glyphReason.test(message);
    }), `Expected the PDF omission and its character or font reason in skipped\n${display(skipped)}`).toBe(true);

    const doc = matching(docs(outDir), "hwpx", [title1, long, special, second]);
    expect(doc.tables.flat(2).some(cell => cell.split(/\r?\n/u).some((line, i, all) =>
      compact(line).includes(compact(special)) &&
      all.slice(i + 1).some(next => compact(next).includes(compact(second)))))).toBe(true);
  });
  testCase("D3", async root => {
    const outDir = sub(root, "notice");
    const r = await attempt(D, {
      ...minutes(outDir), kind: "notice", meeting: { ...meeting, noticeDate: "2026-04-19" },
    });
    expect(display(r.value)).toMatch(/통보|통지|기한|늦|notice/iu);
    for (const d of docs(outDir)) {
      expect(compact(basename(d.path) + d.text.slice(0, 90))).not.toMatch(/소집통[보지]서/u);
    }
  });
  testCase("D4", async root => {
    const outDir = sub(root, "invalid");
    await bad(D, { ...minutes(outDir), agenda: [] });
    expect(files(outDir)).toEqual([]);
  });
  testCase("D5", async root => {
    const outDir = sub(root, "materials-pdf");
    const background = "창고 2곳의 조명을 점검했다.";
    const first = "1. 교체 수량은 12개다.";
    const second = "2. 설치 위치는 3층이다.";
    await good(D, {
      ...minutes(outDir), kind: "materials", formats: ["pdf"],
      agenda: [{ title: title1, type: "협의", background, issues: `${first}\n${second}` }],
    });
    matching(docs(outDir), "pdf", [title1, background, first, second]);
  });
});

describe(E, () => {
  const names = ["합성후보가", "합성후보나", "합성후보다", "합성후보라"];
  const candidates = names.map((name, i) => ({ name, votes: 6 - i, elected: i < 3 }));
  const base = { workplace, seats: 3, candidates, candidateCount: 4, majorityUnion: false };
  testCase("E1", async root => {
    const outDir = sub(root, "election");
    const args = {
      ...base, docs: ["04_후보자공고", "05_투표용지"], formats, writtenDate: day, outDir,
    };
    await good(E, args);
    const ds = docs(outDir);
    for (const ext of formats) {
      expect(of(ds, ext)).toHaveLength(2);
      for (const d of of(ds, ext)) ordered(d.text, names);
    }
    await collision(E, args, outDir);
  });
  for (const [id, date] of [["E2", "2022-12-10"], ["E3", "2022-12-11"]] as const) {
    testCase(id, async root => {
      const outDir = sub(root, "boundary");
      const r = await attempt(E, {
        ...base, candidates: names.map((name, i) => ({ name, votes: [6, 4, 3, 2][i], elected: i < 3 })),
        result: { electors: 30, voters: 15 }, dates: { vote: date, winnerNotice: date },
        writtenDate: date, docs: ["06_개표록", "07_당선공고"], formats: ["hwpx"], outDir,
      });
      const ds = docs(outDir);
      const msg = display(r.value);
      expect(msg).not.toMatch(infra);
      if (id === "E2" && /역사.{0,12}미지원|과거.{0,12}미지원|현행.{0,16}만.{0,8}(지원|적용|제공)|시행\s*전.{0,12}(지원하지|지원\s*안)/u.test(msg)) return;
      const count = matching(ds, "hwpx", ["개표"]);
      if (id === "E3") {
        expect(of(ds, "hwpx")).toHaveLength(1);
        expect(compact(count.text)).toMatch(/과반|정족수|참여/u);
        expect(compact(count.text + msg)).toMatch(/미달|미충족|부족|못미|미성립|불성립|충족하지|참여하지않/u);
      } else {
        const statement = compact(count.text + "\n" + msg);
        expect(statement).not.toMatch(/(?:과반수?(?:참여|투표)|참여(?:율|정족수)).{0,25}(?:미달|미충족|미성립|충족하지|못미).{0,65}(?:당선공고.{0,15}(?:생략|제외|미생성|만들지)|선거.{0,10}(?:무효|불성립))/u);
        expect(statement).not.toMatch(/(?:당선공고.{0,20}(?:생략|제외|미생성|만들지)).{0,45}과반.{0,15}(?:미달|미충족|부족)/u);
      }
    });
  }
  testCase("E4", async root => {
    const outDir = sub(root, "union");
    const r = await attempt(E, { ...base, majorityUnion: true, formats, outDir });
    expect(display(r.value)).not.toMatch(infra);
    expect(files(outDir)).toEqual([]);
  });
});

describe(R, () => {
  for (const [id, n] of [["R1", 8], ["R2", 19]] as const) {
    testCase(id, async () => {
      const prefix = id === "R1" ? "" : `제1조(부속 설명)\n${"합성자료를 보관한다. ".repeat(7000)}\n`;
      const text = `${prefix}제${n}조(정기회의)\n정기회의는 12개월마다 개최한다.`;
      const v = await good(R, { text, workplaceName: shop });
      const candidates: unknown[] = [];
      function collect(x: unknown): void {
        if (Array.isArray(x)) { x.forEach(collect); return; }
        if (object(x)) {
          candidates.push(x);
          Object.values(x).forEach(collect);
        } else if (typeof x === "string") {
          candidates.push(...x.split(/\n\s*\n/u));
        }
      }
      collect(v);
      expect(candidates.some(x => {
        const s = compact(display(x));
        if (s.length > 2500) return false;
        return s.includes(`제${n}조`) && /제12조/u.test(s) &&
          /필수/u.test(s) && /3개월|삼개월/u.test(s);
      }), "No localized finding with grade, article and correction").toBe(true);
    });
  }
  testCase("R3", async () => { await bad(R, { workplaceName: shop }); });
});

describe(H, () => {
  testCase("H1", async root => {
    const dir = await seed(root);
    const id = agendaId(dir);
    await good(H, impl(dir, id));
    const log = only(dir, "_이행기록.jsonl");
    const before = readFileSync(log);
    const first = records(dir, "_이행기록.jsonl");
    expect(first).toHaveLength(1);
    expect(strings(first[0])).toEqual(expect.arrayContaining([id, day, "진행", action]));
    const seq = field(first[0], "seq")[0];
    expect(typeof seq).toBe("number");
    await good(H, impl(dir, id, { corrects: seq, status: "보류", content: special }));
    firstLineUnchanged(log, before);
    const all = records(dir, "_이행기록.jsonl");
    expect(all).toHaveLength(2);
    expect(field(all[1], "corrects")).toContain(seq);
    expect(strings(all[1])).toEqual(expect.arrayContaining([id, "보류", special]));
  });
  testCase("H2", async root => {
    const dir = await seed(root);
    const path = files(dir).find(p => p.endsWith(".pdf"));
    if (!path) throw new Error("Missing minutes PDF");
    const digest = sha(path);
    await good(H, { dir, kind: "minutes", minutes: { meetingKey: key, stage: "서명 완료", date: day, path } });
    const rows = records(dir, "_회의록이력.jsonl");
    expect(rows).toHaveLength(1);
    expect(strings(rows)).toEqual(expect.arrayContaining([key, day, "서명 완료"]));
    expect(display(rows).toLowerCase()).toContain(digest);
    expect(sha(path)).toBe(digest);
  });
  testCase("H3", async root => {
    const dir = sub(root, "history");
    const caseId = "G-QA-001";
    await good(H, { dir, kind: "grievance", grievance: { caseId, stage: "청취", date: day, category: "임금" } });
    const log = only(dir, "_고충대장.jsonl");
    const before = readFileSync(log);
    await good(H, { dir, kind: "grievance", grievance: { caseId, stage: "통보", date: "2026-04-22" } });
    firstLineUnchanged(log, before);
    const rows = records(dir, "_고충대장.jsonl");
    expect(rows).toHaveLength(2);
    expect(strings(rows[0])).toEqual(expect.arrayContaining([caseId, day, "청취", "임금"]));
    expect(strings(rows[1])).toEqual(expect.arrayContaining([caseId, "2026-04-22", "통보"]));
  });
  testCase("H4", async root => {
    const dir = await seed(root);
    const before = snap(dir);
    await bad(H, impl(dir, agendaId(dir), { status: "합성오류값" }));
    expect(snap(dir)).toEqual(before);
  });
});

function markdown(dir: string): { path: string; body: string }[] {
  return files(dir).filter(p => p.endsWith(".md")).map(path => {
    const body = utf(path);
    clean(body);
    return { path, body };
  });
}

function nodeFiles(dir: string) {
  return markdown(dir).filter(f => /^---[ \t]*\r?\n/u.test(f.body) &&
    !/^_(대시보드|회의록대장)/u.test(basename(f.path)));
}

function links(body: string): string[] {
  return Array.from(body.matchAll(/(?<!\\)\[\[([^\]\n]+)\]\]/gu), m =>
    m[1].split("|")[0].split("#")[0].replace(/\.md$/iu, "").split("/").pop() ?? "");
}

function agendaConnected(dir: string): boolean {
  const nodes = nodeFiles(dir);
  const tagged = nodes.filter(f => {
    const front = f.body.split(/\r?\n---/u)[0];
    return /(?:^|\n)type:\s*["']?(?:안건|agenda)\b/iu.test(front) ||
      /(?:^|\n)type:\s*["']?안건/u.test(front);
  }).filter(f => compact(f.body + basename(f.path)).includes(compact(title1)));
  return tagged.some(f => {
    const stem = basename(f.path, ".md");
    const targets = new Set(nodes.filter(n => n.path !== f.path).map(n => basename(n.path, ".md")));
    return links(f.body).some(t => targets.has(t)) ||
      nodes.some(n => n.path !== f.path && links(n.body).includes(stem));
  });
}

describe(V, () => {
  testCase("V1", async root => {
    const dir = await seed(root);
    const id = agendaId(dir);
    await good(H, impl(dir, id));
    await good(H, {
      dir, kind: "grievance",
      grievance: { caseId: "G-QA-001", stage: "청취", date: day, category: "임금" },
    });
    const before = snap(dir);
    const outDir = sub(root, "vault");
    const args = { dir, outDir, today: day };
    await good(V, args);
    const md = markdown(outDir);
    expect(utf(only(outDir, "_대시보드.md")).trim()).not.toBe("");
    const ledger = utf(only(outDir, "_회의록대장.md"));
    const book = docs(outDir).find(d => d.path.endsWith("_회의록대장.xlsx"));
    expect(book).toBeDefined();
    for (const body of [ledger, book!.text]) {
      expect(body).toMatch(/2026\s*[-./년]\s*0?4\s*[-./월]\s*20/u);
    }
    expect(book!.tables.some(t => t.length >= 2 && t.some(row => row.length >= 4))).toBe(true);
    for (const term of [id, title1, title2, action]) {
      expect(md.some(f => compact(f.body).includes(compact(term))), term).toBe(true);
    }

    const nodes = nodeFiles(outDir);
    expect(nodes.length).toBeGreaterThan(0);
    const aliases = new Map([
      ["meeting", "회의"], ["agenda", "안건"],
      ["implementation", "이행"], ["grievance", "고충"],
    ]);
    const seen = new Set<string>();
    for (const f of nodes) {
      const front = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(f.body)?.[1];
      if (front === undefined) throw new Error(`Missing front matter in ${f.path}`);
      const rawType = /^type:[ \t]*([^\r\n]*)/mu.exec(front)?.[1]
        .replace(/[ \t]+#.*$/u, "").trim().replace(/^["']|["']$/gu, "").toLowerCase();
      if (!rawType) throw new Error(`Missing node type in ${f.path}`);
      const kind = aliases.get(rawType) ?? rawType;
      seen.add(kind);
      expect(front, f.path).toMatch(/^id:/mu);
      if (kind === "회의" || kind === "안건") {
        expect(front, f.path).toMatch(/^date:/mu);
      }
      if (kind === "회의" || kind === "이행" || kind === "고충") {
        expect(front, f.path).toMatch(/^status:/mu);
      }
    }
    for (const kind of ["회의", "안건", "이행", "고충"]) {
      expect(seen.has(kind), `Missing seeded node type ${kind}`).toBe(true);
    }
    expect(agendaConnected(outDir)).toBe(true);
    await collision(V, args, outDir);
    expect(snap(dir)).toEqual(before);
  });
  testCase("V2", async root => {
    const { dir } = await imported(root);
    const before = sub(root, "before");
    const after = sub(root, "after");
    await good(V, { dir, outDir: before, today: day });
    only(before, "_대시보드.md");
    expect(agendaConnected(before)).toBe(false);
    await good(H, { dir, kind: "minutes", minutes: { meetingKey: key, stage: "가져옴 확인", date: day } });
    await good(V, { dir, outDir: after, today: day });
    expect(agendaConnected(after)).toBe(true);
    for (const dirName of [before, after]) {
      for (const f of markdown(dirName)) expect(links(f.body)).not.toContain(fake);
      docs(dirName);
    }
  });
  testCase("V3", async root => {
    const dir = sub(root, "source");
    const outDir = sub(root, "vault");
    await bad(V, { dir, outDir, today: 123 });
    expect(files(outDir)).toEqual([]);
  });
});

describe(I, () => {
  testCase("I1", async root => {
    const native = await seed(root);
    const ds = docs(native);
    const dir = sub(root, "read");
    for (const ext of formats) {
      const detail = matching(ds, ext, [title1, speech1, speech2, decision]);
      await readPhase(dir, detail.path, [title1, speech1, speech2, decision]);
      expect(compact(detail.text)).toContain(compact(title2));
      const v = await good(I, { dir, source: detail.path });
      ordered(strings(v).join("\n"), [title1, title2]);
      expect(files(dir)).toEqual([]);
    }
  });
  testCase("I2", async root => {
    const { dir, source, digest, args } = await imported(root);
    const v = json(only(dir, ".json"));
    const values = strings(v);
    expect(values).toEqual(expect.arrayContaining([shop, title1, decision, day]));
    expect(display(v).toLowerCase()).toContain(digest);
    expect(display(v)).toMatch(/확인\s*전|미확인|unverified|pending|(?:verified|confirmed)\s+false/iu);
    clean(display(v));
    await collision(I, args, dir);
    expect(sha(source)).toBe(digest);
  });
  testCase("I3", async root => {
    const dir = sub(root, "read");
    const source = join(root, "source.txt");
    const text = `${shop}\n정기 1차\n${day}\n${title1}\n${decision}`;
    writeFileSync(source, text, { flag: "wx" });
    const digest = await readPhase(dir, source, [day, title1]);
    const changed = `${text}\n합성 정정 문장`;
    writeFileSync(source, changed);
    await bad(I, { dir, source, sourceSha256: digest, proposal: proposal() },
      /해시|원본.{0,15}(변경|바뀌)|sha|hash|mismatch/iu);
    expect(files(dir)).toEqual([]);
    expect(utf(source)).toBe(changed);
  });
  testCase("I4", async root => {
    const dir = sub(root, "read");
    const source = join(root, "table.docx");
    const second = "합성 둘째 줄";
    docx(source, [shop, day], [[`${special}\n${second}`, title2]]);
    const independent: Doc[] = JSON.parse(python(reader, [source]));
    expect(independent[0].tables).toEqual([[[`${special}\n${second}`, title2]]]);
    await readPhase(dir, source, [shop, day, special, second, title2]);
  });
});

function pairRows(ds: Doc[], pairs: [string, string][]): void {
  for (const d of ds) {
    const rows = d.tables.flat();
    const matches = rows.filter(row => pairs.some(([a, b]) =>
      row.some(c => compact(c).includes(compact(a)) || compact(c).includes(compact(b)))));
    expect(matches, d.path).toHaveLength(pairs.length);
    let columns: [number, number] | undefined;
    pairs.forEach(([oldText, newText], i) => {
      const row = matches[i];
      const left = row.findIndex(c => compact(c).includes(compact(oldText)));
      const right = row.findIndex(c => compact(c).includes(compact(newText)));
      expect(left, d.path).toBeGreaterThanOrEqual(0);
      expect(right, d.path).toBe(left + 1);
      if (columns) expect([left, right]).toEqual(columns);
      columns = [left, right];
      expect(row.filter(c => c.trim())).toHaveLength(2);
    });
  }
}

function markdownPairs(v: unknown, pairs: [string, string][]): void {
  const tables = strings(v).filter(s => s.includes("|"));
  expect(tables.some(s => {
    const rows = s.split(/\r?\n/u).filter(line => line.includes("|"));
    let prev = -1;
    for (const [a, b] of pairs) {
      const i = rows.findIndex((row, idx) => {
        if (idx <= prev) return false;
        const cells = row.split("|").map(c =>
          compact(c.replace(/<\/?u>|__|\*\*/giu, "").replace(/&lt;/gu, "<")
            .replace(/&gt;/gu, ">").replace(/&quot;/gu, '"').replace(/&amp;/gu, "&")));
        return cells.some((cell, col) => cell.includes(compact(a)) &&
          cells[col + 1]?.includes(compact(b)));
      });
      if (i < 0) return false;
      prev = i;
    }
    return true;
  }), "Missing ordered Markdown comparison rows").toBe(true);
}

describe(C, () => {
  testCase("C1", async root => {
    const outDir = sub(root, "comparison");
    const pairs: [string, string][] = [
      ["새벽칸", "저녁칸"], ['한자庫 & <원> "Ａ"', '한자庫 & <신> "Ｂ"'],
    ];
    const text = (side: number): string => [
      `제1조(보관)\n합성 표지는 ${pairs[0][side]}에 둔다.`,
      `제2조(분류)\n합성 분류는 ${pairs[1][side]}를 사용한다.`,
    ].join("\n");
    const args = {
      currentText: text(0), amendedText: text(1), workplaceName: shop,
      outDir, fileBase: "합성대비", formats: ["docx", "hwpx", "xlsx"],
    };
    const v = await good(C, args);
    markdownPairs(v, pairs);
    const ds = docs(outDir);
    for (const ext of args.formats) expect(of(ds, ext)).toHaveLength(1);
    pairRows(ds, pairs);
    for (const d of ds) {
      ordered(d.text, ["합성 표지는 새벽칸에 둔다.", "합성 표지는 저녁칸에 둔다."]);
      ordered(d.text, [`합성 분류는 ${pairs[1][0]}를 사용한다.`, `합성 분류는 ${pairs[1][1]}를 사용한다.`]);
    }
    await collision(C, args, outDir);
  });
  testCase("C2", async root => {
    const currentFile = join(root, "현행.docx");
    const amendedFile = join(root, "개정.docx");
    const same = "① 합성 표지를 보관한다.";
    const a = "합성 청색 창고";
    const b = "합성 녹색 창고";
    docx(currentFile, ["제1조(표지)", same, `② ${a}를 사용한다.`]);
    docx(amendedFile, ["제1조(표지)", same, `② ${b}를 사용한다.`]);
    const before = [sha(currentFile), sha(amendedFile)];
    const inputs: Doc[] = JSON.parse(python(reader, [currentFile, amendedFile]));
    ordered(inputs[0].text, [same, a]);
    ordered(inputs[1].text, [same, b]);
    const outDir = sub(root, "comparison");
    const v = await good(C, { currentFile, amendedFile, outDir, formats: ["docx", "hwpx"] });
    markdownPairs(v, [[a, b]]);
    const ds = docs(outDir);
    for (const ext of ["docx", "hwpx"]) expect(of(ds, ext)).toHaveLength(1);
    pairRows(ds, [[a, b]]);
    for (const d of ds) {
      expect(compact(d.text)).toContain("(생략)");
      expect(compact(d.text)).toContain("(현행과같음)");
    }
    expect([sha(currentFile), sha(amendedFile)]).toEqual(before);
  });
  testCase("C3", async root => {
    const outDir = sub(root, "comparison");
    await bad(C, { currentText: "제1조(목적)\n합성 문장.", outDir },
      /개정|amended|양쪽|둘 다|필요|required/iu);
    expect(files(outDir)).toEqual([]);
  });
});

describe("공개 목록", () => {
  it("시험 대상 10개와 tools.json의 이름이 일치한다", () => {
    const catalog: unknown = JSON.parse(utf(resolve(here, "tools.json")));
    if (!Array.isArray(catalog)) throw new Error("Expected an array in tools.json");
    const names = catalog.map((item: unknown) => object(item) ? item.name : undefined);
    expect(names.sort()).toEqual([A, M, F, D, E, R, H, V, I, C].sort());
  });
});
// END OF FILE
```

| 사례 | 변경한 판정 |
|---|---|
| C1 | 엑셀의 표와 본문을 `sheet_state === "visible"`인 시트에서만 읽는다. 보이는 변경 조문이 정확히 2행인지, 각 행의 현행·개정 문구가 인접한 열에 순서대로 있는지 검사한다. |
| D2 | 두 형식을 함께 요청한다. HWPX에서 2,000자 배경과 특수문자·셀 안 줄바꿈을 확인한다. PDF 파일이 0개이고 `skipped`의 해당 항목에 글꼴 또는 문자 관련 사유가 있는지 검사한다. |
| D5 추가 | 한글·숫자·마침표로 회의자료를 작성한다. 생성된 PDF의 글자층에서 안건 제목, 배경, 두 쟁점 문장의 내용과 순서를 확인한다. |
| V1 | 모든 노드에 `type`·`id`, 회의·안건에 `date`, 회의·이행·고충에 `status`를 요구한다. 고충 기록을 입력에 추가해 고충 노드의 검사도 실제로 수행하도록 했다. |

전체 시험은 **37건**이다. 작업 폴더가 읽기 전용이어서 `result.md` 저장과 시험 실행은 수행하지 못했다.