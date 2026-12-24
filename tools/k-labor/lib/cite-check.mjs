// 판례 인용 대조 — 문서의 [관련 판결] 블록 인용 조각과, 본문 괄호 인용(「…라고 하였습니다(대법원 2023. 7. 13. 선고 2020다12345 판결)」)
// 앞 문장이 그 사건 판결 전문에 글자 그대로 있는가. 사건마다 법원·선고일이 맞는지도 본다(caseChecks).
// 대조 규칙은 ~/.claude/scripts/quote_check.py(2026-09-17~)를 옮겼다: 공백·따옴표·문장부호를 지우고 포함 여부를 보고,
// 없으면 가장 긴 공통 구간을 닻으로 창을 잘라 Ratcliff/Obershelp 유사도(파이썬 difflib 과 같은 방식)를 잰다. 0.85 이상 = 근사.
// ★ 결정론이다 — 모델을 부르지 않는다. 문서 글은 이 함수 밖으로 나가지 않고, 법제처에는 사건번호만 보낸다.
// ★ 「전문 못 찾음」은 공개 경로에서 전문을 받지 못했다는 뜻이지 판결이 없다는 뜻이 아니다(261123 실측: 없는 판결과
//   법제처에 없는 실제 하급심 판결이 똑같이 0건이었다). 응답에 「없는 판결」·「판정」을 쓰지 않는다.
// ★ 사건번호는 연도 2~4자리로 읽는다 — quote_check.py 는 4자리만 읽어 91다27518 같은 옛 대법원 사건을 놓쳤다.
// ★ 본문 인용(261219): 따옴표로 묶은 글은 블록 조각처럼 일치·근사·불일치로 본다. 따옴표 없이 풀어 쓴 문장은 판결 글과 같으면
//   일치·근사로 세고, 아니면 「불일치」 대신 「따옴표 없는 서술(대조 제외)」로 센다 — 풀어 쓴 글을 틀렸다고 하지 않는다.
// ★ 이 파일은 브라우저 퇴고 묶음(src/lib/toego)에도 들어간다 — 망 호출은 fetchBody 로만 받는다(siteFetchBody·drfFetchBody 는 묶음에서 빠진다).
import { fetchPrecedent, searchPrecedents } from './law-open.mjs';
import { fetchDecision, searchDecisions } from './law-decisions.mjs';

export const VERDICT = {
  SAME: '일치',
  NEAR: '근사',
  DIFF: '불일치',
  NOT_FOUND: '전문 못 찾음',
  OTHER_COURT: '같은 사건번호의 다른 법원 판결만 있음',
  SUMMARY: '요약(대조 제외)',
  PARAPHRASE: '따옴표 없는 서술(대조 제외)',
};
/** 사건 확인(caseChecks.status) — 사건번호로 받은 전문의 법원·선고일이 인용과 맞는가 */
export const CASE = {
  OK: '확인',
  DATE_DIFF: '선고일 다름',
  UNVERIFIED: '법원·선고일 정보 일부 미확인',
  NOT_FOUND: VERDICT.NOT_FOUND,
  OTHER_COURT: VERDICT.OTHER_COURT,
};
export const NEAR_MIN = 0.85;
export const NOT_FOUND_NOTE =
  '「전문 못 찾음」은 법제처 공개 판례와 붙여 넣은 전문에서 그 사건의 전문을 받지 못했다는 뜻입니다. 판결이 없다는 뜻이 아닙니다. 하급심 판결은 대부분 법제처에 없으니 전문을 붙여 넣어 대조하세요.';

const NUM_RE = /\d{2,4}[가-힣]{1,3}\d{1,7}/g;
const HEAD_RE = /\[관련 (?:판결|판례|판정|결정)\]\s*([^\n]*)/;
const STRIP = /[\s"“”‘’'「」『』<>〈〉[\]()（）·ㆍ・,.:;!?~\-–—*`]/g;
const BRACKET = /\[[^[\]]{0,40}\]/g;
const CITE_TAG = /<\/?(?:law_cite|case_cite)\b[^>]*>/g;

export const key = (s) => String(s ?? '').replace(CITE_TAG, '').replace(BRACKET, '').replace(STRIP, '');

export function courtKey(s) {
  return String(s ?? '').replace(/[\s()（）]/g, '').replace('고법', '고등법원').replace('지법', '지방법원').replace('행법', '행정법원');
}

/** 동일 사건번호라도 인용 선고일이 다르면 각각 확인한다. */
export const caseKey = (court, caseNo, date = null) => `${courtKey(court)}|${caseNo}|${date ?? ''}`;

function headCourt(head) {
  const m = /([가-힣]+(?:법원|고법|지법|행법|위원회)(?:\s*\([가-힣]+\))?(?:\s*[가-힣]+지원)?)/.exec(head ?? '');
  return m ? m[1].trim() : '';
}

/** 가장 긴 공통 구간 — difflib.find_longest_match 와 같게, 같은 길이면 a 앞쪽·b 앞쪽을 고른다 */
function longest(a, alo, ahi, b, blo, bhi) {
  let best = [alo, blo, 0];
  let prev = new Map();
  for (let i = alo; i < ahi; i++) {
    const cur = new Map();
    for (let j = blo; j < bhi; j++) {
      if (a[i] !== b[j]) continue;
      const k = (prev.get(j - 1) ?? 0) + 1;
      cur.set(j, k);
      if (k > best[2]) best = [i - k + 1, j - k + 1, k];
    }
    prev = cur;
  }
  return best;
}

function matches(a, alo, ahi, b, blo, bhi) {
  const [i, j, k] = longest(a, alo, ahi, b, blo, bhi);
  if (!k) return 0;
  return k + matches(a, alo, i, b, blo, j) + matches(a, i + k, ahi, b, j + k, bhi);
}

const ratio = (a, b) => (a.length + b.length ? (2 * matches(a, 0, a.length, b, 0, b.length)) / (a.length + b.length) : 1);

/** 인용 조각 하나를 전문과 대조한다 → { verdict, ratio, near } */
export function matchPiece(piece, body) {
  const k = key(piece);
  const b = key(body);
  if (!k || b.includes(k)) return { verdict: VERDICT.SAME, ratio: 1, near: '' };
  const [ai, bi] = longest(b, 0, b.length, k, 0, k.length);
  const start = Math.max(0, ai - bi - 5);
  const win = b.slice(start, start + k.length + 10);
  const r = ratio(win, k);
  return { verdict: r >= NEAR_MIN ? VERDICT.NEAR : VERDICT.DIFF, ratio: Math.round(r * 1000) / 1000, near: win };
}

/**
 * [관련 …] 블록이 차지하는 줄(0부터) — check_citations 와 check_rewrite 가 같은 범위를 쓴다.
 * 머리줄(줄 어디에 있어도) + 이어지는 > 줄(빈 줄은 건너뜀). > 줄이 없으면 풍산식 — 빈 줄을 건너뛴 다음 원문 줄(빈 줄·○·#·[관련·|·- 앞까지).
 * @param {string[]} lines
 * @param {RegExp} [headRe] g 플래그 없는 머리줄 식(첫 묶음 = 머리줄 나머지)
 * @returns {{ line: number, m: RegExpExecArray, body: number[], quoted: boolean }[]}
 */
export function citationBlockRanges(lines, headRe = HEAD_RE) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = headRe.exec(lines[i]);
    if (!m) continue;
    const body = [];
    let j = i + 1;
    while (j < lines.length && (!lines[j].trim() || lines[j].trimStart().startsWith('>'))) {
      if (headRe.test(lines[j])) break;
      if (lines[j].trimStart().startsWith('>')) body.push(j);
      j++;
    }
    const quoted = body.length > 0;
    // 풍산식 — 머리줄 다음 줄부터 인용부호 없이 원문
    if (!quoted) while (j < lines.length && lines[j].trim() && !/^\s*(○|#|\[관련|\||-\s)/.test(lines[j])) body.push(j++);
    out.push({ line: i, m, body, quoted });
  }
  return out;
}

/** 문서의 [관련 판결] 블록 → [{ line, head, court, caseNo, caseNos, pieces, summary }] */
export function parseCitationBlocks(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const out = [];
  for (const { line: i, m, body: idx, quoted } of citationBlockRanges(lines)) {
    const caseNos = m[1].match(NUM_RE) ?? [];
    if (!caseNos.length) continue;
    const body = idx.map((j) => (quoted ? lines[j].trimStart().slice(1).trim() : lines[j].trim()));
    const block = body.join('\n').replace(/\((사실관계|법리|적용|쟁점|판결 이유 발췌)\)/g, '…');
    const summary = block.includes('(사안 및 판단 요지)') || block.includes('(판시 취지)');
    const pieces = summary
      ? []
      : block.split(/…|⋯|\(중략\)|\.\.\./)
        .map((p) => p.trim())
        .filter((p) => key(p).length >= 12 && !/^\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*$/.test(p));
    out.push({ line: i + 1, head: m[1].trim(), court: headCourt(m[1]), caseNo: caseNos[0], caseNos, pieces, summary });
  }
  return out;
}


// ── 본문 괄호 인용 ──────────────────────────────────────────
// 법원: 대법원·헌법재판소·○○고등법원·○○지방법원(○○지원)·○○고법·노동위원회. 앞 글자가 한글이면 법원 이름이 아니다(「원고는법원」).
const COURT_SRC = '(?<![가-힣])(?:대법원|헌법재판소|[가-힣]{1,10}(?:법원|고법|지법|행법)(?:\\s*\\([가-힣]{1,6}\\))?(?:\\s*[가-힣]{1,6}지원)?|[가-힣]{0,6}노동위원회)';
const DATE_SRC = '(\\d{4})\\s*\\.\\s*(\\d{1,2})\\s*\\.\\s*(\\d{1,2})\\s*\\.?';
// 노동위원회 사건번호는 「중앙2023부해1234」처럼 위원회 이름이 앞에 붙는다
const NO_SRC = '(?:중앙|서울|경기|부산|인천|강원|충북|충남|전북|전남|경북|경남|대전|대구|광주|울산|제주)?\\d{2,4}[가-힣]{1,3}\\d{1,7}';
const INLINE_RE = new RegExp(
  `(${COURT_SRC})\\s*(?:${DATE_SRC}\\s*)?(?:선고|자)?\\s*(${NO_SRC}(?:\\s*[,·]\\s*${NO_SRC})*)(?:\\s*\\(병합\\))?(?:\\s*전원합의체)?(?:\\s*(?:판결|결정|판정|재결))?`,
  'g',
);
// 한 괄호 안의 여러 인용(「…판결, 대법원 … 판결 등 참조」)은 한 묶음 — 사이에 이 글자만 있으면 이어 본다
const JOIN_RE = /^[\s,;·]*(?:(?:등|및|또한|도|참조|각)[\s,;·]*)*$/;
const OPEN_Q = { '“': '”', '「': '」', '『': '』', '‘': '’', '"': '"', "'": "'" };
const REPORT_TAIL = /\s*(?:(?:이?라|이?라는|라는|이라는|고|는바|며|면서|바)\s*)?(?:(?:판시|판단|설시|설명|선언|결정|판결|보았|보고|본다|보며|밝혔|밝히|하였|하고|하며|한다|했|합니다|하였습니다|한\s*바)[가-힣\s]*)?[.,]?\s*$/;
const LEAD = /^\s*(?:(?:이에\s*대하여|이와\s*관련하여|한편|또한|나아가|그리고)\s*,?\s*)?(?:(?:대법원|법원|판례|헌법재판소|노동위원회)(?:은|는|도|에서는?|의\s*입장은)\s*,?\s*)?/;

const toIso = (y, m, d) => (y ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
const lineAt = (text, idx) => {
  let n = 1;
  for (let i = 0; i < idx; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

const LIST_HEAD = /^[ \t]*(?:\d{1,2}\.|[가-하]\.|\(\d{1,2}\)|[①-⑳]|[○●■□▶]|#|-\s)/;
const CLOSERS = new Set(Object.values(OPEN_Q));

/** 따옴표 깊이를 따라 문장 끝(따옴표 밖의 「다.」·「요.」·빈 줄·제목 줄 끝)과 따옴표 묶음을 찾는다.
 * 짝이 안 맞는 안쪽 따옴표(“… "… ”)는 바깥 닫는 글자에서 함께 닫는다. 줄바꿈은 PDF 에서 옮긴 글처럼 문장 중간에도 오므로
 * 다음 줄이 목록 머리(1. 가. (1) ① ○ #)이거나 지금 줄이 짧을(30자 이하) 때만 문장 끝으로 본다. */
function scanSentence(seg) {
  const stack = [];
  let lastEnd = 0;
  let lineStart = 0;
  /** @type {{ start: number, end: number }[]} */
  let spans = [];
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (CLOSERS.has(c) && stack.length) {
      let k = stack.length - 1;
      while (k >= 0 && stack[k].close !== c) k--;
      if (k >= 0) {
        const opener = stack[k];
        stack.length = k;
        if (!stack.length) spans.push({ start: opener.at + 1, end: i });
        continue;
      }
    }
    if (OPEN_Q[c] && !(c === "'" && /[A-Za-z0-9]/.test(seg[i - 1] ?? ''))) {
      stack.push({ close: OPEN_Q[c], at: i });
      continue;
    }
    if (c === '\n') {
      const shortLine = seg.slice(lineStart, i).trim().length <= 30;
      lineStart = i + 1;
      if (!stack.length && (shortLine || LIST_HEAD.test(seg.slice(i + 1, i + 8)) || /^[ \t]*\n/.test(seg.slice(i + 1)))) {
        lastEnd = i + 1;
        spans = [];
      }
      continue;
    }
    if (stack.length) continue;
    if (c === '.' && /[다요음함임]/.test(seg[i - 1] ?? '') && (i + 1 === seg.length || /\s/.test(seg[i + 1]))) {
      lastEnd = i + 1;
      spans = [];
    }
  }
  // 닫히지 않은 따옴표는 묶음으로 보지 않는다
  return { start: lastEnd, spans };
}

const splitPieces = (s) => s.split(/…|⋯|\(중략\)|\.\.\./).map((p) => p.trim()).filter((p) => key(p).length >= 12);

/** 인용 앞(괄호 인용) 또는 뒤(「대법원 … 판결은 "…"라고」) 문장에서 대조할 조각 */
function piecesAround(text, from, anchor, groupEnd, parenthesized) {
  const seg = text.slice(from, anchor);
  const { start, spans } = scanSentence(seg);
  const quoted = spans.map((x) => seg.slice(x.start, x.end)).flatMap(splitPieces);
  if (quoted.length) return { pieces: quoted, quoted: true };
  if (parenthesized) {
    const sentence = seg.slice(start).replace(/^[\s.,;:)）\]]+/, '').replace(REPORT_TAIL, '').replace(LEAD, '').trim();
    const pieces = splitPieces(sentence);
    if (pieces.length) return { pieces, quoted: false };
  }
  // 인용이 문장 머리에 오는 꼴 — 「대법원 … 판결은 "…"라고 판시하였다」
  const after = text.slice(groupEnd, groupEnd + 1500);
  if (/^\s*(?:은|는|에서는?|도|의)/.test(after)) {
    const stop = /(?<=[다요음함임]\.)(?=\s|$)|\n\s*\n/.exec(after);
    // 문장 끝 마침표는 빼고 본다 — 넣으면 scanSentence 가 끝난 문장으로 보고 묶음을 비운다
    const { spans: aSpans } = scanSentence(after.slice(0, stop ? stop.index - 1 : after.length));
    const aq = aSpans.map((x) => after.slice(x.start, x.end)).flatMap(splitPieces);
    if (aq.length) return { pieces: aq, quoted: true };
  }
  return { pieces: [], quoted: false };
}

/**
 * 본문 인용 → [{ line, court, caseNo, caseNos, date, cases:[{court,caseNo,date}], pieces, quoted }]
 * [관련 판결] 블록(머리줄·인용 줄)에 든 인용은 parseCitationBlocks 가 맡으므로 뺀다. 한 괄호 안 여러 사건은 한 묶음이다.
 */
export function parseInlineCitations(text) {
  const src = String(text ?? '');
  const lines = src.split(/\r?\n/);
  const skip = new Set();
  for (const b of citationBlockRanges(lines)) {
    skip.add(b.line + 1);
    for (const j of b.body) skip.add(j + 1);
  }
  /** @type {{ start: number, end: number, line: number, cases: { court: string, caseNo: string, date: string|null }[] }[]} */
  const hits = [];
  for (const m of src.matchAll(INLINE_RE)) {
    const line = lineAt(src, m.index);
    if (skip.has(line)) continue;
    const court = m[1].replace(/\s+/g, ' ').trim();
    const date = toIso(m[2], m[3], m[4]);
    const nos = m[5].split(/\s*[,·]\s*/).map((x) => x.trim()).filter(Boolean);
    hits.push({ start: m.index, end: m.index + m[0].length, line, cases: nos.map((caseNo) => ({ court, caseNo, date })) });
  }
  /** @type {typeof hits} */
  const groups = [];
  for (const h of hits) {
    const g = groups[groups.length - 1];
    if (g && JOIN_RE.test(src.slice(g.end, h.start))) {
      g.end = h.end;
      g.cases.push(...h.cases);
    } else groups.push({ ...h, cases: [...h.cases] });
  }
  const out = [];
  let prevEnd = 0;
  for (const g of groups) {
    let anchor = g.start;
    const before = src.slice(Math.max(0, g.start - 3), g.start);
    const parenthesized = /[(（]\s*$/.test(before);
    if (parenthesized) anchor = g.start - (before.length - before.search(/[(（]\s*$/));
    let end = g.end;
    const tail = /^[\s,;·]*(?:등\s*)?(?:참조|참고)?\s*[)）]/.exec(src.slice(end, end + 20));
    if (parenthesized && tail) end += tail[0].length;
    const from = Math.max(prevEnd, anchor - 1500);
    const { pieces, quoted } = piecesAround(src, from, anchor, end, parenthesized);
    prevEnd = end;
    const first = g.cases[0];
    out.push({ line: g.line, court: first.court, caseNo: first.caseNo, caseNos: g.cases.map((c) => c.caseNo), date: first.date, cases: g.cases, pieces, quoted });
  }
  return out;
}

const RANK = { [VERDICT.SAME]: 3, [VERDICT.NEAR]: 2, [VERDICT.DIFF]: 1 };

/**
 * 인용 대조.
 * @param {string} text 문서(md 또는 평문)
 * @param {{ bodies?: Record<string,string>, fetchBody?: (court:string, caseNo:string, o?: { date?: string|null }) => Promise<{court?:string|null, date?:string|null, text?:string|null, source?:string}|null> }} o
 *   bodies = 사용자가 붙여 넣은 전문(사건번호 → 전문). fetchBody = 공개 경로(법제처 또는 사이트 중계) 전문 받기. 사건마다 한 번만 부른다
 * @returns {Promise<{ rows: any[], counts: Record<string, number>, caseChecks: any[], caseCounts: Record<string, number>, lookupError?: string }>}
 */
export async function checkCitations(text, { bodies = {}, fetchBody } = {}) {
  const rows = [];
  const cache = new Map();
  let lookupError;
  const get = async (court, no, date) => {
    if (bodies[no]) return { court: null, date: null, text: bodies[no], source: '붙여 넣은 전문' };
    // 조회 결과 자체가 요청일에 따라 달라진다(drfFetchBody). 서로 다른 요청일은 공유하지 않는다.
    const ck = caseKey(court, no, date);
    if (!cache.has(ck)) {
      cache.set(ck, fetchBody
        ? fetchBody(court, no, { date }).catch((e) => {
          lookupError ??= e instanceof Error && e.message ? e.message : '전문 조회 중 오류';
          return null;
        })
        : Promise.resolve(null));
    }
    return cache.get(ck);
  };
  /** 받은 전문이 인용한 법원과 다른 법원 판결인가 */
  const otherCourt = (court, got) => {
    const hc = courtKey(court);
    const gc = courtKey(got?.court);
    return Boolean(got && gc && hc && !gc.includes(hc) && !hc.includes(gc));
  };
  /** @type {Map<string, any>} */
  const checks = new Map();
  const noteCase = async (line, court, caseNo, date) => {
    const ck = caseKey(court, caseNo, date);
    if (checks.has(ck)) return;
    checks.set(ck, null);
    const got = await get(court, caseNo, date);
    let status;
    if (!got || (!otherCourt(court, got) && !got.text)) status = CASE.NOT_FOUND;
    else if (otherCourt(court, got)) status = CASE.OTHER_COURT;
    else if (date && got.date && got.date !== date) status = CASE.DATE_DIFF;
    else if (!courtKey(court) || !courtKey(got.court) || !date || !got.date) status = CASE.UNVERIFIED;
    else status = CASE.OK;
    checks.set(ck, { line, court, caseNo, citedDate: date ?? null, foundCourt: got?.court ?? null, foundDate: got?.date ?? null, status, source: got?.source ?? null,
      ...(status === CASE.UNVERIFIED && bodies[caseNo] ? { statusDetail: '사용자가 붙여 넣은 전문과 글자만 대조했습니다. 전문의 출처·법원·선고일은 확인하지 않았습니다.' } : {}) });
  };

  for (const b of parseCitationBlocks(text)) {
    const date = /(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})/.exec(b.head);
    const cited = date ? toIso(date[1], date[2], date[3]) : null;
    const base = { kind: 'block', line: b.line, court: b.court, caseNo: b.caseNo, date: cited };
    await noteCase(b.line, b.court, b.caseNo, cited);
    if (b.summary) {
      rows.push({ ...base, verdict: VERDICT.SUMMARY, ratio: null, piece: '', near: '', source: null, quoted: true });
      continue;
    }
    const got = b.pieces.length ? await get(b.court, b.caseNo, cited) : null;
    const other = otherCourt(b.court, got);
    for (const p of b.pieces) {
      const piece = p.replace(/\s+/g, ' ').slice(0, 80);
      if (!got || (!other && !got.text)) rows.push({ ...base, verdict: VERDICT.NOT_FOUND, ratio: null, piece, near: '', source: null, quoted: true });
      else if (other) rows.push({ ...base, verdict: VERDICT.OTHER_COURT, ratio: null, piece, near: '', source: `${got.source ?? ''} · ${got.court}`.replace(/^ · /, ''), quoted: true });
      else {
        const m = matchPiece(p, got.text);
        rows.push({ ...base, verdict: m.verdict, ratio: m.ratio, piece, near: m.near.slice(0, 120), source: got.source ?? null, quoted: true });
      }
    }
  }

  for (const c of parseInlineCitations(text)) {
    for (const x of c.cases) await noteCase(c.line, x.court, x.caseNo, x.date);
    if (!c.pieces.length) continue;
    const gots = [];
    for (const x of c.cases) gots.push({ x, got: await get(x.court, x.caseNo, x.date) });
    const usable = gots.filter(({ x, got }) => got?.text && !otherCourt(x.court, got));
    for (const p of c.pieces) {
      const piece = p.replace(/\s+/g, ' ').slice(0, 80);
      const base = { kind: 'inline', line: c.line, court: c.court, caseNo: c.caseNo, date: c.date, quoted: c.quoted };
      if (!usable.length) {
        const oc = gots.find(({ x, got }) => otherCourt(x.court, got));
        if (oc) rows.push({ ...base, court: oc.x.court, caseNo: oc.x.caseNo, verdict: VERDICT.OTHER_COURT, ratio: null, piece, near: '', source: `${oc.got.source ?? ''} · ${oc.got.court}`.replace(/^ · /, '') });
        else rows.push({ ...base, verdict: VERDICT.NOT_FOUND, ratio: null, piece, near: '', source: null });
        continue;
      }
      // 한 괄호에 여러 사건이면 가장 잘 맞는 판결로 센다(「등 참조」는 그중 하나에서 옮긴 글이 보통이다)
      let best = null;
      for (const { x, got } of usable) {
        const m = matchPiece(p, got.text);
        if (!best || RANK[m.verdict] > RANK[best.m.verdict] || (m.verdict === best.m.verdict && m.ratio > best.m.ratio)) best = { x, got, m };
      }
      const verdict = !c.quoted && best.m.verdict === VERDICT.DIFF ? VERDICT.PARAPHRASE : best.m.verdict;
      rows.push({
        ...base, court: best.x.court, caseNo: best.x.caseNo, date: best.x.date,
        verdict, ratio: verdict === VERDICT.PARAPHRASE ? null : best.m.ratio,
        piece, near: verdict === VERDICT.PARAPHRASE ? '' : best.m.near.slice(0, 120), source: best.got.source ?? null,
      });
    }
  }
  /** @type {Record<string, number>} */
  const counts = {};
  for (const r of rows) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
  const caseChecks = [...checks.values()].filter(Boolean);
  /** @type {Record<string, number>} */
  const caseCounts = {};
  for (const c of caseChecks) caseCounts[c.status] = (caseCounts[c.status] ?? 0) + 1;
  return { rows, counts, caseChecks, caseCounts, ...(lookupError ? { lookupError } : {}) };
}

/** 문서에서 대조할 사건 목록(블록·본문) — 브라우저가 사건번호만 서버에 물을 때 쓴다 */
export function listCitedCases(text) {
  const seen = new Map();
  const add = (court, caseNo, date) => {
    const k = caseKey(court, caseNo, date);
    if (!seen.has(k)) seen.set(k, { court, caseNo, date });
  };
  for (const b of parseCitationBlocks(text)) {
    const d = /(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})/.exec(b.head);
    add(b.court, b.caseNo, d ? toIso(d[1], d[2], d[3]) : null);
  }
  for (const c of parseInlineCitations(text)) for (const x of c.cases) add(x.court, x.caseNo, x.date);
  return [...seen.values()];
}

/** 공개 경로 — 법제처 Open API 에서 사건번호로 찾아 인용한 법원과 맞는 판결의 전문을 받는다(선고일이 같은 판결을 먼저).
 * 다른 법원 판결만 있으면 { court, text: null }. 노동위원회 판정은 법제처 결정례(nlrc)에서 찾는다(선고일 칸이 없어 date 는 null).
 * 법제처에는 사건번호만 보낸다. */
export async function drfFetchBody(court, caseNo, { date } = {}) {
  if (/노동위원회/.test(court ?? '')) return nlrcBody(court, caseNo);
  const r = await searchPrecedents({ caseNo, display: 20 });
  const exact = r.rows.filter((x) => x.caseNo.replace(/\s/g, '') === caseNo);
  if (!exact.length) return null;
  const hc = courtKey(court);
  const sameCourt = exact.filter((x) => !x.court || !hc || courtKey(x.court).includes(hc) || hc.includes(courtKey(x.court)));
  if (!sameCourt.length) return { court: exact[0].court, date: exact[0].date ?? null, text: null, source: '법제처' };
  const same = (date && sameCourt.find((x) => x.date === date)) || sameCourt[0];
  const p = same.id ? await fetchPrecedent(same.id) : null;
  return p?.fullText ? { court: same.court, date: p.date ?? same.date ?? null, text: p.fullText, source: '법제처' } : null;
}

async function nlrcBody(court, caseNo) {
  const r = await searchDecisions('nlrc', { query: caseNo, display: 20 });
  const want = caseNo.replace(/\s/g, '');
  const hit = r.rows.find((x) => {
    const no = String(x.caseNo ?? '').replace(/\s/g, '');
    return no === want || (no.endsWith(want) && /^[가-힣]{2}$/.test(no.slice(0, no.length - want.length)));
  });
  if (!hit?.id) return null;
  const d = await fetchDecision('nlrc', hit.id);
  const body = d?.sections?.map((x) => x.text).join('\n');
  return body ? { court: court || '노동위원회', date: null, text: body, source: '법제처(노동위원회 결정문)' } : null;
}

/** 사이트 중계 — 키(LAW_OC)가 없는 이용자용. 사이트(/api/tools/precedent)가 서버 쪽에서 법제처를 부르고 전문만 돌려준다.
 * 사이트에는 사건번호·법원·선고일만 보낸다(문서 글은 보내지 않는다). 사이트가 조회를 못 하면 이유를 담아 던진다 */
export function siteFetchBody(base) {
  const root = String(base).replace(/\/+$/, '');
  return async (court, caseNo, { date } = {}) => {
    const u = new URL(`${root}/api/tools/precedent`);
    u.searchParams.set('caseNo', caseNo);
    if (court) u.searchParams.set('court', court);
    if (date) u.searchParams.set('date', date);
    let res;
    try {
      res = await fetch(u, { signal: AbortSignal.timeout(40_000), headers: { accept: 'application/json' } });
    } catch (e) {
      throw new Error(`판례 전문 중계(${new URL(root).host})에 닿지 못했습니다(${e instanceof Error ? e.name : 'error'}).`);
    }
    /** @type {any} */
    let j = null;
    try { j = await res.json(); } catch { /* 아래에서 알린다 */ }
    if (!res.ok || !j?.ok) throw new Error(j?.message || `판례 전문 중계 응답 ${res.status}`);
    if (!j.found) return j.court ? { court: j.court, date: j.date ?? null, text: null, source: j.source ?? '법제처' } : null;
    return { court: j.court ?? null, date: j.date ?? null, text: String(j.text ?? ''), source: j.source ?? '법제처' };
  };
}
