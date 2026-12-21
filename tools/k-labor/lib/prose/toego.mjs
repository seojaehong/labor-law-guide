// 퇴고 점검 공용부 — MCP 도구 check_prose·check_norms·check_semantic·check_rhetoric 와 가벼운 실행 파일(dist/toego.mjs)이 같은 함수를 쓴다(261124).
// 발송 게이트는 문서마다 문체·공개 규범(띄어쓰기·문장 부호·쉼표)·의미범주·AI 수사를 한 번에 받아야 엔진을 한 번만 띄운다.
// 서버 번들(dist/server.mjs, 약 18MB)은 다른 묶음의 무거운 의존성까지 읽어 뜨는 데 2초가 넘는다 →
// 이 파일과 check·norms·semantic·rhetoric·common 만 묶은 dist/toego.mjs 가 같은 판정을 짧게 낸다.
import crypto from 'node:crypto';
import { z } from 'zod';
import { extractPptx } from '../../../../src/lib/office/pptx/extract.ts';
import { PROSE_RRN_STOP, RRN_LINES_MAX, rrnLines, stackOnly } from '../common.mjs';
import { checkProse, foldGenre, loadPackSet } from './check.mjs';
import { deckLines } from './deck.mjs';
import { checkNorms, NORM_CHECKS_ALL } from './norms.mjs';
import { PUBLIC_PACK_SET, semanticFromSet, rhetoricFromSet } from './section-results.mjs';

export { PROSE_RRN_STOP };

// Keep soft breaks inside a paragraph. Speaker notes and tables are not text frames.
export async function runToegoPptx(bytes, options = {}) {
  const result = await extractPptx(bytes, undefined, { softBreak: ' ' });
  if (!result.ok) return { ok: false, error: result.code };
  const text = result.slides.flatMap(({ no, shapes }) => shapes.flatMap((shape) =>
    (shape.text ?? '').split(/\r\n?|\n/).filter((s) => s.trim()).map((s) => ({ slide: no, shape: shape.id, text: s }))));
  if (!text.length) return { ok: false, error: 'EMPTY_DECK' };
  return runToego({ ...options, genre: 'deck', text });
}

/** 글에 주민번호 모양이 있으면 멈춤 응답(줄 번호만, 50줄까지), 없으면 null. 띄어쓰기 등 공개 규범도 함께 멈춘다 — 글을 받지 않는다 */
export function rrnStop(text) {
  const lines = rrnLines(Array.isArray(text) ? text.map((p) => p.text).join('\n') : text);
  return lines.length ? { ok: false, error: PROSE_RRN_STOP, rrnLines: lines.slice(0, RRN_LINES_MAX) } : null;
}

// MCP 입력 검사와 같은 모양 — 도구(docs.mjs)도 이것을 inputSchema 로 쓴다
const TEXT_EMPTY = '빈 글';
const TEXT_LONG = '40만 자 초과';
export const TEXT_SCHEMA = z.string().min(1, TEXT_EMPTY)
  .refine((s) => s.length <= 400_000 || (s.length <= 800_000 && [...s].length <= 400_000), TEXT_LONG);
export const GENRE_SCHEMA = z.enum(['legal', 'consulting', 'lecture', 'general', 'official']);
export const PROSE_GENRE_SCHEMA = GENRE_SCHEMA.or(z.literal('deck'));
const PARAGRAPHS = z.array(z.object({
  slide: z.number().int().positive(),
  shape: z.union([z.number().int().nonnegative(), z.string().regex(/^\d{1,10}$/)]),
  text: z.string().min(1).regex(/^[^\r\n\u2028\u2029]+$/),
}).strict()).min(1).refine((rows) => {
  let chars = rows.length - 1;
  for (const row of rows) {
    if (row.text.length > 800_000) return false;
    chars += [...row.text].length;
    if (chars > 400_000) return false;
  }
  return true;
}, TEXT_LONG);
export const PROSE_TEXT_SCHEMA = z.union([TEXT_SCHEMA, PARAGRAPHS]);
export const DETAIL_SCHEMA = z.enum(['brief', 'full']);
export const NORM_CHECKS_SCHEMA = z.array(z.enum(NORM_CHECKS_ALL));
// 의미범주 장르·AI 수사 트랙은 원 검사기처럼 아무 이름이나 받는다(의미범주는 팩에 허용 낱말이 없는 장르면 허용 없이, AI 수사는 모르는 트랙이면 legal)
export const LABEL_SCHEMA = z.string().min(1).max(32);

/**
 * check_prose 응답 객체(주민번호 검사 뒤). 오류 글에 팩 내용이 실리지 않게 — 응답은 고정 코드, stderr 에는 오류 종류와 「at」 줄만
 * @param {any} a @param {any} [set] @param {boolean} [allowFull] 비우면 env PROSE_ALLOW_FULL. 서버(사이트) 경로는 false
 */
export function proseResult(a, set = undefined, allowFull = undefined) {
  try {
    const s = set ?? loadPackSet();
    // 부른 장르 이름 그대로 넘긴다 — check 가 official 을 general 로 접되, 규칙의 skipGenres 는 official 을 따로 본다.
    // 응답 genre 는 접은 장르(종전 그대로), requestedGenre 는 부른 이름 — 다시 부를 때는 requestedGenre 를 쓴다
    const requestedGenre = a.genre ?? 'legal';
    const r = checkProse(a.text, { packs: s.packs, skipped: s.skipped, genre: requestedGenre, detail: a.detail, allowFull });
    return { ok: !r.incomplete, genre: foldGenre(requestedGenre), requestedGenre, ...r };
  } catch (e) {
    console.error('[check_prose]', stackOnly(e));
    return { ok: false, error: 'PROSE_CHECK_FAILED' };
  }
}

/** check_norms 응답 객체(주민번호 검사 뒤) */
export function normsResult(a) {
  try {
    return { ok: true, ...checkNorms(a.text, { checks: a.checks, quote: a.quote, warnOnly: a.warnOnly, wrapped: a.wrapped, genre: a.genre }) };
  } catch (e) {
    console.error('[check_norms]', stackOnly(e));
    return { ok: false, error: 'NORMS_CHECK_FAILED' };
  }
}

// brief 참조값 — 같은 규칙이면 같은 값, 호출마다 소금이 달라 규칙 이름을 거꾸로 찾을 수 없다
function refMaker(pack) {
  const salt = crypto.randomBytes(8).toString('hex');
  return (id) => crypto.createHash('sha256').update(`${salt}|${pack}|${id}`).digest('hex').slice(0, 8);
}

// allowFull 을 주지 않으면 env PROSE_ALLOW_FULL 을 따른다. 서버(사이트) 경로는 false 를 넘겨 env 와 상관없이 막는다
export function semanticResult(a, set = undefined, allowFull = process.env.PROSE_ALLOW_FULL === '1') {
  return semanticFromSet(a, set ?? loadPackSet(), allowFull, refMaker);
}

export function rhetoricResult(a, set = undefined, allowFull = process.env.PROSE_ALLOW_FULL === '1') {
  return rhetoricFromSet(a, set ?? loadPackSet(), allowFull, refMaker);
}

// 모르는 키는 받지 않는다(strict) — 「qoute」 같은 오타가 조용히 기본값으로 돌지 않게
const TOEGO_INPUT = z.object({
  text: PROSE_TEXT_SCHEMA,
  genre: PROSE_GENRE_SCHEMA.optional(),
  detail: DETAIL_SCHEMA.optional(),
  norms: z.object({
    checks: NORM_CHECKS_SCHEMA.optional(),
    quote: z.boolean().optional(),
    warnOnly: z.boolean().optional(),
    // 쪽 너비로 끊긴 글(PDF 추출본) — 이은 줄 자리의 걸림은 B·lineBreak
    wrapped: z.boolean().optional(),
  }).strict().optional(),
  // 의미범주는 글을 따로 받을 수 있다(HTML 원고 — 게이트가 말풍선 메모와 태그 뺀 글을 만들어 넘긴다)
  semantic: z.object({ genre: LABEL_SCHEMA.optional(), text: TEXT_SCHEMA.optional() }).strict().optional(),
  rhetoric: z.object({ track: LABEL_SCHEMA.optional(), allA: z.boolean().optional() }).strict().optional(),
}).strict();

/**
 * 문체·공개 규범은 늘, 의미범주·AI 수사는 그 키를 줄 때만(비공개 팩이 있어야 도는 검사라 부르는 쪽이 고른다).
 * { ok, prose, norms, semantic?, rhetoric? } — ok 는 돌린 검사가 모두 ok 일 때만 참.
 * 입력이 틀리면 { ok:false, error:'INVALID_ARGS', reason? }(reason = 빈 글 / 40만 자 초과),
 * 주민번호 모양이면 { ok:false, error: PROSE_RRN_STOP, rrnLines }(아무 검사도 돌지 않는다).
 * 두 키의 값은 따로 선다 — 의미범주 장르는 semantic.genre(없으면 legal), AI 수사 트랙은 rhetoric.track(없으면 legal,
 * legal·blog·consult·lecture 밖이면 legal 로 보고 requestedTrack 에 부른 이름). 문체 genre 를 물려받지 않는다.
 * @returns {{ ok: boolean, error?: string, reason?: string, rrnLines?: number[], prose?: any, norms?: any, semantic?: any, rhetoric?: any }}
 */
export function runToego(raw, { publicOnly = false } = {}) {
  const p = TOEGO_INPUT.safeParse(raw);
  if (!p.success) {
    const why = p.error.issues.find((i) => (i.path[0] === 'text' || (i.path[0] === 'semantic' && i.path[1] === 'text')) && (i.message === TEXT_EMPTY || i.message === TEXT_LONG));
    return why ? { ok: false, error: 'INVALID_ARGS', reason: why.message } : { ok: false, error: 'INVALID_ARGS' };
  }
  const a = p.data;
  if (Array.isArray(a.text) && a.genre !== 'deck') return { ok: false, error: 'INVALID_ARGS' };
  const stop = rrnStop(a.text) ?? (a.semantic?.text !== undefined ? rrnStop(a.semantic.text) : null);
  if (stop) return stop;
  const set = publicOnly ? PUBLIC_PACK_SET : loadPackSet();
  const prose = proseResult({ text: a.text, genre: a.genre, detail: a.detail }, set);
  const paragraphs = a.genre === 'deck' ? deckLines(a.text) : undefined;
  const text = paragraphs ? paragraphs.join('\n') : a.text;
  // 공개 규범은 문체와 같은 장르로 본다(법률 서면이면 연결어미 뒤 쉼표가 B)
  const norms = normsResult({ text, ...(a.norms ?? {}), genre: a.genre ?? 'legal' });
  const out = { ok: false, prose, norms };
  if (a.semantic) out.semantic = semanticResult({ text: a.semantic.text ?? text, genre: a.semantic.genre, detail: a.detail }, set);
  if (a.rhetoric) out.rhetoric = rhetoricResult({ text, paragraphs, track: a.rhetoric.track, detail: a.detail, allA: a.rhetoric.allA }, set);
  out.ok = Boolean(prose.ok && norms.ok && (out.semantic?.ok ?? true) && (out.rhetoric?.ok ?? true));
  return out;
}
