// 원격판 결과 링크 — 내려받기 링크와 「일의 무늬 편집기에서 열기」 링크.
//
// 고객 문서가 담긴 링크라 다음을 지킨다.
// - 저장소는 비공개. 링크는 서명 GET 주소뿐이고 수명이 짧다(내려받기 10분, 편집기 15분).
// - 저장소 키에 고객 파일 이름을 넣지 않는다(files/<사람 칸 해시>/<무작위 id>). 이름은 내려받을 때 붙는 이름(Content-Disposition)과
//   편집기 링크의 `#name=` 에만 쓴다.
// - 편집기 링크는 서명 주소를 `#` 뒤에 넣는다 — 브라우저가 사이트 서버로 보내지 않아 접속 기록·Referer 에 남지 않고,
//   편집기는 읽자마자 주소창에서 지운다(src/lib/hwp/open-link.ts).
// - 결과 파일은 보관 시간(1시간)이 지나면 지우기 시작한다(늦어도 버킷 수명 규칙 1일 안에 모두). 1시간 안에는 같은 resultFileId 로 링크를 다시 받을 수 있다.
// - 편집기가 열 수 있는 크기(데스크톱 64MB, 휴대폰 32MB — src/lib/hwp/limits.ts)를 넘으면 편집기 링크를 주지 않는다.
//
// 서명은 저장소에 따라 다르므로 StorageAdapter.signGet 을 받는다(설계 §8-1: S3 서울 / Supabase 서울 / 지금 Supabase).
//   signGet(key, { ttlSec, downloadName }) → { url, expiresAt(ISO) }
import crypto from 'node:crypto';
import { MAX_EDIT_BYTES, MAX_EDIT_BYTES_SMALL } from '@/lib/hwp/limits';

export const DOWNLOAD_TTL_SEC = 10 * 60;
export const EDITOR_TTL_SEC = 15 * 60;
export const RESULT_RETENTION_SEC = 60 * 60;
/** 늦어도 이 안에는 지워진다 — S3 버킷 수명 규칙(모든 객체 1일 만료). 앱 청소(올릴 때·하루 한 번 크론)가 못 지운 것의 상한 */
export const RETENTION_MAX_SEC = 24 * 60 * 60;
export const EDITOR_PATH = '/hwp-editor';
/** 대화 안 뷰어(MCP Apps)가 iframe 으로 띄우는 편집 화면 — 머리말·바닥글 없이 편집기만. 이 경로만 정한 앱 화면 안에 뜰 수 있다(next.config) */
export const EMBED_PATH = '/doc-edit';
/** 「대화로 보내기」 저장 표의 수명 — 편집하는 동안 쓰므로 편집기 링크(15분)보다 길다. 표는 그 사람 칸의 정해 둔 fileId 하나만 쓸 수 있다 */
export const SAVE_TTL_SEC = 2 * 60 * 60;
const HANGUL = new Set(['hwp', 'hwpx']);

/** 로그인한 사람마다 다른 저장소 칸. 로그인 식별자(sub)를 그대로 쓰지 않고 해시한다 */
export function userScope(sub) {
  if (typeof sub !== 'string' || !sub) throw new Error('로그인 식별자가 없습니다');
  return crypto.createHash('sha256').update(`k-labor-files:${sub}`).digest('hex').slice(0, 32);
}

export const newFileId = () => crypto.randomUUID();
export const isFileId = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

/** 저장소 키 = files/<사람 칸>/<파일 id>. 고객 파일 이름·형식은 넣지 않는다 — 다른 사람의 id 로는 내 칸에 닿지 않는다 */
export function fileObjectKey(scope, id) {
  if (!/^[0-9a-f]{32}$/.test(scope)) throw new Error('저장소 칸이 이상합니다');
  if (!isFileId(id)) throw new Error('fileId 가 이상합니다');
  return `files/${scope}/${id}`;
}

/** 내려받을 때 붙는 이름. 경로·제어 문자·따옴표를 빼고 확장자를 결과 형식에 맞춘다 */
export function downloadName(name, kind) {
  const base = String(name ?? '').replace(/[\u0000-\u001f\u007f"]/g, '').split(/[\\/]/).pop().trim()
    .replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 100) || '결과';
  return `${base}.${kind}`;
}

/**
 * 편집기 링크. 사이트 주소는 https 여야 한다(로컬 개발용 http://localhost 만 예외)
 * save = 「대화로 보내기」 저장 표(서명 토큰). 있으면 `#save=` 로 붙고, 편집기가 고친 hwpx 를 그 표의 fileId 로 올린다.
 * path = EDITOR_PATH(새 창) 또는 EMBED_PATH(대화 안 뷰어)
 * @param {string} siteUrl
 * @param {string} signedUrl
 * @param {string} name
 * @param {{ save?: string, path?: string }} [opts]
 */
export function editorLink(siteUrl, signedUrl, name, { save, path = EDITOR_PATH } = {}) {
  const site = new URL(siteUrl);
  const local = site.protocol === 'http:' && (site.hostname === 'localhost' || site.hostname === '127.0.0.1');
  if (site.protocol !== 'https:' && !local) throw new Error('사이트 주소는 https 여야 합니다');
  if (new URL(signedUrl).protocol !== 'https:') throw new Error('서명 주소는 https 여야 합니다');
  if (path !== EDITOR_PATH && path !== EMBED_PATH) throw new Error('편집기 경로가 이상합니다');
  const hash = new URLSearchParams({ open: signedUrl, name, ...(save ? { save } : {}) });
  return `${site.origin}${path}#${hash.toString()}`;
}

/**
 * 결과 파일의 링크들. 한글(hwp·hwpx)이고 편집기 한도 안이면 편집기 링크를 더한다.
 * save = { fileId, token, expiresAt } 「대화로 보내기」 자리(remote-files 가 만든다). 있으면 편집기 링크에 표를 싣고
 *   saveFileId(편집기에서 보내면 생길 fileId)와 embedUrl(대화 안 뷰어용 편집 화면)을 더한다.
 * @param {{ storage: any, key: string, name: string, kind: string, bytes: number, siteUrl?: string, save?: { fileId: string, token: string, expiresAt: string } | null }} args
 * @returns {Promise<{ downloadUrl: string, downloadExpiresAt: string, editorUrl?: string, editorExpiresAt?: string, editorNote?: string, embedUrl?: string, saveFileId?: string, saveExpiresAt?: string, saveNote?: string }>}
 */
export async function resultLinks({ storage, key, name, kind, bytes, siteUrl, save }) {
  const fileName = downloadName(name, kind);
  const dl = await storage.signGet(key, { ttlSec: DOWNLOAD_TTL_SEC, downloadName: fileName });
  const out = { downloadUrl: dl.url, downloadExpiresAt: dl.expiresAt };
  if (!HANGUL.has(kind) || !siteUrl) return out;
  if (bytes > MAX_EDIT_BYTES) {
    out.editorNote = `파일이 ${MAX_EDIT_BYTES / 1048576}MB 를 넘어 브라우저 편집기로는 열 수 없습니다. 내려받아 한글에서 여세요.`;
    return out;
  }
  // 편집기는 파일을 fetch 로 받으므로 Content-Disposition 은 붙이지 않는다
  const ed = await storage.signGet(key, { ttlSec: EDITOR_TTL_SEC });
  out.editorUrl = editorLink(siteUrl, ed.url, fileName, { save: save?.token });
  out.editorExpiresAt = ed.expiresAt;
  if (save?.token && save.fileId) {
    out.embedUrl = editorLink(siteUrl, ed.url, fileName, { save: save.token, path: EMBED_PATH });
    out.saveFileId = save.fileId;
    out.saveExpiresAt = save.expiresAt;
    out.saveNote = '편집기에서 「대화로 보내기」를 누르면 고친 문서가 saveFileId(hwpx)로 올라온다. 사용자가 보냈다고 하면 그 fileId 로 doc_read·doc_preview·doc_replace 를 부른다. 다시 보내면 같은 fileId 를 마지막 저장본으로 덮어쓴다. 보내기 전에는 그 fileId 로 읽으면 「파일이 없습니다」가 나온다.';
  }
  out.editorNote = bytes > MAX_EDIT_BYTES_SMALL
    ? `휴대폰에서는 ${MAX_EDIT_BYTES_SMALL / 1048576}MB 까지만 열려 컴퓨터 브라우저에서 여세요. 링크는 ${EDITOR_TTL_SEC / 60}분 뒤 만료됩니다.`
    : `링크는 ${EDITOR_TTL_SEC / 60}분 뒤 만료됩니다. 만료되면 doc_download_link 로 다시 받으세요.`;
  return out;
}

/** 시험·로컬용 메모리 저장소. 실제 서명은 하지 않는다(주소의 sig 는 아무 값) */
export function memoryStorage(host = 'storage.test', now = () => Date.now()) {
  const objects = new Map();
  const sign = (key, ttlSec, extra = {}) => {
    const exp = now() + ttlSec * 1000;
    const q = new URLSearchParams({ exp: String(exp), sig: crypto.randomBytes(8).toString('hex'), ...extra });
    return { url: `https://${host}/${key}?${q}`, expiresAt: new Date(exp).toISOString() };
  };
  return {
    host,
    objects,
    async put(key, bytes) { objects.set(key, { bytes, at: now() }); },
    async signPut(key, { ttlSec, bytes }) { return { ...sign(key, ttlSec, { put: '1' }), headers: { 'content-length': String(bytes) } }; },
    async signPutForWorker(key, { ttlSec }) { return sign(key, ttlSec, { put: '1' }); },
    async head(key) { const o = objects.get(key); return o ? { bytes: o.bytes.length } : null; },
    async deleteObject(key) { objects.delete(key); },
    async signGet(key, { ttlSec, downloadName: dn } = {}) {
      if (!objects.has(key)) throw new Error('없는 파일');
      return sign(key, ttlSec, dn ? { download: dn } : {});
    },
    /** 보관 시간이 지난 결과를 지운다(S3 저장소와 같은 모양) */
    async sweep(prefix = '', olderThanSec = RESULT_RETENTION_SEC) {
      let n = 0;
      for (const [k, v] of objects) if (k.startsWith(prefix) && now() - v.at > olderThanSec * 1000) { objects.delete(k); n++; }
      return n;
    },
  };
}
