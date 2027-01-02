/*! law 묶음 — 법제처 국가법령정보 Open API(DRF) 조회 도구 19개 + 판례 인용 대조 1개 + 조문 인용 대조 1개.
 * 도구 구성(법령 검색·별표서식·조문 연혁·판례·법령해석례)은 korean-law-mcp v2.1.6 을 참고해 노무 실무에 쓰는 것만 골랐다.
 *   korean-law-mcp — MIT License, Copyright (c) 2025 Chris — https://github.com/chrisryugj/korean-law-mcp
 *   (전문은 tools/k-labor/THIRD_PARTY_NOTICES.md)
 */
//   search_laws            법령 검색                      lawSearch.do  target=law
//   list_law_forms         별표·서식 목록과 파일 주소       lawSearch.do  target=licbyl
//   get_article_history    조문 하나의 개정 연혁           lawService.do target=lsJoHstInf
//   search_precedents      판례 검색                      lawSearch.do  target=prec
//   get_precedent          판례 본문                      lawService.do target=prec
//   search_interpretations 법령해석 검색(고용노동부·법제처) lawSearch.do  target=moelCgmExpc · expc
//   get_interpretation     법령해석 본문                   lawService.do target=moelCgmExpc · expc
//   search_decisions       기관 결정례 검색                lawSearch.do  target=DECISION[source].target
//   get_decision           기관 결정문 본문                lawService.do target=DECISION[source].target
//   search_admin_rules     행정규칙 검색                   lawSearch.do  target=admrul
//   get_admin_rule         행정규칙 본문                   lawService.do target=admrul
//   check_citations        판례 인용 대조(글자 대조)       lib/cite-check.mjs — 법제처에는 사건번호만 보낸다(261123).
//                          [관련 판결] 블록과 본문 괄호 인용을 함께 본다. LAW_OC 가 없으면 사이트 중계(/api/tools/precedent)에 사건번호만 묻는다(261219)
//   get_law_articles       조문 원문 여러 개(한 시점)       lawSearch.do target=eflaw → lawService.do target=eflaw(판 본문 1번)
//   get_upcoming_changes   시행 예정 개정과 바뀌는 조문     lawSearch.do target=eflaw(nw) → 예정일 전날 판·예정일 판 전문 비교(261202)
//   verify_law_citations   문서의 조문 인용 대조(실존·삭제·항·호·목) lib/law-cite.mjs — 법제처에는 목록(lib/law-names.mjs)의 법령 이름만 보낸다(261201)
//   get_three_tier_comparison  법률·시행령·시행규칙 조문 3단 비교   lawService.do target=thdCmp
//   get_law_hierarchy          법령 체계도                        lawService.do target=lsStmd
//   search_ordinances      자치법규 검색                   lawSearch.do  target=ordin
//   get_ordinance          자치법규 본문                   lawService.do target=ordin (MST)
//   explain_legal_term     법령용어 뜻·일상용어             lawSearch.do  target=lstrm · dlytrm, lawService.do target=lstrm (query)
//   search_articles_by_situation 자연어 조문 검색           lawSearch.do  target=aiSearch
// 조문 원문 — 261127 바꾼 결정: 종전에는 「조문 원문은 work-rules 의 get_law_article 이 맡는다(여기서 다시 만들지 않는다)」였다.
//   검토 문서에서 여러 법령의 여러 조문을 한 시점으로 받아야 해서 get_law_articles 를 여기 둔다(법령명·약칭·법령 ID, 판 본문은 한 번만 받는다).
//   한 조문 보기 get_law_article 과 두 시점 비교 compare_law_versions 는 work-rules 묶음에 그대로 둔다. 법제처 신구조문대비 oldAndNew 는 계속 뺀다.
// ★ OC 는 env LAW_OC 로만 받는다(lib/law-drf.mjs lawOc). 도구 인자로 받지 않는다.
// ★ 원격판(remote.mjs)에 싣지 않는다 — 법제처는 등록한 IP 만 받고 OC 가 이용자마다 달라, 원격판은 서버 OC 관리 방식을 정한 뒤에 연다.
// ★ 공개 문구 금지어(src/lib/tool-kit/banned.ts)와 포괄·대신·대행·대리는 이 묶음이 쓰는 글(설명·안내)에 쓰지 않는다.
//   판례·해석·법령 원문은 고치지 않고 그대로 싣는다 — 그런 칸은 LAW_OPEN_TEXT_FIELDS(smoke 가 금지어 시험에서 뺀다).
import { z } from 'zod';
import { argsLookLikeRrn, text, textHasRrn } from '../lib/common.mjs';
import {
  articleKey, articles as lawArticles, compareArticles, DRF_SOURCE, DrfError, fetchLawVerified, findArticle, getJson, lawInfo, normName, searchVersionAt, versionAt, versionLink, versionMismatch,
} from '../lib/law-drf.mjs';
import {
  OPEN_SOURCE, INTERP, joCode, precLink,
  searchLaws, searchPrecedents, fetchPrecedent, searchInterps, fetchInterp, searchAnnexes, fetchArticleHistory,
  fetchThreeTierComparison, fetchLawHierarchy,
  searchOrdinances, fetchOrdinance, explainLegalTerm, searchSituationArticles,
  searchAdminRules, fetchAdminRule,
} from '../lib/law-open.mjs';
import { DECISION, fetchDecision, searchDecisions } from '../lib/law-decisions.mjs';
import { CASE, checkCitations, drfFetchBody, listCitedCases, NOT_FOUND_NOTE, siteFetchBody, VERDICT } from '../lib/cite-check.mjs';
import { lawOc } from '../lib/law-drf.mjs';
import { articleUnits, BLOCKING, judgeUnit, parseLawCitations, REVIEW } from '../lib/law-cite.mjs';

export const lawTools = [
  'search_laws', 'list_law_forms', 'get_article_history',
  'search_precedents', 'get_precedent', 'search_interpretations', 'get_interpretation',
  'search_admin_rules', 'get_admin_rule',
  'check_citations', 'get_law_articles', 'get_upcoming_changes', 'verify_law_citations', 'search_decisions', 'get_decision',
  'get_three_tier_comparison', 'get_law_hierarchy',
  'search_ordinances', 'get_ordinance', 'explain_legal_term', 'search_articles_by_situation',
];

// 판례 전문을 어디서 받나 — 키(LAW_OC)나 법제처 중계(LAW_PROXY_URL·LAW_PROXY_TOKEN)가 있으면 직접, 없으면 사이트 중계.
// 사이트 중계 주소는 K_LABOR_PREC_BASE(기본 https://yellowenvelope.kr), off 면 붙여 넣은 전문만 쓴다.
export const PREC_SITE = 'https://yellowenvelope.kr';
export function citationLookup(env = process.env) {
  if ((env.LAW_PROXY_URL || '').trim() && (env.LAW_PROXY_TOKEN || '').trim()) return { via: 'direct', fetchBody: drfFetchBody };
  if (lawOc()) return { via: 'direct', fetchBody: drfFetchBody };
  const base = (env.K_LABOR_PREC_BASE || '').trim() || PREC_SITE;
  if (base === 'off') return { via: 'off', fetchBody: undefined };
  return { via: 'site', base, fetchBody: siteFetchBody(base) };
}

const READ_ONLY_LIVE = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const fail = (error, extra = {}) => text({ ok: false, error, ...extra });
// Each lookup field is a single query sent to the provider, never a table.
const queryHasRrn = (s = '') => textHasRrn(s.replace(/\s+/gu, ' '));
const RRN_STOP = '입력에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 법제처에 보내지 않았습니다.';
const nowKst = () => new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);
const src = () => `${OPEN_SOURCE} — ${nowKst()} KST 조회`;
const errMsg = (e) => (e instanceof DrfError ? e.message : `법제처 조회 중 오류: ${e instanceof Error ? e.name : 'error'}`);
const N = (max) => z.number().int().min(1).max(max);
const MAX_CITES = 300;
const MAX_LAWS = 15;
const MAX_ROWS = 5_000;
// verify_law_citations 도구 전체 시간 한도(처리기 진입부터) — 넘으면 남은 법령은 「확인 못 함」. MCP 클라이언트 기본 요청 시한(60초)보다 짧게(시험은 env 로 줄인다)
const VERIFY_DEADLINE_MS = () => Number(process.env.K_LABOR_LAW_VERIFY_DEADLINE_MS ?? 50_000);
/** 약속을 ms 안에 못 끝내면 VerifyTimeout 으로 거절(진행 중인 조회는 버린다) */
function withTimeout(p, ms) {
  let t;
  const to = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error('timeout'), { name: 'VerifyTimeout' })), ms); });
  return Promise.race([p, to]).finally(() => clearTimeout(t));
}

/** 법령명 → 현행 법령 한 줄. 정확히 같은 이름(가운뎃점·공백 무시)이 없으면 후보 목록과 함께 null */
async function resolveLaw(name) {
  const r = await searchLaws({ query: name, display: 50 });
  const want = normName(name);
  const hit = r.rows.find((x) => normName(x.law) === want) ?? r.rows.find((x) => x.short && normName(x.short) === want);
  return { hit: hit ?? null, candidates: [...new Set(r.rows.map((x) => x.law))].slice(0, 10) };
}
const NOT_FOUND_LAW = '그 이름의 현행 법령을 법제처에서 찾지 못했습니다. 아래 이름 중 하나를 그대로 넣어 주세요.';

const lawLookupSchema = {
  law: z.string().trim().min(1).max(100).optional().describe('법령 이름(예: 근로기준법)'),
  lawId: z.string().regex(/^\d{6}$/).optional().describe('법령 ID 6자리(예: 001872)'),
};

async function lookupLawId({ law, lawId }) {
  if (!law) return lawId ? { lawId } : { error: '법령 이름(law)이나 법령 ID(lawId)를 넣어 주세요.' };
  const { hit, candidates } = await resolveLaw(law.trim());
  if (!hit) return { error: NOT_FOUND_LAW, candidates };
  if (lawId && lawId !== hit.lawId) return { error: `「${hit.law}」의 법령 ID(${hit.lawId})가 입력한 법령 ID(${lawId})와 다릅니다.` };
  return { lawId: hit.lawId };
}

const iso8 = (d) => (d && /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d ?? null);
/**
 * 법령 이름(또는 법령 ID)·날짜 → 그날 시행 중인 판과 그 본문. 못 찾으면 { result } (도구가 그대로 돌려줄 실패 JSON).
 * get_law_articles·verify_law_citations 가 같이 쓴다. 목록에서 고른 판과 받은 본문이 같은 판인지 대조한다(fetchLawVerified).
 * strict(verify_law_citations): 법제처 공식 이름이 넣은 이름과 글자까지 같아야 하고(약칭으로 맞은 다른 법령을 쓰지 않는다),
 * 판 목록은 일찍 멈추지 않고 끝까지 읽는다(다 읽지 못하면 판을 확정하지 않는다) — G4 2차 A1
 * noBody(get_upcoming_changes): 그날 판의 정보만 — 본문은 받지 않는다(법령 ID 로 받은 본문이 같은 판이면 그것은 돌려준다).
 */
async function lawAt(name, lawIdArg, ymd, day, { strict = false, noBody = false } = {}) {
  let lawId = lawIdArg;
  let official = '';
  let idLaw = null; // 법령 ID 로 받은 현행 본문 — 고른 판과 같으면 다시 받지 않는다
  if (name) {
    const { hit, candidates } = await resolveLaw(name);
    if (!hit) return { result: { ok: false, error: NOT_FOUND_LAW, candidates } };
    if (lawId && hit.lawId !== lawId) return { result: { ok: false, error: `law(${hit.law}, 법령 ID ${hit.lawId})와 lawId(${lawId})가 서로 다른 법령입니다.` } };
    if (strict && normName(hit.law) !== normName(name)) return { result: { ok: false, error: `법제처가 찾은 법령(${hit.law})의 공식 이름이 「${name}」과 다릅니다.` } };
    lawId = hit.lawId;
    official = hit.law;
  } else {
    const j = await getJson('lawService.do', { target: 'eflaw', ID: lawId }, { timeoutMs: 40_000 });
    idLaw = j?.법령 ?? null;
    official = lawInfo(idLaw).law;
    if (!official) return { result: { ok: false, error: `법령 ID ${lawId}의 법령을 법제처에서 찾지 못했습니다.` } };
  }
  const shift = `${Number(ymd.slice(0, 4)) - 3}${ymd.slice(4)}`;
  // strict(조문 인용 대조)는 뒤 조회에도 목록 이름을 그대로 보낸다 — 응답이 돌려준 표기를 다시 보내지 않는다(G4 3차)
  const { version: v, complete, rows } = await searchVersionAt({ query: strict ? name : official }, (x) => x.lawId === lawId, ymd, { stopBefore: strict ? null : shift, maxPages: 5 });
  if (strict && !complete) return { result: { ok: false, error: `${official} 판 목록을 끝까지 읽지 못해 ${day}에 시행 중인 판을 확정하지 못했습니다.`, searchComplete: false } };
  if (!v) {
    return {
      result: {
        ok: false,
        error: complete
          ? `${day}에 시행 중인 ${official} 판을 찾지 못했습니다.`
          : `${day}에 시행 중인 ${official} 판을 찾지 못했습니다. 법제처 판 목록을 5쪽까지만 읽어 그 뒤에 있을 수 있습니다(목록 미완료).`,
        law: official, lawId, searchComplete: complete,
      },
    };
  }
  const version = {
    mst: v.mst, effective: iso8(v.effective), promulgated: iso8(v.promulgated), promulgationNo: v.promulgationNo, revision: v.revision, status: v.status,
    link: versionLink(v.mst, v.effective),
  };
  const body = idLaw?.조문 && !versionMismatch(idLaw, v).length ? idLaw : noBody ? null : await fetchLawVerified(v);
  if (strict && normName(lawInfo(body).law) !== normName(name)) {
    return { result: { ok: false, error: `법제처가 준 본문의 법령명(${lawInfo(body).law || '없음'})이 「${name}」과 다릅니다.` } };
  }
  return { version, body, lawId, official, vLaw: v.law, rows, complete };
}
/** asOf(YYYY-MM-DD) 검사 — 비우면 오늘(KST). 잘못되면 null */
function dayOf(asOf) {
  const day = asOf ?? (process.env.LLG_TODAY || new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10));
  const t = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day ? day : null;
}

/** 본문이 길면 자른다 */
function cut(s, max) {
  if (!s || s.length <= max) return { text: s, cut: false };
  return { text: s.slice(0, max), cut: true };
}

export function registerLaw(server) {
  // ── 1. 법령 검색 ──
  server.registerTool(
    'search_laws',
    {
      title: '법령 검색(법제처 실시간)',
      description:
        '법령 이름(또는 본문 낱말)으로 현행 법령·시행령·시행규칙을 법제처 국가법령정보 Open API 에서 찾는다(env LAW_OC 필요). ' +
        '법령ID·판 번호(MST)·공포일·시행일·소관 부처를 준다. 조문 원문은 get_law_articles(여러 조문·한 시점) 또는 get_law_article(work-rules 묶음), 조문 연혁은 get_article_history, 별표·서식은 list_law_forms 로 이어 본다.',
      inputSchema: {
        query: z.string().min(1).max(100).describe('법령 이름 낱말(예: 근로기준법, 최저임금, 산업안전보건법 시행규칙)'),
        inText: z.boolean().optional().describe('true 면 법령 본문에서 찾는다(기본 false = 법령 이름)'),
        display: N(100).optional().describe('한 쪽에 실을 수(기본 20, 최대 100)'),
        page: N(1000).optional().describe('쪽 번호(기본 1)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      try {
        const r = await searchLaws({ query: a.query, inText: a.inText, display: a.display ?? 20, pageNo: a.page ?? 1 });
        return text({
          ok: true,
          total: r.total,
          laws: r.rows.map((x) => ({ ...x, promulgated: x.promulgated, effective: x.effective, link: x.mst && x.effective ? versionLink(x.mst, x.effective) : null })),
          ...(r.total ? {} : { notice: '찾은 법령이 없습니다. 낱말을 줄이거나 inText: true 로 본문에서 찾아 보세요.' }),
          source: src(),
        });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  // ── 2. 별표·서식 목록 ──
  server.registerTool(
    'list_law_forms',
    {
      title: '법령 별표·서식 목록(법제처 실시간)',
      description:
        '법령 하나에 딸린 별표·별지 서식 목록을 법제처 Open API 에서 받는다(env LAW_OC 필요). 항목마다 「별표 2」「별지 제8호서식」 표기, 제목, 공포일과 내려받을 파일 주소(한글 file·PDF pdf, 법제처 주소)를 준다. ' +
        '서식은 대개 시행규칙에 있으니 「근로기준법 시행규칙」처럼 넣는다. title 로 제목 낱말을 걸러 볼 수 있다.',
      inputSchema: {
        law: z.string().min(1).max(100).describe('법령 이름(예: 근로기준법 시행규칙, 고용보험법 시행규칙)'),
        kind: z.enum(['별표', '서식', '전체']).optional().describe('별표만·서식만·전체(기본 전체)'),
        title: z.string().max(50).optional().describe('제목에 이 낱말이 든 것만(예: 출산, 연장근로)'),
        limit: N(100).optional().describe('실을 수(기본 50)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      const knd = a.kind === '별표' ? 1 : a.kind === '서식' ? 2 : undefined;
      try {
        const r = await searchAnnexes(a.law.trim(), knd);
        const want = normName(a.law);
        const own = r.rows.filter((x) => normName(x.law) === want);
        let rows = own.length ? own : r.rows;
        if (a.title) rows = rows.filter((x) => normName(x.title).includes(normName(a.title)));
        const limit = a.limit ?? 50;
        if (!r.rows.length) return text({ ok: true, total: 0, forms: [], notice: '찾은 별표·서식이 없습니다. 법령 이름을 정식 이름 그대로(시행령·시행규칙 포함) 넣어 주세요. search_laws 로 이름을 먼저 찾을 수 있습니다.', source: src() });
        return text({
          ok: true,
          total: rows.length,
          forms: rows.slice(0, limit),
          ...(own.length ? {} : { notice: `「${a.law}」와 이름이 똑같은 법령의 별표·서식은 없어, 법제처가 비슷하다고 준 목록을 그대로 실었습니다. law 칸을 확인해 주세요.` }),
          ...(rows.length > limit ? { truncated: `${rows.length}개 중 앞의 ${limit}개만 실었습니다. title 로 좁히거나 limit 을 늘리세요.` } : {}),
          ...(r.complete ? {} : { incomplete: `법제처 목록 ${r.total}개 중 ${r.rows.length}개까지만 받았습니다. kind 나 title 로 좁혀 주세요.` }),
          fileNote: '파일 주소는 법제처 국가법령정보센터의 내려받기 주소입니다. 서식은 받은 뒤 최신 판인지 공포일을 함께 확인합니다.',
          source: src(),
        });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  // ── 3. 조문 연혁 ──
  server.registerTool(
    'get_article_history',
    {
      title: '조문 개정 연혁(법제처 실시간)',
      description:
        '법령의 조문 하나가 언제 어떤 개정으로 바뀌었는지(제정·조문변경 등) 판마다 공포일·시행일·판 번호를 법제처 Open API 에서 받는다(env LAW_OC 필요). 오래된 판부터 늘어놓는다. ' +
        '두 판 사이에 글자가 어떻게 바뀌었는지는 compare_law_versions(work-rules 묶음)에 그 시행일을 넣어 본다. 시행 예정 판도 함께 나온다.',
      inputSchema: {
        law: z.string().min(1).max(100).describe('법령 이름(예: 근로기준법)'),
        article: z.string().max(20).describe('조문 — 예: 제60조, 제76조의2, 60조'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      const key = articleKey(a.article);
      const jo = joCode(key);
      if (!jo) return fail('article 은 「제60조」「제76조의2」처럼 적어 주세요(별표는 연혁을 받지 못합니다).');
      try {
        const { hit, candidates } = await resolveLaw(a.law.trim());
        if (!hit) return text({ ok: false, error: NOT_FOUND_LAW, candidates });
        const h = await fetchArticleHistory(hit.lawId, jo);
        if (!h.rows.length) return text({ ok: true, law: hit.law, lawId: hit.lawId, article: key, history: [], notice: '법제처에 이 조문의 연혁이 없습니다. 조문 번호를 확인해 주세요.', source: src() });
        return text({ ok: true, law: h.law || hit.law, lawId: hit.lawId, article: key, count: h.rows.length, history: h.rows, source: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  // ── 4. 판례 검색 ──
  server.registerTool(
    'search_precedents',
    {
      title: '판례 검색(법제처 실시간)',
      description:
        '낱말·법원·사건번호로 판례를 법제처 국가법령정보 Open API 에서 찾는다(env LAW_OC 필요). 낱말은 기본으로 판례 본문에서 찾는다. 사건번호·사건명·법원·선고일·판례 번호(id)를 준다. 본문은 get_precedent 에 id 를 넣어 본다. ' +
        '법제처에 실린 판례만 나온다(대법원 판례가 중심이고 하급심 판결은 일부만 실린다. 노동위원회 결정은 이 도구로 찾지 않는다).',
      inputSchema: {
        query: z.string().max(100).optional().describe('찾을 낱말(예: 통상임금 재직조건, 부당해고 경영상 이유)'),
        caseNo: z.string().max(40).optional().describe('사건번호(예: 2023다216777)'),
        court: z.string().max(30).optional().describe('법원 이름(예: 대법원)'),
        nameOnly: z.boolean().optional().describe('true 면 사건명에서만 찾는다(기본 false = 본문)'),
        sort: z.enum(['date_desc', 'date_asc']).optional().describe('선고일 순서(기본 법제처 순서)'),
        display: N(100).optional().describe('한 쪽에 실을 수(기본 20)'),
        page: N(1000).optional().describe('쪽 번호(기본 1)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      if (!a.query && !a.caseNo) return fail('query 나 caseNo 중 하나를 주세요.');
      try {
        const r = await searchPrecedents({
          query: a.query, caseNo: a.caseNo, court: a.court, nameOnly: a.nameOnly, display: a.display ?? 20, pageNo: a.page ?? 1,
          sort: a.sort === 'date_desc' ? 'ddes' : a.sort === 'date_asc' ? 'dasc' : undefined,
        });
        return text({
          ok: true,
          total: r.total,
          precedents: r.rows.map((x) => ({ ...x, link: x.id ? precLink(x.id) : null })),
          ...(r.total ? {} : { notice: '찾은 판례가 없습니다. 낱말을 줄이거나 바꿔 보세요.' }),
          source: src(),
        });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  // ── 5. 판례 본문 ──
  server.registerTool(
    'get_precedent',
    {
      title: '판례 본문(법제처 실시간)',
      description:
        'search_precedents 의 판례 번호(id)로 판시사항·판결요지·참조조문·참조판례·전문을 법제처 Open API 에서 받는다(env LAW_OC 필요). 글자는 법제처 응답 그대로이고 줄바꿈 표시만 바꾼다. ' +
        '전문이 길면 maxChars 에서 자르고 truncated 로 알린다. 문서에 인용할 때는 link 의 법제처 화면과 대조한다.',
      inputSchema: {
        id: z.string().regex(/^\d{1,12}$/).describe('판례 번호(search_precedents 의 id)'),
        fullText: z.boolean().optional().describe('전문까지 싣기(기본 true)'),
        maxChars: z.number().int().min(1000).max(200_000).optional().describe('전문을 이 글자 수에서 자른다(기본 30000)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      try {
        const p = await fetchPrecedent(a.id);
        if (!p) return fail('법제처가 이 번호의 판례 본문을 주지 않았습니다. id 를 확인해 주세요.');
        const max = a.maxChars ?? 30_000;
        const ft = a.fullText === false ? { text: undefined, cut: false } : cut(p.fullText, max);
        return text({
          ok: true,
          ...p,
          id: p.id ?? a.id,
          fullText: ft.text,
          link: precLink(a.id),
          ...(ft.cut ? { truncated: `전문 ${p.fullText.length}자 중 앞의 ${max}자만 실었습니다. maxChars 를 늘리거나 link 에서 봅니다.` } : {}),
          ...(p.fullText ? {} : a.fullText === false ? {} : { notice: '법제처 응답에 전문이 없습니다. link 의 화면이나 법원 사이트에서 확인해 주세요.' }),
          source: src(),
        });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  const SOURCE_DESC = 'moel = 고용노동부 법령해석(행정해석, 기본) · moleg = 법제처 법령해석례';

  // ── 6. 법령해석 검색 ──
  server.registerTool(
    'search_interpretations',
    {
      title: '법령해석 검색 — 고용노동부·법제처(법제처 실시간)',
      description:
        '낱말로 법령해석을 법제처 국가법령정보 Open API 에서 찾는다(env LAW_OC 필요). source = moel 이면 고용노동부가 낸 법령해석(행정해석, 기본), moleg 이면 법제처 법령해석례. ' +
        '낱말은 기본으로 해석 본문에서 찾는다. 안건번호·안건명·해석 기관·해석일·번호(id)를 준다. 본문은 get_interpretation 에 같은 source 와 id 를 넣어 본다.',
      inputSchema: {
        query: z.string().min(1).max(100).describe('찾을 낱말(예: 연차 사용촉진, 휴게시간)'),
        source: z.enum(['moel', 'moleg']).optional().describe(SOURCE_DESC),
        nameOnly: z.boolean().optional().describe('true 면 안건명에서만 찾는다(기본 false = 본문)'),
        sort: z.enum(['date_desc', 'date_asc']).optional().describe('해석일 순서(기본 법제처 순서)'),
        display: N(100).optional().describe('한 쪽에 실을 수(기본 20)'),
        page: N(1000).optional().describe('쪽 번호(기본 1)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      const source = a.source ?? 'moel';
      try {
        const r = await searchInterps(source, { query: a.query, nameOnly: a.nameOnly, display: a.display ?? 20, pageNo: a.page ?? 1, sort: a.sort === 'date_desc' ? 'ddes' : a.sort === 'date_asc' ? 'dasc' : undefined });
        return text({
          ok: true,
          source,
          sourceName: INTERP[source].label,
          total: r.total,
          interpretations: r.rows,
          ...(r.total ? {} : { notice: '찾은 해석이 없습니다. 낱말을 줄이거나 source 를 바꿔 보세요.' }),
          from: src(),
        });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  // ── 7. 법령해석 본문 ──
  server.registerTool(
    'get_interpretation',
    {
      title: '법령해석 본문 — 고용노동부·법제처(법제처 실시간)',
      description:
        'search_interpretations 의 번호(id)로 질의요지·회답·이유를 법제처 Open API 에서 받는다(env LAW_OC 필요). source 는 검색할 때와 같게 준다. 글자는 법제처 응답 그대로다. ' +
        '해석은 그 뒤 법령 개정·판례로 달라질 수 있어 해석일을 함께 본다.',
      inputSchema: {
        id: z.string().regex(/^\d{1,12}$/).describe('해석 번호(search_interpretations 의 id)'),
        source: z.enum(['moel', 'moleg']).optional().describe(SOURCE_DESC),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      const source = a.source ?? 'moel';
      try {
        const e = await fetchInterp(source, a.id);
        if (!e) return fail('법제처가 이 번호의 해석 본문을 주지 않았습니다. id 와 source 를 확인해 주세요.');
        return text({ ok: true, source, sourceName: INTERP[source].label, ...e, id: e.id ?? a.id, from: src() });
      } catch (err) {
        return fail(errMsg(err));
      }
    },
  );

  server.registerTool(
    'search_admin_rules',
    {
      title: '행정규칙 검색 — 고시·훈령·예규 등(법제처 실시간)',
      description:
        '법제처 국가법령정보 Open API에서 낱말로 행정규칙을 찾습니다(env LAW_OC 필요). 받은 쪽에서 현행 여부와 소관부처를 거릅니다. ' +
        'total은 조건을 적용하기 전 법제처 전체 건수입니다. 본문은 get_admin_rule에 결과의 일련번호(id)를 넣어 확인합니다.',
      inputSchema: {
        query: z.string().trim().min(1).max(100).describe('찾을 낱말(예: 최저임금)'),
        ministry: z.string().trim().min(1).max(100).optional().describe('소관부처명에 포함된 낱말(예: 해양수산부)'),
        history: z.boolean().optional().describe('연혁도 포함할지 여부(기본 false = 현행만)'),
        display: N(100).optional().describe('법제처에서 한 쪽에 받을 수(기본 20)'),
        page: N(1000).optional().describe('쪽 번호(기본 1)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      try {
        const r = await searchAdminRules({ query: a.query, display: a.display, pageNo: a.page, history: a.history === true });
        const rules = r.rows.filter((x) => (a.history || x.status === '현행') && (!a.ministry || x.ministry?.includes(a.ministry)));
        return text({
          ok: true, total: r.total, rules,
          ...(rules.length ? {} : { notice: r.total ? '이 쪽에는 조건에 맞는 행정규칙이 없습니다. 다른 쪽이나 검색 조건을 확인해 주세요.' : '찾은 행정규칙이 없습니다. 검색할 낱말을 바꿔 보세요.' }),
          from: src(),
        });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  server.registerTool(
    'get_admin_rule',
    {
      title: '행정규칙 본문 — 고시·훈령·예규 등(법제처 실시간)',
      description:
        '검색 결과의 일련번호(id)로 조문·부칙·제개정이유를 법제처 Open API에서 조회합니다(env LAW_OC 필요). 글자는 법제처 응답 그대로입니다. ' +
        '별표는 번호와 제목만, 첨부파일은 이름만 표시합니다.',
      inputSchema: {
        id: z.string().regex(/^\d{1,13}$/).describe('행정규칙 일련번호(search_admin_rules의 id)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      try {
        const r = await fetchAdminRule(a.id);
        if (!r) return fail('법제처가 이 번호의 행정규칙 본문을 주지 않았습니다. 검색 결과의 일련번호(id)를 확인해 주세요.');
        return text({ ok: true, ...r, id: r.id ?? a.id, from: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  // ── 8. 판례 인용 대조 ──
  server.registerTool(
    'check_citations',
    {
      title: '판례 인용 대조(법제처 전문·붙여 넣은 전문)',
      description:
        '문서의 판례 인용이 그 판결 전문에 글자 그대로 있는지 대조한다. 두 꼴을 읽는다 — 「[관련 판결] 법원 선고일 사건번호 판결」 블록과, 본문 괄호 인용(예: 「…라고 하였습니다(대법원 2023. 7. 13. 선고 2020다12345 판결)」, 한 괄호의 여러 사건·노동위원회 판정 포함). ' +
        '본문 인용은 그 앞 문장(따옴표가 있으면 따옴표 안)을 조각으로 본다. 공백·따옴표·문장부호 차이는 무시하고, 「(중략)」·「…」로 끊긴 조각은 따로 본다. ' +
        '사건마다 전문의 법원·선고일이 인용과 맞는지도 본다(caseChecks: 확인 · 선고일 다름 · 법원·선고일 정보 일부 미확인 · 전문 못 찾음 · 같은 사건번호의 다른 법원 판결만 있음). ' +
        '전문은 bodies(사건번호 → 붙여 넣은 전문)를 먼저 쓰고, 없으면 법제처 Open API 에서 받는다. env LAW_OC 가 있으면 법제처를 직접 부르고, 없으면 yellowenvelope.kr 의 판례 전문 중계에 사건번호·법원·선고일만 묻는다(K_LABOR_PREC_BASE=off 로 끈다). 문서 글은 어디에도 보내지 않는다. ' +
        '결과 = 일치 · 근사(유사도 0.85 이상) · 불일치 · 따옴표 없는 서술(대조 제외) · 전문 못 찾음 · 같은 사건번호의 다른 법원 판결만 있음 · 요약(대조 제외). 모델을 부르지 않는 글자 대조다.',
      inputSchema: {
        text: z.string().min(1).max(400_000).describe('대조할 문서 글(md 또는 평문). [관련 판결] 블록이나 본문 괄호 판례 인용이 있어야 한다'),
        bodies: z.record(z.string().max(40), z.string().max(400_000)).optional().describe('붙여 넣은 판결 전문 — 사건번호(예: 2023구합12345) → 전문'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      try {
        if (!listCitedCases(a.text).length) return fail('판례 인용을 찾지 못했습니다. 「(대법원 2023. 7. 13. 선고 2020다12345 판결)」처럼 법원과 사건번호를 함께 적은 인용이나 「[관련 판결] 법원 선고일 사건번호 판결」 머리줄을 읽습니다.');
        const lookup = citationLookup();
        const r = await checkCitations(a.text, { bodies: a.bodies ?? {}, fetchBody: lookup.fetchBody });
        const notices = [];
        if (r.lookupError) notices.push(`전문 조회를 다 하지 못했습니다: ${r.lookupError}`);
        if (lookup.via === 'off') notices.push('K_LABOR_PREC_BASE=off 라 붙여 넣은 전문만 썼습니다.');
        if (r.counts[VERDICT.NOT_FOUND] || r.caseCounts[CASE.NOT_FOUND]) notices.push(NOT_FOUND_NOTE);
        if (r.caseChecks.some((c) => c.statusDetail)) notices.push('붙여 넣은 전문은 글자 대조만 가능합니다. 일치하더라도 전문의 출처·법원·선고일은 확인한 것이 아닙니다.');
        return text({
          ok: true,
          counts: r.counts,
          caseCounts: r.caseCounts,
          rows: r.rows,
          caseChecks: r.caseChecks,
          ...(notices.length ? { notice: notices.join(' ') } : {}),
          source: lookup.via === 'site' ? `${src()} · ${new URL(lookup.base).host} 판례 전문 중계(사건번호만 보냄)` : src(),
        });
      } catch (err) {
        return fail(errMsg(err));
      }
    },
  );

  // ── 9. 조문 원문 여러 개(한 시점) ──
  server.registerTool(
    'get_law_articles',
    {
      title: '조문 원문 여러 개(법제처 실시간)',
      description:
        '법령 하나의 조문 여러 개를 그날(asOf, 기본 오늘) 시행 중인 판에서 법제처 국가법령정보 Open API 로 받는다(env LAW_OC 필요). 판 본문은 한 번만 받아 조문을 고른다. ' +
        '법령은 이름·약칭(예: 남녀고용평등법) 또는 법령 ID(6자리)로 찾는다. 조문 글자는 법제처 응답에서 옮기고 항·호의 줄바꿈·들여쓰기만 읽기용으로 정리한다(조문참고자료 제외). 판 목록과 받은 본문의 법령 ID·시행일·공포번호를 대조해 맞을 때만 판 번호·시행일·공포번호·판 화면 주소와 조회 시각을 붙인다. 그 판에 없는 조문은 missing 에 모은다. ' +
        '조문 하나를 묶은 법령 범위에서 보는 것은 get_law_article, 두 시점 사이 바뀐 글자는 compare_law_versions(둘 다 work-rules 묶음), 조문의 개정 이력은 get_article_history 로 본다.',
      inputSchema: {
        law: z.string().min(1).max(100).optional().describe('법령 이름 또는 약칭(예: 고용보험법 시행령, 남녀고용평등법). lawId 를 주면 비워도 된다'),
        lawId: z.string().regex(/^\d{6}$/).optional().describe('법령 ID 6자리(search_laws 의 lawId, 예: 001872)'),
        articles: z.array(z.string().min(1).max(20)).min(1).max(30).describe('조문 목록 — 예: ["제19조의2", "제73조의2", "60조", "별표 1"]'),
        asOf: z.string().optional().describe('이날 시행 중인 판(YYYY-MM-DD). 비우면 오늘(KST). 시행 예정일을 넣으면 시행 예정 판을 본다'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      // JSON 으로 감싸 보면 글 안의 탭·줄바꿈이 「	」 글자로 바뀌어 그 사이로 나눈 번호를 놓친다 — 외부로 나가는 글자는 원문으로도 본다
      if (argsLookLikeRrn(a) || [a.law, ...(a.articles ?? [])].some(queryHasRrn)) return fail(RRN_STOP);
      const name = a.law?.trim() || '';
      if (!name && !a.lawId) return fail('law(법령 이름·약칭)나 lawId(법령 ID) 중 하나를 주세요.');
      const keys = [];
      const bad = [];
      for (const s of a.articles) {
        const k = articleKey(s);
        if (!k) bad.push(s);
        else if (!keys.includes(k)) keys.push(k);
      }
      if (bad.length) return fail(`조문을 읽지 못했습니다: ${bad.join(', ')} — 「제60조」「제76조의2」「별표 1」처럼 적어 주세요.`);
      const day = a.asOf ?? (process.env.LLG_TODAY || new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10));
      const t = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : NaN;
      if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== day) return fail('asOf 는 YYYY-MM-DD 로 적어 주세요.');
      const ymd = day.replace(/-/g, '');
      try {
        const at = await lawAt(name, a.lawId ?? null, ymd, day);
        if (at.result) return text(at.result);
        const { version, body, lawId, official } = at;
        const arts = lawArticles(body);
        const found = [];
        const missing = [];
        for (const k of keys) {
          const art = findArticle(arts, k);
          if (art) found.push({ article: art.article, articleTitle: art.title, articleText: art.text });
          else missing.push(k);
        }
        const law = lawInfo(body).law || at.vLaw || official;
        const retrievedAt = `${nowKst()} KST`;
        if (!found.length) return text({ ok: false, error: `이 판(${version.effective} 시행)에 ${missing.join(', ')}이(가) 없습니다.`, law, lawId, version });
        return text({
          ok: true,
          law,
          lawId,
          asOf: day,
          version,
          articles: found,
          missing,
          ...(missing.length ? { notice: `이 판(${version.effective} 시행)에 없는 조문: ${missing.join(', ')}. 조문 번호를 확인하거나 asOf 를 바꿔 보세요.` } : {}),
          retrievedAt,
          source: `${DRF_SOURCE} — ${retrievedAt} 조회. 조문 글자는 법제처 응답에서 옮겼고 항·호의 줄바꿈·들여쓰기만 읽기용으로 정리했습니다. 조문참고자료(「[본조신설 …]」 등)는 싣지 않습니다.`,
        });
      } catch (err) {
        return fail(errMsg(err));
      }
    },
  );

  // ── 9의2. 시행 예정 개정(261202 조각 2) ──
  // 공식 MCP get_upcoming_changes 와 같은 질문(곧 바뀌나·언제부터·무엇이)에 답한다. 신구조문대비(oldAndNew)는 쓰지 않고
  // 예정일 전날 시행 판과 예정일 시행 판의 전문을 조문 단위로 비교한다 — 분할 시행·같은 날 공포 둘도 그날 실제로 바뀌는 조만 나온다.
  server.registerTool(
    'get_upcoming_changes',
    {
      title: '시행 예정 개정과 바뀌는 조문(법제처 실시간)',
      description:
        '법령 하나의 공포됐지만 아직 시행되지 않은 개정(시행 예정) 목록과, 그중 한 예정일(effective, 기본 가장 이른 날)에 바뀌는 조문을 법제처 Open API 에서 받는다(env LAW_OC 필요). ' +
        '그 예정일 전날 시행 중인 판(base)과 예정일 시행 판(target)의 전문을 조문 단위로 비교해 신설·개정·삭제와 개정 전·후 원문을 준다. 같은 날 공포가 둘 이상이면 나중 공포 판이 그날의 전문이다. ' +
        '시행 예정 개정은 아직 효력이 없다 — 지금 효력이 있는 것은 current 판이다. 두 시점 비교는 compare_law_versions, 그날 조문 원문은 get_law_articles(asOf) 로 본다.',
      inputSchema: {
        law: z.string().min(1).max(100).optional().describe('법령 이름 또는 약칭(예: 근로기준법). lawId 를 주면 비워도 된다'),
        lawId: z.string().regex(/^\d{6}$/).optional().describe('법령 ID 6자리(search_laws 의 lawId)'),
        effective: z.string().optional().describe('볼 예정일 YYYY-MM-DD(upcoming 목록의 effective). 비우면 가장 이른 예정일'),
        article: z.string().max(20).optional().describe('이 조문만 보기(예: 제60조, 별표 1)'),
        limit: N(100).optional().describe('실을 조문 수(기본 30)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a) || queryHasRrn(a.law ?? '')) return fail(RRN_STOP);
      const name = a.law?.trim() || '';
      if (!name && !a.lawId) return fail('law(법령 이름·약칭)나 lawId(법령 ID) 중 하나를 주세요.');
      const want = a.effective === undefined ? null : dayOf(a.effective);
      if (a.effective !== undefined && (!want || want !== a.effective)) return fail('effective 는 YYYY-MM-DD 로 적어 주세요.');
      const key = a.article ? articleKey(a.article) : null;
      if (a.article && !key) return fail('article 은 「제60조」「제76조의2」「별표 1」처럼 적어 주세요.');
      const day = dayOf(undefined);
      const today = day.replace(/-/g, '');
      try {
        const at = await lawAt(name, a.lawId ?? null, today, day, { noBody: true });
        if (at.result) return text(at.result);
        const { lawId, rows } = at;
        const law = at.official || at.vLaw;
        // 예정일별로 묶는다 — 같은 날 공포가 둘이면 promulgations 에 둘
        const byDay = new Map();
        for (const r of rows.filter((x) => x.effective && x.effective > today)) {
          if (!byDay.has(r.effective)) byDay.set(r.effective, []);
          byDay.get(r.effective).push({ mst: r.mst, promulgated: iso8(r.promulgated), promulgationNo: r.promulgationNo, revision: r.revision, link: versionLink(r.mst, r.effective) });
        }
        const upcoming = [...byDay.keys()].sort().map((d) => ({ effective: iso8(d), promulgations: byDay.get(d) }));
        // complete = 판 목록을 끝까지 읽었는가. 못 읽었으면 「없다」고 단정하지 않는다(#341 리뷰)
        const head = { law, lawId, today: day, current: at.version, complete: at.complete };
        const listNote = at.complete ? {} : { incomplete: '법제처 판 목록을 끝까지 읽지 못했습니다. 더 뒤의 예정 개정이 빠졌을 수 있습니다.' };
        if (!upcoming.length) {
          const notice = at.complete
            ? `${day} 기준 법제처 판 목록에 시행 예정인 개정이 없습니다. 지금 효력이 있는 것은 current 판입니다.`
            : `법제처 판 목록을 끝까지 읽지 못해 ${day} 기준 시행 예정인 개정이 있는지 확인하지 못했습니다. 법제처 화면에서 확인해 주세요. 지금 효력이 있는 것은 current 판입니다.`;
          return text({ ok: true, ...head, upcoming: [], changes: [], notice, ...listNote, source: src() });
        }
        const pick = want ? want.replace(/-/g, '') : [...byDay.keys()].sort()[0];
        if (!byDay.has(pick)) {
          const error = at.complete
            ? `${want}에 시행 예정인 ${law} 개정이 없습니다. upcoming 의 effective 중에서 골라 주세요.`
            : `읽은 판 목록에는 ${want}에 시행 예정인 ${law} 개정이 없습니다. 다만 목록을 끝까지 읽지 못해 빠졌을 수 있습니다.`;
          return text({ ok: false, error, ...head, upcoming, ...listNote });
        }
        const prevDay = new Date(Date.parse(`${iso8(pick)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10).replace(/-/g, '');
        const tv = versionAt(rows, pick);
        const bv = versionAt(rows, prevDay);
        if (!bv) return text({ ok: false, error: `${iso8(pick)} 전날 시행 중인 ${law} 판을 목록에서 찾지 못해 비교하지 못했습니다.`, ...head, upcoming });
        const same = (v) => String(v.mst) === String(at.version.mst) && iso8(v.effective) === at.version.effective;
        const bodyOf = (v) => (same(v) && at.body ? at.body : fetchLawVerified(v));
        const [bb, tb] = [await bodyOf(bv), await bodyOf(tv)];
        let changes = compareArticles(lawArticles(bb), lawArticles(tb));
        if (key) changes = changes.filter((c) => c.article === key);
        const limit = a.limit ?? 30;
        const ver = (v) => ({ mst: v.mst, effective: iso8(v.effective), promulgated: iso8(v.promulgated), promulgationNo: v.promulgationNo, revision: v.revision, link: versionLink(v.mst, v.effective) });
        return text({
          ok: true,
          ...head,
          upcoming,
          target: { ...ver(tv), promulgations: byDay.get(pick) },
          base: ver(bv),
          count: changes.length,
          changes: changes.slice(0, limit),
          ...(changes.length > limit ? { truncated: `바뀐 조문 ${changes.length}개 중 앞의 ${limit}개만 실었습니다. article 로 좁히거나 limit 을 늘리세요.` } : {}),
          ...(key && !changes.length ? { notice: `${iso8(pick)}에 ${key}은(는) 바뀌지 않습니다. 시행 예정 개정은 아직 효력이 없습니다.` } : {
            notice: `시행 예정 개정은 아직 효력이 없습니다. 지금 효력이 있는 것은 current 판(${at.version.effective} 시행)이고, changes 는 ${iso8(pick)}부터 적용됩니다. 비교 기준은 그 전날 시행 중인 base 판입니다.`,
          }),
          ...listNote,
          source: `${DRF_SOURCE} — ${nowKst()} KST 조회. 두 판 전문을 조문 단위로 비교했고 조문 글자는 법제처 응답에서 옮겼습니다.`,
        });
      } catch (err) {
        return fail(errMsg(err));
      }
    },
  );

  // ── 10. 조문 인용 대조 ──
  server.registerTool(
    'verify_law_citations',
    {
      title: '문서의 조문 인용 대조(법제처 실시간)',
      description:
        '문서 글에서 조문 인용(「법령명 제N조(의M)(제목) 제N항 제N호(의M) 가목 단서」, 「, 제N조」「및 제N항」「같은 조」 열거, 「같은 법」「동법」「같은 영」「시행령」, 문서 안 「(이하 "X")」 약칭)을 뽑아, 그날(asOf, 기본 오늘) 시행 중인 판의 조문 구조(항·호·목 번호)와 대조한다(env LAW_OC 필요). ' +
        '법령 이름은 엔진에 든 목록(노동·민사·형사·행정·세법 등 주요 법령과 그 시행령·시행규칙, 흔한 약칭)에 있는 것만 법령으로 읽고 법제처에는 그 공식 이름만 보낸다 — 목록 밖 이름(취업규칙·단체협약·사내 규정·행정규칙 등)은 묻지 않고 「대조 대상 아님」. ' +
        '판정 = 일치(인용 전체를 확인) / 조문 없음 / 삭제된 조문 / 항 없음 / 삭제된 항 / 호 없음 / 삭제된 호 / 목 없음 / 삭제된 목(여기까지 차단 — 완전한 본문의 정형 증거로 확인하고, 목록 이름을 그 조 바로 앞에 쓴 직접 인용만. 같은 법·같은 조·약칭·홀로 쓴 시행령으로 물려받은 인용과 범위 삭제는 확인 못 함) / 제목 다름 · 확인 못 함(조회 실패·응답 불완전·공식 이름 불일치·기준일 뒤 시행 부분·어느 항인지 모름·단서·전단·후단을 그 단위 글에서 확인 못 함·모법을 정할 수 없는 「같은 영」「시행령」 — 보류) / 대조 대상 아님(목록 밖 이름·구법·부칙·인용블록). ' +
        'gate = block(차단 판정 있음) · hold(보류 판정 있음) · pass. 법령 이름 없이 쓴 「제N조」는 대조하지 않고 unbound 로 줄 번호를 센다. 수량(일수·금액) 대조는 하지 않는다. 판결 인용문 대조는 check_citations.',
      inputSchema: {
        text: z.string().min(1).max(300_000).describe('대조할 문서 글(마크다운·평문)'),
        asOf: z.string().optional().describe('이날 시행 중인 판과 대조(YYYY-MM-DD). 비우면 오늘(KST). 사건 당시 법령이면 그날을 넣는다'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (textHasRrn(a.text)) return fail('글에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 지운 뒤 다시 넣어 주세요.');
      const day = dayOf(a.asOf);
      if (!day) return fail('asOf 는 YYYY-MM-DD 로 적어 주세요.');
      const ymd = day.replace(/-/g, '');
      const deadline = Date.now() + VERIFY_DEADLINE_MS(); // 처리기 진입부터 — 글 읽기 시간도 한도에 든다
      const { cites, unbound } = parseLawCitations(a.text);
      const nCheck = cites.filter((c) => c.kind === 'check').length; // 대조 대상 아님은 세지 않는다(G4 2차 A15)
      if (nCheck > MAX_CITES) return fail(`대조할 조문 인용이 ${nCheck}개입니다. ${MAX_CITES}개까지 한 번에 대조합니다 — 문서를 나눠 넣어 주세요.`);
      if (cites.length > MAX_ROWS) return fail(`조문 인용(대조 대상 아님 포함)이 ${cites.length}개입니다. ${MAX_ROWS}개까지 받습니다 — 문서를 나눠 넣어 주세요.`);
      const laws = new Map(); // 공식 이름 → { units, version, law } | { verdict, note }
      for (const c of cites) {
        if (c.kind !== 'check' || laws.has(c.law)) continue;
        if (laws.size >= MAX_LAWS) { laws.set(c.law, { verdict: '확인 못 함', note: `한 번에 법령 ${MAX_LAWS}개까지 봅니다.` }); continue; }
        const left = deadline - Date.now();
        if (left <= 0) { laws.set(c.law, { verdict: '확인 못 함', note: '도구 시간 한도를 넘어 조회하지 않았습니다.' }); continue; }
        try {
          // 목록 이름(공식 이름 또는 그 시행령·시행규칙)만 보낸다. 법률은 목록의 법령 ID 와 맞는지도 본다
          const at = await withTimeout(lawAt(c.law, c.lawId, ymd, day, { strict: true }), left);
          if (at.result) {
            const note = at.result.candidates ? '목록에 있는 이름이지만 그날 시행 중인 판을 법제처에서 찾지 못했습니다.' : at.result.error;
            laws.set(c.law, { verdict: '확인 못 함', note });
            continue;
          }
          const units = articleUnits(at.body);
          laws.set(c.law, units
            ? { units, version: at.version, law: lawInfo(at.body).law || at.official }
            : { verdict: '확인 못 함', note: '법제처가 준 본문에 조문이 없습니다(응답 불완전).' });
        } catch (err) {
          laws.set(c.law, { verdict: '확인 못 함', note: err?.name === 'VerifyTimeout' ? '도구 시간 한도를 넘었습니다.' : errMsg(err) });
        }
      }
      const rows = cites.map((c) => {
        const base = { citation: c.label, line: c.line, ...(c.viaSame ? { resolvedFrom: c.viaSame } : {}) };
        if (c.kind === 'skip') return { ...base, verdict: '대조 대상 아님', note: c.reason };
        if (c.kind === 'unresolved') return { ...base, verdict: '확인 못 함', note: c.reason ?? '인용이 가리키는 법령·조문을 정하지 못했습니다.' };
        const L = laws.get(c.law);
        if (!L.units) return { ...base, verdict: L.verdict, ...(L.note ? { note: L.note } : {}) };
        const j = judgeUnit(L.units, c.path, ymd);
        // 차단 자격: 목록 이름을 그 조 바로 앞에 쓴 직접 인용 + 모호하지 않게 읽은 경로만(G4 3차 — 물려받은 인용은 차단하지 않는다)
        // 일치 자격: 이름 왼쪽(「러시아 민법」)·이름과 조 사이(괄호·줄바꿈)가 수상하면 이 법령을 가리키는지 확신하지 못한다(G4 4차)
        if ((BLOCKING.has(j.verdict) || j.verdict === '일치') && c.confident === false) {
          return { ...base, ...j, verdict: '확인 못 함', note: `법제처 본문에서는 「${j.verdict}」로 보이지만, 법령 이름 앞뒤 글(외국·관할 표시·괄호·줄바꿈 등) 때문에 이 법령을 가리키는지 확신하지 못합니다.` };
        }
        if (BLOCKING.has(j.verdict) && !c.direct) {
          return { ...base, ...j, verdict: '확인 못 함', note: `법제처 본문에서는 「${j.verdict}」로 보이지만, 법령 이름을 앞 인용(같은 법·같은 조·약칭·시행령 등)에서 물려받은 인용이라 차단하지 않습니다.` };
        }
        // 범위(「제2항부터 제4항까지」)의 양 끝만 대조한다 — 가운데는 삭제돼 있어도 흔한 인용 꼴이라 보지 않는다
        if (c.range && j.verdict === '일치') return { ...base, ...j, note: '범위 인용의 끝 단위만 확인했습니다(가운데 단위는 대조하지 않음).' };
        return { ...base, ...j };
      });
      const version = Object.fromEntries([...laws].filter(([, L]) => L.version).map(([, L]) => [L.law, { mst: L.version.mst, effective: L.version.effective, link: L.version.link }]));
      const summary = {
        total: rows.length,
        ok: rows.filter((r) => r.verdict === '일치').length,
        blocking: rows.filter((r) => BLOCKING.has(r.verdict)).length,
        review: rows.filter((r) => REVIEW.has(r.verdict)).length,
        skipped: rows.filter((r) => r.verdict === '대조 대상 아님').length,
        unbound: unbound.length,
      };
      const gate = summary.blocking ? 'block' : summary.review ? 'hold' : 'pass';
      const retrievedAt = `${nowKst()} KST`;
      return text({
        ok: true,
        gate,
        asOf: day,
        rows,
        summary,
        ...(unbound.length ? { unboundLines: [...new Set(unbound)].slice(0, 50) } : {}),
        version,
        ...(gate === 'hold' ? { notice: '확인 못 한 인용이 있습니다. 「없다」는 뜻이 아닙니다 — 다시 대조하거나 사람이 확인하기 전에는 내보내지 않습니다.' } : {}),
        retrievedAt,
        source: `${DRF_SOURCE} — ${retrievedAt} 조회. 법제처에는 목록에 있는 법령 이름만 보냈습니다.`,
      });
    },
  );

  const decisionSource = z.enum(Object.keys(DECISION)).describe(
    '결정례 기관 — ' + Object.entries(DECISION).map(([source, spec]) => `${source}(${spec.label})`).join(', '),
  );
  server.registerTool(
    'search_decisions',
    {
      title: '기관 결정례 검색(법제처 실시간)',
      description: '기관과 낱말로 결정례를 찾아 번호·제목·날짜를 준다. 결정문은 같은 source 와 검색 결과의 id 로 get_decision 에서 본다.',
      inputSchema: {
        source: decisionSource,
        query: z.string().min(1).max(100).describe('찾을 낱말(예: 부당해고, 근로소득)'),
        display: N(100).optional().describe('한 쪽에 실을 수(기본 20)'),
        page: N(1000).optional().describe('쪽 번호(기본 1)'),
        sort: z.enum(['date_desc', 'date_asc']).optional().describe('날짜 순서(기본 법제처 순서)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      try {
        const { total, rows } = await searchDecisions(a.source, a);
        return text({
          ok: true, source: a.source, sourceName: DECISION[a.source].label, total, decisions: rows,
          ...(total ? {} : { notice: '찾은 결정례가 없습니다. 낱말을 줄이거나 source 를 바꿔 보세요.' }), from: src(),
        });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  server.registerTool(
    'get_decision',
    {
      title: '기관 결정문 본문(법제처 실시간)',
      description: 'search_decisions 에서 찾은 결정문을 조회한다. sections 에 기관별 본문 칸 이름과 원문을 싣는다.',
      inputSchema: {
        source: decisionSource,
        id: z.string().regex(/^\d{1,12}$/).describe('결정문 일련번호(search_decisions 의 id)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async ({ source, id }) => {
      try {
        const decision = await fetchDecision(source, id);
        if (!decision) return fail('법제처가 이 번호의 결정문을 주지 않았습니다. id 와 source 를 확인해 주세요.');
        return text({ ok: true, source, sourceName: DECISION[source].label, ...decision, from: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  // ── 11. 조문 3단 비교 ──
  server.registerTool(
    'get_three_tier_comparison',
    {
      title: '법률·시행령·시행규칙 조문 3단 비교(법제처 실시간)',
      description: '법률 조문과 그 위임을 받은 시행령·시행규칙 조문을 나란히 본다. 인용 모드는 그 법률 조문을 인용하는 하위 조문을 준다. 법제처 응답의 조내용을 그대로 싣는다.',
      inputSchema: {
        ...lawLookupSchema,
        mode: z.enum(['delegation', 'citation']).optional().describe('비교 기준(기본 delegation = 위임, citation = 인용)'),
        articles: z.array(z.string().max(20)).min(1).optional().describe('찾을 법률 조문 목록(예: 제60조, 제76조의2). 비우면 전체에서 찾는다.'),
        limit: N(100).optional().describe('실을 법률 조문 수(기본 20, 최대 100)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      const requested = new Set(a.articles?.map(articleKey));
      if ([...requested].some((key) => !joCode(key))) return fail('조문은 「제60조」「제76조의2」처럼 적어 주세요.');
      try {
        const lookup = await lookupLawId(a);
        if (lookup.error) return text({ ok: false, ...lookup });
        const mode = a.mode ?? 'delegation';
        const r = await fetchThreeTierComparison(lookup.lawId, mode);
        if (r?.basic.law.id !== lookup.lawId) return fail('요청한 법령의 3단 비교 기본정보를 확인하지 못했습니다.');
        const rows = requested.size ? r.rows.filter((row) => requested.has(row.article)) : r.rows;
        const found = new Set(rows.map((row) => row.article));
        const limit = a.limit ?? 20;
        return text({ ok: true, mode, basic: r.basic, total: rows.length, rows: rows.slice(0, limit),
          missing: [...requested].filter((key) => !found.has(key)),
          ...(rows.length > limit ? { truncated: `${rows.length}개 중 앞의 ${limit}개만 실었습니다. 조문 목록으로 좁혀 주세요.` } : {}),
          source: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  // ── 12. 법령 체계도 ──
  server.registerTool(
    'get_law_hierarchy',
    {
      title: '법령 체계도(법제처 실시간)',
      description: '법령의 판 번호·공포일·시행일과 그 법령에 연결된 규정을 본다. 시행령·시행규칙·행정규칙·자치법규마다 이름과 일련번호를 준다.',
      inputSchema: lawLookupSchema,
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      try {
        const lookup = await lookupLawId(a);
        if (lookup.error) return text({ ok: false, ...lookup });
        const r = await fetchLawHierarchy(lookup.lawId);
        if (r?.basic.id !== lookup.lawId) return fail('요청한 법령의 체계도 기본정보를 확인하지 못했습니다.');
        return text({ ok: true, ...r, notice: '행정규칙은 일련번호(serial)로 get_admin_rule 에서 이어 볼 수 있습니다.', source: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  server.registerTool(
    'search_ordinances',
    {
      title: '자치법규 검색(법제처 실시간)',
      description: '낱말로 지방자치단체의 조례·규칙을 법제처에서 찾는다(env LAW_OC 필요). 본문은 get_ordinance 에 검색 결과의 일련번호(id)를 넣어 본다.',
      inputSchema: {
        query: z.string().min(1).max(100).describe('찾을 낱말(예: 생활임금)'),
        display: N(100).optional().describe('한 쪽에 실을 수(기본 20)'),
        page: N(1000).optional().describe('쪽 번호(기본 1)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a) || queryHasRrn(a.query)) return fail(RRN_STOP);
      try {
        const { total, rows } = await searchOrdinances(a);
        return text({ ok: true, total, ordinances: rows,
          ...(rows.length ? {} : { notice: '이 쪽에서 찾은 자치법규가 없습니다. 낱말이나 쪽 번호를 확인해 주세요.' }), from: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  server.registerTool(
    'get_ordinance',
    {
      title: '자치법규 본문(법제처 실시간)',
      description: '검색한 조례·규칙의 시행일·공포일·담당부서와 조문·부칙 원문을 법제처에서 받는다(env LAW_OC 필요).',
      inputSchema: { id: z.string().regex(/^\d{1,12}$/).describe('자치법규 일련번호(search_ordinances 의 id)') },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      try {
        const ordinance = await fetchOrdinance(a.id);
        if (!ordinance) return fail('법제처가 이 번호의 자치법규 본문을 주지 않았습니다. 일련번호를 확인해 주세요.');
        return text({ ok: true, ...ordinance, from: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  server.registerTool(
    'explain_legal_term',
    {
      title: '법령용어 뜻(법제처 실시간)',
      description: '법제처 사전에서 용어를 찾고 뜻과 한자·출처를 원문 그대로 보여 준다(env LAW_OC 필요). 같은 뜻이 여러 법령에 있으면 각각 싣는다.',
      inputSchema: {
        term: z.string().min(1).max(100).describe('뜻을 찾을 용어(예: 통상임금)'),
        everyday: z.boolean().optional().describe('일상용어도 함께 찾을지(기본 끔)'),
        limit: N(100).optional().describe('사전 뜻과 일상용어를 각각 몇 개까지 실을지(기본 10)'),
      },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a) || queryHasRrn(a.term)) return fail(RRN_STOP);
      try {
        const r = await explainLegalTerm(a);
        return text({ ok: true, ...r, ...(r.definitions.length ? {} : { notice: '이 용어의 사전 뜻을 찾지 못했습니다.' }), from: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );

  server.registerTool(
    'search_articles_by_situation',
    {
      title: '질문으로 조문 찾기(법제처 실시간)',
      description: '질문 글을 법제처 지능형 검색에 보내 관련 조문과 시행일·소관 부처를 받는다(env LAW_OC 필요).',
      inputSchema: { query: z.string().min(1).max(1000).describe('조문을 찾을 상황이나 질문(예: 연차휴가 미사용 수당)') },
      annotations: READ_ONLY_LIVE,
    },
    async (a) => {
      if (argsLookLikeRrn(a) || queryHasRrn(a.query)) return fail(RRN_STOP);
      try {
        const { total, rows } = await searchSituationArticles(a.query);
        const note = '법제처 검색이 고른 조문이라 질문에 맞는 조문이 아닐 수 있습니다. get_law_articles 로 원문과 시행일을 확인하세요.';
        return text({ ok: true, total, articles: rows, notice: rows.length ? note : `찾은 조문이 없습니다. ${note}`, from: src() });
      } catch (e) {
        return fail(errMsg(e));
      }
    },
  );
}
