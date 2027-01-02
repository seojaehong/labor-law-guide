// 퇴고 체험(/tools/toego) 브라우저 진입점 — 판정은 엔진(tools/k-labor/lib/prose) 함수를 그대로 부른다.
//   · 문체 = checkProse(묶어 둔 공개 팩(범용·법률 글 AI)만 넘긴다 — 비공개 팩 폴더 PROSE_PACK_DIR 를 읽는 loadPackSet 을 부르지 않는다)
//   · semantic and rhetoric use the embedded public sections and the same response builders as runToego.
//   · 띄어쓰기·문장 부호·쉼표 = checkNorms, 주민등록번호 모양 = rrnLines
// 응답 모양은 엔진 runToego(MCP 도구 check_prose·check_norms, dist/toego.mjs)와 같다. 시험(tests/unit/toego-browser.test.ts)이
// 같은 글을 runToego 와 이 함수에 넣어 응답 전체를 맞춰 본다. 아래 입력 검사·멈춤 문구는 엔진 toego.mjs 의 값이다 —
// toego.mjs 를 그대로 들여오면 zod 와 팩 폴더 읽기가 브라우저 번들에 딸려 와서 값만 옮겼다(바뀌면 그 시험이 먼저 붉어진다).
// 이 파일은 scripts/build-toego-browser.mjs 가 engine.bundle.mjs 로 묶어 화면이 싣는다. 글은 이 함수 밖으로 나가지 않는다.
import { checkProse, foldGenre, GENERIC_PACK, LEGAL_AI_PACK } from '../../../tools/k-labor/lib/prose/check.mjs';
import { PUBLIC_PACK_SET, semanticFromSet, rhetoricFromSet } from '../../../tools/k-labor/lib/prose/section-results.mjs';
import { checkNorms } from '../../../tools/k-labor/lib/prose/norms.mjs';
import { rrnLines } from '../../../tools/k-labor/lib/common.mjs';
import { checkRewrite as compare } from '../../../tools/k-labor/lib/prose/preserve.mjs';
import { checkCitations, listCitedCases, caseKey as citationCaseKey } from '../../../tools/k-labor/lib/cite-check.mjs';

/** @import { ToegoResult } from "./engine.bundle.mjs" */
export const TOEGO_GENRES = ['legal', 'consulting', 'lecture', 'general', 'official'];

/** 범용 팩 머리 정보(화면에 출처·항목 수를 적는다) */
export const GENERIC_INFO = {
  pack: GENERIC_PACK.pack,
  version: GENERIC_PACK.version,
  ruleCount: GENERIC_PACK.rules.length,
  grades: [...new Set(GENERIC_PACK.rules.map((r) => r.grade))].sort(),
};
/** 법률 글 AI 팩 머리 정보(k-labor 가 쓴 관용구·줄표·구조 알림 — 묶음 걸림이 몰리면 A 로 올린다) */
export const LEGAL_AI_INFO = {
  pack: LEGAL_AI_PACK.pack,
  version: LEGAL_AI_PACK.version,
  ruleCount: LEGAL_AI_PACK.rules.length,
};

// toego.mjs 와 같은 값 — TEXT_SCHEMA(빈 글 / 40만 자 초과)·PROSE_RRN_STOP·RRN_LINES_MAX
const TEXT_EMPTY = '빈 글';
const TEXT_LONG = '40만 자 초과';
const RRN_STOP = '입력에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 가린 뒤 다시 점검해 주세요.';
const RRN_LINES_MAX = 50;
const textFits = (s) => s.length <= 400_000 || (s.length <= 800_000 && [...s].length <= 400_000);

/** @param {string} text */
export function reviewPrivacyStop(text) {
  const lines = rrnLines(text);
  if (lines.length) return { ok: false, error: RRN_STOP, rrnLines: lines.slice(0, RRN_LINES_MAX) };
}

/** @param {string} before @param {string} after @param {{ genre?: string }} options
 * @returns {Pick<ToegoResult, 'ok' | 'error' | 'rrnLines' | 'comparison'>} */
export function checkRewrite(before, after, options = {}) {
  const stop = reviewPrivacyStop(before) ?? reviewPrivacyStop(after);
  if (stop) return stop;
  if (!textFits(before) || !textFits(after)) return { ok: true, comparison: { skipped: true } };
  if (before === after) return { ok: true };
  const { changes, total = changes.length } = compare(before, after, options).items.numbers;
  return changes.length ? { ok: true, comparison: { skipped: false, changes, total } } : { ok: true };
}

/**
 * 문체와 공개 규범을 한 번에 — runToego 와 같은 응답.
 * @param {{ text: string, genre?: string }} raw
 * @returns {{ ok: boolean, error?: string, reason?: string, rrnLines?: number[], prose?: any, norms?: any, semantic?: ToegoResult["semantic"], rhetoric?: ToegoResult["rhetoric"] }}
 */
export function runToegoBrowser(raw) {
  const text = raw?.text;
  const genre = raw?.genre;
  if (typeof text !== 'string') return { ok: false, error: 'INVALID_ARGS' };
  if (genre !== undefined && !TOEGO_GENRES.includes(genre)) {
    // 엔진은 글 칸 오류(빈 글·40만 자 초과)를 장르 오류보다 앞세워 알린다
    if (!text) return { ok: false, error: 'INVALID_ARGS', reason: TEXT_EMPTY };
    if (!textFits(text)) return { ok: false, error: 'INVALID_ARGS', reason: TEXT_LONG };
    return { ok: false, error: 'INVALID_ARGS' };
  }
  if (!text) return { ok: false, error: 'INVALID_ARGS', reason: TEXT_EMPTY };
  if (!textFits(text)) return { ok: false, error: 'INVALID_ARGS', reason: TEXT_LONG };
  const stop = reviewPrivacyStop(text);
  if (stop) return stop;

  const requestedGenre = genre ?? 'legal';
  let prose;
  try {
    // 부른 장르 이름 그대로 넘긴다 — 규칙의 skipGenres 는 official 을 따로 본다(proseResult 와 같다)
    const r = checkProse(text, { packs: PUBLIC_PACK_SET.packs, genre: requestedGenre, allowFull: false });
    prose = { ok: !r.incomplete, genre: foldGenre(requestedGenre), requestedGenre, ...r };
  } catch {
    prose = { ok: false, error: 'PROSE_CHECK_FAILED' };
  }
  let norms;
  try {
    norms = { ok: true, ...checkNorms(text, { genre: requestedGenre }) };
  } catch {
    norms = { ok: false, error: 'NORMS_CHECK_FAILED' };
  }
  const semantic = semanticFromSet({ text, genre: requestedGenre }, PUBLIC_PACK_SET);
  const track = requestedGenre === 'consulting' ? 'consult' : requestedGenre === 'lecture' ? 'lecture' : 'legal';
  const rhetoric = rhetoricFromSet({ text, track }, PUBLIC_PACK_SET);
  return { ok: Boolean(prose.ok && norms.ok && semantic.ok && rhetoric.ok), prose, norms, semantic, rhetoric };
}

// ── 판례 인용 대조(261219) — 사건 목록 뽑기와 글자 대조는 브라우저에서 한다. 전문은 화면이 사건번호·법원·선고일만 사이트 중계
//    (/api/tools/precedent)에 물어 받아 넘긴다. 이 묶음 안에는 망 호출이 없다(bodies 로만 받는다).
const MAX_CASES = 40;

/** 대조할 사건 목록 — { court, caseNo, date }. 40건까지
 * @param {string} text */
export function citedCases(text) {
  if (typeof text !== 'string' || !text || !textFits(text)) return [];
  return listCitedCases(text).slice(0, MAX_CASES);
}

/** 판례 전문 열쇠 — 화면이 받은 전문을 이 열쇠로 넘긴다 */
export const caseKey = citationCaseKey;

/**
 * 받은 전문으로 대조한다. found[caseKey] = { court, date, text, source } | null(못 받음). 열쇠가 없으면 못 받은 것으로 본다.
 * @param {string} text
 * @param {Record<string, { court?: string|null, date?: string|null, text?: string|null, source?: string } | null>} found
 */
export async function checkCitationsBrowser(text, found) {
  const stop = reviewPrivacyStop(text);
  if (stop) return stop;
  const r = await checkCitations(text, { fetchBody: async (court, caseNo, { date } = {}) => found?.[caseKey(court, caseNo, date)] ?? null });
  return { ok: true, ...r };
}
