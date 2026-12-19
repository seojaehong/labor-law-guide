// 퇴고 서버 점검 — 비공개 팩을 서버에서만 읽어 문체·의미범주·AI 수사를 돌리고 결과(줄·칸·등급)만 돌려준다.
// 팩은 깃(공개 저장소)·환경변수·화면 번들 어디에도 두지 않는다. 서울 리전 비공개 S3 버킷에서 함수가 직접 읽는다.
//
// 켜는 법 — 아래가 모두 있을 때만 켜진다. 하나라도 없으면 /api/tools/toego 는 404, MCP 에는 도구가 없다(지금 동작 그대로).
//   TOEGO_SERVER_PACK=1        스위치. 끄면 바로 막힌다.
//   TOEGO_PACK_BUCKET          팩 버킷(점 없는 소문자, 문서 파일 버킷과 따로 — 그쪽은 하루 뒤 지워진다)
//   TOEGO_PACK_KEY             팩 묶음 객체 키(기본 prose-pack.json)
//   TOEGO_PACK_REGION          기본 ap-northeast-2
//   TOEGO_PACK_ROLE_ARN        Vercel OIDC 로 맡을 읽기 전용 IAM 역할
//   TOEGO_PACK_SHA256          올린 묶음 파일의 sha256(소문자 16진수). 다르면 읽지 않는다 — 바뀐 팩이 몰래 실리지 않게
// 팩 묶음 = JSON 배열(팩 객체 여러 개) 또는 { packs: [...] }. PROSE_PACK_DIR 폴더의 *.json 을 이름순으로 묶은 것과 같다.
// 만들기·올리기는 infra/toego-pack/README.md.
//
// ★ 걸린 글자·고칠 말·규칙 이름은 싣지 않는다 — 모든 검사를 detail 'brief', allowFull false 로 돌린다(PROSE_ALLOW_FULL 무시).
// ★ 받은 글은 이 함수 안에서만 쓰고 기록·저장하지 않는다. 오류 기록에도 글·팩 내용을 싣지 않는다(고정 코드만).
import crypto from 'node:crypto';
import { adoptPackSet } from '../../../tools/k-labor/lib/prose/check.mjs';
import { proseResult, rhetoricResult, rrnStop, semanticResult } from '../../../tools/k-labor/lib/prose/toego.mjs';
import { s3Storage, webIdentityCredentials } from '../../../tools/k-labor/lib/s3-storage.mjs';

export const SERVER_TEXT_MAX = 100_000;
export const WEB_DAILY_LIMIT = 20;
export const MCP_DAILY_LIMIT = 50;
export const SERVER_GENRES = ['legal', 'consulting', 'lecture', 'general', 'official'] as const;
export type ServerGenre = (typeof SERVER_GENRES)[number];

type Env = Record<string, string | undefined>;
type PackSet = { packs: unknown[]; skipped: { code: string }[] };
export type PackSource = { sha256: string; read: () => Promise<Uint8Array> };

export type ServerPackConfig = { sha256: string; source: PackSource };

/** 스위치와 설정이 다 있는가 — 화면이 버튼을 보일지 정할 때도 쓴다(S3 는 부르지 않는다) */
export function serverPackEnabled(env: Env = process.env): boolean {
  return env.TOEGO_SERVER_PACK === '1' && Boolean(env.TOEGO_PACK_BUCKET && env.TOEGO_PACK_ROLE_ARN && /^[0-9a-f]{64}$/.test(env.TOEGO_PACK_SHA256 ?? ''));
}

let latestOidc: string | undefined;
/** Vercel 은 요청마다 OIDC 토큰을 머리줄로 준다 — 역할을 맡을 때 가장 최근 것을 쓴다 */
export function notePackOidc(request: Request) {
  const t = request.headers.get('x-vercel-oidc-token');
  if (t) latestOidc = t;
}

let cfgCache: { key: string; cfg: ServerPackConfig | null } | null = null;
export function serverPackConfig(env: Env = process.env): ServerPackConfig | null {
  const key = [env.TOEGO_SERVER_PACK, env.TOEGO_PACK_BUCKET, env.TOEGO_PACK_KEY, env.TOEGO_PACK_REGION, env.TOEGO_PACK_ROLE_ARN, env.TOEGO_PACK_SHA256].join('|');
  if (cfgCache?.key === key) return cfgCache.cfg;
  let cfg: ServerPackConfig | null = null;
  if (serverPackEnabled(env)) {
    try {
      const region = env.TOEGO_PACK_REGION || 'ap-northeast-2';
      const objectKey = env.TOEGO_PACK_KEY || 'prose-pack.json';
      const storage = s3Storage({
        bucket: env.TOEGO_PACK_BUCKET!, region,
        credentials: webIdentityCredentials({
          roleArn: env.TOEGO_PACK_ROLE_ARN!, region, sessionName: 'k-labor-toego-pack',
          getToken: async () => latestOidc ?? env.VERCEL_OIDC_TOKEN,
        }),
      });
      cfg = {
        sha256: env.TOEGO_PACK_SHA256!,
        source: {
          sha256: env.TOEGO_PACK_SHA256!,
          async read() {
            const { url } = await storage.signGet(objectKey, { ttlSec: 60 });
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error(`PACK_FETCH_${res.status}`);
            return new Uint8Array(await res.arrayBuffer());
          },
        },
      };
    } catch {
      cfg = null;
    }
  }
  cfgCache = { key, cfg };
  return cfg;
}

/** 내려받은 바이트 → 팩 묶음. 해시가 다르거나 깨졌으면 null(이유는 고정 코드) */
export function parsePackBundle(bytes: Uint8Array, sha256: string): { set: PackSet } | { error: string } {
  const got = crypto.createHash('sha256').update(bytes).digest('hex');
  if (got !== sha256) return { error: 'PACK_HASH_MISMATCH' };
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(bytes).toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    return { error: 'PACK_UNREADABLE' };
  }
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { packs?: unknown }).packs) ? (raw as { packs: unknown[] }).packs : null;
  if (!list?.length) return { error: 'PACK_EMPTY' };
  return { set: adoptPackSet(list) };
}

// 함수 인스턴스마다 한 번 읽고 10분 쓴다. 해시가 바뀌면(환경변수를 고치면) 다시 읽는다.
const TTL_MS = 10 * 60_000;
let setCache: { sha256: string; at: number; set: PackSet } | null = null;
let inflight: Promise<PackSet | null> | null = null;

export async function serverPackSet(source: PackSource, now = Date.now()): Promise<PackSet | null> {
  if (setCache && setCache.sha256 === source.sha256 && now - setCache.at < TTL_MS) return setCache.set;
  inflight ??= (async () => {
    try {
      const r = parsePackBundle(await source.read(), source.sha256);
      if ('error' in r) {
        console.error('[toego-server] 팩을 쓰지 못했습니다:', r.error);
        return null;
      }
      setCache = { sha256: source.sha256, at: now, set: r.set };
      return r.set;
    } catch (e) {
      console.error('[toego-server] 팩을 읽지 못했습니다:', e instanceof Error && /^PACK_FETCH_\d+$/.test(e.message) ? e.message : 'PACK_LOAD_FAILED');
      return null;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** 테스트용 — 캐시 비우기 */
export function resetServerPackCache() {
  setCache = null;
  inflight = null;
  cfgCache = null;
}

const trackOf = (g: ServerGenre) => (g === 'consulting' ? 'consult' : g === 'lecture' ? 'lecture' : 'legal');
const cpLen = (s: string) => [...s].length;

export type ServerCheckInput = { text: unknown; genre?: unknown };
export type ServerCheckResult =
  | { ok: false; error: string; reason?: string; rrnLines?: number[] }
  | { ok: boolean; genre: ServerGenre; prose: unknown; semantic: unknown; rhetoric: unknown };

/**
 * 글 하나를 비공개 팩까지 넣어 점검한다. 응답은 엔진 check_prose·check_semantic·check_rhetoric 의 brief 모양 그대로 —
 * 띄어쓰기·문장 부호는 화면(브라우저 엔진)이 따로 돌리므로 여기서는 돌리지 않는다.
 */
export function runServerCheck(input: ServerCheckInput, set: PackSet): ServerCheckResult {
  const { text, genre = 'legal' } = input ?? {};
  if (typeof text !== 'string' || !text) return { ok: false, error: 'INVALID_ARGS', reason: '빈 글' };
  if (text.length > SERVER_TEXT_MAX * 2 || cpLen(text) > SERVER_TEXT_MAX) return { ok: false, error: 'INVALID_ARGS', reason: '10만 자 초과' };
  if (typeof genre !== 'string' || !(SERVER_GENRES as readonly string[]).includes(genre)) return { ok: false, error: 'INVALID_ARGS' };
  const g = genre as ServerGenre;
  const stop = rrnStop(text);
  if (stop) return { ok: false, error: stop.error, rrnLines: stop.rrnLines };
  // 엔진 .mjs 의 JSDoc 은 set 을 undefined 로만 적어 둔다 — 모양은 loadPackSet 과 같다
  const packs = set as never;
  const prose = proseResult({ text, genre: g, detail: 'brief' }, packs, false) as { ok: boolean };
  const semantic = semanticResult({ text, genre: g, detail: 'brief' }, packs, false) as { ok: boolean };
  const rhetoric = rhetoricResult({ text, track: trackOf(g), detail: 'brief' }, packs, false) as { ok: boolean };
  return { ok: Boolean(prose.ok && semantic.ok && rhetoric.ok), genre: g, prose, semantic, rhetoric };
}
