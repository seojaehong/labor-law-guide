// office op 1건을 작업 스레드에서 돌린다 — 시간 상한을 넘으면 부모가 스레드를 끝낸다(Worker.terminate).
// 입력: workerData = { modulePath, op, input(Uint8Array|null), args, limits, sofficePath, timeoutMs }. 출력: 라이브러리 Result 그대로.
// doc.* op 는 k-labor/files 묶음(doc-jobs)을 부르고 같은 Result 모양 {ok, data, files[], warnings} 으로 바꾼다.
import { parentPort, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';

const { modulePath, op, input, args = {}, limits, sofficePath, timeoutMs } = workerData;

const MIME = {
  hwp: 'application/x-hwp',
  hwpx: 'application/hwp+zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
const omit = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
/** doc-jobs 실패 {ok:false, code, error, …} → Result 실패 */
const docFail = (r) => ({ ok: false, code: r.code ?? 'INVALID_ARGS', message: r.error, details: omit(r, ['ok', 'code', 'error']), warnings: [] });

async function runDoc(files) {
  if (op === 'doc.read') {
    const r = await files.docReadJob(input, { maxRows: args.maxRows });
    if (!r.ok) return docFail(r);
    return { ok: true, data: omit(r, ['ok', 'markdown']), files: [{ bytes: new TextEncoder().encode(r.markdown), mime: 'text/markdown; charset=utf-8' }], warnings: [] };
  }
  if (op === 'doc.replace') {
    const r = await files.docReplaceJob(input, { replacements: args.replacements, recolor: args.recolor, saveAs: args.saveAs });
    if (!r.ok) return docFail(r);
    return { ok: true, data: omit(r, ['ok', 'bytes']), files: [{ bytes: r.bytes, mime: MIME[r.outKind] }], warnings: [] };
  }
  if (op === 'doc.preview') {
    const r = await files.docPreviewJob(input, { pages: args.pages, scale: args.scale, maxPages: args.maxPages, sofficePath, timeoutMs });
    if (!r.ok) return docFail(r);
    const imgs = r.pages.map((pg) => (pg.png ? { bytes: pg.png, mime: 'image/png' } : { bytes: new TextEncoder().encode(pg.svg), mime: 'image/svg+xml' }));
    const warnings = r.canvas ? [] : [{ code: 'SVG_ONLY', message: '그림 부품(@napi-rs/canvas)이 없어 SVG 로 그렸습니다.' }];
    return { ok: true, data: { ...omit(r, ['ok', 'pages']), pages: r.pages.map((pg) => pg.page) }, files: imgs, warnings };
  }
  return { ok: false, code: 'BAD_REQUEST', message: `unknown op ${op}`, warnings: [] };
}

async function run() {
  const office = await import(pathToFileURL(modulePath).href);
  if (op.startsWith('doc.')) return runDoc(office);
  const ctx = { limits };
  switch (op) {
    case 'xlsx.inspect':
      return office.inspectXlsx(input, ctx);
    case 'xlsx.extract':
      return office.extractXlsxRows(input, { ...ctx, sheet: args.sheet, headerRow: args.headerRow, maxRows: args.maxRows });
    case 'xlsx.fill':
      return office.fillXlsxTemplate(input, { ...ctx, cells: args.cells, rows: args.rows, hiddenColumns: args.hiddenColumns, strict: args.strict === true });
    case 'xlsx.make':
      return office.makeXlsxFromSpec(args.spec, ctx);
    case 'pptx.meeting':
      return office.makeMeetingPptx(args.snapshot, { ...ctx, kind: args.kind, fontFace: args.fontFace, layout: args.layout, design: args.design, theme: args.theme });
    case 'pptx.extract':
      return office.extractPptx(input, ctx);
    case 'pptx.education':
      return office.makeEducationPptx(args.snapshot, { ...ctx, topN: args.topN, signatureRows: args.signatureRows, fontFace: args.fontFace, layout: args.layout, design: args.design, theme: args.theme });
    case 'pptx.broadcast':
      return office.makeBroadcastPptx(args.snapshot, { ...ctx, signatureRows: args.signatureRows, fontFace: args.fontFace, layout: args.layout, design: args.design, theme: args.theme });
    case 'pptx.tbm':
      return office.makeTbmPptx(args.snapshot, { ...ctx, maxHazards: args.maxHazards, signatureRows: args.signatureRows, fontFace: args.fontFace, layout: args.layout, design: args.design, theme: args.theme });
    case 'docx.extract':
      return office.extractDocx(input, ctx);
    case 'docx.make':
      return office.makeDocxFromMarkdown(args.markdown, { ...ctx, preset: args.preset, orientation: args.orientation, pageBreak: args.pageBreak, footer: args.footer });
    default:
      return { ok: false, code: 'BAD_REQUEST', message: `unknown op ${op}`, warnings: [] };
  }
}

try {
  parentPort.postMessage(await run());
} catch (e) {
  parentPort.postMessage({ ok: false, code: 'INTERNAL', message: e?.message ?? 'office op failed', warnings: [] });
}
