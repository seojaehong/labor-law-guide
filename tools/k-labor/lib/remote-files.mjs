// 원격 파일 도구 — 로그인(OAuth)한 사람만 쓰는 문서 작업대 원격판(설계 §5, 사용자 결정 261212: S3 서울 + 파일 도구만 OAuth).
//
//   doc_upload_link   올림용 서명 PUT 주소를 준다(에이전트가 그 주소로 파일을 올린다). 파일은 서버를 거치지 않는다.
//   doc_read          올린 파일을 마크다운으로 읽는다(길면 offset 으로 나눠 받는다).
//   doc_replace       찾아 바꾸기·글자색 바꾸기. 결과는 새 fileId 로 남고, 내려받기 링크와(한글이면) 일의 무늬 편집기 링크를 준다.
//   doc_download_link 올린 파일·결과 파일의 링크를 다시 받는다(링크가 만료됐을 때).
//   doc_preview       쪽 그림. 앱에 따라 대화 안 뷰어(MCP Apps)·그림 블록·편집기 링크 중 하나로 보여 준다(lib/agent-display.mjs).
//
// 「대화로 보내기」 — 한글 링크를 줄 때마다 그 사람 칸에 빈 자리 하나(saveFileId, .hwpx)와 그 자리만 쓸 수 있는 서명 표를 만든다.
//   표는 편집기 링크의 # 뒤에 실리고, 편집기가 저장할 때 /api/doc-files/save 에 표를 내고 그 자리의 서명 PUT 을 받아 올린다.
//   그래서 고친 문서가 같은 칸의 새 fileId 로 돌아와 doc_read·doc_preview·doc_replace 로 이어 다룬다(ctx.signSave 가 있을 때만).
//
// 무거운 일은 서울 Lambda 작업자(convert-worker /jobs)가 하고, 이 파일은 서명 주소만 만든다. 같은 엔진(doc-jobs)이라 PC 판과 결과 바이트가 같다.
// ★ 사람마다 저장 칸이 다르다(files/<로그인 식별자 해시>/…). 다른 사람의 fileId 로는 내 칸에 닿지 않는다.
// ★ 고객 파일 이름은 키에 넣지 않는다. 형식(확장자)만 fileId 끝에 붙는다.
// ★ 보관 — 1시간이 지난 파일부터 지우고, 늦어도 하루 안에 모두 지운다. 지우는 때: 올릴 때마다 그 사람 칸을 쓸고,
//   하루 한 번 크론이 전체를, 버킷 수명 규칙(모든 객체 1일 만료)이 상한으로. 그래서 「1시간 뒤 바로 지운다」고 약속하지 않는다.
// ★ 주민등록번호 모양 입력은 작업자(doc-jobs)가 거절한다. 공개 문구 금지어 + 포괄·대신·대행·대리·지도를 쓰지 않는다.
import crypto from 'node:crypto';
import { z } from 'zod';
import { mask, toolFailure } from './common.mjs';
import { DOWNLOAD_TTL_SEC, EDITOR_TTL_SEC, RESULT_RETENTION_SEC, RETENTION_MAX_SEC, SAVE_TTL_SEC, downloadName, resultLinks, userScope } from './doc-links.mjs';
import { DISPLAY_MODES, chooseDisplay } from './agent-display.mjs';
import { MCP_APP_MIME, PREVIEW_VIEW_URI, claudeUiDomain, previewViewHtml } from './preview-view.mjs';
import { COUNT_MISMATCH, EXPECTED_COUNT_MAX, countMismatchMessage, countMismatches, hasExpectedCounts, pickMismatches } from './replace-counts.mjs';

/** 뷰어 안에 편집 화면(/doc-edit)을 띄울 앱 — next.config 의 frame-ancestors(src/lib/hwp/embed-frame.ts)에 그 앱 화면 출처를 연 것만 */
export const EMBED_APPS = new Set(['claude', 'chatgpt']);
export const REMOTE_FILE_KINDS = ['hwp', 'hwpx', 'docx', 'pptx', 'xlsx', 'pdf'];
export const remoteFilesTools = ['doc_upload_link', 'doc_read', 'doc_replace', 'doc_download_link', 'doc_preview'];
/** doc_preview 한 번에 그리는 쪽 수(작업자 상한 20 보다 작게 — 대화에 싣는 양을 줄인다) */
export const PREVIEW_MAX_PAGES = 5;
/** image 방식에서 도구 결과에 싣는 그림 합계 상한(Vercel 응답 4.5MB 안, base64 로 1.34배) */
export const PREVIEW_INLINE_MAX_BYTES = 3 * 1024 * 1024;
/** 작업자 기본 입력 상한(JOB_MAX_INPUT_BYTES)과 맞춘다 */
export const REMOTE_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
export const UPLOAD_TTL_SEC = 15 * 60;
/** 작업자가 입력을 받아 갈 서명 GET 수명 — 작업 제한 시간(120초)보다 넉넉히 */
const JOB_INPUT_TTL_SEC = 5 * 60;
const JOB_OUTPUT_TTL_SEC = 5 * 60;
/** doc_read 한 번에 돌려주는 글자 수 */
export const READ_CHUNK_CHARS = 30_000;

const FILE_ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(hwp|hwpx|docx|pptx|xlsx|pdf)$/;
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

/**
 * 문자열은 주민번호 모양을 가린다. 단 서명 주소(…Url)와 서버가 만든 fileId 는 건드리지 않는다 — 가리면 링크·id 가 깨진다.
 * (UUID 의 숫자 칸이 주민번호 모양으로 읽혀 약 1% 의 fileId 가 「9b******-*******-…」로 가려지던 문제. fileId 는 무작위 값이라 개인정보가 아니다)
 */
const keepAsIs = (k, v) => /url$/i.test(k) || (/fileid$/i.test(k) && parseFileId(v) !== null);
function out(obj, failureCode = 'invalid_request') {
  return {
    ...(obj?.ok === false ? { [toolFailure]: failureCode } : {}),
    content: [{ type: 'text', text: JSON.stringify(obj, (k, v) => (typeof v === 'string' && !keepAsIs(k, v) ? mask(v) : v), 2) }],
  };
}
const fail = (error, extra = {}, code = 'invalid_request') => out({ ok: false, error, ...extra }, code);

export const parseFileId = (id) => {
  const m = typeof id === 'string' ? FILE_ID.exec(id) : null;
  return m ? { id, kind: m[2] } : null;
};
const newId = (kind) => `${crypto.randomUUID()}.${kind}`;
const keyOf = (scope, fileId) => `files/${scope}/${fileId}`;
export const kindFromName = (name) => {
  const m = /\.([A-Za-z0-9]{2,5})$/.exec(String(name ?? '').trim());
  const k = m?.[1].toLowerCase();
  return REMOTE_FILE_KINDS.includes(k) ? k : null;
};

/**
 * 작업자 호출(HTTP). 응답 JSON 을 그대로 돌려준다({ok, data, output?, code?, message?}).
 * @param {{ url: string, token: string, fetchImpl?: typeof fetch, timeoutMs?: number }} cfg
 */
export function workerClient({ url, token, fetchImpl = fetch, timeoutMs = 150_000 }) {
  const endpoint = `${new URL(url).origin}/jobs`;
  return async (body) => {
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { ok: false, code: 'WORKER_UNREACHABLE', message: '문서 작업 서버에 닿지 못했습니다. 잠시 뒤 다시 해 보세요.' };
    }
    try {
      return await res.json();
    } catch {
      return { ok: false, code: 'WORKER_BAD_REPLY', message: `문서 작업 서버 응답을 읽지 못했습니다(${res.status}).` };
    }
  };
}

/** 작업자 실패 → 도구 실패. 작업자의 영어 메시지는 코드별로 우리말을 앞에 둔다 */
function workerFail(r, extra = {}) {
  const known = {
    INPUT_FETCH_FAILED: '올린 파일을 가져오지 못했습니다. 올림이 끝났는지, fileId 가 맞는지 확인하세요.',
    INPUT_TOO_LARGE: '파일이 작업 상한을 넘습니다.',
    OUTPUT_TOO_LARGE: '결과 파일이 작업 상한을 넘습니다.',
    TIMEOUT: '작업이 제한 시간을 넘었습니다.',
  };
  // 예상 횟수가 어긋난 거절은 작업자 잘못이 아니라 요청과 문서가 다른 것 — 항목마다 예상·찾은 수를 그대로 싣는다
  // 작업자 응답의 글·칸을 그대로 넘기지 않는다 — 정한 칸만 골라 우리 문구로 다시 만든다
  if (r?.code === COUNT_MISMATCH) {
    const mismatches = pickMismatches(r.details?.mismatches);
    return fail(mismatches.length ? countMismatchMessage(mismatches) : '바꾼 수가 예상과 다르거나 남은 자리 경고가 있어 고치지 않았습니다.', { code: COUNT_MISMATCH, mismatches, ...extra });
  }
  return fail(known[r?.code] ?? r?.message ?? '문서 작업에 실패했습니다.', { code: r?.code ?? 'WORKER_ERROR', ...extra }, 'internal_error');
}

/**
 * @param {*} server McpServer(또는 registerTool 을 가진 얇은 중계)
 *   ctx.resources: registerResource 를 가진 진짜 McpServer(대화 안 뷰어 ui:// 화면 등록). 없으면 뷰어를 싣지 않는다.
 *   ctx.clientName: 로그인한 앱이 밝힌 이름(쪽 그림을 보여 주는 방식 고르기에만 쓴다).
 *   ctx.fetchImpl: image 방식에서 쪽 그림 바이트를 받을 때(시험용).
 * @param {{
 *   storage: { signPut, signPutForWorker, signGet, head, deleteObject, sweep? },
 *   runJob: (body: object) => Promise<any>,
 *   sub: () => string | undefined,
 *   siteUrl?: string,
 *   maxUploadBytes?: number,
 *   resources?: { registerResource: Function },
 *   clientName?: () => string | undefined,
 *   fetchImpl?: typeof fetch,
 *   signSave?: (p: { scope: string, fileId: string }, ttlSec: number) => string,
 * }} ctx
 *   ctx.signSave: 「대화로 보내기」 표 서명(src/lib/mcp/doc-save.ts). 없으면 편집기 저장은 내려받기만 된다.
 */
export function registerRemoteFiles(server, ctx) {
  const maxUpload = ctx.maxUploadBytes ?? REMOTE_UPLOAD_MAX_BYTES;
  const MB = (n) => `${Math.round(n / 1048576)}MB`;
  const scope = () => {
    const s = ctx.sub();
    if (!s) throw new Error('로그인이 필요합니다');
    return userScope(s);
  };
  /** 「대화로 보내기」 자리 — 한글 파일의 편집기 링크에만. 자리는 표가 쓰기 전까지 저장소에 아무것도 만들지 않는다 */
  const saveSlot = (kind) => {
    if (!ctx.signSave || (kind !== 'hwp' && kind !== 'hwpx')) return undefined;
    const fileId = newId('hwpx');
    return {
      fileId,
      token: ctx.signSave({ scope: scope(), fileId }, SAVE_TTL_SEC),
      expiresAt: new Date(Date.now() + SAVE_TTL_SEC * 1000).toISOString(),
    };
  };
  /** 결과 링크. embedUrl(대화 안 뷰어 편집 화면)은 doc_preview 만 쓰므로 나머지 도구에서는 뺀다 */
  const linksFor = async (key, name, kind, bytes, { embed = false } = {}) => {
    const links = await resultLinks({ storage: ctx.storage, key, name, kind, bytes, siteUrl: ctx.siteUrl, save: saveSlot(kind) });
    if (!embed) delete links.embedUrl;
    return links;
  };

  /** 내 칸에 있는 파일인지 확인하고 크기를 돌려준다 */
  async function mine(fileId) {
    const f = parseFileId(fileId);
    if (!f) return { error: 'fileId 가 이상합니다. doc_upload_link 나 doc_replace 가 준 값을 그대로 주세요.' };
    const key = keyOf(scope(), f.id);
    const h = await ctx.storage.head(key);
    if (!h) return { error: `파일이 없습니다. 올림이 끝나지 않았거나 보관 시간(${RESULT_RETENTION_SEC / 60}분)이 지나 지워졌습니다.` };
    return { ...f, key, bytes: h.bytes };
  }

  server.registerTool(
    'doc_upload_link',
    {
      title: '문서 올리기 — 올림용 링크 받기',
      description:
        `한글(hwp·hwpx)·워드·파워포인트·엑셀·pdf 를 올릴 서명 링크를 준다. 받은 uploadUrl 로 파일 바이트를 HTTP PUT 하고(headers 그대로), ` +
        `끝나면 fileId 로 doc_read·doc_replace 를 부른다. 예: curl -X PUT -H "content-length: <bytes>" --data-binary @파일 "<uploadUrl>". ` +
        `bytes 는 파일 크기와 정확히 같아야 올라간다. 상한 ${MB(maxUpload)}, 링크 ${UPLOAD_TTL_SEC / 60}분, 파일은 ${RESULT_RETENTION_SEC / 60}분 동안 보관을 약속하고 그 뒤로 지우며, 늦어도 ${RETENTION_MAX_SEC / 3600}시간 안에 모두 지워진다. ` +
        '파일은 서울 리전 비공개 저장소에 로그인한 사람별 칸으로 들어가고 다른 사람은 열 수 없다.',
      inputSchema: {
        name: z.string().min(1).max(200).describe('파일 이름(확장자로 형식을 정한다: .hwp .hwpx .docx .pptx .xlsx .pdf)'),
        bytes: z.number().int().min(1).describe('파일 크기(바이트)'),
      },
      annotations: WRITES,
    },
    async (a) => {
      const kind = kindFromName(a.name);
      if (!kind) return fail(`확장자가 ${REMOTE_FILE_KINDS.join('·')} 중 하나여야 합니다.`);
      if (a.bytes > maxUpload) return fail(`${MB(maxUpload)} 를 넘는 파일은 받지 않습니다.`);
      const fileId = newId(kind);
      const s = scope();
      // 이 사람 칸의 1시간 지난 파일을 먼저 지운다(크론은 하루 한 번). 실패해도 올림은 막지 않는다.
      if (ctx.storage.sweep) await ctx.storage.sweep(`files/${s}/`, RESULT_RETENTION_SEC).catch(() => {});
      const put = await ctx.storage.signPut(keyOf(s, fileId), { ttlSec: UPLOAD_TTL_SEC, bytes: a.bytes });
      return out({
        ok: true, fileId, kind, method: 'PUT', uploadUrl: put.url, headers: put.headers, uploadExpiresAt: put.expiresAt,
        next: ['doc_read', 'doc_replace', 'doc_download_link'],
      });
    },
  );

  server.registerTool(
    'doc_read',
    {
      title: '문서 읽기 — 올린 파일을 마크다운으로',
      description:
        `올린 파일(fileId)의 본문을 마크다운으로 돌려준다(제목·표 유지, 엑셀은 시트마다 표). 한 번에 ${READ_CHUNK_CHARS.toLocaleString('en-US')}자까지 — ` +
        '더 있으면 nextOffset 을 offset 으로 주고 다시 부른다. 파일은 고치지 않는다.',
      inputSchema: {
        fileId: z.string().max(80).describe('doc_upload_link·doc_replace 가 준 fileId'),
        offset: z.number().int().min(0).optional().describe('이어 읽을 글자 위치(nextOffset)'),
        maxRows: z.number().int().min(1).max(100_000).optional().describe('엑셀 시트마다 읽을 최대 행(기본 2000)'),
      },
      annotations: READS,
    },
    async (a) => {
      const f = await mine(a.fileId);
      if (f.error) return fail(f.error);
      const input = await ctx.storage.signGet(f.key, { ttlSec: JOB_INPUT_TTL_SEC });
      const r = await ctx.runJob({ op: 'doc.read', inputUrl: input.url, args: a.maxRows ? { maxRows: a.maxRows } : {} });
      if (!r?.ok) return workerFail(r);
      const { markdown = '', ...meta } = r.data ?? {};
      const offset = Math.min(a.offset ?? 0, markdown.length);
      const end = Math.min(offset + READ_CHUNK_CHARS, markdown.length);
      return out({
        ok: true, fileId: f.id, ...meta, ...(meta.kind && meta.kind !== f.kind ? { kindNote: `실제 형식은 ${meta.kind} 입니다(이름의 확장자와 다름).` } : {}),
        offset, ...(end < markdown.length ? { nextOffset: end } : {}), markdown: markdown.slice(offset, end),
      });
    },
  );

  server.registerTool(
    'doc_replace',
    {
      title: '문서 고치기 — 찾아 바꾸기·글자색 바꾸기',
      description:
        '올린 파일(fileId)에서 글자를 찾아 바꾸거나 글자색을 바꾼다. 원본은 그대로 두고 결과를 새 fileId(resultFileId)로 남긴다. ' +
        'hwp 는 형식 변환 없이 바로 고친다(saveAs:"hwpx" 면 hwpx 로). 고친 파일을 다시 열어 본 뒤에만 성공으로 낸다. ' +
        'expectedCount를 준 항목은 엔진이 바꾼 수가 예상과 같고 남은 자리 경고(crossRun)가 없어야 한다. 어긋나면 결과를 쓰지 않고 mismatches를 돌려준다. ' +
        '결과에 downloadUrl(내려받기)과, 한글이면 editorUrl(일의 무늬 편집기에서 바로 열기)이 붙는다 — 사용자에게 그 링크를 보여 주면 된다. 링크가 만료되면 doc_download_link. ' +
        'saveFileId 가 붙으면 사용자가 편집기에서 「대화로 보내기」를 누른 뒤 그 fileId 로 고친 문서를 이어 읽을 수 있다.',
      inputSchema: {
        fileId: z.string().max(80).describe('고칠 파일의 fileId'),
        replacements: z.array(z.object({
          find: z.string().min(1).max(500),
          replace: z.string().max(2000),
          expectedCount: z.number().int().min(1).max(EXPECTED_COUNT_MAX).optional().describe('예상 치환 횟수. 바꾼 수가 다르거나 해당 항목에 crossRun 경고가 있으면 거절한다'),
        })).max(200).optional().describe('찾아 바꾸기 목록'),
        recolor: z.object({
          from: z.array(z.string().regex(/^#?[0-9A-Fa-f]{6}$/)).max(20).optional(),
          to: z.string().regex(/^#?[0-9A-Fa-f]{6}$/).optional(),
          allNonBlack: z.boolean().optional(),
        }).optional().describe('글자색 바꾸기(예: 빨강·초록 → 검정은 {allNonBlack:true})'),
        saveAs: z.enum(['hwp', 'hwpx']).optional().describe('hwp 원본의 결과 형식(기본 hwp 그대로)'),
        name: z.string().max(200).optional().describe('내려받을 때 붙일 이름(비우면 「결과」)'),
      },
      annotations: WRITES,
    },
    async (a) => {
      const f = await mine(a.fileId);
      if (f.error) return fail(f.error);
      const s = scope();
      const outKind = a.saveAs ?? f.kind;
      const resultFileId = newId(outKind);
      const outKey = keyOf(s, resultFileId);
      const [input, output] = await Promise.all([
        ctx.storage.signGet(f.key, { ttlSec: JOB_INPUT_TTL_SEC }),
        ctx.storage.signPutForWorker(outKey, { ttlSec: JOB_OUTPUT_TTL_SEC }),
      ]);
      const args = { ...(a.replacements ? { replacements: a.replacements } : {}), ...(a.recolor ? { recolor: a.recolor } : {}), ...(a.saveAs ? { saveAs: a.saveAs } : {}) };
      const r = await ctx.runJob({ op: 'doc.replace', inputUrl: input.url, outputUrl: output.url, args });
      if (!r?.ok) return workerFail(r);
      const data = r.data ?? {};
      const checked = hasExpectedCounts(a.replacements);
      const mismatches = checked ? countMismatches(a.replacements, data.counts, data.crossRun) : [];
      if (mismatches.length || (data.outKind && data.outKind !== outKind)) {
        try {
          await ctx.storage.deleteObject(outKey);
        } catch {
          return fail('결과 삭제를 시도했지만 실패했습니다. 저장소에 결과 파일이 남아 있을 수 있습니다.',
            { code: mismatches.length ? 'COUNT_MISMATCH_CLEANUP_FAILED' : 'OUTPUT_CLEANUP_FAILED', mismatches }, 'internal_error');
        }
        if (mismatches.length) return fail(countMismatchMessage(mismatches), { code: COUNT_MISMATCH, mismatches });
        return fail(`이름의 확장자(${f.kind})와 실제 형식(${data.kind})이 달라 결과를 남기지 않았습니다. 올바른 확장자로 다시 올려 주세요.`);
      }
      const bytes = r.output?.bytes ?? data.bytes ?? 0;
      const links = await linksFor(outKey, a.name ?? '결과', outKind, bytes);
      return out({ ok: true, fileId: f.id, resultFileId, ...data, bytes, ...links, retentionMinutes: RESULT_RETENTION_SEC / 60 });
    },
  );

  server.registerTool(
    'doc_download_link',
    {
      title: '문서 링크 다시 받기',
      description:
        `올린 파일·결과 파일(fileId)의 내려받기 링크(${DOWNLOAD_TTL_SEC / 60}분)를 다시 준다. 한글이면 일의 무늬 편집기 링크도 준다. ` +
        `보관은 ${RESULT_RETENTION_SEC / 60}분까지 약속하고, 그 뒤로 지우며 늦어도 ${RETENTION_MAX_SEC / 3600}시간 안에 모두 지워진다.`,
      inputSchema: {
        fileId: z.string().max(80).describe('fileId 또는 resultFileId'),
        name: z.string().max(200).optional().describe('내려받을 때 붙일 이름'),
      },
      annotations: READS,
    },
    async (a) => {
      const f = await mine(a.fileId);
      if (f.error) return fail(f.error);
      const links = await linksFor(f.key, a.name ?? '결과', f.kind, f.bytes);
      return out({ ok: true, fileId: f.id, kind: f.kind, bytes: f.bytes, fileName: downloadName(a.name ?? '결과', f.kind), ...links });
    },
  );

  // ── 쪽 그림 ──────────────────────────────────────────────────────────────────────────
  // 대화 안 뷰어 화면(MCP Apps). 그림은 저장소 서명 주소로만 받는다 — CSP 에 저장소 호스트만 연다.
  const storageOrigin = ctx.storage.host ? `https://${ctx.storage.host}` : null;
  // 뷰어 안 편집은 사이트의 /doc-edit 를 iframe 으로 띄운다 — 그 출처만 frameDomains 에 연다(편집기 코드는 사이트 출처에서 돈다)
  const siteOrigin = ctx.siteUrl && ctx.signSave ? new URL(ctx.siteUrl).origin : null;
  const uiMeta = {
    ui: {
      csp: { resourceDomains: storageOrigin ? [storageOrigin] : [], connectDomains: [], ...(siteOrigin ? { frameDomains: [siteOrigin] } : {}) },
      prefersBorder: true,
      ...(ctx.siteUrl ? { domain: claudeUiDomain(`${new URL(ctx.siteUrl).origin}/api/mcp/files`) } : {}),
    },
  };
  if (ctx.resources?.registerResource) {
    ctx.resources.registerResource(
      'doc-preview-view',
      PREVIEW_VIEW_URI,
      {
        title: '쪽 그림 뷰어',
        description: 'doc_preview 결과를 대화 안에서 넘겨 보는 화면',
        mimeType: MCP_APP_MIME,
        _meta: uiMeta,
      },
      async () => ({
        contents: [{
          uri: PREVIEW_VIEW_URI,
          mimeType: MCP_APP_MIME,
          text: previewViewHtml(),
          _meta: uiMeta,
        }],
      }),
    );
  }

  server.registerTool(
    'doc_preview',
    {
      title: '문서 쪽 그림 보기',
      description:
        `올린 파일·결과 파일(fileId)의 쪽을 그림으로 보여 준다(한 번에 ${PREVIEW_MAX_PAGES}쪽까지, pages 로 고른다). 파일은 고치지 않는다. ` +
        '보여 주는 방식은 앱에 맞춰 정한다: 대화 안 뷰어를 그리는 앱은 뷰어로, 그 밖의 앱은 쪽 그림 링크(pageImages, 10분)와 ' +
        '일의 무늬 편집기 링크(editorUrl, 한글)·내려받기 링크로 준다 — 그때는 사용자에게 그 링크를 보여 주면 된다. 글 요약은 늘 함께 준다. ' +
        '한글 쪽 그림은 나눔고딕으로 그려 한글 프로그램과 줄바꿈이 다를 수 있다. ' +
        '한글이면 saveFileId 가 붙는다 — 사용자가 편집기(뷰어 안 「여기서 고치기」 또는 editorUrl)에서 「대화로 보내기」를 누르면 고친 문서가 그 fileId 로 올라오므로, 보냈다고 하면 그 fileId 로 doc_read 한다.',
      inputSchema: {
        fileId: z.string().max(80).describe('fileId 또는 resultFileId'),
        pages: z.array(z.number().int().min(1).max(10_000)).min(1).max(PREVIEW_MAX_PAGES).optional().describe(`그릴 쪽 번호(1부터, 기본 앞 ${PREVIEW_MAX_PAGES}쪽)`),
        view: z.enum(['auto', ...DISPLAY_MODES]).optional().describe('보여 주는 방식(기본 auto = 앱에 맞춤). app 뷰어 · link 쪽 그림 링크+편집기 링크 · image 그림 블록(모델이 직접 볼 때)'),
        name: z.string().max(200).optional().describe('화면·내려받기에 붙일 이름'),
      },
      annotations: { ...READS, idempotentHint: false },
      _meta: { ui: { resourceUri: PREVIEW_VIEW_URI } },
    },
    async (a) => {
      const f = await mine(a.fileId);
      if (f.error) return previewFail(f.error);
      const { id: app, display } = chooseDisplay(a.view, ctx.clientName?.());
      const fileName = downloadName(a.name ?? '결과', f.kind);
      const { embedUrl, ...links } = await linksFor(f.key, a.name ?? '결과', f.kind, f.bytes, { embed: true });
      const base = { ok: true, fileId: f.id, kind: f.kind, fileName, display, app, ...links, retentionMinutes: RESULT_RETENTION_SEC / 60 };

      const s = scope();
      const count = a.pages?.length ?? PREVIEW_MAX_PAGES;
      const shot = crypto.randomUUID();
      const keys = Array.from({ length: count }, (_, i) => `files/${s}/${shot}-p${i + 1}`);
      const [input, ...outs] = await Promise.all([
        ctx.storage.signGet(f.key, { ttlSec: JOB_INPUT_TTL_SEC }),
        ...keys.map((k) => ctx.storage.signPutForWorker(k, { ttlSec: JOB_OUTPUT_TTL_SEC })),
      ]);
      const r = await ctx.runJob({ op: 'doc.preview', inputUrl: input.url, outputUrls: outs.map((o) => o.url), args: a.pages ? { pages: a.pages } : {} });
      if (!r?.ok) return previewFail(workerMessage(r), { code: r?.code ?? 'WORKER_ERROR', ...links }, 'internal_error');
      const data = r.data ?? {};
      const outputs = Array.isArray(r.outputs) ? r.outputs : [];
      const drawn = (Array.isArray(data.pages) ? data.pages : []).slice(0, outputs.length);
      // 그리지 않은 칸의 서명 PUT 은 쓰이지 않는다 — 혹시 남은 것은 보관 시간 청소가 지운다
      // 쪽 그림 링크 수명: 뷰어는 편집기와 같은 15분, 링크로 건네는 경우는 내려받기와 같은 10분(개인정보가 담긴 그림이라 짧게)
      const ttlSec = display === 'app' ? EDITOR_TTL_SEC : DOWNLOAD_TTL_SEC;
      const pages = await Promise.all(drawn.map(async (page, i) => {
        const g = await ctx.storage.signGet(keys[i], { ttlSec });
        return { page, key: keys[i], url: g.url, contentType: outputs[i]?.contentType ?? 'image/png', bytes: outputs[i]?.bytes ?? 0 };
      }));
      const summary = { ...base, pageCount: data.pageCount, pagesShown: pages.map((p) => p.page), ...(data.note ? { note: data.note } : {}) };

      if (display === 'image') {
        const total = pages.reduce((n, p) => n + p.bytes, 0);
        const pngs = pages.filter((p) => p.contentType === 'image/png');
        if (total > PREVIEW_INLINE_MAX_BYTES || !pngs.length) {
          return previewOut({ ...summary, display: 'link', note: '쪽 그림이 커서 대화에 싣지 않았습니다. editorUrl(한글) 또는 downloadUrl 로 보세요.' });
        }
        const fetchImpl = ctx.fetchImpl ?? fetch;
        const images = [];
        for (const p of pngs) {
          const res = await fetchImpl(p.url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
          if (!res?.ok) continue;
          images.push({ type: 'image', data: Buffer.from(await res.arrayBuffer()).toString('base64'), mimeType: 'image/png' });
        }
        if (!images.length) return previewOut({ ...summary, display: 'link', note: '쪽 그림을 가져오지 못했습니다. editorUrl(한글) 또는 downloadUrl 로 보세요.' });
        return previewOut(summary, images);
      }

      // link — 대화 안에 그림을 못 그리는 앱(터미널 등). 쪽 그림 링크와 편집기·내려받기 링크를 글로 준다
      if (display === 'link') {
        const note = links.editorUrl
          ? '이 앱은 대화 안에 쪽 그림을 그리지 못합니다. pageImages 의 링크로 쪽 그림을, editorUrl 로 일의 무늬 편집기에서 문서를 엽니다.'
          : '이 앱은 대화 안에 쪽 그림을 그리지 못합니다. pageImages 의 링크로 쪽 그림을 보고, downloadUrl 로 내려받습니다.';
        return previewOut({
          ...summary,
          pageImages: pages.map((p) => ({ page: p.page, imageUrl: p.url })),
          pageImagesExpireInMinutes: ttlSec / 60,
          note: [note, data.note].filter(Boolean).join(' '),
        });
      }

      // app — 뷰어가 structuredContent.pages 의 서명 주소로 그림을 받는다. 글 요약에는 주소를 넣지 않는다
      // embedUrl(뷰어 안 편집) — 편집 화면이 iframe 으로 뜰 수 있게 열어 둔 앱(EMBED_APPS)에만 준다. 그 밖의 앱은 새 창 편집기 버튼만
      const structured = {
        ...summary,
        pages: pages.map((p) => ({ page: p.page, url: p.url, contentType: p.contentType })),
        ...(embedUrl && EMBED_APPS.has(app) ? { embedUrl } : {}),
      };
      return previewOut(summary, [], structured);
    },
  );

  function workerMessage(r) {
    const known = { PREVIEW_UNAVAILABLE: '이 파일은 쪽 그림을 만들 수 없습니다(워드·파워포인트·엑셀은 작업자에 LibreOffice 가 있어야 합니다).', TIMEOUT: '쪽 그림이 제한 시간을 넘었습니다. pages 로 쪽 수를 줄여 보세요.' };
    return known[r?.code] ?? r?.message ?? '쪽 그림을 만들지 못했습니다.';
  }
}

/** doc_preview 결과 — 글(JSON 요약)과 그림 블록, 뷰어용 structuredContent */
function previewOut(obj, images = [], structured) {
  const r = out(obj);
  return { ...r, content: [...r.content, ...images], ...(structured ? { structuredContent: structured } : {}) };
}
function previewFail(error, extra = {}, code = 'invalid_request') {
  const r = fail(error, extra, code);
  return { ...r, structuredContent: { ok: false, error } };
}
