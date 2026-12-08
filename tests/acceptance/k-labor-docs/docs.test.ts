import { afterAll, expect, it } from "vitest"
import {
  existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { spawnSync } from "node:child_process"
import { tools } from "./public-call"

type Args = Record<string, unknown>
type Reply = Awaited<ReturnType<ReturnType<typeof tools>["call"]>>
type Kind = "hwpx" | "docx" | "pptx"
type Matrix = string[][]
type View = {
  texts: string[]
  notes: string[]
  ratio: number
  header: string
  tables: Matrix[][]
}
type Row = {
  title: string
  first: string
  last: string
  cells: Matrix
  markdown: string
}

const here = dirname(fileURLToPath(import.meta.url))
const counts = new Map<string, number>()
const ids = new Set<string>()
const special = '合成 ＡＢＣ 🙂 & < > " 끝'
const long = Array.from({ length: 420 }, (_, i) => `마디${i}界`).join(" ")
const byteLimit = 46_080
const badBytes = Buffer.from("SYNTHETIC.PLAIN.FILE", "ascii")

function qa(
  name: string, id: string, action: (dir: string) => Promise<void>,
): void {
  if (ids.has(id)) throw new Error(`Duplicate case ${id}`)
  ids.add(id)
  counts.set(name, (counts.get(name) ?? 0) + 1)
  it(`${id} ${name}`, async () => {
    const dir = mkdtempSync(join(here, "docs-qa-"))
    try {
      await action(dir)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)
}

afterAll(() => {
  const catalog = JSON.parse(readFileSync(join(here, "tools.json"), "utf8")) as
    Array<{ name: string }>
  expect([...counts.keys()].sort()).toEqual(catalog.map(x => x.name).sort())
  for (const n of counts.values()) {
    expect(n).toBeGreaterThanOrEqual(3)
    expect(n).toBeLessThanOrEqual(5)
  }
  expect(ids.size).toBe(80)
})

const py = String.raw`
import base64, hashlib, io, json, math, posixpath, sys, zipfile
from urllib.parse import unquote
from xml.etree import ElementTree as E

def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")

def tag(e: E.Element) -> str:
    return e.tag.rsplit("}", 1)[-1]

def nodes(e: E.Element, name: str) -> list:
    return [n for n in e.iter() if tag(n) == name]

def children(e: E.Element, name: str) -> list:
    return [n for n in e if tag(n) == name]

def single(seq):
    vals = list(seq)
    assert len(vals) == 1, f"Expected one item, got {len(vals)}"
    return vals[0]

def prose(root: E.Element) -> str:
    def visit(e: E.Element) -> str:
        k = tag(e)
        if k == "t":
            return (e.text or "") + "".join(visit(c) + (c.tail or "") for c in e)
        if k in ("br", "cr", "lineBreak"):
            return "\n"
        if k == "tab":
            return "\t"
        return "".join(visit(c) for c in e) + ("\n" if k == "p" else "")
    return visit(root).strip("\n")

def table(root: E.Element) -> list:
    return [[prose(c) for c in children(row, "tc")] for row in children(root, "tr")]

def inspect(blob: bytes, kind: str) -> dict:
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        names = z.namelist()
        assert len(names) == len(set(names)), "Duplicate ZIP entry"
        assert z.testzip() is None, "ZIP CRC failure"
        xml = {n:E.fromstring(z.read(n)) for n in names
               if n.lower().endswith((".xml",".rels",".hpf"))}

        def rels(part: str) -> dict:
            folder, filename = posixpath.split(part)
            key = posixpath.join(folder, "_rels", filename + ".rels")
            if key not in xml:
                return {}
            out = {}
            for r in xml[key]:
                if r.get("TargetMode") == "External":
                    continue
                t = unquote(r.attrib["Target"].split("#",1)[0])
                target = posixpath.normpath(posixpath.join(folder,t)).lstrip("/") if t else part
                assert target in names, f"Missing relationship target {target}"
                rid = r.attrib["Id"]
                assert rid not in out, f"Duplicate relationship {rid}"
                out[rid] = (r.attrib["Type"].rsplit("/",1)[-1],target)
            return out

        header = ""
        ratio = 0
        notes = []
        if kind == "hwpx":
            assert z.read("mimetype") == b"application/hwp+zip"
            assert "META-INF/container.xml" in xml
            hpf = xml["Contents/content.hpf"]
            header = hashlib.sha256(z.read("Contents/header.xml")).hexdigest()
            assert tag(xml["Contents/header.xml"]) == "head"
            manifest = {e.attrib["id"]:e.attrib["href"] for e in nodes(hpf,"item")}
            parts = []
            for ref in nodes(hpf,"itemref"):
                raw = manifest[ref.attrib["idref"]]
                target = raw if raw in names else posixpath.normpath(posixpath.join("Contents",raw))
                assert target in names, f"Missing spine part {target}"
                if target in xml and tag(xml[target]) == "sec":
                    parts.append(xml[target])
            assert parts, "No section in HWPX spine"
        else:
            assert tag(xml["[Content_Types].xml"]) == "Types"
            main = single(v for k,v in rels("").values() if k == "officeDocument")
            for key in xml:
                if key.endswith(".rels") and key != "_rels/.rels":
                    folder, filename = key.rsplit("/",1)
                    if posixpath.basename(folder) == "_rels":
                        rels(posixpath.join(posixpath.dirname(folder),filename[:-5]))
            root = xml[main]
            if kind == "docx":
                assert tag(root) == "document"
                parts = [single(children(root,"body"))]
            else:
                assert tag(root) == "presentation"
                size = single(children(root,"sldSz"))
                ratio = int(size.attrib["cx"])/int(size.attrib["cy"])
                parts = []
                links = rels(main)
                for s in children(single(children(root,"sldIdLst")), "sldId"):
                    rid = single(v for k,v in s.attrib.items() if k.endswith("}id"))
                    typ, slide = links[rid]
                    assert typ == "slide" and tag(xml[slide]) == "sld"
                    parts.append(xml[slide])
                    notes.append("\n".join(prose(xml[v]) for k,v in rels(slide).values()
                                           if k == "notesSlide"))
                assert parts, "No slide in presentation order"
        return dict(texts=[prose(p) for p in parts], notes=notes, ratio=ratio,
                    header=header, tables=[[table(t) for t in nodes(p,"tbl")] for p in parts])

def dispatch(q: dict):
    op = q["op"]
    if op == "inspect":
        return inspect(base64.b64decode(q["data"],validate=True),q["kind"])
    if op == "word":
        from docx import Document
        d = Document()
        for text in q["before"]:
            d.add_paragraph(text)
        if q["rows"]:
            t = d.add_table(rows=len(q["rows"]),cols=len(q["rows"][0]))
            for i,row in enumerate(q["rows"]):
                for j,value in enumerate(row):
                    t.cell(i,j).text = value
        for text in q["after"]:
            d.add_paragraph(text)
        buf = io.BytesIO()
        d.save(buf)
        return b64(buf.getvalue())
    if op == "slides":
        from pptx import Presentation
        from pptx.util import Inches
        d = Presentation()
        for i,title in enumerate(q["titles"]):
            s = d.slides.add_slide(d.slide_layouts[6])
            s.shapes.add_textbox(Inches(1),Inches(1),Inches(8),Inches(1)).text = title
            if i == 0:
                rows = q["rows"]
                t = s.shapes.add_table(len(rows),len(rows[0]),Inches(1),Inches(3),
                                       Inches(8),Inches(2)).table
                for r,row in enumerate(rows):
                    for c,value in enumerate(row):
                        t.cell(r,c).text = value
            s.notes_slide.notes_text_frame.text = q["notes"][i]
        buf = io.BytesIO()
        d.save(buf)
        return b64(buf.getvalue())
    if op == "pdf":
        import pymupdf as fitz
        with fitz.open() as d:
            for i,line in enumerate(q["lines"]):
                p = d.new_page(width=440,height=600)
                p.insert_text((46,300),line)
                if i == 0:
                    p.set_rotation(q.get("rotate",0))
            return b64(d.tobytes())
    if op == "verifyPdf":
        import pymupdf as fitz
        def raster(p):
            return p.get_pixmap(colorspace=fitz.csGRAY,alpha=False)
        with fitz.open(stream=base64.b64decode(q["src"]),filetype="pdf") as a, \
             fitz.open(stream=base64.b64decode(q["dst"]),filetype="pdf") as b:
            assert not b.is_repaired and len(a) == len(b) == len(q["lines"])
            for i,(x,y) in enumerate(zip(a,b)):
                assert x.get_text().strip() == y.get_text().strip() == q["lines"][i]
                dx = 34*72/25.4 if i == 0 and q["pad"] else 0
                assert abs(y.rect.width-x.rect.width-dx) < 1
                assert abs(y.rect.height-x.rect.height) < 0.1
                first,last = raster(x),raster(y)
                if i:
                    assert x.rect == y.rect and first.samples == last.samples
                else:
                    pixels = last.samples
                    coords = [(j%last.width,j//last.width) for j,v in enumerate(pixels)
                              if v < 220 and j//last.width < 240]
                    assert len(coords) > 40, "No ink in initially blank stamp region"
                    xs,ys = zip(*coords)
                    if q["pad"]:
                        assert max(xs) < math.ceil(dx), "Stamp outside new left margin"
                    else:
                        assert min(xs) > last.width/2, "Stamp outside right side"
                        cut = last.width*240
                        assert first.samples[cut:] == last.samples[cut:]
                    assert max(ys) < last.height/2
            return True
    raise ValueError(f"Unknown fixture operation {op}")

print(json.dumps(dispatch(json.load(sys.stdin)),ensure_ascii=True))
`

function oracle<T>(q: Args): T {
  const r = spawnSync("python", ["-I", "-B", "-X", "utf8", "-c", py], {
    input: JSON.stringify(q), encoding: "utf8", maxBuffer: 48 * 1024 * 1024,
    timeout: 45_000, windowsHide: true,
  })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(`Independent parser failed\n${r.stderr}`)
  return JSON.parse(r.stdout) as T
}

function inspect(data: Buffer, kind: Kind): View {
  return oracle<View>({ op: "inspect", data: data.toString("base64"), kind })
}

function fixture(q: Args): Buffer {
  return Buffer.from(oracle<string>(q), "base64")
}

function strings(v: unknown): string[] {
  if (typeof v === "string") return [v]
  if (v === null || typeof v !== "object") return []
  return Object.values(v).flatMap(strings)
}

function arrays(v: unknown): unknown[][] {
  if (v === null || typeof v !== "object") return []
  const nested = Object.values(v).flatMap(arrays)
  return Array.isArray(v) ? [v, ...nested] : nested
}

function ordered(text: string, values: string[]): void {
  let cursor = 0
  for (const value of values) {
    const at = text.indexOf(value, cursor)
    expect(at, `Missing or out of order: ${value.slice(0, 75)}`)
      .toBeGreaterThanOrEqual(0)
    cursor = at + value.length
  }
}

function clean(text: string): void {
  expect(text).not.toMatch(/\{\{[^{}]*\}\}|입력하세요/u)
}

function success(r: Reply): void {
  expect(r.isError, r.text.slice(0, 400)).toBe(false)
  expect(r.data.ok, r.text.slice(0, 400)).not.toBe(false)
  expect(r.data.incomplete).not.toBe(true)
}

function refused(r: Reply): void {
  const error = r.data.error
  expect(r.isError || r.data.ok === false || Boolean(error),
    `Missing public failure signal: ${r.text.slice(0, 400)}`).toBe(true)
}

function bytesOf(r: Reply): Buffer {
  success(r)
  const hits = strings(r.data).filter(s =>
    s.startsWith("UEsD") && s.length % 4 === 0 && /^[A-Za-z0-9+/]+=*$/u.test(s))
  const distinct = [...new Set(hits)]
  expect(distinct).toHaveLength(1)
  const result = Buffer.from(distinct[0], "base64")
  expect(result.toString("base64")).toBe(distinct[0])
  return result
}

async function collision(name: string, args: Args, path: string): Promise<void> {
  const sentinel = Buffer.from("QA EXISTING OUTPUT\r\n\u0000END", "utf8")
  writeFileSync(path, sentinel, { flag: "wx" })
  await tools().call(name, args)
  expect(readFileSync(path)).toEqual(sentinel)
}

function row(edge: boolean, fromMarkdown = false): Row {
  const title = "합성 문서 제목"
  const marker = fromMarkdown ? `"인용" ${special}` : special
  const first = edge ? `문단시작 ${long} ${marker} 문단종료` : "가상 첫 문장이 열립니다."
  const last = "가상 마지막 문장이 닫힙니다."
  const cells = [
    ["합성 항목", "합성 내용"],
    ["가상 왼쪽", edge ? "가상 윗줄\n가상 아랫줄" : "가상 오른쪽"],
  ]
  const markdown = [
    `# ${title}`, "", first, "",
    `| ${cells[0].join(" | ")} |`, "| --- | --- |",
    `| ${cells[1].join(" | ").replace("\n", "<br>")} |`, "", last,
  ].join("\n")
  const expected = fromMarkdown ? first.replace(/"([^"]*)"/gu, "“$1”").replace(/"/gu, "“") : first
  return { title, first: expected, last, cells, markdown }
}

function verifyRow(v: View, f: Row): void {
  const text = v.texts.join("\n")
  clean(text)
  ordered(text, [f.title, f.first, ...f.cells.flat(), f.last])
  expect(v.tables.flat()).toEqual([f.cells])
}

const W = "make_hwpx_from_markdown"
const D = "make_docx_from_markdown"
const DB = "make_docx_from_markdown_bytes"
const E = "edit_hwpx_text"
const HR = "read_hwp_as_markdown"
const F = "fill_hwp_form"
const P = "patch_hwp_from_markdown"
const PDF = "stamp_exhibit_pdf"

async function hw(dir: string, markdown: string, base = "seed", extra: Args = {}) {
  const before = new Set(readdirSync(dir))
  const r = await tools().call(W, {
    markdown, preset: "internal", outDir: dir, fileBase: base, ...extra,
  })
  success(r)
  const added = readdirSync(dir).filter(n => !before.has(n) && /\.hwpx$/iu.test(n))
  expect(added).toHaveLength(1)
  const path = join(dir, added[0])
  const data = readFileSync(path)
  return { path, data, view: inspect(data, "hwpx") }
}

async function makeDoc(
  name: string, dir: string, markdown: string, base = "result", extra: Args = {},
): Promise<Buffer> {
  if (name === W) return (await hw(dir, markdown, base, extra)).data
  if (name === DB) return bytesOf(await tools().call(DB, { markdown, ...extra }))
  const outFile = join(dir, `${base}.docx`)
  success(await tools().call(D, { markdown, outFile, ...extra }))
  return readFileSync(outFile)
}

function ownWord(before: string[], rows: Matrix = [], after: string[] = []): Buffer {
  return fixture({ op: "word", before, rows, after })
}

for (const [id, name] of [["W", W], ["D", D], ["DB", DB]] as const) {
  const kind = name === W ? "hwpx" : "docx"
  for (const edge of [false, true]) {
    qa(name, `${id}-${edge ? "B" : "A"}`, async dir => {
      const f = row(edge, true)
      verifyRow(inspect(await makeDoc(name, dir, f.markdown), kind), f)
    })
  }
  qa(name, `${id}-T`, async dir => {
    const old = "{{양식표식}} 입력하세요"
    const base = "template"
    const data = name === DB ? ownWord([old]) : await makeDoc(name, dir, old, base)
    expect(inspect(data, kind).texts.join("\n")).toContain(old)
    let path: string | undefined
    let extra: Args
    if (name === DB) {
      expect(data.length).toBeLessThanOrEqual(byteLimit)
      extra = { templateBase64: data.toString("base64") }
    } else {
      const sources = readdirSync(dir).filter(n => n.endsWith(`.${kind}`))
      expect(sources).toHaveLength(1)
      path = join(dir, sources[0])
      extra = { templateFile: path }
    }
    const f = row(false)
    verifyRow(inspect(await makeDoc(name, dir, f.markdown, "filled", extra), kind), f)
    if (path) expect(readFileSync(path)).toEqual(data)
  })
  qa(name, `${id}-X`, async dir => {
    if (name === W) {
      refused(await tools().call(W, {
        preset: "unknown", markdown: "가상 원고", outDir: dir, fileBase: "invalid",
      }))
      expect(readdirSync(dir).filter(n => n.endsWith(".hwpx"))).toEqual([])
    } else if (name === D) {
      const markdownFile = join(dir, "source.md")
      const outFile = join(dir, "invalid.docx")
      writeFileSync(markdownFile, "합성 파일 원고")
      refused(await tools().call(D, { markdown: "별도 원고", markdownFile, outFile }))
      expect(existsSync(outFile)).toBe(false)
    } else {
      const markdown = "한".repeat(15_361)
      expect(Buffer.byteLength(markdown)).toBe(byteLimit + 3)
      refused(await tools().call(DB, { markdown }))
    }
  })
  if (name !== DB) qa(name, `${id}-O`, async dir => {
    const original = await makeDoc(name, dir, "합성 최초 문장", "fixed")
    const files = readdirSync(dir).filter(n => n.endsWith(`.${kind}`))
    expect(files).toHaveLength(1)
    const dest = join(dir, files[0])
    const args = name === W
      ? { preset: "internal", outDir: dir, fileBase: "fixed" }
      : { outFile: dest }
    await tools().call(name, { ...args, markdown: "전혀 다른 합성 문장" })
    expect(readFileSync(dest)).toEqual(original)
  })
}

for (const mode of ["A", "B", "X", "O"] as const) {
  qa(E, `E-${mode}`, async dir => {
    const f = row(false)
    const md = mode === "X" ? `${f.markdown}\n\n중복표적\n\n중복표적` : f.markdown
    const src = await hw(dir, md)
    const outFile = join(dir, "edit.hwpx")
    const value = mode === "B" ? special : "고쳐 쓴 합성 문장"
    const edits = [{ old: f.first, new: value }]
    const args: Args = { file: src.path, outFile, edits }
    if (mode === "X") edits.push({ old: "중복표적", new: "쓰이면 안 되는 문장" })
    if (mode === "B") {
      args.fills = [{ table: 0, row: 1, col: 1, text: "바뀐 합성 셀" }]
      f.cells[1][1] = "바뀐 합성 셀"
    }
    if (mode === "O") await collision(E, args, outFile)
    else if (mode === "X") {
      refused(await tools().call(E, args))
      expect(existsSync(outFile)).toBe(false)
    } else {
      success(await tools().call(E, args))
      const v = inspect(readFileSync(outFile), "hwpx")
      expect(v.header).toBe(src.view.header)
      expect(v.texts.join("\n")).not.toContain(f.first)
      verifyRow(v, { ...f, first: value })
    }
    expect(readFileSync(src.path)).toEqual(src.data)
  })
}

function markdownText(s: string): string {
  return s.replace(/<br\s*\/?>/giu, "\n")
    .replace(/\\([\\<>|*_`"[\]])/gu, "$1")
    .replace(/&lt;/gu, "<").replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"').replace(/&amp;/gu, "&")
}

async function keep(dir: string, file: string): Promise<string> {
  const outFile = join(dir, "keep.md")
  success(await tools().call(HR, { file, layout: "keep", outFile }))
  return readFileSync(outFile, "utf8")
}

for (const mode of ["A", "B", "X", "O"] as const) {
  qa(HR, `HR-${mode}`, async dir => {
    const f = row(mode === "B", true)
    const src = await hw(dir, f.markdown)
    verifyRow(src.view, f)
    const outFile = join(dir, "read.md")
    const args = { file: src.path, outFile, layout: mode === "X" ? "unknown" : "keep" }
    if (mode === "O") await collision(HR, args, outFile)
    else if (mode === "X") {
      refused(await tools().call(HR, args))
      expect(existsSync(outFile)).toBe(false)
    } else {
      const r = await tools().call(HR, args)
      success(r)
      expect(r.text).not.toContain(f.first)
      expect(strings(r.data).join("\n")).not.toContain(f.last)
      const raw = readFileSync(outFile, "utf8")
      const text = markdownText(raw)
      clean(text)
      ordered(text, [f.title, f.first, ...f.cells.flat().flatMap(s => s.split("\n")), f.last])
      const rows = raw.split(/\r?\n/u).filter(line => line.includes("|"))
        .map(line => line.trim().replace(/^\||\|$/gu, "").split("|").map(s => markdownText(s.trim())))
        .filter(cells => !cells.every(s => /^:?-{1,}:?$/u.test(s)))
      expect(rows).toEqual(f.cells)
    }
    expect(readFileSync(src.path)).toEqual(src.data)
  })
}

for (const mode of ["A", "B", "U", "X", "O"] as const) {
  qa(F, `F-${mode}`, async dir => {
    const label = "합성번호"
    const other = "합성구획"
    const src = await hw(dir, [
      "# 합성 서식", "", "| 항목 | 내용 |", "| --- | --- |",
      `| ${label} |  |`, `| ${other} |  |`,
    ].join("\n"))
    const rows = [["항목", "내용"], [label, ""], [other, ""]]
    expect(src.view.tables.flat()).toEqual([rows])
    const values: Record<string, string> = { [label]: "가상 기호 하나" }
    if (mode === "B") values[other] = special
    if (mode === "U") values["없는라벨"] = "합성 미일치 값"
    if (mode === "X") values["합성 번호"] = "합성 충돌 값"
    const outFile = join(dir, "form.hwpx")
    const args = { file: src.path, values, outFile }
    if (mode === "O") await collision(F, args, outFile)
    else {
      const r = await tools().call(F, args)
      if (mode === "X") {
        refused(r)
        expect(existsSync(outFile)).toBe(false)
      } else {
        if (mode === "U") {
          expect(r.data.ok).toBe(false)
          expect(r.data.incomplete).toBe(true)
          expect(strings(r.data.unmatched).join("\n")).toContain("없는라벨")
        } else {
          success(r)
          expect(Array.isArray(r.data.filled)).toBe(true)
          expect((r.data.filled as unknown[]).length).toBe(Object.keys(values).length)
        }
        rows[1][1] = values[label]
        if (mode === "B") rows[2][1] = special
        const v = inspect(readFileSync(outFile), "hwpx")
        expect(v.tables.flat()).toEqual([rows])
        const text = v.texts.join("\n")
        clean(text)
        expect(text).not.toContain("합성 미일치 값")
      }
    }
    expect(readFileSync(src.path)).toEqual(src.data)
  })
}

for (const mode of ["A", "B", "X", "O"] as const) {
  qa(P, `P-${mode}`, async dir => {
    const f = row(false)
    const src = await hw(dir, f.markdown)
    const before = await keep(dir, src.path)
    expect(before.split(f.first)).toHaveLength(2)
    const replaced = "고친 합성 원문"
    const appended = "끝에 더한 합성 문단 Ａ界🙂"
    let md = before.replace(f.first, replaced)
    if (mode === "B") md = `${md.trimEnd()}\n\n${appended}\n`
    if (mode === "X") md = ""
    const markdownFile = join(dir, "edited.md")
    const outFile = join(dir, "patch.hwpx")
    writeFileSync(markdownFile, md)
    const args = { file: src.path, outFile, markdownFile, structure: mode === "B" }
    if (mode === "O") await collision(P, args, outFile)
    else if (mode === "X") {
      refused(await tools().call(P, args))
      expect(existsSync(outFile)).toBe(false)
    } else {
      success(await tools().call(P, args))
      const v = inspect(readFileSync(outFile), "hwpx")
      verifyRow(v, { ...f, first: replaced })
      const text = v.texts.join("\n")
      expect(text).not.toContain(f.first)
      if (mode === "B") ordered(text, [f.last, appended])
    }
    expect(readFileSync(src.path)).toEqual(src.data)
  })
}

for (const mode of ["A", "B", "X", "O"] as const) {
  qa(PDF, `PDF-${mode}`, async dir => {
    const lines = ["QA FIRST PAGE ORIGINAL", "QA SECOND PAGE ORIGINAL"]
    const src = fixture({ op: "pdf", lines, rotate: mode === "X" ? 90 : 0 })
    const file = join(dir, "source.pdf")
    const outFile = join(dir, "stamp.pdf")
    writeFileSync(file, src)
    const args: Args = { file, outFile, prefix: "사", number: 19 }
    if (mode === "B") Object.assign(args, { pad: "always", side: "left", sub: 1 })
    if (mode === "O") await collision(PDF, args, outFile)
    else if (mode === "X") {
      refused(await tools().call(PDF, args))
      expect(existsSync(outFile)).toBe(false)
    } else {
      const r = await tools().call(PDF, args)
      success(r)
      expect(r.data.overlapChecked).toBe(false)
      expect(oracle<boolean>({
        op: "verifyPdf", src: src.toString("base64"),
        dst: readFileSync(outFile).toString("base64"), lines, pad: mode === "B",
      })).toBe(true)
    }
    expect(readFileSync(file)).toEqual(src)
  })
}

type Deck = "meeting" | "tbm" | "broadcast" | "education"
const deckIds: ReadonlyArray<readonly [string, Deck]> = [
  ["M", "meeting"], ["T", "tbm"], ["B", "broadcast"], ["G", "education"],
]
const basisDate = "2026-01-08"

function deckInput(kind: Deck, edge: boolean, emptyHazards = false) {
  const site = edge ? `합성 시험장 ${special}` : "합성 바람 시험장"
  const quoted = `확인한 합성 통로를 표시합니다. ${special}`
  const processes = ["합성 작업 가", "합성 작업 나"]
  const questions = [
    edge ? `첫 확인 문장 ${special}` : "첫 합성 표식을 확인했습니까?",
    "둘째 합성 표식을 확인했습니까?",
  ]
  const final = kind === "broadcast" || (kind === "meeting" && edge)
  const snapshot: Args = { site, basisDate }
  const args: Args = { snapshot }
  if (edge) args.design = "editorial"
  if (kind === "tbm") {
    Object.assign(snapshot, {
      workDate: basisDate,
      tasks: processes.map((process, i) => ({
        id: `qa-task-${i}`, process, questions: [questions[i]],
        hazards: emptyHazards && i === 0 ? [] : [{
          id: `qa-hazard-${i}`, situation: `합성 통로 ${i + 1}의 미끄러짐`,
          measures: ["통로의 물기를 제거합니다."],
        }],
      })),
    })
  } else if (kind === "education") {
    Object.assign(snapshot, {
      educationDate: basisDate, course: edge ? "hire" : "regular",
      hazards: emptyHazards ? [] : [{
        id: "qa-education-hazard", situation: "합성 통로의 미끄러짐",
        measures: ["통로의 물기를 제거합니다."],
      }],
    })
  } else {
    Object.assign(snapshot, {
      cycle: "합성 회차", status: { label: final ? "확정" : "초안", version: 2 },
      scaleId: "qa-scale", scaleName: "합성 척도", hazards: [], prior: [],
    })
    if (kind === "meeting") args.kind = final ? "final" : "pre"
    if (kind === "broadcast" && edge) {
      snapshot.opinions = [{ id: "qa-opinion", from: "작업자(역할)", text: quoted, relatedIds: [] }]
    }
  }
  return { args, snapshot, site, final, quoted, processes, questions }
}

for (const [family, kind] of deckIds) {
  for (const bytes of [false, true]) {
    const name = `make_${kind}_pptx${bytes ? "_bytes" : ""}`
    const id = `${family}${bytes ? "B" : ""}`
    for (const mode of ["A", "B", "X", "O", "H"] as const) {
      if (mode === "H" && kind !== "tbm" && kind !== "education") continue
      if (bytes && mode === "O") continue
      qa(name, `${id}-${mode}`, async dir => {
        const edge = mode === "B"
        const f = deckInput(kind, edge, mode === "H")
        const outFile = join(dir, "deck.pptx")
        if (!bytes) f.args.outFile = outFile
        if (mode === "O") {
          await collision(name, f.args, outFile)
          return
        }
        if (mode === "H") {
          const r = await tools().call(name, f.args)
          refused(r)
          if (bytes) expect(strings(r.data).some(s => s.startsWith("UEsD"))).toBe(false)
          else expect(existsSync(outFile)).toBe(false)
          return
        }
        if (mode === "X") {
          if (kind === "broadcast") f.snapshot.status = { label: "초안", version: 1 }
          if (kind === "meeting") f.args.kind = "unknown"
          if (kind === "education") f.snapshot.course = "unknown"
          if (kind === "tbm") f.args.maxHazards = 0
          refused(await tools().call(name, f.args))
          if (!bytes) expect(existsSync(outFile)).toBe(false)
          return
        }
        const r = await tools().call(name, f.args)
        success(r)
        const data = bytes ? bytesOf(r) : readFileSync(outFile)
        const v = inspect(data, "pptx")
        const text = v.texts.join("\n")
        clean(text)
        clean(v.notes.join("\n"))
        expect(v.ratio).toBeCloseTo(edge ? 16 / 9 : 297 / 210, 2)
        expect(Array.isArray(r.data.slides)).toBe(true)
        expect((r.data.slides as unknown[]).length).toBe(v.texts.length)
        if (kind === "tbm") {
          expect(v.texts).toHaveLength(2)
          for (const [i, process] of f.processes.entries()) {
            expect(v.texts[i]).toContain(process)
            expect(v.texts[i]).toContain(f.questions[i])
            expect(v.texts[i]).not.toContain(f.questions[1 - i])
          }
        } else {
          expect(text).toContain(f.site)
          expect(v.texts.length).toBeGreaterThan(1)
          if (kind === "meeting") {
            for (const slide of v.texts) expect(slide).toContain(f.final ? "확정" : "초안")
          }
          if (kind === "broadcast" && edge) expect(text).toContain(f.quoted)
        }
      })
    }
  }
}

qa("make_education_pptx_bytes", "GB-R", async () => {
  const f = deckInput("education", false)
  f.snapshot.hazards = [{ id: "qa-education-hazard", situation: "합성 통로의 미끄러짐" }]
  const r = await tools().call("make_education_pptx_bytes", f.args)
  refused(r)
  expect(strings(r.data).some(s => s.startsWith("UEsD"))).toBe(false)
})

function compactText(s: string): string {
  return s.replace(/\r\n?/gu, "\n").replace(/[\n\v]+/gu, "\n")
}

function cellMatches(value: unknown, expected: string): boolean {
  const leaves = strings(value).map(compactText)
  return leaves.includes(expected) || leaves.join("\n") === expected
}

function containsMatrix(payload: unknown, wanted: Matrix): boolean {
  return arrays(payload).some(rows => rows.length === wanted.length &&
    rows.every((r, i) => arrays(r).some(cells => cells.length === wanted[i].length &&
      cells.every((c, j) => cellMatches(c, wanted[i][j])))))
}

function readerArgs(bytes: boolean, file: string, data: Buffer): Args {
  if (!bytes) {
    writeFileSync(file, data, { flag: "wx" })
    return { file }
  }
  expect(data.length).toBeLessThanOrEqual(byteLimit)
  return { base64: data.toString("base64") }
}

function verifiedSlideGroups(
  payload: unknown, titles: string[], notes: string[], cells: Matrix,
): boolean {
  return arrays(payload).some(slides => slides.length === titles.length &&
    slides.every((slide, i) => {
      const leaves = strings(slide)
      return leaves.some(s => s.includes(titles[i])) &&
        leaves.some(s => s.includes(notes[i])) &&
        !leaves.some(s => s.includes(notes[1 - i])) &&
        (i !== 0 || containsMatrix(slide, cells))
    }))
}

for (const kind of ["docx", "pptx"] as const) {
  for (const bytes of [false, true]) {
    const name = `extract_${kind}${bytes ? "_bytes" : ""}`
    const id = `${kind === "docx" ? "RD" : "RS"}${bytes ? "B" : ""}`
    for (const mode of ["A", "B", "X"] as const) {
      qa(name, `${id}-${mode}`, async dir => {
        const file = join(dir, `reader-input.${kind}`)
        if (mode === "X") {
          const r = await tools().call(name, readerArgs(bytes, file, badBytes))
          expect(r.data.needsReview).toBe(true)
          if (kind === "docx") expect(r.data.ok).toBe(false)
          else {
            const diagnostic = strings(r.data).some(s => s.trim().length > 0)
            expect(diagnostic || (
              r.text.trim().length > 0 && !r.text.trim().startsWith("{")
            )).toBe(true)
          }
          if (!bytes) expect(readFileSync(file)).toEqual(badBytes)
          return
        }
        let f = row(mode === "B", kind === "docx")
        if (kind === "docx") {
          let data = await makeDoc(bytes ? DB : D, dir, f.markdown)
          verifyRow(inspect(data, kind), f)
          if (bytes && data.length > byteLimit) {
            f = row(mode === "B")
            data = ownWord([f.title, f.first], f.cells, [f.last])
            verifyRow(inspect(data, kind), f)
          }
          const r = await tools().call(name, readerArgs(bytes, file, data))
          success(r)
          expect(r.data.needsReview).not.toBe(true)
          const result = compactText(strings(r.data).join("\n"))
          ordered(result, [f.title, f.first, ...f.cells.flat().flatMap(s => s.split("\n")), f.last])
          expect(containsMatrix(r.data, f.cells)).toBe(true)
          clean(result)
          if (!bytes) expect(readFileSync(file)).toEqual(data)
        } else {
          const titles = [f.first, f.last]
          const notes = ["합성 첫 장 전용 메모", "합성 둘째 장 전용 메모"]
          const data = fixture({ op: "slides", titles, rows: f.cells, notes })
          const v = inspect(data, kind)
          expect(v.texts).toHaveLength(2)
          expect(v.tables).toEqual([[f.cells], []])
          for (const [i, title] of titles.entries()) {
            expect(v.texts[i]).toContain(title)
            expect(v.notes[i]).toContain(notes[i])
          }
          const r = await tools().call(name, readerArgs(bytes, file, data))
          success(r)
          expect(r.data.needsReview).not.toBe(true)
          expect(verifiedSlideGroups(r.data, titles, notes, f.cells)).toBe(true)
          clean(strings(r.data).join("\n"))
          if (!bytes) expect(readFileSync(file)).toEqual(data)
        }
      })
    }
  }
}
// END OF FILE
