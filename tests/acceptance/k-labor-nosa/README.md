공개 목록의 **10개 도구에 수락 시험 37건**을 작성했습니다. 이 작업공간은 읽기 전용이어서 `tools.test.ts`, `expected.md`, 대체 파일 `result.md`를 저장하거나 Vitest를 실행할 수 없었습니다. 아래에 `expected.md` 본문과 `tools.test.ts` 전체를 제공합니다. 통과 여부는 미검증입니다.

## expected.md

모든 사례는 독립적으로 실행한다. 파일을 사용하는 사례는 시험마다 이 폴더 아래에 새 임시 폴더를 만든다. 판정에는 도구의 성공 메시지와 별도로 실제 파일 목록, 원본 바이트, ZIP CRC, XML, PDF 텍스트 층, JSON·JSONL 또는 Markdown을 사용한다.

| ID | 도구 | 합성 입력 | 기대 결과 | 근거·의존 |
|---|---|---|---|---|
| A1 | assess_labor_council | 상시 30명, 과반수 노조 있음 | 설치 대상이며 위촉 방식 | 근로자참여법 제4조제1항, 제6조제3항. 근로조건 결정권이 있는 단일 사업 가정 |
| A2 | ″ | 같은 사업, 상시 29명 | 설치 의무 없음 | 제4조제1항 단서 |
| A3 | ″ | 상시 인원 −1 | 입력 오류 | `headcount.minimum` |
| M1 | check_council_meeting | 각 3명 출석, 찬성 4명 | 의결 성립 | 제15조. 출석 6명의 3분의 2 경계 |
| M2 | ″ | 같은 회의, 찬성 3명, 제21조 안건 | 미의결, 중재 안내 | 제15조·제25조제1항, 도구 설명 |
| M3 | ″ | 근로자위원 정원 0 | 입력 오류 | `workerSeats.minimum` |
| F1 | make_labor_council_forms | 직접선거, 겸임 없음, PDF·HWPX | 기본 13종씩, 사업장명 반영, 재호출 시 기존 파일 보존 | 00~14 중 07·12 제외 |
| F2 | ″ | 과반수 노조 있음 | 각 형식 10종, 위촉통지서 포함, 선거 서류 제외 | 03~07 제외, 12 포함 |
| F3 | ″ | 빈 사업장명 | 미생성, 누락 칸 안내 | 설명상 보완 응답 허용 |
| F4 | ″ | 위원 수 3명·4명 | 미생성 | 설명, 제6조제1항 |
| D1 | make_council_meeting_docs | 안건 2개, 발언 2개, 회의록 | 두 형식의 상세본에서 안건·발언 순서 보존, JSON 대조, 재호출 시 보존 | `kind=minutes` |
| D2 | ″ | 회의자료, 정확히 2,000자의 배경, 셀 안 두 줄 | 두 형식에서 전체 문장 보존, HWPX에서 같은 셀의 줄 경계 확인 | `background.maxLength`, 회의자료 설명 |
| D3 | ″ | 개최 전날 소집 통보 | 소집통보서 미생성 | 도구의 기한 초과 처리. 소집 공고의 생성 여부는 자유 |
| D4 | ″ | 빈 안건 배열 | 입력 오류, 미생성 | `agenda.minItems` |
| E1 | make_council_election_docs | 후보 4명, 정원 3명, 후보공고·투표용지 | 후보 순서와 형식별 서류 2종, 재호출 시 보존 | `docs`, `candidates` 설명 |
| E2 | ″ | 2022-12-10 직접선거, 30명 중 15명 참여 | 개정법의 참여 요건을 당시의 법정 결격 사유로 표시하지 않음. 역사 판정 미지원 명시 허용 | 구 제6조제2항, 법률 제18927호 부칙 제2조 |
| E3 | ″ | 2022-12-11 새 직접선거, 같은 참여 수 | 개표록 생성, 당선공고 미생성 | 개정 제6조제2항, 부칙 제1·2조, 도구 설명 |
| E4 | ″ | 과반수 노조 있음 | 선거 서류 미생성 | 위촉 대상이라는 공개 설명 |
| R1 | check_council_rules | 제8조가 정기회의를 12개월마다 열도록 규정 | 해당 위치, 필수 지적, 제12조, 3개월 기준을 연결해 제시 | 제12조제1항, 도구 설명 |
| R2 | ″ | 긴 부속 본문 뒤에 같은 결함을 둠 | 끝부분 제19조 결함도 검출 | 입력 길이 상한 이내, 조문이 줄 처음에서 시작 |
| R3 | ″ | `text` 누락 | 입력 오류 | 필수 입력 |
| H1 | record_council_history | 이행 기록과 `corrects` 정정 | 기존 줄 바이트 보존, 두 줄의 내용·순번 참조 일치 | 추가 전용 JSONL. 안건은 D1 도구로 생성 |
| H2 | ″ | 서명 완료, 회의록 파일 경로 | 독립 계산한 SHA-256과 저장값 일치 | 회의록 이력 설명. D1 도구 의존 |
| H3 | ″ | 고충 청취와 통보 | 두 단계가 같은 사건에 순서대로 저장, 원래 줄 보존 | `_고충대장.jsonl` |
| H4 | ″ | 허용 목록에 없는 이행 상태 | 입력 오류, 기록 불변 | `implementation.status.enum` |
| V1 | export_council_vault | 생성한 회의록과 이행 기록 | 안건·이행 내용 왕복, 대장 MD·XLSX, 대시보드, 재출력 시 기존 파일 보존 | D1·H1 도구 의존 |
| V2 | ″ | 가져온 회의록, 확인 전후 각각 내보내기 | 확인 전 안건 연결 없음, 확인 후 해당 안건과 연결. 발언 속 가짜 링크 비활성 | I2·H2 도구 의존 |
| V3 | ″ | 존재하는 기록 폴더, 잘못된 `today` 자료형 | 입력 오류, 출력 없음 | `today.type` |
| I1 | import_council_minutes | 직접 생성한 회의록의 HWPX와 PDF | 두 파일 각각 원문 순서·해시 일치, 1단계에서 기록 폴더 불변 | D1 도구 의존 |
| I2 | ″ | 합성 TXT를 두 단계로 가져오기 | 원문 보존, 확인 전 JSON 생성, 저장된 안건·날짜·해시 일치, 같은 이름 재시도 시 기존 기록 보존 | 두 단계 계약 |
| I3 | ″ | 1단계 후 원본 변경, 예전 해시 제출 | 거절, JSON 미생성, 변경된 원본 보존 | `sourceSha256` 설명 |
| I4 | ″ | 시험이 ZIP+XML로 만든 DOCX 표 | 셀 안 두 줄과 다음 셀을 원래 순서로 읽고 해시 일치 | DOCX 입력, OOXML |
| C1 | make_council_rules_comparison | 두 조문의 고유 문구를 각각 변경, 세 형식 요청 | 반환 Markdown과 세 파일에서 현행·개정 열과 두 변경 행 대응. 기존 파일 보존 | 비교표·형식·덮어쓰기 계약 |
| C2 | ″ | 시험이 만든 현행·개정 DOCX. 한 항 변경, 한 항 유지 | 파일에서 읽은 변경문 왕복, 양쪽 열 대응, 동일 항 생략 표기 | DOCX 입력 및 생략 표기 설명 |
| C3 | ″ | 현행만 제공 | 입력 거절, 비교표 미생성 | 현행·개정 양쪽 전문 필요 |

**법령 근거.** 설치 인원, 위원 구성, 정기회의 주기, 의결 정족수(의결에 필요한 찬성 수), 임의 중재(노사 합의로 제삼자의 판단을 받는 절차)는 원문을 확인했다. 2022년 개정의 적용 기준은 **새 위원의 선출일**이다. 구법 사례에서는 별도 선거관리규정이나 다른 당선 요건까지 충족했다고 단정하지 않는다. [개정 전 법률](https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=208370) · [개정 법률 및 부칙](https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=243063) · [제15조 원문](https://www.law.go.kr/LSW/lsSideInfoP.do?docCls=jo&joBrNo=00&joNo=0015&lsiSeq=243063&urlMode=lsScJoRltInfoR)

**보류·모호한 계약**

- `list_law_revisions`, `get_law_article`, `compare_law_versions`와 근로기준법 제93조 판정 도구는 이 폴더의 공개 목록에 없다. 네트워크 호출이나 해당 조문 판정을 시험에 추가하지 않았다. PPTX도 지원 입력·출력 목록에 없다.
- 선거 도구는 미달 시 당선공고를 만들지 않는다고 설명하지만 역사 판정 지원 범위는 밝히지 않는다. E2는 구법상 당선을 요구하지 않는다. 개표록에서 당시 선거에 개정법 요건을 소급한 경우를 찾는다.
- 빈칸이어야 하는 서명란·명부와 공개 설명이 지정한 `○○`, 비교표의 `<신 설>`·`<삭 제>`는 허용한다. 일반 템플릿 토큰과 `입력하세요`는 검사한다. 모든 서식 안내 문구의 완전한 금칙어 목록은 공개되지 않았다.
- 회의록 `number`, `attendance` 등은 문서 종류에 따라 설명에서 필수가 된다. 반면 최상위 스키마는 이를 일괄 필수로 두지 않는다. `implementation.evidence`도 설명에 “완료에는 꼭”과 “근거 없는 완료” 처리가 함께 있다. 근거 없는 완료의 접수 여부는 보류한다.
- 출력 JSON 스키마와 판정 필드명이 공개되지 않았다. 계산 결과는 한국어 판정이나 의미가 분명한 구조화 값을 읽는다. 새로운 동의어로만 표현한 결과는 어댑터 표현을 확인해야 한다. 충돌 시 오류·건너뜀·새 이름 모두 허용하되 기존 파일의 바이트와 수정 시각을 확인한다.
- PDF 자동 줄바꿈은 대조 시 무시한다. HWPX·DOCX의 표는 셀 단위로 검사하고, XLSX는 실제 워크시트 셀을 읽는다. OCR 정확도, 전 서식의 고정 행 수, 별지의 시각적 동일성, 상속 스타일을 포함한 밑줄의 최종 렌더링은 보류한다. HWPX 본문 순서는 패키지의 `spine`을 따른다. [한컴 HWPX 포맷 구조](https://tech.hancom.com/hwpxformat/)
- 독립 판독기는 로컬 Python의 `fitz`와 `openpyxl`을 사용한다. 두 모듈의 설치 상태만 확인했다. 시험 파일은 패키지를 설치하거나 네트워크를 호출하지 않는다.

## tools.test.ts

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
    await good(D, {
      ...minutes(outDir), kind: "materials",
      agenda: [{ title: title1, type: "협의", background: long, issues: `${special}\n${second}` }],
    });
    const ds = docs(outDir);
    for (const ext of formats) matching(ds, ext, [title1, long, special, second]);
    const cells = of(ds, "hwpx").flatMap(d => d.tables.flat(2));
    expect(cells.some(cell => cell.split(/\r?\n/u).some((line, i, all) =>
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
    for (const f of nodes) {
      const front = f.body.split(/\r?\n---/u)[0];
      for (const k of ["type", "id", "date", "status"]) expect(front).toMatch(new RegExp(`^${k}:`, "mu"));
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