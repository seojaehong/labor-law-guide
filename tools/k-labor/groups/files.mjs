// 문서 작업대 묶음(files) — 한글(hwp·hwpx)·워드(docx)·파워포인트(pptx)·엑셀(xlsx)·pdf 를 한 입구로
//   가져오기 · 읽기(마크다운) · 쪽 그림 · 찾아 바꾸기·글자색 바꾸기·저장. 에이전트가 파일 하나를 끝까지 다루게 한다.
//   doc_import · doc_read · doc_preview · doc_replace
// 엔진 = lib/doc-desk.mjs(형식 판정·읽기·고치기, 바이트 입출력) · lib/doc-preview.mjs(쪽 그림).
// ★ 파일 경로 입출력이라 원격판(remote.mjs)에 싣지 않는다 — 원격판은 서명 링크로 같은 엔진을 부르는 변형을 따로 둔다.
// ★ 결과 파일은 writeNew(덮어쓰지 않음). 본문은 응답에 싣지 않고 파일로만 쓴다.
// ★ 주민등록번호 모양 입력은 받지 않고, 고친 결과에 새로 생긴 번호가 있으면 쓰지 않는다.
// ★ 공개 문구 금지어 + 포괄·대신·대행·대리·지도를 이 묶음의 글(설명·결과)에 쓰지 않는다.
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DOC_KINDS, EXT, editDocument, hwpHasViewText, readAsMarkdown, sniffKind } from '../lib/doc-desk.mjs';
import { FONT_NOTE, officeToPdf, renderHangulPages, renderPdfPages } from '../lib/doc-preview.mjs';
import { argsLookLikeRrn, newRrnNumbers, text, writeNew } from '../lib/common.mjs';

export const filesLocalOnly = ['doc_import', 'doc_read', 'doc_preview', 'doc_replace'];
export const filesTools = [...filesLocalOnly];

const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const FETCHES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const fail = (error, extra = {}) => text({ ok: false, error, ...extra });
const RRN_STOP = '입력에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 이 도구는 주민등록번호를 받지 않습니다.';
const EXISTS = '이미 있는 파일은 덮어쓰지 않습니다. 다른 이름을 주세요.';
/** 한 파일 상한 — 91쪽 hwp·25MB hwpx 가 들어가게 넉넉히 */
export const FILES_MAX_BYTES = 64 * 1024 * 1024;
const MB = (n) => `${Math.round(n / 1024 / 1024)}MB`;
const sha256 = (u8) => crypto.createHash('sha256').update(u8).digest('hex');

/** 작업 폴더 — K_LABOR_WORKDIR, 없으면 지금 폴더 아래 k-labor-work */
export const workDir = () => path.resolve(process.env.K_LABOR_WORKDIR || 'k-labor-work');

async function readDoc(file) {
  const p = String(file ?? '').trim();
  if (!p) return '파일 경로를 주세요.';
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return `파일이 없습니다: ${p}`;
  if (fs.statSync(p).size > FILES_MAX_BYTES) return `${MB(FILES_MAX_BYTES)} 를 넘는 파일은 받지 않습니다.`;
  const bytes = new Uint8Array(fs.readFileSync(p));
  const kind = await sniffKind(bytes);
  if (!kind) return `${DOC_KINDS.join('·')} 파일이 아닙니다(암호가 걸렸거나 옛 형식일 수 있습니다): ${p}`;
  return { path: p, bytes, kind };
}

/** 새 이름 고르기 — outFile 을 주면 그 이름만(있으면 거절), 아니면 원본 옆에 「이름.tag.확장자」, 있으면 -2, -3 … */
function writeOut(bytes, { outFile, src, tag, ext }) {
  if (outFile) {
    const o = path.resolve(outFile);
    if (path.extname(o).toLowerCase() !== ext) return { error: `결과 파일 확장자는 ${ext} 여야 합니다.` };
    if (src && o === path.resolve(src)) return { error: '원본 파일에는 쓰지 않습니다. 다른 이름을 주세요.' };
    fs.mkdirSync(path.dirname(o), { recursive: true });
    return writeNew(o, bytes) ? { file: o } : { error: EXISTS };
  }
  const base = path.join(path.dirname(path.resolve(src)), `${path.basename(src, path.extname(src))}.${tag}`);
  for (let i = 1; i < 1000; i++) {
    const o = `${base}${i === 1 ? '' : `-${i}`}${ext}`;
    if (writeNew(o, bytes)) return { file: o };
  }
  return { error: EXISTS };
}

function decodeBase64(s) {
  const clean = String(s).replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(clean)) return null;
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

async function fetchHttps(url) {
  let u;
  try { u = new URL(url); } catch { return '주소 꼴이 아닙니다.'; }
  if (u.protocol !== 'https:') return 'https 주소만 받습니다.';
  if (u.username || u.password) return '주소에 계정 정보를 넣지 마세요.';
  const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
  if (!res.ok) return `주소에서 파일을 받지 못했습니다(HTTP ${res.status}).`;
  const len = Number(res.headers.get('content-length') || 0);
  if (len > FILES_MAX_BYTES) return `${MB(FILES_MAX_BYTES)} 를 넘는 파일은 받지 않습니다.`;
  const chunks = [];
  let total = 0;
  for await (const ch of res.body) {
    total += ch.length;
    if (total > FILES_MAX_BYTES) return `${MB(FILES_MAX_BYTES)} 를 넘는 파일은 받지 않습니다.`;
    chunks.push(ch);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

const safeName = (s) => String(s ?? '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '').slice(0, 120);

export function registerFiles(server) {
  server.registerTool(
    'doc_import',
    {
      title: '문서 가져오기 — 경로·https 주소·base64 를 작업 폴더로',
      description:
        '에이전트가 받은 파일을 작업 폴더(K_LABOR_WORKDIR, 없으면 ./k-labor-work)에 새 파일로 둔다. ' +
        '세 곳 중 하나로 준다: path(이 PC 의 파일·채팅 첨부 경로), url(https 주소 — 서명 링크 포함), base64(메일·드라이브 커넥터가 돌려준 내용). ' +
        `형식은 확장자가 아니라 내용으로 가린다(${DOC_KINDS.join('·')}). ${MB(FILES_MAX_BYTES)} 까지. 같은 이름이 있으면 -2, -3 을 붙인다. ` +
        '돌려줌: file(작업 폴더 경로) · kind · bytes · sha256. 다음 단계는 doc_read·doc_preview·doc_replace.',
      inputSchema: {
        path: z.string().max(1000).optional().describe('이 PC 의 파일 경로'),
        url: z.string().max(4000).optional().describe('https 주소'),
        base64: z.string().max(Math.ceil((FILES_MAX_BYTES * 4) / 3) + 100).optional().describe('파일 내용(base64, data: 머리 허용)'),
        name: z.string().max(200).optional().describe('저장 이름(확장자는 내용에 맞춰 붙인다)'),
      },
      annotations: FETCHES,
    },
    async (a) => {
      const given = ['path', 'url', 'base64'].filter((k) => a[k]);
      if (given.length !== 1) return fail('path·url·base64 중 하나만 주세요.');
      let bytes;
      let from = '';
      if (a.path) {
        const p = String(a.path).trim();
        if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return fail(`파일이 없습니다: ${p}`);
        if (fs.statSync(p).size > FILES_MAX_BYTES) return fail(`${MB(FILES_MAX_BYTES)} 를 넘는 파일은 받지 않습니다.`);
        bytes = new Uint8Array(fs.readFileSync(p));
        from = path.basename(p);
      } else if (a.url) {
        let r;
        try { r = await fetchHttps(a.url); } catch (e) { return fail(`주소에서 파일을 받지 못했습니다: ${e?.name === 'TimeoutError' ? '시간 초과' : '연결 실패'}`); }
        if (typeof r === 'string') return fail(r);
        bytes = r;
        try { from = decodeURIComponent(path.basename(new URL(a.url).pathname)); } catch { from = ''; }
      } else {
        bytes = decodeBase64(a.base64);
        if (!bytes) return fail('base64 꼴이 아닙니다.');
        if (bytes.length > FILES_MAX_BYTES) return fail(`${MB(FILES_MAX_BYTES)} 를 넘는 파일은 받지 않습니다.`);
      }
      if (!bytes.length) return fail('빈 파일입니다.');
      const kind = await sniffKind(bytes);
      if (!kind) return fail(`${DOC_KINDS.join('·')} 파일이 아닙니다(암호가 걸렸거나 옛 형식일 수 있습니다).`);
      const stem = safeName(path.basename(a.name || from || 'document', path.extname(a.name || from || ''))) || 'document';
      const dir = workDir();
      fs.mkdirSync(dir, { recursive: true });
      let file = null;
      for (let i = 1; i < 1000 && !file; i++) {
        const o = path.join(dir, `${stem}${i === 1 ? '' : `-${i}`}${EXT[kind]}`);
        if (writeNew(o, bytes)) file = o;
      }
      if (!file) return fail(EXISTS);
      return text({ ok: true, file, kind, bytes: bytes.length, sha256: sha256(bytes), next: ['doc_read', 'doc_preview', 'doc_replace'] });
    },
  );

  server.registerTool(
    'doc_read',
    {
      title: '문서 읽기 — 한글·워드·파워포인트·엑셀·pdf 를 마크다운 파일로',
      description:
        '본문을 마크다운 파일로 쓴다(제목·표 유지, 엑셀은 시트마다 표). 본문은 응답에 싣지 않는다 — outFile 을 읽어라. ' +
        'hwp·hwpx·pdf = kordoc, docx·pptx·xlsx = 저장소 오피스 엔진. 변경 내용 추적이 남은 docx 는 problems 에 적는다. 파일은 고치지 않는다.',
      inputSchema: {
        file: z.string().max(1000).describe('문서 경로'),
        outFile: z.string().max(1000).optional().describe('마크다운 결과 경로(.md, 비우면 원본 옆)'),
        maxRows: z.number().int().min(1).max(100_000).optional().describe('엑셀 시트마다 읽을 최대 행(기본 2000)'),
      },
      annotations: WRITES,
    },
    async (a) => {
      const f = await readDoc(a.file);
      if (typeof f === 'string') return fail(f);
      let r;
      try {
        r = await readAsMarkdown(f.bytes, f.kind, { maxRows: a.maxRows });
      } catch (e) {
        return fail(`읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}`, { kind: f.kind });
      }
      const md = new TextEncoder().encode(r.markdown);
      const w = writeOut(md, { outFile: a.outFile, src: f.path, tag: 'read', ext: '.md' });
      if (w.error) return fail(w.error);
      return text({
        ok: true,
        file: f.path,
        kind: f.kind,
        outFile: w.file,
        chars: r.markdown.length,
        headings: (r.markdown.match(/^#{1,6} /gm) ?? []).length,
        tables: (r.markdown.match(/^\|( ---)+ \|$|^\|( --- \|)+$/gm) ?? []).length,
        ...(r.pages ? { pages: r.pages } : {}),
        problems: r.problems ?? [],
        ...(f.kind === 'hwp' && hwpHasViewText(f.bytes) ? { note: '변경 내용 추적 또는 배포용 문서입니다. 읽기는 되지만 doc_replace 로 고치지 않습니다.' } : {}),
      });
    },
  );

  server.registerTool(
    'doc_preview',
    {
      title: '문서 쪽 그림(PNG) 만들기',
      description:
        '쪽마다 PNG 를 새 파일로 쓴다(한 번에 20쪽까지). 한글(hwp·hwpx) = rhwp 조판, pdf = pdf.js, docx·pptx·xlsx = 이 PC 에 LibreOffice 가 있을 때 pdf 로 바꿔 그린다. ' +
        `${FONT_NOTE} 그림 부품(@napi-rs/canvas)이 없으면 한글은 SVG 로만 쓴다. 파일은 고치지 않는다.`,
      inputSchema: {
        file: z.string().max(1000).describe('문서 경로'),
        pages: z.array(z.number().int().min(1).max(100_000)).max(20).optional().describe('쪽 번호(1부터, 비우면 앞 20쪽까지)'),
        scale: z.number().min(0.5).max(4).optional().describe('배율(기본 1.5)'),
        outDir: z.string().max(1000).optional().describe('그림 폴더(비우면 원본 옆 「이름.pages」)'),
      },
      annotations: WRITES,
    },
    async (a) => {
      const f = await readDoc(a.file);
      if (typeof f === 'string') return fail(f);
      let r;
      let via = f.kind;
      try {
        if (f.kind === 'hwp' || f.kind === 'hwpx') r = await renderHangulPages(f.bytes, { pages: a.pages, scale: a.scale });
        else {
          let pdf = f.bytes;
          if (f.kind !== 'pdf') {
            pdf = officeToPdf(f.bytes, EXT[f.kind]);
            if (!pdf) return fail('이 PC 에 LibreOffice(soffice)가 없거나 pdf 로 바꾸지 못해 쪽 그림을 만들지 못했습니다. doc_read 로 내용을 보거나 pdf 로 저장해 다시 주세요.', { kind: f.kind });
            via = `${f.kind}→pdf(LibreOffice)`;
          }
          r = await renderPdfPages(pdf, { pages: a.pages, scale: a.scale });
        }
      } catch (e) {
        return fail(`쪽 그림을 만들지 못했습니다: ${e instanceof Error ? e.message : String(e)}`, { kind: f.kind });
      }
      const dir = path.resolve(a.outDir || path.join(path.dirname(f.path), `${path.basename(f.path, path.extname(f.path))}.pages`));
      fs.mkdirSync(dir, { recursive: true });
      const files = [];
      for (const p of r.pages) {
        const n = String(p.page).padStart(3, '0');
        const [bytes, ext] = p.png ? [p.png, '.png'] : [new TextEncoder().encode(p.svg), '.svg'];
        const o = path.join(dir, `p${n}${ext}`);
        if (!writeNew(o, bytes)) return fail(`${EXISTS} (${o})`, { written: files });
        files.push(o);
      }
      return text({ ok: true, file: f.path, kind: f.kind, via, pageCount: r.pageCount, files, ...(r.canvas ? {} : { warning: '그림 부품(@napi-rs/canvas)이 없어 SVG 로 썼습니다.' }), note: f.kind === 'pdf' ? undefined : FONT_NOTE });
    },
  );

  server.registerTool(
    'doc_replace',
    {
      title: '문서 찾아 바꾸기·글자색 바꾸기·저장',
      description:
        '한글(hwp·hwpx)·워드·파워포인트·엑셀의 글자를 모든 자리에서 바꾸고(표 안 포함), 글자색을 한꺼번에 바꾼다(예 빨강·초록 → 검정). ' +
        '원본은 두고 새 파일로 쓴다. 글자 모양·머리 정보·쪽 설정은 건드리지 않는다. ' +
        'hwp 는 서식 그대로 hwpx 로 옮겨 고친다(saveAs 기본 hwpx, hwp 를 고르면 다시 HWP 5.x 로 쓰고 손실을 losses 에 적는다). ' +
        '변경 내용 추적·배포용 hwp 는 고치지 않고 이유를 돌려준다. 글자 모양이 갈라진 곳에 걸쳐 못 바꾼 글자는 crossRun 에, 바꾼 수는 counts 에 적는다. ' +
        '결과 파일을 다시 열어 확인한 뒤 ok 를 낸다.',
      inputSchema: {
        file: z.string().max(1000).describe('문서 경로(hwp·hwpx·docx·pptx·xlsx)'),
        replacements: z.array(z.object({ find: z.string().min(1).max(2000), replace: z.string().max(4000) })).max(500).optional().describe('찾아 바꾸기(모든 자리)'),
        recolor: z
          .object({
            from: z.array(z.string().regex(/^#?[0-9A-Fa-f]{6}$/)).max(50).optional().describe('바꿀 글자색(#RRGGBB). 예 ["#FF0000","#00B050"]'),
            to: z.string().regex(/^#?[0-9A-Fa-f]{6}$/).optional().describe('새 색(기본 #000000)'),
            allNonBlack: z.boolean().optional().describe('검정이 아닌 글자색을 모두 바꾼다'),
          })
          .optional(),
        saveAs: z.enum(['hwpx', 'hwp', 'docx', 'pptx', 'xlsx']).optional().describe('저장 형식(hwp 원본은 hwpx 기본)'),
        outFile: z.string().max(1000).optional().describe('결과 경로(비우면 원본 옆 「이름.edited」)'),
      },
      annotations: WRITES,
    },
    async (a) => {
      if (argsLookLikeRrn({ replacements: a.replacements })) return fail(RRN_STOP);
      if (!a.replacements?.length && !a.recolor) return fail('replacements 나 recolor 중 하나는 주세요.');
      if (a.recolor && !a.recolor.allNonBlack && !a.recolor.from?.length) return fail('recolor 에 from 색이나 allNonBlack:true 를 주세요.');
      const f = await readDoc(a.file);
      if (typeof f === 'string') return fail(f);
      if (f.kind === 'pdf') return fail('pdf 는 고치지 않습니다. 원본(hwp·hwpx·docx·pptx·xlsx)을 주세요.');
      if (f.kind === 'hwp' && hwpHasViewText(f.bytes))
        return fail('변경 내용 추적 또는 배포용으로 저장된 한글 문서라 고치지 않았습니다. 고치면 숨은 원문과 화면 글자가 어긋날 수 있습니다. 한글에서 변경 내용을 반영(또는 배포용 해제)하고 hwpx 로 저장해 다시 주세요.', { kind: f.kind, blocked: 'view-text' });
      const norm = (c) => `#${c.replace(/^#/, '').toUpperCase()}`;
      const recolor = a.recolor ? { from: (a.recolor.from ?? []).map(norm), to: norm(a.recolor.to ?? '#000000'), allNonBlack: !!a.recolor.allNonBlack } : undefined;
      let r;
      try {
        r = await editDocument(f.bytes, f.kind, { replacements: a.replacements ?? [], recolor, saveAs: a.saveAs });
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e), { kind: f.kind });
      }
      if (newRrnNumbers(r.textBefore, r.textAfter)) return fail('고친 결과에 주민등록번호 모양의 숫자가 새로 생겨 쓰지 않았습니다.');
      // 다시 열어 확인 — 열리지 않는 파일을 ok 로 내지 않는다
      let reopened = true;
      try {
        if (await sniffKind(r.bytes) !== r.outKind) reopened = false;
        else await readAsMarkdown(r.bytes, r.outKind, { maxRows: 5 });
      } catch {
        reopened = false;
      }
      if (!reopened) return fail('고친 파일을 다시 열지 못해 쓰지 않았습니다.', { kind: f.kind, outKind: r.outKind });
      const w = writeOut(r.bytes, { outFile: a.outFile, src: f.path, tag: 'edited', ext: EXT[r.outKind] });
      if (w.error) {
        // hwp 원본은 기본이 hwpx 로 내기라, outFile 을 .hwp 로 주면 saveAs 를 함께 줘야 한다
        const wantHwp = a.outFile && !a.saveAs && path.extname(a.outFile).toLowerCase() === '.hwp' && r.outKind === 'hwpx';
        return fail(wantHwp ? `${w.error} hwp 로 내려면 saveAs: "hwp" 를 함께 주세요(서식 일부가 바뀔 수 있어 losses 로 알려 드립니다).` : w.error);
      }
      const missed = r.counts.filter((c) => c.replaced === 0).map((c) => c.find);
      return text({
        ok: true,
        file: f.path,
        kind: f.kind,
        outFile: w.file,
        outKind: r.outKind,
        counts: r.counts,
        ...(r.recolored ? { recolored: r.recolored } : {}),
        ...(r.crossRun.length ? { crossRun: r.crossRun, crossRunNote: '글자 모양이 갈라진 곳에 걸쳐 있어 바꾸지 못한 글자입니다. 한글·오피스에서 직접 고치세요.' } : {}),
        ...(missed.length ? { notFound: missed } : {}),
        ...(r.converted ? { converted: 'hwp → hwpx(서식 유지)로 옮겨 고쳤습니다.' } : {}),
        ...(r.losses.length ? { losses: r.losses } : {}),
        ...(r.warnings.length ? { warnings: r.warnings } : {}),
        reopened,
        sha256: sha256(r.bytes),
      });
    },
  );
}
