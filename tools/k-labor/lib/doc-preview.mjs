// 문서 작업대 쪽 그림 — 한글(hwp·hwpx)은 rhwp 로 쪽 SVG 를 만들어 @napi-rs/canvas 로 PNG 로 굽고,
//   pdf 는 pdf.js 로 그린다. 워드·파워포인트·엑셀은 이 PC 에 LibreOffice(soffice)가 있으면 pdf 로 바꿔 같은 길을 탄다.
// ★ 글꼴: 서버·리눅스에는 한컴·MS 글꼴이 없다. 쪽 그림의 글꼴은 전부 나눔고딕(패키지 안 dist/assets)으로 바꿔 그리고
//   글자 폭도 같은 글꼴로 잰다. 그래서 줄바꿈·쪽 나눔이 한글 프로그램 화면과 다를 수 있다 — 결과에 그 사실을 적는다.
// ★ 미리보기는 파일을 고치지 않는다. 쪽 그림은 새 파일로만 쓴다(writeNew).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadRhwp } from '@/lib/laws/hwp-read';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

const req = createRequire(import.meta.url);
// 묶은 뒤에는 dist/server.mjs 하나라 here = dist/
const here = path.dirname(fileURLToPath(import.meta.url));
export const PREVIEW_FONT = 'NanumGothic';
export const FONT_NOTE = '쪽 그림의 글꼴은 나눔고딕으로 바꿔 그렸습니다(나눔고딕에 없는 Ⅰ·① 같은 글자는 그림에서만 I·(1)로 그림). 한글·오피스 프로그램 화면과 줄바꿈·쪽 나눔이 다를 수 있습니다.';

/** 설치본(dist/assets) → LLG_ROOT(개발) → 소스 그대로 돌 때(tools/k-labor/lib 기준 저장소) 순서로 찾는다 */
function assetFile(name, devRel) {
  const root = process.env.LLG_ROOT;
  const tries = [path.join(here, 'assets', name), ...(root ? [path.join(root, devRel)] : []), path.resolve(here, '../../..', devRel)];
  return tries.find((f) => fs.existsSync(f)) ?? tries[0];
}
const fontFile = () => assetFile('NanumGothic-Regular.ttf', 'public/fonts/NanumGothic-Regular.ttf');
// 묶음은 저장소 @rhwp/core(0.8.7)를 싣는다 — 같은 판 wasm 을 쓴다
const wasmFile = () => assetFile('rhwp_bg.wasm', 'node_modules/@rhwp/core/rhwp_bg.wasm');

let canvasMod;
/** @napi-rs/canvas(선택 의존성)를 부르고 나눔고딕을 등록한다. 없으면 null */
export function loadCanvas() {
  if (canvasMod !== undefined) return canvasMod;
  try {
    const m = req('@napi-rs/canvas');
    if (fs.existsSync(fontFile())) m.GlobalFonts.registerFromPath(fontFile(), PREVIEW_FONT);
    canvasMod = m;
  } catch {
    canvasMod = null;
  }
  return canvasMod;
}

/** rhwp 조판이 묻는 글자 폭을 그림과 같은 글꼴로 잰다(없으면 rhwp 의 어림값) */
function installMeasure(c) {
  if (!c) return;
  const ctx = c.createCanvas(4, 4).getContext('2d');
  let last = '';
  globalThis.measureTextWidth = (font, s) => {
    // CSS font 꼴(「굵기 크기px 글꼴, …」)에서 크기까지 두고 글꼴만 바꾼다
    const m = /^(.*?\d+(?:\.\d+)?px)/.exec(String(font));
    const f = `${m ? m[1] : '16px'} ${PREVIEW_FONT}`;
    if (f !== last) { ctx.font = f; last = f; }
    return ctx.measureText(s).width;
  };
}

// 나눔고딕에 없는 글자(로마 숫자 Ⅰ~Ⅻ·원 숫자 ①~⑳)는 그림에서만 비슷한 글자로 바꿔 그린다 — 파일은 그대로다
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const NO_GLYPH = /[\u2160-\u216B\u2170-\u217B\u2460-\u2473]/g;
const glyphFallback = (ch) => {
  const c = ch.codePointAt(0);
  if (c >= 0x2160 && c <= 0x216b) return ROMAN[c - 0x2160];
  if (c >= 0x2170 && c <= 0x217b) return ROMAN[c - 0x2170].toLowerCase();
  return `(${c - 0x2460 + 1})`;
};
const swapFonts = (svg) =>
  svg
    .replace(/font-family="[^"]*"/g, `font-family="${PREVIEW_FONT}"`)
    .replace(/font-family:\s*[^;"]+/g, `font-family:${PREVIEW_FONT}`)
    .replace(NO_GLYPH, glyphFallback);

function pickPages(total, pages, maxPages) {
  const want = pages?.length ? pages : Array.from({ length: Math.min(total, maxPages) }, (_, i) => i + 1);
  // 에이전트는 쪽 수를 모르고 부르는 일이 많다 — 없는 쪽은 건너뛰고 있는 쪽만 그린다(하나도 없을 때만 실패)
  const ok = [...new Set(want)].filter((p) => p >= 1 && p <= total);
  if (!ok.length) throw new Error(`없는 쪽 번호입니다: ${want.join(', ')} (전체 ${total}쪽)`);
  if (ok.length > maxPages) throw new Error(`한 번에 ${maxPages}쪽까지 그립니다. pages 로 쪽을 골라 주세요`);
  return ok;
}

/** 한글 쪽 그림. 돌려줌 { pageCount, pages:[{page, png?:Uint8Array, svg:string}] } */
export async function renderHangulPages(bytes, { pages, scale = 1.5, maxPages = 20, svgOnly = false } = {}) {
  const c = svgOnly ? null : loadCanvas();
  installMeasure(c);
  const { HwpDocument } = await loadRhwp(fs.readFileSync(wasmFile()));
  let doc;
  try {
    doc = new HwpDocument(bytes);
  } catch {
    throw new Error('한글 파일을 열지 못했습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다');
  }
  try {
    const total = doc.pageCount();
    const out = [];
    for (const p of pickPages(total, pages, maxPages)) {
      const svg = swapFonts(doc.renderPageSvg(p - 1));
      let png;
      if (c) {
        const img = await c.loadImage(Buffer.from(svg));
        const cv = c.createCanvas(Math.ceil(img.width * scale), Math.ceil(img.height * scale));
        const g = cv.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, 0, 0, cv.width, cv.height);
        png = new Uint8Array(await cv.encode('png'));
      }
      out.push({ page: p, svg, png });
    }
    return { pageCount: total, pages: out, canvas: !!c };
  } finally {
    doc.free();
  }
}

/** 미리보기 pdf 에 남기는 표시(문서 정보 Subject·Keywords) — 원본이 아니라 글꼴을 바꿔 그린 보기용이라는 것 */
export const PREVIEW_PDF_NOTE = `보기용 pdf 입니다(원본은 함께 낸 한글 파일). ${FONT_NOTE}`;
export const PREVIEW_PDF_KEYWORDS = 'k-labor preview; not the original; fonts substituted with NanumGothic; line and page breaks may differ from Hangul';
export const MAX_PDF_PAGES = 400;

/**
 * 한글(hwp·hwpx) → 보기용 pdf. rhwp 쪽 SVG 를 Skia pdf 쪽에 그린다(A4 는 A4 크기 그대로).
 * @napi-rs/canvas 가 없으면 null. 돌려줌 { bytes, pageCount }
 */
export async function renderHangulPdf(bytes, { title } = {}) {
  const c = loadCanvas();
  if (!c?.PDFDocument) return null;
  installMeasure(c);
  const { HwpDocument } = await loadRhwp(fs.readFileSync(wasmFile()));
  let doc;
  try {
    doc = new HwpDocument(bytes);
  } catch {
    throw new Error('한글 파일을 열지 못했습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다');
  }
  try {
    const total = doc.pageCount();
    if (total > MAX_PDF_PAGES) throw new Error(`보기용 pdf 는 ${MAX_PDF_PAGES}쪽까지 만듭니다(이 문서 ${total}쪽)`);
    const pdf = new c.PDFDocument({ title: title ?? '', subject: PREVIEW_PDF_NOTE, keywords: PREVIEW_PDF_KEYWORDS, creator: 'k-labor', producer: 'k-labor (rhwp + Skia)' });
    for (let p = 0; p < total; p++) {
      const img = await c.loadImage(Buffer.from(swapFonts(doc.renderPageSvg(p))));
      // rhwp 쪽 SVG 는 96dpi 픽셀 — pdf 는 72dpi 포인트라 0.75 배
      const w = img.width * 0.75;
      const h = img.height * 0.75;
      const g = pdf.beginPage(w, h);
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0, w, h);
      pdf.endPage();
    }
    return { bytes: new Uint8Array(pdf.close()), pageCount: total };
  } finally {
    doc.free();
  }
}

/** 한글 쪽 수(rhwp 조판, 쪽 그림과 같은 글꼴로 잼). 열지 못하면 null — 고치기 전후 쪽 수 비교에 쓴다 */
export async function hangulPageCount(bytes) {
  try {
    installMeasure(loadCanvas());
    const { HwpDocument } = await loadRhwp(fs.readFileSync(wasmFile()));
    const doc = new HwpDocument(bytes);
    try { return doc.pageCount(); } finally { doc.free(); }
  } catch {
    return null;
  }
}

/** pdf 쪽 그림(@napi-rs/canvas 필요) */
export async function renderPdfPages(bytes, { pages, scale = 1.5, maxPages = 20 } = {}) {
  const c = loadCanvas();
  if (!c) throw new Error('쪽 그림 부품(@napi-rs/canvas)이 이 설치본에 없습니다');
  globalThis.pdfjsWorker ??= pdfWorker;
  // pdf.js 는 전역 Path2D·DOMMatrix·ImageData 로 그린다. 다른 사본의 @napi-rs/canvas 것이 깔려 있으면 clip 이
  // 「Path2D 가 아니다」로 터진다 — 그릴 캔버스와 같은 사본의 것으로 맞춘다
  for (const k of ['Path2D', 'DOMMatrix', 'ImageData']) if (c[k]) globalThis[k] = c[k];
  // pdf.js 는 Node Buffer 를 받지 않는다(「Uint8Array 로 달라」) — 늘 맨 Uint8Array 사본으로 넘긴다(#412)
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false, disableFontFace: true });
  const doc = await task.promise;
  try {
    const out = [];
    for (const p of pickPages(doc.numPages, pages, maxPages)) {
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale });
      const cv = c.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const g = cv.getContext('2d');
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvas: cv, canvasContext: g, viewport }).promise;
      out.push({ page: p, png: new Uint8Array(await cv.encode('png')) });
    }
    return { pageCount: doc.numPages, pages: out, canvas: true };
  } finally {
    // pdf.js 6 에서 문서 객체의 destroy 가 없어졌다 — 불러오기 작업을 닫는다(그림을 다 그린 뒤 여기서 터져 pdf 미리보기가 늘 실패했다, #412)
    await task.destroy();
  }
}

/** 이 PC 의 LibreOffice 로 오피스 파일을 pdf 로. 없으면 null. sofficePath(또는 SOFFICE_PATH)가 있으면 그것을 쓴다 */
export function officeToPdf(bytes, ext, { sofficePath, timeoutMs = 180_000 } = {}) {
  const given = sofficePath || process.env.SOFFICE_PATH;
  const bin = [...(given ? [given] : []), 'soffice', 'libreoffice'].find((b) => {
    try { execFileSync(b, ['--version'], { stdio: 'ignore', timeout: 20_000 }); return true; } catch { return false; }
  });
  if (!bin) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'klabor-preview-'));
  try {
    const src = path.join(dir, `in${ext}`);
    fs.writeFileSync(src, bytes);
    execFileSync(bin, ['--headless', `-env:UserInstallation=file://${dir}/profile`, '--convert-to', 'pdf', '--outdir', dir, src], { stdio: 'ignore', timeout: Math.max(5_000, timeoutMs), killSignal: 'SIGKILL' });
    const pdf = path.join(dir, 'in.pdf');
    return fs.existsSync(pdf) ? new Uint8Array(fs.readFileSync(pdf)) : null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
