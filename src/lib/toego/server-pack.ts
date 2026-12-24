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
import vm from 'node:vm';
import { adoptPackSet } from '../../../tools/k-labor/lib/prose/check.mjs';
import { proseResult, rhetoricResult, rrnStop, semanticResult } from '../../../tools/k-labor/lib/prose/toego.mjs';
import { PUBLIC_PACK_SET } from '../../../tools/k-labor/lib/prose/section-results.mjs';
import { s3Storage, webIdentityCredentials } from '../../../tools/k-labor/lib/s3-storage.mjs';

export const SERVER_TEXT_MAX = 100_000;
// 점검 한 번의 실행 상한 — 띄어쓰기 없는 긴 줄처럼 정규식이 길이의 제곱으로 느려지는 글에 함수가 묶이지 않게(보통 글 10만 자는 0.3초 안팎)
export const CHECK_MAX_MS = 8_000;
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
  return serverPackConfig(env) !== null; // 화면·API·MCP 가 같은 검증을 쓴다
}
const hasSettings = (env: Env) =>
  env.TOEGO_SERVER_PACK === '1' && Boolean(env.TOEGO_PACK_BUCKET) && /^arn:aws:iam::\d{12}:role\/[\w+=,.@/-]+$/.test(env.TOEGO_PACK_ROLE_ARN ?? '')
  && /^[0-9a-f]{64}$/.test(env.TOEGO_PACK_SHA256 ?? '') && /^[A-Za-z0-9][A-Za-z0-9_-]{0,100}\.json$/.test(env.TOEGO_PACK_KEY || 'prose-pack.json');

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
  if (hasSettings(env)) {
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
            const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(LOAD_MAX_MS) });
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
  // 일부만 실린 팩으로 돌면 「걸린 곳 없음」이 거짓이 된다 — 세 검사가 모두 있고 버려진 팩이 없을 때만 쓴다
  const own = list.filter((p) => (p as { private?: unknown } | null)?.private !== false) as { rules?: unknown[]; semantic?: { rules?: unknown[] }; rhetoric?: { rules?: unknown[] } }[];
  const set = adoptPackSet(list) as PackSet;
  const has = (pick: (p: (typeof own)[number]) => unknown) => own.some((p) => { const r = pick(p); return Array.isArray(r) && r.length > 0; });
  if (set.skipped.length || !has((p) => p?.rules) || !has((p) => p?.semantic?.rules) || !has((p) => p?.rhetoric?.rules)) return { error: 'PACK_INCOMPLETE' };
  // 깨진 식·겹친 절은 돌려 봐야 드러난다 — 짧은 글로 세 검사가 모두 끝나는 팩만 쓴다
  if (!runServerCheck({ text: '점검' }, set).ok) return { error: 'PACK_INVALID' };
  return { set };
}

// 함수 인스턴스마다 한 번 읽고 10분 쓴다. 해시가 바뀌면(환경변수를 고치면) 다시 읽는다.
const TTL_MS = 10 * 60_000;
const LOAD_MAX_MS = 8_000;
let setCache: { sha256: string; at: number; set: PackSet } | null = null;
let inflight: Promise<PackSet | null> | null = null;

export async function serverPackSet(source: PackSource, now = Date.now()): Promise<PackSet | null> {
  if (setCache && setCache.sha256 === source.sha256 && now - setCache.at < TTL_MS) return setCache.set;
  if (inflight) return inflight;
  let timer: ReturnType<typeof setTimeout> | undefined;
  inflight = (async () => {
    try {
      // 역할 맡기(STS)까지 합친 마감 — 저장소가 느리면 기다리는 요청을 함께 묶지 않고 실패로 끝낸다
      const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('PACK_TIMEOUT')), LOAD_MAX_MS); });
      const r = parsePackBundle(await Promise.race([source.read(), late]), source.sha256);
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
      clearTimeout(timer);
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

/** 응답에 실을 칸만 골라 새로 만든다 — 엔진이 칸을 더해도 밖으로 나가지 않는다 */
function brief(part: unknown): Brief {
  const p = part as Record<string, unknown>;
  const hits = (Array.isArray(p.hits) ? p.hits : []) as Record<string, unknown>[];
  const notes = (Array.isArray(p.notes) ? p.notes : []) as { text?: unknown }[];
  const keep = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  return {
    ...(p.counts ? { counts: keep(p.counts as Record<string, unknown>, ['A', 'B']) } : {}),
    ...keep(p, ['count', 'truncated', 'incomplete', 'code']),
    ok: p.ok === true && p.incomplete !== true,
    hits: hits.map((h) => keep(h, ['line', 'col', 'len', 'grade', 'reason'])),
    notes: notes.map((n) => ({ text: String(n.text ?? '') })),
  };
}

type BriefHit = Record<string, unknown>;
type Brief = {
  ok: boolean; hits: BriefHit[]; notes: { text: string }[];
  counts?: Record<string, unknown>; count?: unknown; truncated?: unknown; incomplete?: unknown; code?: unknown;
};

/**
 * 의미범주·AI 수사 — 비공개 팩 절과 공개 절(범용 팩에 든 im-not-ai 예문)의 결과를 합친다.
 * 비공개 팩 절이 있으면 엔진은 그 절만 쓰므로(section-results.mjs pickSection), 공개 절은 따로 돌려 더한다.
 * brief 걸림에는 칸이 없어 같은 구절인지 알 수 없으므로 줄 단위로 겹침을 정리한다:
 * 한 줄에서 두 결과 중 걸림이 많은 쪽을 쓰고(같으면 A 가 많은 쪽, 그다음 비공개 팩), 두 결과를 더하지 않는다.
 * 비공개 팩 절이 실패하면 그 실패를 그대로 낸다(공개 절만으로 「통과」처럼 보이지 않게).
 */
export function mergeSections(priv: Brief, pub: Brief): Brief {
  if (!priv.ok || !pub.ok) return priv;
  const byLine = (hits: BriefHit[]) => {
    const m = new Map<number, BriefHit[]>();
    for (const h of hits) {
      const line = Number(h.line);
      m.set(line, [...(m.get(line) ?? []), h]);
    }
    return m;
  };
  const a = byLine(priv.hits);
  const b = byLine(pub.hits);
  const aCount = (hs: BriefHit[]) => hs.filter((h) => h.grade === 'A').length;
  const hits: BriefHit[] = [];
  for (const line of [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y)) {
    const x = a.get(line) ?? [];
    const y = b.get(line) ?? [];
    hits.push(...(y.length > x.length || (y.length === x.length && aCount(y) > aCount(x)) ? y : x));
  }
  const truncated = Boolean(priv.truncated || pub.truncated);
  const notes = [...priv.notes, ...pub.notes].filter((n, i, all) => all.findIndex((m) => m.text === n.text) === i);
  const out: Brief = { ...priv, hits, notes };
  if (truncated) out.truncated = true;
  if (priv.counts || pub.counts) {
    const counted = { A: hits.filter((h) => h.grade === 'A').length, B: hits.filter((h) => h.grade !== 'A').length };
    // 잘렸으면 실은 걸림보다 실제가 많다 — 두 결과 중 큰 수를 아래 한도로 둔다
    const pc = (priv.counts ?? {}) as { A?: number; B?: number };
    const qc = (pub.counts ?? {}) as { A?: number; B?: number };
    out.counts = truncated
      ? { A: Math.max(counted.A, pc.A ?? 0, qc.A ?? 0), B: Math.max(counted.B, pc.B ?? 0, qc.B ?? 0) }
      : counted;
  }
  if (priv.count !== undefined || pub.count !== undefined) {
    out.count = truncated ? Math.max(hits.length, Number(priv.count ?? 0), Number(pub.count ?? 0)) : hits.length;
  }
  return out;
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
export function runServerCheck(input: ServerCheckInput, set: PackSet, maxMs = CHECK_MAX_MS): ServerCheckResult {
  try {
    // vm 의 timeout 은 안에서 부른 함수의 정규식까지 끊는다(격리 목적이 아니라 시계로만 쓴다)
    return vm.runInNewContext('run()', { run: () => check(input, set) }, { timeout: maxMs }) as ServerCheckResult;
  } catch (e) {
    if ((e as { code?: string })?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') return { ok: false, error: 'CHECK_TIMEOUT', reason: '시간 초과' };
    throw e;
  }
}

function check(input: ServerCheckInput, set: PackSet): ServerCheckResult {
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
  // 공개 절(범용 팩) — 비공개 팩 절이 놓치는 공개 예문을 함께 본다
  const pubSet = PUBLIC_PACK_SET as never;
  const semanticPub = semanticResult({ text, genre: g, detail: 'brief' }, pubSet, false);
  const rhetoricPub = rhetoricResult({ text, track: trackOf(g), detail: 'brief' }, pubSet, false);
  const out = {
    prose: brief(prose),
    semantic: mergeSections(brief(semantic), brief(semanticPub)),
    rhetoric: mergeSections(brief(rhetoric), brief(rhetoricPub)),
  };
  return { ok: out.prose.ok && out.semantic.ok && out.rhetoric.ok, genre: g, ...out };
}
