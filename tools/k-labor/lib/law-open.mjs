/*! law-open.mjs — 법제처 국가법령정보 Open API(DRF) 조회 묶음(law)의 요청·파서.
 * 요청 대상(target)·인자와 응답 칸 이름은 korean-law-mcp v2.1.6 을 참고해 옮겼다.
 *   korean-law-mcp — MIT License, Copyright (c) 2025 Chris — https://github.com/chrisryugj/korean-law-mcp
 *   (전문은 tools/k-labor/THIRD_PARTY_NOTICES.md)
 * 옮긴 것: 판례(prec)·법령해석례(expc)·조문 연혁(lsJoHstInf)·별표서식(licbyl) 의 대상·인자,
 *   조문 번호 6자리 코드(제38조 → 003800), 응답 칸 이름. 원본은 XML 을 받지만 여기서는 JSON 으로 받는다(2026-11-22 실측).
 */
// ★ OC 는 lib/law-drf.mjs 의 lawOc()(env LAW_OC) 로만 받는다. 도구 인자로 받지 않는다.
// ★ 법제처 응답의 「…상세링크」「조문링크」에는 OC 가 들어 있어 어떤 칸도 옮기지 않는다.
//   밖으로 내는 주소는 OC 가 없는 것만 — 별표·서식 파일(/LSW/flDownload.do) · 법령 판 화면(lsInfoP.do).
// 파서(parse*)는 네트워크와 떼어 두었다 — tests/fixtures/laws/drf-open 의 고정 응답으로 시험한다.
import { asList, DrfError, getJson, parseSearch, versionLink } from './law-drf.mjs';

export const OPEN_SOURCE = '법제처 국가법령정보 Open API';
const HOST = 'https://www.law.go.kr';

/** 법령·판례·해석 원문을 그대로 옮기는 칸 — 금지어 시험에서 뺀다(원문 변조 금지) */
export const LAW_OPEN_TEXT_FIELDS = [
  'law', 'short', 'title', 'caseName', 'court', 'caseKind', 'judgmentType', 'holdings', 'summary', 'refArticles', 'refCases', 'fullText',
  'question', 'answer', 'reason', 'relatedLaws', 'agency', 'asker', 'candidates', 'ministry', 'revision', 'changeReason',
  'kind', 'label', 'caseNo',
  'piece', 'near', // check_citations — 사용자 인용 조각·판결 원문 근접 구간(261123)
  'articleTitle', 'articleText', // get_law_articles — 조문 제목·원문(261127)
  'name', 'lawText', 'text', // 3단 비교·체계도의 법령명과 조내용
  'sections', // get_decision — 기관 결정문 본문 칸(261202)
  'name', 'supplementary', 'attachments', // 행정규칙 이름·부칙·첨부파일명
  'before', 'after', // get_upcoming_changes — 개정 전·후 조문 원문(261202)
  'government', 'field', 'department', 'supplementary',
  'dictionary', 'term', 'hanja', 'definition', 'definitions', 'everydayTerms', // 법령용어 사전 응답의 출처 칸 포함
];

// ── 글자 다듬기 ─────────────────────────────

const ENT = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
/**
 * 법제처 응답 글자 → 평문. <br/> 은 줄바꿈, 영문 HTML 태그만 지운다.
 * 「<신  설>」「<개정 2020. 1. 1.>」처럼 한글이 든 꺾쇠는 원문이라 그대로 둔다. 낱말은 고치지 않는다.
 */
export function clean(s) {
  if (s == null) return '';
  return String(s)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[A-Za-z][^>]*>/g, '')
    .replace(/&(lt|gt|amp|quot|#39|nbsp);/g, (m) => ENT[m])
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 「2025.08.14」「20250814」 → 「2025-08-14」. 못 읽으면 원래 글자 */
export function isoDay(s) {
  const d = String(s ?? '').replace(/\D/g, '');
  return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}` : String(s ?? '') || null;
}

/** 조문 표기(「제60조」「제76조의2」) → 법제처 6자리 조문 코드(006000·007602). 못 읽으면 null */
export function joCode(articleKey) {
  const m = String(articleKey ?? '').match(/^제(\d+)조(?:의(\d+))?$/);
  if (!m) return null;
  return `${String(Number(m[1])).padStart(4, '0')}${String(Number(m[2] ?? 0)).padStart(2, '0')}`;
}

/** 6자리 조문 코드 → 「제60조」「제76조의2」 */
export function joLabel(code) {
  const s = String(code ?? '');
  if (!/^\d{6}$/.test(s)) return s;
  const n = Number(s.slice(0, 4));
  const b = Number(s.slice(4));
  return `제${n}조${b ? `의${b}` : ''}`;
}

// ── 법령 검색(lawSearch.do?target=law) ─────────

/** 현행 법령 목록. 칸은 law-drf 의 versionRow 와 같다(상세링크는 옮기지 않는다) */
export const parseLawSearch = (j) => parseSearch(j);

// ── 판례(target=prec) ───────────────────────

export function parsePrecSearch(j) {
  const r = j?.PrecSearch ?? {};
  return {
    total: Number(r.totalCnt || 0),
    rows: asList(r.prec).map((x) => ({
      id: x.판례일련번호 ?? null,
      caseNo: x.사건번호 ?? '',
      caseName: clean(x.사건명),
      court: x.법원명 || x.데이터출처명 || null,
      date: isoDay(x.선고일자),
      caseKind: x.사건종류명 || null,
      judgmentType: x.판결유형 || null,
    })),
  };
}

/** 판례 본문. 법제처가 「일치하는 판례가 없습니다」를 주면 null */
export function parsePrec(j) {
  const p = j?.PrecService;
  if (!p) return null;
  return {
    id: p.판례정보일련번호 ?? null,
    caseNo: p.사건번호 ?? '',
    caseName: clean(p.사건명),
    court: p.법원명 || null,
    date: isoDay(p.선고일자),
    caseKind: p.사건종류명 || null,
    judgmentType: p.판결유형 || null,
    holdings: clean(p.판시사항),
    summary: clean(p.판결요지),
    refArticles: clean(p.참조조문),
    refCases: clean(p.참조판례),
    fullText: clean(p.판례내용),
  };
}

/** 판례 화면 주소(OC 없음) */
export const precLink = (id) => `${HOST}/LSW/precInfoP.do?precSeq=${encodeURIComponent(id)}`;

// ── 법령해석(고용노동부 moelCgmExpc · 법제처 expc) ──

/** source → 법제처 target 과 응답 칸 이름. 고용노동부 해석과 법제처 해석례는 뿌리·번호 칸 이름이 다르다 */
export const INTERP = {
  moel: { target: 'moelCgmExpc', root: 'CgmExpc', item: 'cgmExpc', detail: 'CgmExpcService', id: '법령해석일련번호', agencyKey: '해석기관명', dateKey: '해석일자', label: '고용노동부 법령해석' },
  moleg: { target: 'expc', root: 'Expc', item: 'expc', detail: 'ExpcService', id: '법령해석례일련번호', agencyKey: '회신기관명', dateKey: '회신일자', label: '법제처 법령해석례' },
};

export function parseInterpSearch(j, source) {
  const s = INTERP[source];
  const r = j?.[s.root] ?? {};
  return {
    total: Number(r.totalCnt || 0),
    rows: asList(r[s.item]).map((x) => ({
      id: x[s.id] ?? null,
      caseNo: x.안건번호 ?? '',
      title: clean(x.안건명),
      agency: x[s.agencyKey] || x.해석기관명 || null,
      asker: x.질의기관명 || null,
      date: isoDay(x[s.dateKey]),
    })),
  };
}

export function parseInterp(j, source) {
  const s = INTERP[source];
  const e = j?.[s.detail];
  if (!e) return null;
  return {
    id: e[s.id] ?? null,
    caseNo: e.안건번호 ?? '',
    title: clean(e.안건명),
    agency: e.해석기관명 || null,
    asker: e.질의기관명 || null,
    date: isoDay(e.해석일자 || e.회신일자),
    question: clean(e.질의요지),
    answer: clean(e.회답),
    reason: clean(e.이유),
    relatedLaws: clean(e.관련법령),
  };
}
function ordinanceInfo(x) {
  return {
    id: x.자치법규일련번호 ?? null,
    ordinanceId: x.자치법규ID ?? null,
    name: x.자치법규명 ?? '',
    government: x.지자체기관명 ?? null,
    effective: isoDay(x.시행일자),
    promulgated: isoDay(x.공포일자),
    promulgationNo: x.공포번호 ?? null,
  };
}

function parseOrdinanceSearch(j) {
  const r = j?.OrdinSearch ?? {};
  return {
    total: Number(r.totalCnt || 0),
    rows: asList(r.law).map((x) => ({
      ...ordinanceInfo(x), kind: x.자치법규종류 ?? null, field: x.자치법규분야명 ?? null, revision: x.제개정구분명 ?? null,
    })),
  };
}

function parseOrdinance(j) {
  const r = j?.LawService;
  const info = r?.자치법규기본정보;
  const articles = asList(r?.조문?.조)
    .filter((x) => x.조문여부 === 'Y' && typeof x.조내용 === 'string' && x.조내용.trim())
    .map((x) => ({ articleTitle: x.조제목 ?? '', articleText: x.조내용 }));
  if (!info || !articles.length) return null;
  return {
    ...ordinanceInfo(info), department: info.담당부서명 ?? null, articles,
    supplementary: asList(r.부칙).map((x) => x.부칙내용).filter(Boolean).join('\n'),
  };
}

function parseTermDefinitions(j, limit) {
  const r = j?.LsTrmService ?? {};
  const dictionaries = asList(r.법령용어코드명);
  const terms = asList(r.법령용어명_한글);
  const hanja = asList(r.법령용어명_한자);
  const definitions = asList(r.법령용어정의);
  // 출처는 법령정의사전 행에만 붙는다(통상임금 실측: 9행 중 법령정의사전 7행 = 출처 7개, 법령용어사전·법령한영사전은 출처 없음).
  // 개수가 맞을 때만 짝짓고, 안 맞으면 엇갈려 붙이지 않고 비운다.
  const sources = asList(r.출처);
  const defRows = definitions.map((_, i) => i).filter((i) => dictionaries[i] === '법령정의사전');
  const sourceAt = new Map(
    sources.length === defRows.length ? defRows.map((row, k) => [row, sources[k]])
      : sources.length === definitions.length ? sources.map((s, i) => [i, s]) : [],
  );
  return definitions.map((definition, i) => ({
    dictionary: dictionaries[i] ?? null, term: terms[i] ?? null, hanja: hanja[i] ?? null, definition, source: sourceAt.get(i) ?? null,
  })).filter((row) => typeof row.definition === 'string' && row.definition.trim()).slice(0, limit);
}

function parseSituationArticles(j) {
  const r = j?.aiSearch ?? {};
  return {
    total: Number(r.검색결과개수 || 0),
    rows: asList(r.법령조문).map((x) => ({
      law: x.법령명 ?? '', lawId: x.법령ID ?? null, mst: x.법령일련번호 ?? null,
      article: joLabel(`${x.조문번호 ?? ''}${x.조문가지번호 ?? '00'}`), articleText: x.조문내용 ?? '',
      effective: isoDay(x.시행일자?.slice(0, 8)), ministry: x.소관부처명 ?? null,
    })),
  };
}


// ── 행정규칙(target=admrul) ──────────────────

function adminRuleInfo(x) {
  return {
    id: x.행정규칙일련번호 ?? null,
    ruleId: x.행정규칙ID ?? null,
    name: clean(x.행정규칙명),
    kind: x.행정규칙종류 || null,
    ministry: x.소관부처명 || null,
    issuedAt: isoDay(x.발령일자),
    issueNo: x.발령번호 || null,
    effectiveAt: isoDay(x.시행일자),
    revisionType: x.제개정구분명 || null,
  };
}

export function parseAdminRuleSearch(j) {
  const r = j?.AdmRulSearch ?? {};
  return {
    total: Number(r.totalCnt || 0),
    rows: asList(r.admrul).map((x) => ({ ...adminRuleInfo(x), status: x.현행연혁구분 || null })),
  };
}

// 조문은 문자열 또는 문단 배열, 제개정이유는 문단 배열이 한 번 더 감싸져 있다.
function paragraphs(value) {
  return (typeof value === 'string' ? value.split(/\r\n|[\r\n]/) : asList(value).flat())
    .filter((line) => typeof line === 'string');
}

export function parseAdminRule(j) {
  const r = j?.AdmRulService;
  const articles = paragraphs(r?.조문내용);
  if (!articles.some((line) => line.trim())) return null;
  const info = r.행정규칙기본정보 ?? {};
  return {
    ...adminRuleInfo(info),
    current: info.현행여부 || null,
    articles,
    annexes: asList(r.별표?.별표단위).map((x) => ({ number: x.별표번호 ?? null, title: clean(x.별표제목) })),
    supplementary: asList(r.부칙).flatMap((x) => paragraphs(x.부칙내용)),
    reason: paragraphs(r.제개정이유?.제개정이유내용),
    attachments: asList(r.첨부파일?.첨부파일명).filter((name) => typeof name === 'string'),
  };
}

// ── 별표·서식(lawSearch.do?target=licbyl) ─────

/** 별표번호 「000800」 + 종류 「서식」 → 「별지 제8호서식」, 「001002」+「별표」 → 「별표 10의2」 */
export function annexLabel(no, kind) {
  const s = String(no ?? '');
  if (!/^\d{6}$/.test(s)) return s || null;
  const n = Number(s.slice(0, 4));
  const b = Number(s.slice(4));
  const tail = b ? `의${b}` : '';
  if (/서식/.test(kind ?? '')) return `${/부칙/.test(kind) ? '부칙 ' : ''}별지 제${n}호${tail}서식`;
  return `${/부칙/.test(kind ?? '') ? '부칙 ' : ''}별표 ${n}${tail}`;
}

const fileUrl = (p) => (p && /^\/LSW\/flDownload\.do\?flSeq=\d+$/.test(p) ? `${HOST}${p}` : null);

export function parseAnnexSearch(j) {
  const r = j?.licBylSearch ?? {};
  return {
    total: Number(r.totalCnt || 0),
    rows: asList(r.licbyl).map((x) => ({
      id: x.별표일련번호 ?? null,
      law: x.관련법령명 ?? '',
      lawId: x.관련법령ID ?? null,
      kind: x.별표종류 ?? null,
      label: annexLabel(x.별표번호, x.별표종류),
      title: clean(x.별표명),
      promulgated: isoDay(x.공포일자),
      revision: x.제개정구분명 || null,
      file: fileUrl(x.별표서식파일링크),
      pdf: fileUrl(x.별표서식PDF파일링크),
    })),
  };
}

// ── 조문 연혁(lawService.do?target=lsJoHstInf) ──

/** 조문 하나가 바뀐 판들 — 오래된 것부터. 「조문링크」는 OC 가 있어 옮기지 않고 판 화면 주소를 새로 만든다 */
export function parseArticleHistory(j) {
  const r = j?.LawService ?? {};
  const rows = asList(r.law).map((x) => {
    const jo = x.조문정보 ?? {};
    const li = x.법령정보 ?? {};
    return {
      article: joLabel(jo.조문번호),
      changeReason: jo.변경사유 || null,
      changed: isoDay(jo.조문변경일),
      mst: li.법령일련번호 ?? null,
      effective: isoDay(li.시행일자),
      promulgated: isoDay(li.공포일자),
      promulgationNo: li.공포번호 ?? null,
      revision: li.제개정구분명 || null,
      link: li.법령일련번호 && li.시행일자 ? versionLink(li.법령일련번호, li.시행일자) : null,
    };
  });
  rows.sort((a, b) => String(a.effective).localeCompare(String(b.effective)));
  return { law: r.법령명한글 ?? '', lawId: r.법령ID ?? null, total: Number(r.totalCnt || rows.length), rows };
}

// ── 3단 비교(thdCmp) ───────────────────────

function comparisonArticle(x) {
  if (!x.조번호 || (!x.조제목 && /^\s*제\s*\d+\s*[편장절관]/.test(x.조내용))) return null;
  return { article: joLabel(x.조번호 + x.조가지번호), title: x.조제목, text: x.조내용 };
}

export function parseThreeTierComparison(j, mode) {
  const citation = mode === 'citation';
  const service = citation ? j?.ThdCmpLawXService : j?.LspttnThdCmpLawXService;
  const info = service?.기본정보;
  if (!info?.법령ID) return null;
  const table = citation ? service.인용조문삼단비교 : service.위임조문삼단비교;
  const rows = new Map();
  const names = { decree: new Set(), rule: new Set() };
  for (const x of asList(table?.법률조문)) {
    const parent = comparisonArticle(x);
    if (!parent) continue;
    const { article, title, text: lawText } = parent;
    if (!rows.has(article)) rows.set(article, { article, title, lawText, decree: [], rule: [] });
    const row = rows.get(article);
    for (const [tier, field] of [['decree', '시행령조문'], ['rule', '시행규칙조문']]) {
      const children = citation ? x[`${field}목록`]?.[field] : x[field];
      for (const child of asList(children)) {
        const item = comparisonArticle(child);
        if (!item) continue;
        if (child.법령명) names[tier].add(child.법령명);
        if (!row[tier].some((v) => v.article === item.article && v.text === item.text && v.title === item.title)) row[tier].push(item);
      }
    }
  }
  const tierInfo = (prefix, found) => ({
    name: info[`${prefix}명`] ?? (found.size === 1 ? [...found][0] : null),
    id: info[`${prefix}ID`] ?? null, summary: info[`${prefix}요약정보`] ?? null,
  });
  return {
    basic: {
      law: { name: info.법령명, id: info.법령ID, summary: info.법령요약정보 ?? info.기준법령요약정보 ?? null },
      decree: tierInfo('시행령', names.decree), rule: tierInfo('시행규칙', names.rule),
    },
    rows: [...rows.values()],
  };
}

// ── 법령 체계도(lsStmd) ─────────────────────

function hierarchyEntry(info, kind) {
  return {
    kind, name: info.법령명 ?? info.행정규칙명 ?? info.자치법규명,
    id: info.법령ID ?? info.행정규칙ID ?? info.자치법규ID ?? null,
    serial: info.법령일련번호 ?? info.행정규칙일련번호 ?? info.자치법규일련번호 ?? null,
    issuedAt: isoDay(info.공포일자 ?? info.발령일자), effectiveAt: isoDay(info.시행일자),
  };
}

export function parseLawHierarchy(j) {
  const service = j?.법령체계도;
  const info = service?.기본정보;
  if (!info?.법령ID) return null;
  const basic = { ...hierarchyEntry(info, info.법종구분?.content), promulgationNo: info.공포번호 ?? null };
  const rows = new Map();
  function collect(value, kind) {
    for (const node of asList(value)) {
      if (!node || typeof node !== 'object') continue;
      for (const record of asList(node.기본정보)) {
        const entry = hierarchyEntry(record, kind);
        if (!entry.name || (entry.id === basic.id && entry.serial === basic.serial)) continue;
        rows.set(JSON.stringify([entry.kind, entry.id, entry.serial, entry.name]), entry);
      }
      for (const [branch, child] of Object.entries(node)) {
        if (branch !== '기본정보' && child && typeof child === 'object') collect(child, branch);
      }
    }
  }
  collect(service.상하위법, null);
  return { basic, rows: [...rows.values()] };
}

// ── 요청 ─────────────────────────────────

/** getJson + 「일치하는 … 없습니다」({"Law": "…"}) 를 not-found 로 */
async function call(endpoint, params) {
  const j = await getJson(endpoint, params, { timeoutMs: 30_000 });
  if (typeof j?.Law === 'string') throw new DrfError('not-found', `법제처: ${j.Law.replace(/\s+/g, ' ').trim()}`);
  return j;
}

const page = (n, max = 100) => Math.min(Math.max(Number(n) || 1, 1), max);

export async function searchLaws({ query, display = 20, pageNo = 1, inText = false }) {
  return parseLawSearch(await call('lawSearch.do', { target: 'law', query, display: page(display), page: page(pageNo, 1000), search: inText ? 2 : 1 }));
}

// 판례·해석은 기본으로 본문에서 찾는다(search=2). 이름(사건명·안건명)만 보면 여러 낱말 검색이 거의 0건이다
// (2026-11-22 실측: 판례 「통상임금 재직조건」 사건명 0건 · 본문 246건, 고용노동부 해석 「휴게시간 대기」 2건 · 18건)
export async function searchPrecedents({ query, court, caseNo, display = 20, pageNo = 1, sort, nameOnly = false }) {
  return parsePrecSearch(await call('lawSearch.do', {
    target: 'prec', query, curt: court, nb: caseNo, display: page(display), page: page(pageNo, 1000), sort, search: nameOnly ? 1 : 2,
  }));
}

export async function fetchPrecedent(id) {
  return parsePrec(await call('lawService.do', { target: 'prec', ID: id }));
}

export async function searchInterps(source, { query, display = 20, pageNo = 1, sort, nameOnly = false }) {
  return parseInterpSearch(await call('lawSearch.do', {
    target: INTERP[source].target, query, display: page(display), page: page(pageNo, 1000), sort, search: nameOnly ? 1 : 2,
  }), source);
}

export async function fetchInterp(source, id) {
  return parseInterp(await call('lawService.do', { target: INTERP[source].target, ID: id }), source);
}
export async function searchOrdinances({ query, display = 20, page: pageNo = 1 }) {
  return parseOrdinanceSearch(await call('lawSearch.do', { target: 'ordin', query, display: page(display), page: page(pageNo, 1000) }));
}

export async function fetchOrdinance(id) {
  return parseOrdinance(await call('lawService.do', { target: 'ordin', MST: id }));
}

export async function explainLegalTerm({ term, limit = 10, everyday = false }) {
  const search = await call('lawSearch.do', { target: 'lstrm', query: term, display: limit });
  const candidates = asList(search?.LsTrmSearch?.lstrm).map((x) => x.법령용어명).filter(Boolean);
  // 검색은 비슷한 이름(통상임금액 등)을 줄 수 있어, 뜻은 사용자가 넣은 용어 그대로 조회한다.
  const definitions = candidates.length
    ? parseTermDefinitions(await call('lawService.do', { target: 'lstrm', query: term }), limit)
    : [];
  if (!everyday) return { candidates, definitions };
  const daily = await call('lawSearch.do', { target: 'dlytrm', query: term, display: limit });
  const everydayTerms = asList(daily?.dlytrmSearch?.일상용어).slice(0, limit).map((x) => ({ term: x.일상용어명, source: x.출처 ?? null }));
  return { candidates, definitions, everydayTerms };
}

export async function searchSituationArticles(query) {
  return parseSituationArticles(await call('lawSearch.do', { target: 'aiSearch', query }));
}


async function adminRuleRequest(endpoint, params) {
  try {
    return await call(endpoint, { target: 'admrul', ...params });
  } catch (e) {
    if (e instanceof DrfError && e.code === 'not-found') return null;
    if (e instanceof DrfError && e.code === 'auth') throw new DrfError('auth', '법제처가 사용자 정보를 확인하지 못했습니다.');
    throw e;
  }
}

export async function searchAdminRules({ query, display = 20, pageNo = 1, history = false }) {
  // 연혁은 nw=2 로 달라고 해야 온다 — 인자 없음·nw=1 은 「최저임금」 7건, nw=2 는 66건(연혁 61·현행 5), 2026-12-02 실측(#342 리뷰).
  // 행정규칙 종류 코드표는 아직 확인 전이라 응답의 종류·현행연혁구분을 쓴다.
  return parseAdminRuleSearch(await adminRuleRequest('lawSearch.do', { query, display: page(display), page: page(pageNo, 1000), ...(history ? { nw: '2' } : {}) }));
}

export async function fetchAdminRule(id) {
  return parseAdminRule(await adminRuleRequest('lawService.do', { ID: id }));
}

/** knd: 1 별표 · 2 서식 · 3 부칙별표 · 4 부칙서식. 한 쪽 100개라 쪽을 넘기며 모은다(고용보험법 시행규칙 173개, 2026-11-22 실측) */
export async function searchAnnexes(lawName, knd, { maxPages = 5 } = {}) {
  const rows = [];
  let total = 0;
  let complete = true;
  for (let p = 1; ; p++) {
    const r = parseAnnexSearch(await call('lawSearch.do', { target: 'licbyl', query: lawName, search: 2, display: 100, page: p, knd }));
    total = r.total;
    rows.push(...r.rows);
    if (r.rows.length < 100 || rows.length >= total) break;
    if (p >= maxPages) { complete = false; break; }
  }
  return { total, rows, complete };
}

export async function fetchArticleHistory(lawId, jo) {
  return parseArticleHistory(await call('lawService.do', { target: 'lsJoHstInf', ID: lawId, JO: jo }));
}

export async function fetchThreeTierComparison(lawId, mode) {
  return parseThreeTierComparison(await call('lawService.do', { target: 'thdCmp', ID: lawId, knd: mode === 'citation' ? 1 : 2 }), mode);
}

export async function fetchLawHierarchy(lawId) {
  return parseLawHierarchy(await call('lawService.do', { target: 'lsStmd', ID: lawId }));
}

export const OPEN_HOST = HOST;
