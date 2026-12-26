import { stackOnly } from '../common.mjs';
import { BUILTIN_PACKS, GENERIC_PACK, HIT_CAP } from './check.mjs';
import { checkRhetoric, compileRhetoricPack, RHETORIC_TRACKS } from './rhetoric.mjs';
import { checkSemantic, compileSemanticPack } from './semantic.mjs';
import { publicSource } from './public-source.mjs';

// Only an explicit public-only call selects the bundled sections. Folder-based callers keep their original pack policy.
export const PUBLIC_PACK_SET = { packs: [...BUILTIN_PACKS], skipped: [] };
const SECTION_CACHE = new WeakMap(); // 팩 객체(파일 바이트가 같으면 같은 객체) → 절별 컴파일 결과

function pickSection(set, key) {
  // 읽지 못한 팩이 있으면 그 팩에 절이 있었을 수 있다 — 고른 결과를 믿지 않는다
  if (set.skipped.length) return { code: 'PACK_SKIPPED', skipped: set.skipped };
  if (set === PUBLIC_PACK_SET) return { raw: GENERIC_PACK };
  const found = set.packs.filter((p) => !BUILTIN_PACKS.includes(p) && p && typeof p === 'object' && Object.hasOwn(p, key));
  if (!found.length) return { code: 'NO_PRIVATE_PACK' };
  if (found.length > 1) return { code: 'PACK_SECTION_DUP' };
  return { raw: found[0] };
}

function compileSection(raw, key, fn) {
  let byKey = SECTION_CACHE.get(raw);
  if (!byKey) {
    byKey = {};
    SECTION_CACHE.set(raw, byKey);
  }
  if (!byKey[key]) {
    try {
      byKey[key] = fn(raw[key]);
    } catch {
      byKey[key] = { errors: [{ code: 'SECTION_THROWN' }] };
    }
  }
  return byKey[key];
}

// 비공개 팩(폴더 팩은 private:false 라고 적지 않은 한 비공개)의 걸림은 PROSE_ALLOW_FULL=1 인 PC 에서만 전부 싣는다 — check_prose 와 같은 정책
function policy(raw, detail, allowFull) {
  const canFull = raw.private === false || allowFull;
  return { full: detail !== 'brief' && canFull, withheld: detail === 'full' && !canFull };
}

// 전부 싣는 응답에만 붙는 팩 이름@판(check_prose 의 packs 와 같은 꼴) — 게이트가 어느 팩으로 돌았는지 확인한다
// 판은 절마다 따로(절의 version — 그 절의 원천만 바뀌어도 달라진다)
const packLabel = (raw, key) => `${raw.pack}@${raw[key]?.version ?? ''}`;

function sectionOr(set, key, compile, label) {
  const s = pickSection(set, key);
  if (!s.raw) return { fail: { ok: false, incomplete: true, code: s.code, ...(s.skipped ? { skipped: s.skipped } : {}) } };
  const c = compileSection(s.raw, key, compile);
  if (c.errors) {
    console.error(`[${label}] 팩의 ${key} 절을 쓰지 못했습니다: 오류 ${c.errors.length}건(${[...new Set(c.errors.map((e) => e.code))].join(',')})`);
    return { fail: { ok: false, incomplete: true, code: `${key.toUpperCase()}_PACK_INVALID` } };
  }
  return { raw: s.raw, pack: c.pack };
}

/** check_semantic 응답 객체(주민번호 검사 뒤). a = { text, genre?, detail? } */
export function semanticFromSet(a, set, allowFull = false, makeRef) {
  const genre = a.genre ?? 'legal';
  try {
    const sec = sectionOr(set, 'semantic', compileSemanticPack, 'check_semantic');
    if (sec.fail) return { ...sec.fail, genre };
    const r = checkSemantic(a.text, { pack: sec.pack, genre, source: set === PUBLIC_PACK_SET ? publicSource(a.text) : undefined });
    const pol = policy(sec.raw, a.detail, allowFull);
    const ref = pol.full ? undefined : makeRef(sec.raw.pack);
    const hits = r.hits.slice(0, HIT_CAP).map((h) => (pol.full ? h : { line: h.line, ref: ref(h.tag) }));
    const out = { ok: true, genre, count: r.hits.length, hits };
    if (r.hits.length > hits.length) out.truncated = true;
    if (pol.withheld) out.withheld = true;
    if (pol.full) out.pack = packLabel(sec.raw, 'semantic');
    return out;
  } catch (e) {
    console.error('[check_semantic]', stackOnly(e));
    return { ok: false, error: 'SEMANTIC_CHECK_FAILED' };
  }
}

/**
 * check_rhetoric 응답 객체(주민번호 검사 뒤). a = { text, track?, detail?, allA? }
 * 트랙은 legal·blog·consult·lecture — 그 밖의 이름(빈 값 포함)은 legal 로 보고, 부른 이름은 requestedTrack 에 남긴다.
 * allA = 발송 게이트 경로 — A 는 상한 없이 전부 싣는다(게이트가 A 행마다 경고·차단을 가린다). 화면(MCP)은 500건 상한.
 */
export function rhetoricFromSet(a, set, allowFull = false, makeRef) {
  const track = RHETORIC_TRACKS.includes(a.track) ? a.track : 'legal';
  const named = a.track === undefined || a.track === track ? {} : { requestedTrack: a.track };
  try {
    const sec = sectionOr(set, 'rhetoric', compileRhetoricPack, 'check_rhetoric');
    if (sec.fail) return { ...sec.fail, track, ...named };
    // A slide has no reading order across shapes. Reset sentence context at each
    // paragraph, but retain one document-wide hit cap and one set of references.
    const r = { hits: [], chars: 0 };
    for (const [i, text] of (a.paragraphs ?? [a.text]).entries()) {
      const part = checkRhetoric(text, { pack: sec.pack, track, source: set === PUBLIC_PACK_SET ? publicSource(text) : undefined });
      r.chars += part.chars;
      for (const hit of part.hits) r.hits.push(a.paragraphs ? { ...hit, line: i + 1 } : hit);
    }
    const counts = { A: 0, B: 0 };
    for (const h of r.hits) counts[h.grade === 'A' ? 'A' : 'B']++;
    // 500건을 넘으면 A 를 먼저 채우고 남는 칸에 B — 싣는 순서는 검사기가 낸 순서 그대로
    const idx = r.hits.map((h, i) => ({ h, i }));
    const as = idx.filter((x) => x.h.grade === 'A').slice(0, a.allA ? Infinity : HIT_CAP);
    const chosen = [...as, ...idx.filter((x) => x.h.grade !== 'A').slice(0, Math.max(0, HIT_CAP - as.length))].sort((x, y) => x.i - y.i).map((x) => x.h);
    const pol = policy(sec.raw, a.detail, allowFull);
    const ref = pol.full ? undefined : makeRef(sec.raw.pack);
    const hits = chosen.map((h) => (pol.full
      ? h
      : { line: h.line, grade: h.grade, ref: ref(h.rule) }));
    const out = { ok: true, track, ...named, counts, chars: r.chars, hits };
    if (r.hits.length > hits.length) out.truncated = true;
    if (pol.withheld) out.withheld = true;
    if (pol.full) out.pack = packLabel(sec.raw, 'rhetoric');
    return out;
  } catch (e) {
    console.error('[check_rhetoric]', stackOnly(e));
    return { ok: false, error: 'RHETORIC_CHECK_FAILED' };
  }
}
