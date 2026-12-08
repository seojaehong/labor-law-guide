공개 목록의 **20개 도구에 75개 수락 사례**를 배정했습니다. 현재 작업공간은 읽기 전용이며 기존 `out/result.md`는 빈 파일입니다. 아래에 `expected.md` 내용과 `docs.test.ts` 전문을 제공합니다.

구현 코드는 열지 않았습니다. 독립 판정에 사용하는 Python 환경에서 합성 PPTX의 두 슬라이드, 표, 발표자 메모를 생성하고 다시 읽는 것과 2쪽 PDF 생성을 확인했습니다. Vitest와 로컬 공개 호출 연결부를 통한 **75건의 실행 결과는 미검증**입니다.

## expected.md

### 실행 조건과 판정 방식

- Vitest 설정에서 `public-call.ts`의 `qaToolCall`에 **로컬 전용 연결부**를 주입한다. `_bytes`도 같은 로컬 연결부로 호출한다. 시험 코드에는 URL, 원격 클라이언트, 다운로드 또는 설치 단계가 없다.
- 독립 판독에는 Python 3, 표준 라이브러리 `zipfile`·`ElementTree`, `python-pptx`, `python-docx`, `PyMuPDF`를 사용한다. Python은 `-I -B`로 실행하며 합성 파일은 메모리 또는 사례별 `docs-qa-*` 안에서만 처리한다.
- 정상 파일은 응답의 성공 표시만으로 통과하지 않는다. 실제 바이트에서 ZIP CRC, XML 파싱, 필수 부품, 문서 순서, 합성 문장 및 표를 검사한다. PPTX 장 순서는 `presentation.xml`의 관계를 따른다. PDF는 페이지별 텍스트와 실제 렌더를 대조한다.
- ID의 `/`는 각각 독립 실행되는 사례를 뜻한다. `W`는 HWPX 생성, `D`는 DOCX 생성, `DB`는 DOCX 바이트 생성이다. 덱·추출 도구에서 접미사 `B`는 `_bytes`이다. `O`는 기존 출력 경로를 재사용한 뒤 **기존 파일의 전체 바이트**를 대조한다.

### 사례 표

| ID | 도구·입력 | 기대 | 근거·입력 의존 |
|---|---|---|---|
| W-A/B, D-A/B, DB-A/B | 각 생성기에 제목·앞뒤 문장·2×2 표. B는 긴 문단, 한자·전각·이모지·XML 특수문자, 셀 안 `<br>` | 전체 문장 순서, 정확한 행·열·셀 값, B의 셀 내부 줄바꿈, 유효한 패키지 | 각 Markdown 생성 설명, OWPML·WordprocessingML |
| W-T, D-T, DB-T | 본문에 `{{양식표식}}`과 `입력하세요`가 있는 합성 양식에 새 원고 적용 | 새 본문과 표만 남고 예시 문구 제거, 입력 양식 보존 | 각 도구의 양식 본문 교체 설명. W·D는 같은 생성기로 양식 제작, DB는 독립 DOCX 제작 |
| W-X, D-X, DB-X | W는 허용되지 않은 `preset`, D는 원고와 원고 경로 동시 제공, DB는 문자 수 범위 안에서 UTF-8 바이트 상한 초과 | 거부. 지정한 로컬 결과 미생성 | W enum, D의 둘 중 하나 계약, DB의 46,080바이트 설명 |
| W-O, D-O | 같은 이름에 다른 문장으로 재생성 | 최초 산출물 바이트 보존 | 기존 파일 덮어쓰기 금지 |
| E-A/B | `edit_hwpx_text`. A는 유일한 글자 교체, B는 유일한 글자와 좌표로 지정한 셀을 함께 교체 | 변경 위치와 이웃 셀 확인, 원본 전체 및 `header.xml` 보존 | W로 원본 제작. `edits`, `fills`, 무변경 header 계약 |
| E-X/O | X는 유효한 첫 편집 뒤에 중복 일치하는 두 번째 편집, O는 기존 목적 파일 | X는 부분 적용 없이 중단, O는 기존 파일 보존 | W 의존. 정확히 한 번 일치 및 덮어쓰기 금지 |
| HR-A/B/X/O | `read_hwp_as_markdown`. A/B는 W 원고 왕복, X는 잘못된 layout, O는 기존 `.md` | 원문과 표 순서, 본문은 파일에만 기록, X 거부, O 보존 | W 의존. `layout=keep`, enum, 본문 반환 및 경로 계약 |
| F-A/B/U/X/O | `fill_hwp_form`. A는 라벨 하나, B는 서로 다른 두 라벨과 특수문자 값, U는 일치·미일치 혼합, X는 정규화 충돌, O는 기존 파일 | 라벨 오른쪽 셀에 입력, U는 부분 결과 파일·`unmatched`·불완전 상태, X 중단, O 보존 | W로 빈칸 서식 제작. `values`, `filled`, `unmatched`, `collisions` |
| P-A/B/X/O | `patch_hwp_from_markdown`. A는 한 줄 교체, B는 `structure=true`로 문단 추가, X는 빈 원고, O는 기존 파일 | 기존 순서와 표 보존, B는 새 문단 반영, X 거부, O 보존 | W → HR `layout=keep` 결과를 편집 |
| PDF-A/B/X/O | `stamp_exhibit_pdf`. A는 오른쪽 기본 날인, B는 왼쪽 `pad=always`, X는 첫 장 회전, O는 기존 PDF | 원문 텍스트와 후속 쪽 보존, 지정 위치에 새 잉크, B는 첫 장만 34mm 확장, X 거부, O 보존 | 독립적으로 만든 2쪽 PDF. 도장은 윤곽선이라는 설명 |
| M-A/B/X/O, MB-A/B/X | `make_meeting_pptx` 양 판. A는 사전 검토안, B는 확정본·디자인 지정, X는 잘못된 kind | 사업장·상태 배지·실제 슬라이드 목록, 기본 A4와 디자인 기본 16:9, X 거부, 로컬 O 보존 | 회의 스냅숏·kind·design·slides 설명 |
| T-A/B/X/O, TB-A/B/X | `make_tbm_pptx` 양 판. 두 작업과 확인 질문, B는 특수문자와 디자인 지정, X는 `maxHazards=0` | 작업별 장에 해당 작업·질문 원문, 장 순서와 판형, X 거부, 로컬 O 보존 | 작업별 한 장·원문·`tasks[].questions`·입력 범위 |
| B-A/B/X/O, BB-A/B/X | `make_broadcast_pptx` 양 판. 확정 스냅숏, B는 의견 원문·디자인 지정, X는 초안 | 사업장 및 B의 의견 인용, 판형, 초안 거부, 로컬 O 보존 | 확정본 전용 및 디자인의 의견 인용 설명 |
| G-A/B/X/O, GB-A/B/X | `make_education_pptx` 양 판. 정기·채용 교육, 빈 위험 목록, B는 특수문자 사업장·디자인 지정, X는 잘못된 course | 표지 사업장, 유효한 순서의 다중 슬라이드, 결과 목록과 실제 장 수 일치, X 거부, 로컬 O 보존 | `course`, `hazards` 스키마와 교육 덱 설명. 빈 배열의 의미는 아래 보류 목록 참조 |
| RD-A/B/X, RDB-A/B/X | `extract_docx` 양 판. 일반·긴 문단/표 원고 왕복, X는 ZIP이 아닌 바이트 | 문단·표·후속 문장 순서, 행과 셀 경계, X는 `ok:false`·`needsReview:true` | D 또는 DB → 독립 판독 → 추출. 바이트 입력 상한 초과 시 독립 합성 DOCX 사용 |
| RS-A/B/X, RSB-A/B/X | `extract_pptx` 양 판. 독립 제작한 2장에 본문·2×2 표·서로 다른 노트, B는 특수문자와 긴 문장, X는 ZIP이 아닌 바이트 | 장 순서와 소속, 표의 행·셀, 노트, X는 `needsReview:true`와 이유 | 시험 안에서 `python-pptx`로 OOXML 생성 → 독립 XML 판독 → 공개 읽기 도구 |

### 보류 및 공개 계약의 모호한 부분

- 전체 도구에 출력 스키마가 없다. 바이트 응답의 필드명은 고정하지 않고, 실제 ZIP으로 시작하는 완전한 base64 값을 찾아 판독한다. 추출 결과도 특정 `blocks`·`rows` 필드명에 묶지 않는다. 문서 순서와 표의 행·셀 경계는 유지해야 한다.
- 생성 가능한 바이트 결과의 상한과 추출기 입력 상한이 다르다. 생성 결과가 46,080바이트보다 크다는 이유로 생성기를 실패 처리하지 않는다.
- HWPX 자동 파일명 충돌 시 오류와 새 이름 생성 중 어느 쪽인지 명시하지 않았다. `W-O`의 판정 대상은 최초 파일의 보존이다.
- HWPX 읽기의 손상 복구와 애초에 열 수 없는 파일은 결과 계약이 같다고 단정하기 어렵다. 잘못된 입력 사례에는 명시적인 layout enum 위반을 썼다. HWP 5.x 이진 파일 보존, 실제 한글의 쪽 나눔, 편집 화면의 시각적 동일성은 이번 시험 범위 밖이다.
- 반복 라벨의 배열 순차 채움과 기본 `requireUnique=true`의 우선순위는 불분명하다. 서로 다른 라벨, 명시된 미일치·정규화 충돌만 판정한다.
- 덱의 위험·사고 사례·퀴즈 객체는 여러 곳에서 자유 키 객체다. 원문·정답·출처에 대응하는 키가 공개되지 않은 경우 임의 키를 합격 기준으로 쓰지 않는다. `hazards`는 필수 배열이지만 최소 개수는 명시하지 않았다. 교육 덱의 빈 배열 성공은 **공개 입력 스키마에 따른 수락 기대**다.
- `_bytes` 덱 설명은 사진을 `data`로만 받는다고 하지만 공유 사진 스키마에는 `file`도 나타난다. 파일 경로 사진을 바이트판 성공 입력으로 쓰지 않는다.
- PDF 도장 글자 자체는 텍스트 층에 없으므로 OCR이나 글꼴 추출로 접두어·번호를 확정하지 않는다. 본문 텍스트, 날인 위치, 첫 장 너비, 뒤쪽 페이지 렌더를 각각 판정한다.
- 완성 문서의 실제 내용에 대한 자리표시자 검사와 의도적으로 남기는 빈 서명란·빈 확인 질문은 구분한다. 구현 고유의 줄바꿈, 물리적인 페이지 넘침, 디자인의 시각적 완성도는 자동 합격 항목에 포함하지 않았다.

## docs.test.ts

```ts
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
  expect(ids.size).toBe(75)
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

function row(edge: boolean): Row {
  const title = "합성 문서 제목"
  const first = edge ? `문단시작 ${long} ${special} 문단종료` : "가상 첫 문장이 열립니다."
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
  return { title, first, last, cells, markdown }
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
      const f = row(edge)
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
    if (mode === "X") edits.push({ old: "중복표적", new: "쓰이면 안 되는 문장" })
    const args: Args = { file: src.path, outFile, edits }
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
    const f = row(mode === "B")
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

function deckInput(kind: Deck, edge: boolean) {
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
        id: `qa-task-${i}`, process, hazards: [], questions: [questions[i]],
      })),
    })
  } else if (kind === "education") {
    Object.assign(snapshot, {
      educationDate: basisDate, course: edge ? "hire" : "regular", hazards: [],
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
    for (const mode of ["A", "B", "X", "O"] as const) {
      if (bytes && mode === "O") continue
      qa(name, `${id}-${mode}`, async dir => {
        const edge = mode === "B"
        const f = deckInput(kind, edge)
        const outFile = join(dir, "deck.pptx")
        if (!bytes) f.args.outFile = outFile
        if (mode === "O") {
          await collision(name, f.args, outFile)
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
        const f = row(mode === "B")
        if (kind === "docx") {
          let data = await makeDoc(bytes ? DB : D, dir, f.markdown)
          verifyRow(inspect(data, kind), f)
          if (bytes && data.length > byteLimit) {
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
```