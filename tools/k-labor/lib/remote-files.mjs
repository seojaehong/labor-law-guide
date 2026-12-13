// 원격 파일 도구 — 로그인(OAuth)한 사람만 쓰는 문서 작업대 원격판(설계 §5, 사용자 결정 261212: S3 서울 + 파일 도구만 OAuth).
//
//   doc_upload_link   올림용 서명 PUT 주소를 준다(에이전트가 그 주소로 파일을 올린다). 파일은 서버를 거치지 않는다.
//   doc_read          올린 파일을 마크다운으로 읽는다(길면 offset 으로 나눠 받는다).
//   doc_replace       찾아 바꾸기·글자색 바꾸기. 결과는 새 fileId 로 남고, 내려받기 링크와(한글이면) 일의 무늬 편집기 링크를 준다.
//   doc_download_link 올린 파일·결과 파일의 링크를 다시 받는다(링크가 만료됐을 때).
//
// 무거운 일은 서울 Lambda 작업자(convert-worker /jobs)가 하고, 이 파일은 서명 주소만 만든다. 같은 엔진(doc-jobs)이라 PC 판과 결과 바이트가 같다.
// ★ 사람마다 저장 칸이 다르다(files/<로그인 식별자 해시>/…). 다른 사람의 fileId 로는 내 칸에 닿지 않는다.
// ★ 고객 파일 이름은 키에 넣지 않는다. 형식(확장자)만 fileId 끝에 붙는다.
// ★ 보관 1시간 — 올릴 때마다 그 사람 칸을 쓸고, 하루 한 번 크론이 전체를, 버킷 수명 규칙(1일)이 안전망으로 지운다.
// ★ 주민등록번호 모양 입력은 작업자(doc-jobs)가 거절한다. 공개 문구 금지어 + 포괄·대신·대행·대리·지도를 쓰지 않는다.
import crypto from 'node:crypto';
import { z } from 'zod';
import { mask, toolFailure } from './common.mjs';
import { DOWNLOAD_TTL_SEC, RESULT_RETENTION_SEC, downloadName, resultLinks, userScope } from './doc-links.mjs';
import { INLINE_IMAGE_BUDGET, registerDocViewer, viewerToolMeta } from './doc-viewer.mjs';

export const REMOTE_FILE_KINDS = ['hwp', 'hwpx', 'docx', 'pptx', 'xlsx', 'pdf'];
export const remoteFilesTools = ['doc_upload_link', 'doc_read', 'doc_replace', 'doc_download_link', 'doc_preview'];
/** 원격 doc_preview 가 한 번에 그리는 기본 쪽 수(작업자 상한 20) */
export const REMOTE_PREVIEW_DEFAULT_PAGES = 6;
const HANGUL_KINDS = new Set(['hwp', 'hwpx']);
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

/** 문자열은 주민번호 모양을 가린다. 단 서명 주소(…Url)는 건드리지 않는다 — 가리면 링크가 깨진다 */
function out(obj, failureCode = 'invalid_request') {
  return {
    ...(obj?.ok === false ? { [toolFailure]: failureCode } : {}),
    content: [{ type: 'text', text: JSON.stringify(obj, (k, v) => (typeof v === 'string' && !/url$/i.test(k) ? mask(v) : v), 2) }],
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
  return fail(known[r?.code] ?? r?.message ?? '문서 작업에 실패했습니다.', { code: r?.code ?? 'WORKER_ERROR', ...extra }, 'internal_error');
}

/**
 * @param {*} server McpServer(또는 registerTool 을 가진 얇은 중계)
 * @param {{
 *   storage: { signPut, signPutForWorker, signGet, head, deleteObject, sweep? },
 *   runJob: (body: object) => Promise<any>,
 *   sub: () => string | undefined,
 *   siteUrl?: string,
 *   maxUploadBytes?: number,
 *   fetchImpl?: typeof fetch,
 * }} ctx
 */
export function registerRemoteFiles(server, ctx) {
  const maxUpload = ctx.maxUploadBytes ?? REMOTE_UPLOAD_MAX_BYTES;
  const MB = (n) => `${Math.round(n / 1048576)}MB`;
  const scope = () => {
    const s = ctx.sub();
    if (!s) throw new Error('로그인이 필요합니다');
    return userScope(s);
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
        `bytes 는 파일 크기와 정확히 같아야 올라간다. 상한 ${MB(maxUpload)}, 링크 ${UPLOAD_TTL_SEC / 60}분, 파일 보관 ${RESULT_RETENTION_SEC / 60}분. ` +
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
      // 이 사람 칸의 오래된 파일을 먼저 지운다(크론이 하루 한 번이라 1시간 보관을 여기서 지킨다). 실패해도 올림은 막지 않는다.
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
        '결과에 downloadUrl(내려받기)과, 한글이면 editorUrl(일의 무늬 편집기에서 바로 열기)이 붙는다 — 사용자에게 그 링크를 보여 주면 된다. 링크가 만료되면 doc_download_link.',
      inputSchema: {
        fileId: z.string().max(80).describe('고칠 파일의 fileId'),
        replacements: z.array(z.object({
          find: z.string().min(1).max(500),
          replace: z.string().max(2000),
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
      if (data.outKind && data.outKind !== outKind) {
        await ctx.storage.deleteObject(outKey).catch(() => {});
        return fail(`이름의 확장자(${f.kind})와 실제 형식(${data.kind})이 달라 결과를 남기지 않았습니다. 올바른 확장자로 다시 올려 주세요.`);
      }
      const bytes = r.output?.bytes ?? data.bytes ?? 0;
      const links = await resultLinks({ storage: ctx.storage, key: outKey, name: a.name ?? '결과', kind: outKind, bytes, siteUrl: ctx.siteUrl });
      return out({ ok: true, fileId: f.id, resultFileId, ...data, bytes, ...links, retentionMinutes: RESULT_RETENTION_SEC / 60 });
    },
  );

  server.registerTool(
    'doc_download_link',
    {
      title: '문서 링크 다시 받기',
      description:
        `올린 파일·결과 파일(fileId)의 내려받기 링크(${DOWNLOAD_TTL_SEC / 60}분)를 다시 준다. 한글이면 일의 무늬 편집기 링크도 준다. ` +
        `파일은 ${RESULT_RETENTION_SEC / 60}분 뒤 지워진다.`,
      inputSchema: {
        fileId: z.string().max(80).describe('fileId 또는 resultFileId'),
        name: z.string().max(200).optional().describe('내려받을 때 붙일 이름'),
      },
      annotations: READS,
    },
    async (a) => {
      const f = await mine(a.fileId);
      if (f.error) return fail(f.error);
      const links = await resultLinks({ storage: ctx.storage, key: f.key, name: a.name ?? '결과', kind: f.kind, bytes: f.bytes, siteUrl: ctx.siteUrl });
      return out({ ok: true, fileId: f.id, kind: f.kind, bytes: f.bytes, fileName: downloadName(a.name ?? '결과', f.kind), ...links });
    },
  );

  server.registerTool(
    'doc_preview',
    {
      title: '문서 쪽 그림 보기 — 대화 안 미리보기',
      description:
        '올린 파일·결과 파일(fileId)을 쪽 그림(PNG)으로 그려 대화 안에서 보여 준다. 한글(hwp·hwpx)은 한글 프로그램 없이 쪽 모양대로 그린다. ' +
        '대화 안 뷰어(MCP Apps)를 지원하는 앱은 넘겨 보는 화면을 띄우고, 아니면 앞쪽 몇 쪽(images, 기본 2)이 결과에 그림으로 실린다. ' +
        `쪽마다 그림 링크(${DOWNLOAD_TTL_SEC / 60}분)도 주므로, 그림을 못 보여 주는 앱에서는 링크나 editorUrl(일의 무늬 편집기)을 사용자에게 보여 주면 된다. ` +
        '글꼴은 나눔고딕으로 바꿔 그려 한글 프로그램 화면과 줄바꿈·쪽 나눔이 다를 수 있다. 파일은 고치지 않는다.',
      inputSchema: {
        fileId: z.string().max(80).describe('doc_upload_link·doc_replace 가 준 fileId(또는 resultFileId)'),
        pages: z.array(z.number().int().min(1).max(100_000)).min(1).max(20).optional().describe(`그릴 쪽 번호(1부터). 비우면 앞 ${REMOTE_PREVIEW_DEFAULT_PAGES}쪽`),
        scale: z.number().min(0.5).max(3).optional().describe('배율(기본 1.5)'),
        images: z.number().int().min(0).max(4).optional().describe('결과에 그림으로 함께 실을 앞쪽 수(기본 2). 합쳐 약 900KB 까지'),
        name: z.string().max(200).optional().describe('화면·내려받기에 쓸 이름'),
      },
      annotations: WRITES,
      _meta: viewerToolMeta(),
    },
    async (a) => {
      const f = await mine(a.fileId);
      if (f.error) return fail(f.error);
      const s = scope();
      const n = a.pages?.length ?? REMOTE_PREVIEW_DEFAULT_PAGES;
      const base = crypto.randomUUID();
      const keys = Array.from({ length: n }, (_, i) => `files/${s}/${base}.p${String(i + 1).padStart(3, '0')}.png`);
      const [input, ...outs] = await Promise.all([
        ctx.storage.signGet(f.key, { ttlSec: JOB_INPUT_TTL_SEC }),
        ...keys.map((k) => ctx.storage.signPutForWorker(k, { ttlSec: JOB_OUTPUT_TTL_SEC })),
      ]);
      const args = { ...(a.pages ? { pages: a.pages } : {}), ...(a.scale ? { scale: a.scale } : {}) };
      const r = await ctx.runJob({ op: 'doc.preview', inputUrl: input.url, outputUrls: outs.map((o) => o.url), args });
      if (!r?.ok) return workerFail(r);
      const data = r.data ?? {};
      const drawn = Array.isArray(data.pages) ? data.pages : [];
      const outputs = Array.isArray(r.outputs) ? r.outputs : [];
      const pages = [];
      for (let i = 0; i < drawn.length && i < keys.length; i++) {
        const g = await ctx.storage.signGet(keys[i], { ttlSec: DOWNLOAD_TTL_SEC });
        pages.push({ page: drawn[i], url: g.url, expiresAt: g.expiresAt, bytes: outputs[i]?.bytes ?? 0, contentType: outputs[i]?.contentType ?? 'image/png' });
      }
      // 그림 콘텐츠 — 앞쪽부터 예산 안에서. 실패해도 링크는 남는다
      const want = a.images ?? 2;
      const fetchImpl = ctx.fetchImpl ?? fetch;
      const images = [];
      let used = 0;
      for (const p of pages) {
        if (images.length >= want) break;
        if (p.contentType !== 'image/png' || !p.bytes || used + p.bytes > INLINE_IMAGE_BUDGET) continue;
        try {
          const res = await fetchImpl(p.url, { signal: AbortSignal.timeout(20_000) });
          if (!res.ok) continue;
          const buf = Buffer.from(await res.arrayBuffer());
          if (used + buf.length > INLINE_IMAGE_BUDGET) continue;
          used += buf.length;
          images.push({ page: p.page, data: buf.toString('base64') });
        } catch { /* 링크로 충분 */ }
      }
      const name = a.name ?? '문서';
      const links = await resultLinks({ storage: ctx.storage, key: f.key, name, kind: f.kind, bytes: f.bytes, siteUrl: HANGUL_KINDS.has(f.kind) ? ctx.siteUrl : undefined });
      const expiresAt = pages[0]?.expiresAt;
      const res = out({
        ok: true, fileId: f.id, kind: f.kind, via: data.via, pageCount: data.pageCount, note: data.note,
        pages: pages.map(({ page, url, contentType }) => ({ page, url, contentType })), pagesExpiresAt: expiresAt,
        ...(images.length ? { shownPages: images.map((i) => i.page) } : {}),
        ...links,
      });
      for (const i of images) res.content.push({ type: 'image', data: i.data, mimeType: 'image/png' });
      res.structuredContent = {
        preview: {
          name: downloadName(name, f.kind), kind: f.kind, pageCount: data.pageCount, note: data.note ?? '', expiresAt,
          // 앞쪽은 content 의 image 칸(순번), 나머지는 서명 그림 주소 — 같은 바이트를 두 번 싣지 않게
          pages: pages.map((p) => {
            const k = images.findIndex((i) => i.page === p.page);
            return k >= 0 ? { page: p.page, image: k } : { page: p.page, src: p.url };
          }),
          ...(links.editorUrl ? { editorUrl: links.editorUrl } : {}),
          downloadUrl: links.downloadUrl,
        },
      };
      return res;
    },
  );
}

/**
 * 원격판 뷰어 자원 — 그림은 저장소 서명 주소로 읽으므로 그 호스트만 허용한다.
 * 허용 목록 대리(observeRemoteResults)에는 자원 등록이 없으니 McpServer 를 바로 준다.
 */
export function registerRemoteFilesViewer(server, ctx) {
  const host = ctx?.storage?.host;
  return registerDocViewer(server, { resourceDomains: host ? [`https://${host}`] : [] });
}
