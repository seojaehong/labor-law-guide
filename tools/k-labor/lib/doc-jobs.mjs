// 문서 작업대 작업 — 바이트를 받아 바이트·결과를 돌려준다. 파일 경로·네트워크를 모른다.
//   PC 판(groups/files.mjs)과 원격 작업자(convert-worker /jobs 의 doc.* op)가 이 셋을 똑같이 부른다.
//   같은 함수·같은 묶음이라 같은 입력이면 같은 결과가 나온다(결과 파일 sha256 으로 대조).
// 돌려줌: 성공 {ok:true, …} · 실패 {ok:false, code, error, …}
//   code = UNSUPPORTED_INPUT(문서 아님·pdf 고치기·변경 추적 hwp) · INVALID_ARGS(주민번호 모양·빈 요청·없는 쪽)
//          · COUNT_MISMATCH(바꾼 수 불일치 또는 crossRun 경고 — 결과 바이트를 내지 않음)
//          · PRESERVATION_LOSS(서식 그대로 못 옮김) · WRITE_FAILED(고친 파일이 다시 안 열림·새 주민번호 모양) · PREVIEW_UNAVAILABLE
// ★ 공개 문구 금지어 + 포괄·대신·대행·대리·지도를 이 파일의 글에 쓰지 않는다.
import crypto from 'node:crypto';
import { DOC_KINDS, EXT, editDocument, hwpHasViewText, readAsMarkdown, sniffKind } from './doc-desk.mjs';
import { FONT_NOTE, PREVIEW_PDF_NOTE, hangulPageCount, officeToPdf, renderHangulPages, renderHangulPdf, renderPdfPages } from './doc-preview.mjs';
import { diffHwpStreams } from './hwp-native.mjs';
import { argsLookLikeRrn, newRrnNumbers } from './common.mjs';
import { COUNT_MISMATCH, badExpectedCounts, countMismatchMessage, countMismatches, hasExpectedCounts, identifyCounts, validateReplacements } from './replace-counts.mjs';

export { DOC_KINDS, EXT, FONT_NOTE, PREVIEW_PDF_NOTE, sniffKind };
export const RRN_STOP = '입력에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 이 도구는 주민등록번호를 받지 않습니다.';
export const VIEW_TEXT_STOP =
  '변경 내용 추적 또는 배포용으로 저장된 한글 문서라 고치지 않았습니다. 고치면 숨은 원문과 화면 글자가 어긋날 수 있습니다. 한글에서 변경 내용을 반영(또는 배포용 해제)하고 hwpx 로 저장해 다시 주세요.';
export const NOT_A_DOC = `${DOC_KINDS.join('·')} 파일이 아닙니다(암호가 걸렸거나 옛 형식일 수 있습니다).`;

const sha256 = (u8) => crypto.createHash('sha256').update(u8).digest('hex');
const msg = (e) => (e instanceof Error ? e.message : String(e));
const fail = (code, error, extra = {}) => ({ ok: false, code, error, ...extra });

/** 형식 판정 — 확장자는 믿지 않는다 */
export async function docKind(bytes) {
  const kind = await sniffKind(bytes);
  return kind ? { ok: true, kind } : fail('UNSUPPORTED_INPUT', NOT_A_DOC);
}

/** 읽기 → 마크다운. 돌려줌 {ok, kind, markdown, chars, headings, tables, pages?, problems, note?} */
export async function docReadJob(bytes, { maxRows } = {}) {
  const k = await docKind(bytes);
  if (!k.ok) return k;
  let r;
  try {
    r = await readAsMarkdown(bytes, k.kind, { maxRows });
  } catch (e) {
    return fail('UNSUPPORTED_INPUT', `읽지 못했습니다: ${msg(e)}`, { kind: k.kind });
  }
  return {
    ok: true,
    kind: k.kind,
    markdown: r.markdown,
    chars: r.markdown.length,
    headings: (r.markdown.match(/^#{1,6} /gm) ?? []).length,
    tables: (r.markdown.match(/^\|( ---)+ \|$|^\|( --- \|)+$/gm) ?? []).length,
    ...(r.pages ? { pages: r.pages } : {}),
    problems: r.problems ?? [],
    ...(k.kind === 'hwp' && hwpHasViewText(bytes) ? { note: '변경 내용 추적 또는 배포용 문서입니다. 읽기는 되지만 doc_replace 로 고치지 않습니다.' } : {}),
  };
}

/**
 * 쪽 그림. 돌려줌 {ok, kind, via, pageCount, pages:[{page, png?, svg?}], canvas, note?}
 * maxPages(기본·상한 20)를 넘는 쪽은 그리지 않는다. sofficePath·timeoutMs 는 워드·파워포인트·엑셀을 pdf 로 바꿀 LibreOffice 설정(원격 작업자가 준다).
 */
export async function docPreviewJob(bytes, { pages, scale, maxPages: wantMax = 20, sofficePath, timeoutMs } = {}) {
  const maxPages = Math.max(1, Math.min(20, wantMax));
  const k = await docKind(bytes);
  if (!k.ok) return k;
  let r;
  let via = k.kind;
  try {
    if (k.kind === 'hwp' || k.kind === 'hwpx') r = await renderHangulPages(bytes, { pages, scale, maxPages });
    else {
      let pdf = bytes;
      if (k.kind !== 'pdf') {
        pdf = officeToPdf(bytes, EXT[k.kind], { sofficePath, timeoutMs });
        if (!pdf) return fail('PREVIEW_UNAVAILABLE', 'LibreOffice(soffice)가 없거나 pdf 로 바꾸지 못해 쪽 그림을 만들지 못했습니다. doc_read 로 내용을 보거나 pdf 로 저장해 다시 주세요.', { kind: k.kind });
        via = `${k.kind}→pdf(LibreOffice)`;
      }
      r = await renderPdfPages(pdf, { pages, scale, maxPages });
    }
  } catch (e) {
    const m = msg(e);
    return fail(/없는 쪽 번호|쪽까지 그립니다/.test(m) ? 'INVALID_ARGS' : 'PREVIEW_UNAVAILABLE', `쪽 그림을 만들지 못했습니다: ${m}`, { kind: k.kind });
  }
  return { ok: true, kind: k.kind, via, pageCount: r.pageCount, pages: r.pages, canvas: !!r.canvas, ...(k.kind === 'pdf' ? {} : { note: FONT_NOTE }) };
}

/**
 * 한글(hwp·hwpx) → 보기용 pdf. 휴대폰·앱처럼 한글 파일을 못 여는 곳에서 결과를 보게 한다(원본은 그대로 한글).
 * 돌려줌 {ok, kind, bytes, pageCount, note, sha256} — 글꼴은 나눔고딕으로 바꿔 그려 쪽 나눔이 한글과 다를 수 있다(note·pdf 문서 정보에 남김)
 */
export async function docPdfJob(bytes, { title } = {}) {
  const k = await docKind(bytes);
  if (!k.ok) return k;
  if (k.kind !== 'hwp' && k.kind !== 'hwpx') return fail('UNSUPPORTED_INPUT', '보기용 pdf 는 한글(hwp·hwpx)만 만듭니다. 워드·파워포인트·엑셀은 doc_preview 로 쪽 그림을 보세요.', { kind: k.kind });
  let r;
  try {
    r = await renderHangulPdf(bytes, { title });
  } catch (e) {
    return fail(/쪽까지 만듭니다/.test(msg(e)) ? 'INVALID_ARGS' : 'PREVIEW_UNAVAILABLE', `보기용 pdf 를 만들지 못했습니다: ${msg(e)}`, { kind: k.kind });
  }
  if (!r) return fail('PREVIEW_UNAVAILABLE', '그림 부품(@napi-rs/canvas)이 없어 보기용 pdf 를 만들지 못했습니다.', { kind: k.kind });
  return { ok: true, kind: k.kind, bytes: r.bytes, pageCount: r.pageCount, note: PREVIEW_PDF_NOTE, sha256: sha256(r.bytes) };
}

/**
 * 찾아 바꾸기·글자색 바꾸기. 고친 바이트를 다시 열어 확인한 뒤에만 ok.
 * replacements[i].expectedCount(선택) — 엔진이 바꿀 것으로 예상하는 수. 수가 다르거나 해당 항목에 crossRun 경고가 있으면 결과 바이트 없이
 *   {ok:false, code:'COUNT_MISMATCH', mismatches:[{find, expected, found, replaced, crossRun?}], counts} 를 돌려준다(어디에도 쓰지 않음).
 * 돌려줌 {ok, kind, outKind, bytes, counts, recolored?, crossRun?, crossRunNote?, notFound?, method?, converted?, pages?, losses?, warnings?, reopened, sha256, preview?}
 * preview(한글 결과, previewPdf 를 켰을 때) = {ok, bytes, pageCount, note, sha256} 또는 {ok:false, error}
 * @param {Uint8Array} bytes
 * @param {import('./replace-counts.mjs').EditOptions & {saveAs?: string, previewPdf?: boolean, title?: string}} [options]
 */
export async function docReplaceJob(bytes, { replacements, recolor, saveAs, previewPdf = false, title } = {}) {
  if (argsLookLikeRrn({ replacements })) return fail('INVALID_ARGS', RRN_STOP);
  if (!replacements?.length && !recolor) return fail('INVALID_ARGS', 'replacements 나 recolor 중 하나는 주세요.');
  // 문자열 검사는 예상 횟수를 준 요청에만 — 주지 않은 호출은 master 와 같게 둔다
  if (hasExpectedCounts(replacements)) {
    try {
      validateReplacements(replacements ?? []);
    } catch (e) {
      return fail('INVALID_ARGS', msg(e));
    }
  }
  const badCounts = badExpectedCounts(replacements);
  if (badCounts.length) return fail('INVALID_ARGS', `expectedCount 는 1 이상의 정수로 주세요: ${badCounts.join(', ')}`);
  if (recolor && !recolor.allNonBlack && !recolor.from?.length) return fail('INVALID_ARGS', 'recolor 에 from 색이나 allNonBlack:true 를 주세요.');
  const k = await docKind(bytes);
  if (!k.ok) return k;
  if (k.kind === 'pdf') return fail('UNSUPPORTED_INPUT', 'pdf 는 고치지 않습니다. 원본(hwp·hwpx·docx·pptx·xlsx)을 주세요.', { kind: k.kind });
  if (k.kind === 'hwp' && hwpHasViewText(bytes)) return fail('UNSUPPORTED_INPUT', VIEW_TEXT_STOP, { kind: k.kind, blocked: 'view-text' });
  const norm = (c) => `#${String(c).replace(/^#/, '').toUpperCase()}`;
  const rc = recolor ? { from: (recolor.from ?? []).map(norm), to: norm(recolor.to ?? '#000000'), allNonBlack: !!recolor.allNonBlack } : undefined;
  let r;
  try {
    r = await editDocument(bytes, k.kind, { replacements: replacements ?? [], recolor: rc, saveAs });
  } catch (e) {
    const m = msg(e);
    return fail(/서식 그대로/.test(m) ? 'PRESERVATION_LOSS' : 'INVALID_ARGS', m, { kind: k.kind });
  }
  if (hasExpectedCounts(replacements)) {
    r.counts = identifyCounts(r.counts);
    const mismatches = countMismatches(replacements, r.counts, r.crossRun);
    if (mismatches.length) return fail(COUNT_MISMATCH, countMismatchMessage(mismatches), { kind: k.kind, mismatches, counts: r.counts });
  }
  if (newRrnNumbers(r.textBefore, r.textAfter)) return fail('WRITE_FAILED', '고친 결과에 주민등록번호 모양의 숫자가 새로 생겨 쓰지 않았습니다.', { kind: k.kind });
  // 다시 열어 확인 — 열리지 않는 파일을 ok 로 내지 않는다
  let reopened = true;
  try {
    if ((await sniffKind(r.bytes)) !== r.outKind) reopened = false;
    else await readAsMarkdown(r.bytes, r.outKind, { maxRows: 5 });
  } catch {
    reopened = false;
  }
  if (!reopened) return fail('WRITE_FAILED', '고친 파일을 다시 열지 못해 쓰지 않았습니다.', { kind: k.kind, outKind: r.outKind });
  // hwp 로 낸 결과는 쪽 수(rhwp 조판)와 문서 요약정보가 그대로인지 맞춰 보고, 달라졌으면 warnings 에 적는다
  const warnings = [...r.warnings];
  let pages;
  if (k.kind === 'hwp' && r.outKind === 'hwp') {
    const [before, after] = [await hangulPageCount(bytes), await hangulPageCount(r.bytes)];
    if (before != null && after != null) {
      pages = { before, after };
      if (before !== after) warnings.push(`쪽 수가 ${before}쪽에서 ${after}쪽으로 바뀌었습니다(글꼴을 바꿔 잰 값이라 한글 화면과 다를 수 있습니다). 한글에서 열어 확인하세요.`);
    }
    try {
      const d = diffHwpStreams(bytes, r.bytes);
      const summary = [...d.changed, ...d.removed].filter((n) => /SummaryInformation$/.test(n));
      if (summary.length) warnings.push('문서 요약정보(제목·지은이·만든 날짜 등)가 원본과 달라졌습니다.');
    } catch {
      warnings.push('고친 hwp 의 저장소를 다시 읽지 못해 문서 요약정보를 맞춰 보지 못했습니다.');
    }
  }
  const missed = r.counts.filter((c) => c.replaced === 0).map((c) => c.find);
  return {
    ok: true,
    kind: k.kind,
    outKind: r.outKind,
    bytes: r.bytes,
    counts: r.counts,
    ...(r.recolored ? { recolored: r.recolored } : {}),
    ...(r.crossRun.length ? { crossRun: r.crossRun, crossRunNote: '글자 모양이 갈라진 곳에 걸쳐 있어 바꾸지 못한 글자입니다. 한글·오피스에서 직접 고치세요.' } : {}),
    ...(missed.length ? { notFound: missed } : {}),
    ...(r.native ? { method: 'hwp 를 형식 변환 없이 바로 고쳤습니다(바꾼 흐름 외 바이트 그대로).' } : {}),
    ...(r.converted ? { converted: r.outKind === 'hwp' ? 'hwp → hwpx 로 옮겨 고친 뒤 hwp 로 다시 썼습니다.' : 'hwp → hwpx(서식 유지)로 옮겨 고쳤습니다.' } : {}),
    ...(pages ? { pages } : {}),
    ...(r.losses.length ? { losses: r.losses } : {}),
    ...(warnings.length ? { warnings } : {}),
    reopened,
    sha256: sha256(r.bytes),
    ...(previewPdf && (r.outKind === 'hwp' || r.outKind === 'hwpx') ? { preview: await previewOf(r.bytes, title) } : {}),
  };
}

/** 고친 한글 결과의 보기용 pdf — 못 만들어도 고치기는 성공으로 두고 이유만 적는다 */
async function previewOf(bytes, title) {
  const p = await docPdfJob(bytes, { title });
  return p.ok ? { ok: true, bytes: p.bytes, pageCount: p.pageCount, note: p.note, sha256: p.sha256 } : { ok: false, error: p.error };
}
