// law 묶음(법제처 Open API 조회) — 파서는 고정 응답(tests/fixtures/laws/drf-open, 실응답을 줄이고 OC 를 합성값으로 바꾼 것)으로,
// 도구는 등록 함수를 가짜 서버에 걸고 fetch 를 고정 응답으로 바꿔 부른다(네트워크 없음). 실제 법제처 호출은 smoke 가 LAW_OC 있을 때만.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  annexLabel, clean, isoDay, joCode, joLabel, LAW_OPEN_TEXT_FIELDS,
  parseAnnexSearch, parseArticleHistory, parseInterp, parseInterpSearch, parseLawSearch, parsePrec, parsePrecSearch,
} from '../../tools/k-labor/lib/law-open.mjs';
import { registerLaw, lawTools } from '../../tools/k-labor/groups/law.mjs';
import { searchVersionAt } from '../../tools/k-labor/lib/law-drf.mjs';
import { nhisTools } from '../../tools/k-labor/groups/nhis.mjs';
import { popbillTools } from '../../tools/k-labor/groups/popbill.mjs';
import { contractTools } from '../../tools/k-labor/groups/contract.mjs';
import { calcTools } from '../../tools/k-labor/groups/calc.mjs';
import { leaveTools } from '../../tools/k-labor/groups/leave.mjs';
import { taxTools } from '../../tools/k-labor/groups/tax.mjs';
import { dutiesTools } from '../../tools/k-labor/groups/duties.mjs';
import { registerWorkRules, workRulesTools } from '../../tools/k-labor/groups/work-rules.mjs';
import { nosaTools } from '../../tools/k-labor/groups/nosa.mjs';
import { nosaRecordsTools } from '../../tools/k-labor/groups/nosa-records.mjs';
import { docsTools } from '../../tools/k-labor/groups/docs.mjs';
import { REMOTE_TOOLS } from '../../tools/k-labor/remote.mjs';
import { bannedHits, RESULT_BANNED, SERVICE_BANNED } from '@/lib/tool-kit/banned';

const FIX = path.join(process.cwd(), 'tests/fixtures/laws/drf-open');
const fix = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const SYN_OC = 'synthetic-smoke-oc';

describe('law 파서 — 고정 응답', () => {
  it('글자 다듬기: <br/> 줄바꿈, 영문 태그만 지우고 한글 꺾쇠 원문은 둔다', () => {
    expect(clean('가<br/>나<b>다</b> <신  설> <개정 2020. 1. 1.>&lt;')).toBe('가\n나다 <신  설> <개정 2020. 1. 1.><');
    expect(isoDay('2025.08.14')).toBe('2025-08-14');
    expect(isoDay('20150713')).toBe('2015-07-13');
  });

  it('조문 코드 6자리 왕복', () => {
    expect(joCode('제60조')).toBe('006000');
    expect(joCode('제76조의2')).toBe('007602');
    expect(joCode('별표 1')).toBeNull();
    expect(joLabel('004400')).toBe('제44조');
    expect(joLabel('007602')).toBe('제76조의2');
  });

  it('법령 검색 — 법령ID·판 번호, 상세링크(OC) 안 옮김', () => {
    const r = parseLawSearch(fix('law-search.json'));
    expect(r.rows[0]).toMatchObject({ lawId: '001872', mst: '285279', law: '근로기준법', kind: '법률', effective: '20261008' });
    expect(JSON.stringify(r)).not.toMatch(/OC=|lawService/);
  });

  it('판례 검색·본문', () => {
    const s = parsePrecSearch(fix('prec-search.json'));
    expect(s.rows.length).toBe(2);
    expect(s.rows[0]).toMatchObject({ id: '608505', caseNo: '2023다216777', court: '대법원', date: '2025-08-14' });
    expect(JSON.stringify(s)).not.toMatch(/OC=|lawService/);
    const p = parsePrec(fix('prec-608505.json'))!;
    expect(p.caseNo).toBe('2023다216777');
    expect(p.holdings.startsWith('[1] 통상임금의 개념')).toBe(true);
    expect(p.summary).toContain('근로기준법 시행령 제6조 제1항');
    expect(p.fullText.length).toBeGreaterThan(100);
    expect(p.holdings).not.toMatch(/<br/);
    expect(parsePrec(fix('not-found.json'))).toBeNull();
  });

  it('법령해석 — 고용노동부(moel)·법제처(moleg) 칸 이름이 달라도 같은 모양', () => {
    const m = parseInterpSearch(fix('moel-search.json'), 'moel');
    expect(m.total).toBeGreaterThan(0);
    expect(m.rows[0]).toMatchObject({ id: '15234', caseNo: '근로기준정책과-3084', agency: '고용노동부', date: '2015-07-13' });
    const e = parseInterpSearch(fix('expc-search.json'), 'moleg');
    expect(e.rows[0]).toMatchObject({ id: '325381', caseNo: '07-0039', agency: '법제처', asker: '노동부', date: '2007-04-06' });
    expect(JSON.stringify([m, e])).not.toMatch(/OC=|lawService/);
    const md = parseInterp(fix('moel-15234.json'), 'moel')!;
    expect(md.answer).toContain('「근로기준법」 제61조');
    expect(md.date).toBe('2015-07-13');
    const ed = parseInterp(fix('expc-325381.json'), 'moleg')!;
    expect(ed.reason.startsWith('○ 「근로기준법」 제59조 제1항')).toBe(true);
    expect(parseInterp(fix('not-found.json'), 'moel')).toBeNull();
  });

  it('별표·서식 — 별지 표기와 OC 없는 파일 주소', () => {
    expect(annexLabel('000800', '서식')).toBe('별지 제8호서식');
    expect(annexLabel('001002', '별표')).toBe('별표 10의2');
    expect(annexLabel('000300', '부칙서식')).toBe('부칙 별지 제3호서식');
    const r = parseAnnexSearch(fix('licbyl-search.json'));
    expect(r.rows[0]).toMatchObject({ law: '근로기준법 시행규칙', kind: '서식', label: '별지 제8호서식', promulgated: '2025-02-21' });
    expect(r.rows.every((x) => x.file?.startsWith('https://www.law.go.kr/LSW/flDownload.do?flSeq=') && x.pdf?.startsWith('https://www.law.go.kr/LSW/flDownload.do?flSeq='))).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/OC=|lawService/);
  });

  it('조문 연혁 — 오래된 판부터, 조문링크(OC) 대신 판 화면 주소', () => {
    const h = parseArticleHistory(fix('johst-001872-006000.json'));
    expect(h.law).toBe('근로기준법');
    expect(h.rows[0]).toMatchObject({ article: '제60조', changeReason: '제정', effective: '1997-03-13' });
    expect(h.rows.map((x) => x.effective)).toEqual([...h.rows.map((x) => x.effective)].sort());
    expect(h.rows.every((x) => x.link?.startsWith('https://www.law.go.kr/lsInfoP.do?lsiSeq='))).toBe(true);
    expect(JSON.stringify(h)).not.toMatch(/OC=|lawService/);
  });

  it('원문 칸 목록에 이 묶음이 쓰는 안내 칸은 없다', () => {
    for (const k of ['notice', 'error', 'source', 'from', 'truncated', 'incomplete', 'fileNote', 'sourceName']) expect(LAW_OPEN_TEXT_FIELDS).not.toContain(k);
    for (const k of ['articleTitle', 'articleText', 'supplementary', 'definition', 'dictionary', 'term', 'hanja']) expect(LAW_OPEN_TEXT_FIELDS).toContain(k);
  });
});

// ── 도구(가짜 서버 + fetch 고정 응답) ──
type Handler = (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
type Reg = { name: string; cfg: { title?: string; description?: string; inputSchema?: Record<string, { description?: string }>; annotations?: Record<string, boolean> }; handler: Handler };
function fakeServer() {
  const tools: Reg[] = [];
  return { tools, registerTool(name: string, cfg: Reg['cfg'], handler: Handler) { tools.push({ name, cfg, handler }); }, tool(name: string) { throw new Error(`server.tool() 금지: ${name}`); } };
}

const calls: Record<string, string>[] = [];
let mismatch900001 = false;
let noInfo900001 = false;
// 법령 ID 경로가 받는 현행 본문 — 기본은 시행 예정 판(900001)과 같은 본문이라 다시 받지 않아도 된다
let idBody = '../drf/law-900001-20270101.json';
// verify_law_citations 시험용 합성 법령(최저임금법 이름·법령 ID 만 빌린 가상 조문) — 「같은 법」·호 가지번호·목·단서·「제N조(제목) 삭제」 꼴
const MW_ROW = { 현행연혁코드: '현행', 법령일련번호: '900129', 법령명한글: '최저임금법', 법령구분명: '법률', 법령ID: '000129', 시행일자: '20260101', 공포일자: '20251201', 공포번호: '90129', 제개정구분명: '일부개정', 법령약칭명: '' };
const MW_BODY = {
  법령: {
    기본정보: { 법령명_한글: '최저임금법', 법령ID: '000129', 법종구분: { content: '법률' }, 제개정구분: '일부개정', 공포일자: '20251201', 공포번호: '90129', 시행일자: '20260101' },
    조문: {
      조문단위: [
        { 조문번호: '1', 조문여부: '조문', 조문제목: '목적', 조문내용: '제1조(목적) 합성 목적 조문이다.' },
        {
          조문번호: '6', 조문여부: '조문', 조문제목: '최저임금의 효력', 조문내용: '제6조(최저임금의 효력)',
          항: [
            { 항번호: '①', 항내용: '① 합성 첫째 항이다.' },
            { 항번호: '②', 항내용: '② 합성 둘째 항이다. 다만, 합성 단서 문장이다.' },
            {
              항번호: '③', 항내용: '③ 다음 각 호는 합성 목록이다.',
              호: [
                { 호번호: '1.', 호내용: '1. 합성 첫째 호', 목: [{ 목번호: '가.', 목내용: '가. 합성 목' }, { 목번호: '나.', 목내용: '나. 삭제 <2025.1.1>' }] },
                { 호번호: '2.', 호내용: '2. 삭제한 자료는 복구하지 아니한다' },
                { 호번호: '3.', 호내용: '3. 삭제 <2025.1.1>' },
                { 호번호: '3의2.', 호내용: '3의2. 합성 가지호' },
              ],
            },
          ],
        },
        { 조문번호: '7', 조문여부: '조문', 조문제목: '', 조문내용: '제7조(벌칙) 삭제 <2025.1.1>' },
      ],
    },
  },
};
let lawSearchEmpty = false; // 법령 검색이 HTTP 200 + {} 인 경우
let mwArticlesEmpty = false; // 판 본문의 조문이 {} 인 경우
let officialMismatch = false; // 「근로기준법 시행령」 검색이 약칭만 같은 다른 규정을 돌려주는 경우(G4 2차 A1)
let mwIdMismatch = false; // 최저임금법 검색 줄의 법령 ID 가 목록과 다른 경우
let mwPaged = false; // 판 목록 1쪽에는 옛 판, 2쪽에 더 일찍 공포됐지만 기준일에 시행 중인 판(G4 2차 A1)
let mwShort = false; // 판 목록 총 101건인데 2쪽이 비어 온다(G4 3차)
let mwSpaced = false; // 법령 검색 응답의 이름 표기가 띄어 쓴 꼴(공백 무시하면 같음, G4 3차)
let mwBodyName = false; // 판 본문 기본정보의 법령명만 다른 이름(G4 3차)
let lsaShort = false; // 근로기준법 판 목록 총건수가 받은 줄보다 많고 2쪽이 비어 온다(목록 미완료, #341 리뷰)
const MW_OLD = { ...MW_ROW, 법령일련번호: '900128', 시행일자: '20200101', 공포일자: '20191201', 공포번호: '90128' };
const MW_NEW = { ...MW_ROW, 법령일련번호: '900130', 시행일자: '20261201', 공포일자: '20190101', 공포번호: '90130' };
const MW_NEW_BODY = {
  법령: {
    ...MW_BODY.법령,
    기본정보: { ...MW_BODY.법령.기본정보, 공포일자: '20190101', 공포번호: '90130', 시행일자: '20261201' },
    조문: { 조문단위: [...MW_BODY.법령.조문.조문단위, { 조문번호: '8', 조문여부: '조문', 조문제목: '신설', 조문내용: '제8조(신설) 합성 신설 조문이다.' }] },
  },
};
function routeFixture(u: URL): unknown {
  const p = Object.fromEntries(u.searchParams);
  calls.push({ ...p, endpoint: u.pathname.split('/').pop()! });
  if (p.OC !== SYN_OC) return fix('../drf/auth-fail.json');
  const svc = u.pathname.endsWith('lawService.do');
  if (p.target === 'law' && lawSearchEmpty) return {};
  if (p.target === 'law' && officialMismatch && p.query === '근로기준법 시행령') {
    return { LawSearch: { totalCnt: '1', law: [{ ...MW_ROW, 법령명한글: '합성확인규정', 법령약칭명: '근로기준법 시행령', 법령ID: '900777' }] } };
  }
  if (p.target === 'law' && mwIdMismatch && p.query === '최저임금법') return { LawSearch: { totalCnt: '1', law: [{ ...MW_ROW, 법령ID: '999999' }] } };
  // 뒤 단계(판 목록 ID·본문 이름)를 통과하는 꼴 — 앞 단계 검사만 막을 수 있다(G4 3차 변이 시험)
  if (p.target === 'eflaw' && !svc && mwIdMismatch && p.query === '최저임금법') return { LawSearch: { totalCnt: '1', law: [{ ...MW_ROW, 법령ID: '999999' }] } };
  if (p.target === 'eflaw' && !svc && officialMismatch && p.query === '근로기준법 시행령') return { LawSearch: { totalCnt: '1', law: [{ ...MW_ROW, 법령ID: '900777', 법령명한글: '근로기준법 시행령' }] } };
  if (p.target === 'eflaw' && svc && mwIdMismatch && p.MST === '900129') return { 법령: { ...MW_BODY.법령, 기본정보: { ...MW_BODY.법령.기본정보, 법령ID: '999999' } } };
  if (p.target === 'eflaw' && svc && officialMismatch && p.MST === '900129') return { 법령: { ...MW_BODY.법령, 기본정보: { ...MW_BODY.법령.기본정보, 법령ID: '900777', 법령명_한글: '근로기준법 시행령' } } };
  if (mwShort && p.target === 'eflaw' && !svc && p.query === '최저임금법') {
    const filler = Array.from({ length: 99 }, (_, k) => ({ ...MW_OLD, 법령일련번호: String(810000 + k), 법령ID: '000999' }));
    return { LawSearch: { totalCnt: '101', law: (p.page ?? '1') === '1' ? [MW_ROW, ...filler] : [] } };
  }
  if (mwSpaced && p.target === 'law' && p.query === '최저임금법') return { LawSearch: { totalCnt: '1', law: [{ ...MW_ROW, 법령명한글: '최저 임금법' }] } };
  if (mwBodyName && p.target === 'eflaw' && svc && p.MST === '900129') return { 법령: { ...MW_BODY.법령, 기본정보: { ...MW_BODY.법령.기본정보, 법령명_한글: '합성기록규정' } } };
  if (mwPaged && p.query === '최저임금법' && !svc) {
    if (p.target === 'law') return { LawSearch: { totalCnt: '1', law: [MW_OLD] } };
    if (p.target === 'eflaw') {
      const filler = Array.from({ length: 99 }, (_, k) => ({ ...MW_OLD, 법령일련번호: String(800000 + k), 법령ID: '000999', 법령명한글: '최저임금법' }));
      return { LawSearch: { totalCnt: '101', law: (p.page ?? '1') === '1' ? [MW_OLD, ...filler] : [MW_NEW] } };
    }
  }
  if (mwPaged && p.target === 'eflaw' && svc && p.MST === '900130') return MW_NEW_BODY;
  if (mwPaged && p.target === 'eflaw' && svc && p.MST === '900128') return { 법령: { ...MW_BODY.법령, 기본정보: { ...MW_BODY.법령.기본정보, 공포일자: '20191201', 공포번호: '90128', 시행일자: '20200101' } } };
  if (p.target === 'law' && p.query === '최저임금법') return { LawSearch: { totalCnt: '1', law: [MW_ROW] } };
  if (p.target === 'eflaw' && !svc && p.query === '최저임금법') return { LawSearch: { totalCnt: '1', law: [MW_ROW] } };
  if (p.target === 'eflaw' && svc && p.MST === '900129') return mwArticlesEmpty ? { 법령: { ...MW_BODY.법령, 조문: {} } } : MW_BODY;
  switch (p.target) {
    case 'law': return fix('law-search.json');
    case 'licbyl': return fix('licbyl-search.json');
    case 'lsJoHstInf': return fix('johst-001872-006000.json');
    case 'thdCmp': return svc && p.ID === '001872' && ['1', '2'].includes(p.knd) ? fix(`thdCmp-001872-k${p.knd}.json`) : fix('not-found.json');
    case 'lsStmd': return svc && p.ID === '001872' ? fix('lsStmd-001872.json') : fix('not-found.json');
    case 'prec': return svc ? (p.ID === '608505' ? fix('prec-608505.json') : fix('not-found.json')) : fix('prec-search.json');
    case 'moelCgmExpc': return svc ? fix('moel-15234.json') : fix('moel-search.json');
    case 'expc': return svc ? fix('expc-325381.json') : fix('expc-search.json');
    case 'ordin':
      if (svc) {
        const { LawService } = fix('ordin-1367046.json');
        if (p.MST === '1367046') return { LawService };
        // 기본정보·부칙은 두고, 조문은 조문여부 N(조문 아닌 제목 줄) 하나만 남긴다.
        return { LawService: { ...LawService, 조문: { 조: { ...LawService.조문.조[0], 조문여부: 'N' } } } };
      }
      return p.query === '생활임금' ? fix('ordin-search.json') : { OrdinSearch: { totalCnt: '0' } };
    case 'lstrm':
      if (svc) return p.query === '통상임금' ? fix('lstrm-20700.json') : {};
      return ['통상임금', '통상임금액'].includes(p.query) ? fix('lstrm-search.json') : { LsTrmSearch: { totalCnt: '0' } };
    case 'dlytrm': return p.query === '월급' ? fix('dlytrm-search.json') : { dlytrmSearch: { 검색결과개수: '0' } };
    case 'aiSearch': return p.query === '연차휴가 미사용 수당' ? fix('aiSearch-search.json') : { aiSearch: { 검색결과개수: '0' } };
    case 'nlrc': case 'detc': case 'decc': case 'ftc': case 'ppc': case 'acr': case 'ttSpecialDecc':
      return fix(`${p.target}-${svc ? p.ID : 'search'}.json`);
    case 'admrul':
      if (svc) return p.ID === '2100000269386' ? fix('admrul-2100000269386.json') : fix('not-found.json');
      if (u.pathname.endsWith('/lawSearch.do') && p.query === '최저임금') return fix('admrul-search.json');
      return { AdmRulSearch: { totalCnt: '0' } };
    // get_law_articles — 시행일 판 목록·판 본문(tests/fixtures/laws/drf). 900001 은 smoke 와 같이 2027. 1. 1. 본문을 쓴다
    case 'eflaw': {
      if (!svc && lsaShort && (p.query ?? '').includes('근로기준법')) {
        const s = fix('../drf/search-lsa.json') as { LawSearch: Record<string, unknown> };
        return { LawSearch: { ...s.LawSearch, totalCnt: '150', ...((p.page ?? '1') === '1' ? {} : { law: [] }) } };
      }
      if (!svc) return (p.query ?? '').includes('근로기준법') ? fix('../drf/search-lsa.json') : { LawSearch: { totalCnt: '0' } };
      if (p.ID) return p.ID === '001872' ? fix(idBody) : {};
      const files: Record<string, string> = { '285279-20261208': 'law-285279-20261208.json', '285279-20270101': 'law-285279-20270101.json', '900001-20270101': 'law-900001-20270101.json' };
      // get_upcoming_changes 의 비교 기준(2026. 10. 8. 시행 판) — 12. 8. 판에서 제43조의6 을 빼고 제54조 글자를 바꾼 합성본
      if (p.MST === '285279' && p.efYd === '20261008') {
        const b = fix('../drf/law-285279-20261208.json') as { 법령: { 기본정보: Record<string, unknown>; 조문: { 조문단위: { 조문키: string; 조문내용?: string }[] } } };
        const units = b.법령.조문.조문단위.filter((u) => u.조문키 !== '0043061').map((u) => (u.조문키 === '0054001' ? { ...u, 조문내용: '제54조(휴게) 합성 종전 휴게 조문이다.', 항: undefined } : u));
        return { 법령: { ...b.법령, 기본정보: { ...b.법령.기본정보, 시행일자: '20261008' }, 조문: { 조문단위: units } } };
      }
      const m = files[`${p.MST}-${p.efYd}`];
      if (!m) return {};
      const b = fix(`../drf/${m}`);
      // 합성 판 900001 본문은 목록 줄(공포 2026. 10. 30. 제99999호)과 기본정보가 맞다 — mismatch900001 이면 일부러 어긋난 공포번호, noInfo900001 이면 기본정보를 뺀다
      if (p.MST === '900001' && noInfo900001) return { ...b, 법령: { ...b.법령, 기본정보: undefined } };
      if (p.MST === '900001' && mismatch900001) return { ...b, 법령: { ...b.법령, 기본정보: { ...b.법령.기본정보, 공포번호: '21533' } } };
      return b;
    }
    default: return { LawSearch: { totalCnt: '0' } };
  }
}

describe('law 도구', () => {
  const env = { ...process.env };
  let tmp = '';
  beforeEach(() => {
    calls.length = 0;
    lawSearchEmpty = false;
    mwArticlesEmpty = false;
    officialMismatch = false;
    mwIdMismatch = false;
    mwPaged = false;
    mwShort = false;
    mwSpaced = false;
    mwBodyName = false;
    lsaShort = false;
    tmp =fs.mkdtempSync(path.join(os.tmpdir(), 'k-labor-law-'));
    process.env.LAW_OC = SYN_OC;
    process.env.LLG_DRF_BASE = 'http://drf.invalid/DRF';
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const body = JSON.stringify(routeFixture(new URL(String(input))));
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.env = { ...env };
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const reg = () => { const s = fakeServer(); registerLaw(s); return s.tools; };
  const run = async (name: string, a: Record<string, unknown>) => {
    const t = reg().find((x) => x.name === name)!;
    const out = (await t.handler(a)).content[0].text;
    expect(out).not.toContain(SYN_OC);
    expect(out).not.toMatch(/[?&]OC=|drf\.invalid/);
    return JSON.parse(out);
  };

  it('check_citations — 대법원은 법제처 전문으로 대조, 하급심은 「전문 못 찾음」+안내, 붙여 넣은 전문 우선, 법제처에는 사건번호만 보낸다', async () => {
    const quote = '근로기준법 시행령 제6조 제1항은 통상임금을 "근로자에게 정기적이고 일률적으로 소정근로 또는 총근로';
    const doc = [
      '> [관련 판결] 대법원 2024. 12. 19. 선고 2023다216777 판결',
      `> ${quote}`,
      '',
      '> [관련 판결] 서울행정법원 2099. 2. 1. 선고 2099구합2 판결',
      '> 원고의 행위는 회사의 질서를 크게 어지럽힌 것으로서 그 비위 정도가 가볍지 않다.',
      '',
      '> [관련 판결] 대법원 2024. 12. 19. 선고 2023다216777 판결',
      '> 사용자는 근로자에게 매월 정해진 날짜에 상여금을 지급하여야 하고 이를 어기면 책임을 진다.',
    ].join('\n');
    const r = await run('check_citations', { text: doc });
    expect(r.ok).toBe(true);
    expect(r.rows.map((x: { verdict: string }) => x.verdict)).toEqual(['일치', '전문 못 찾음', '불일치']);
    expect(r.notice).toMatch(/판결이 없다는 뜻이 아닙니다/);
    expect(JSON.stringify(calls)).not.toMatch(/근로자에게|원고의 행위/);
    expect(calls.filter((c) => c.nb).map((c) => c.nb)).toEqual(['2023다216777', '2099구합2']);
    calls.length = 0;
    const p = await run('check_citations', { text: doc, bodies: { '2099구합2': '… 원고의 행위는 회사의 질서를 크게 어지럽힌 것으로서 그 비위 정도가 가볍지 않다. …' } });
    expect(p.rows[1]).toMatchObject({ caseNo: '2099구합2', verdict: '일치', source: '붙여 넣은 전문' });
    expect(calls.some((c) => c.nb === '2099구합2')).toBe(false);
    expect(p.caseChecks.find((c: { caseNo: string }) => c.caseNo === '2099구합2')).toMatchObject({ status: '법원·선고일 정보 일부 미확인', statusDetail: expect.stringContaining('전문의 출처·법원·선고일은 확인하지 않았습니다') });
    expect(p.notice).toContain('붙여 넣은 전문은 글자 대조만 가능합니다');
    const stop = await run('check_citations', { text: `${doc}\n900101-1234567` });
    expect(stop.ok).toBe(false);
    const none = await run('check_citations', { text: '판례 블록이 없는 글' });
    expect(none.ok).toBe(false);
  });

  it('check_citations — 본문 괄호 인용도 대조하고 사건마다 법원·선고일을 본다(법제처에는 사건번호만)', async () => {
    const quote = '근로기준법 시행령 제6조 제1항은 통상임금을 "근로자에게 정기적이고 일률적으로 소정근로 또는 총근로';
    const doc = [
      '1. 통상임금',
      `대법원은 “${quote}”라고 보았습니다(대법원 2025. 8. 14. 선고 2023다216777 판결).`,
      '같은 결론입니다(대법원 2025. 8. 15. 선고 2023다216777 판결; 서울고등법원 2099. 1. 1. 선고 2098나1 판결).',
    ].join('\n');
    const r = await run('check_citations', { text: doc });
    expect(r.ok).toBe(true);
    expect(r.rows).toEqual([expect.objectContaining({ kind: 'inline', line: 2, caseNo: '2023다216777', verdict: '일치', quoted: true })]);
    expect(r.caseChecks.map((c: { caseNo: string; status: string }) => [c.caseNo, c.status])).toEqual([['2023다216777', '확인'], ['2023다216777', '선고일 다름'], ['2098나1', '전문 못 찾음']]);
    expect(r.caseCounts).toEqual({ 확인: 1, '선고일 다름': 1, '전문 못 찾음': 1 });
    expect(JSON.stringify(calls)).not.toMatch(/근로자에게|통상임금을/);
    expect(calls.filter((c) => c.nb).map((c) => c.nb)).toEqual(['2023다216777', '2023다216777', '2098나1']);
  });

  it('check_citations — LAW_OC 가 없으면 사이트 판례 전문 중계에 사건번호만 묻는다(K_LABOR_PREC_BASE=off 면 묻지 않는다)', async () => {
    delete process.env.LAW_OC;
    vi.spyOn(os, 'homedir').mockReturnValue(tmp);
    process.env.K_LABOR_PREC_BASE = 'https://site.invalid';
    const asked: URL[] = [];
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const u = new URL(String(input));
      asked.push(u);
      return new Response(JSON.stringify({ ok: true, found: true, court: '대법원', date: '2099-01-09', text: '해고가 정당하려면 사회통념상 고용관계를 계속할 수 없을 정도여야 한다.', source: '법제처' }), { status: 200 });
    });
    const doc = '해고가 정당하려면 사회통념상 고용관계를 계속할 수 없을 정도여야 합니다(대법원 2099. 1. 9. 선고 2099다1 판결).';
    const r = await run('check_citations', { text: doc });
    expect(r.rows[0]).toMatchObject({ verdict: '일치', quoted: false });
    expect(r.source).toMatch(/site\.invalid 판례 전문 중계/);
    expect(asked.map((u) => [u.host, u.pathname, Object.fromEntries(u.searchParams)])).toEqual([
      ['site.invalid', '/api/tools/precedent', { caseNo: '2099다1', court: '대법원', date: '2099-01-09' }],
    ]);
    asked.length = 0;
    process.env.K_LABOR_PREC_BASE = 'off';
    const off = await run('check_citations', { text: doc });
    expect(asked).toEqual([]);
    expect(off.notice).toMatch(/off/);
  });

  it('get_law_articles — 여러 조문을 판 본문 한 번으로, 원문 그대로·판 화면 주소·조회 시각, 없는 조문은 missing', async () => {
    const r = await run('get_law_articles', { law: '근로기준법', articles: ['제60조', '54', '제43조의6', '제999조'], asOf: '2026-12-10' });
    expect(r.ok).toBe(true);
    expect(r).toMatchObject({ law: '근로기준법', lawId: '001872', asOf: '2026-12-10' });
    expect(r.version).toMatchObject({ mst: '285279', effective: '2026-12-08', promulgationNo: '21533' });
    expect(r.version.link).toBe('https://www.law.go.kr/lsInfoP.do?lsiSeq=285279&efYd=20261208');
    expect(r.articles.map((x: { article: string }) => x.article)).toEqual(['제60조', '제54조', '제43조의6']);
    expect(r.articles[0].articleText.startsWith('제60조(연차 유급휴가)')).toBe(true);
    expect(r.articles[0].articleTitle).toBe('연차 유급휴가');
    expect(r.missing).toEqual(['제999조']);
    expect(r.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} KST$/);
    expect(r.source).toMatch(/법제처 응답에서 옮겼고.*읽기용으로 정리/);
    // 본문은 한 번만 받는다
    expect(calls.filter((c) => c.target === 'eflaw' && c.MST).length).toBe(1);
  });

  // verify_law_citations — G4 3인(아스트라·오푸스·페이블) 재현 입력으로 만든 표. 차단은 「본문을 받았고 그 조·항·호·목이 없다/삭제됐다」일 때만
  const VERIFY_DOC = [
    '근로기준법 제60조제1항에 따라 연차휴가를 준다.', // 1 일치
    '근로기준법 제60조 제1항 및 제2항, 제200조에 따른다.', // 2 열거 3건
    '근로기준법 제60조 제3항에 따른다.', // 3 삭제된 항
    '근로기준법 제60조(연차 유급휴가) 제9항', // 4 제목 괄호 뒤 항
    '근로기준법 제60조(휴게) 제1항', // 5 제목 다름
    '근로기준법 제60조 제0항', // 6 0항
    '근로기준법 제1조 제1항, 근로기준법 제1조 제2항', // 7 항 없는 조문
    '근로기준법 제116조 제2항 제4호', // 8 삭제된 호
    '근로기준법 제116조 제2항 제9호', // 9 호 없음
    '근로기준법 제116조 제3호', // 10 항 없이 호
    '근로기준법 제116조 제1항 제2호', // 11 기준일 뒤 시행
    '근로기준법 제102조', // 12 삭제된 조문
    '근로기준법 제60조 제5항 단서 및 같은 조 제1항 단서', // 13 단서 있음·없음
    '회사 취업규칙 제12조에 따라 징계한다.', // 14 목록 밖
    '「주식회사 가나다물산 인사규정」 제5조', // 15 목록 밖(회사명 — 법제처로 안 나감)
    '구 근로기준법 제102조', // 16 구법
    '근로기준법 시행령 제2조', // 17 시행령 — 판 목록에 없음
    '근로자퇴직급여 보장법 제8조', // 18 띄어 쓴 법령명 — 고정 응답에 없음
    '최저임금법 제6조 제3항 제3호의2', // 19 가지호
    '같은 법 제6조 제3항 제3호', // 20 삭제된 호지만 같은 법으로 물려받은 인용 — 차단하지 않고 보류(G4 3차)
    '같은 법 제6조 제3항 제2호', // 21 「삭제한 …」으로 시작하는 살아 있는 호
    '최저임금법 제6조 제3항 제1호 가목, 최저임금법 제6조 제3항 제1호 나목, 최저임금법 제6조 제3항 제1호 다목', // 22 목
    '같은 법 제6조 제2항 단서', // 23 단서
    '최저임금법 제7조', // 24 「제7조(벌칙) 삭제」
    '근로기준법\n제54조 제1항', // 25·26 줄 넘김
    '## 다음 절',
    '같은 법 제999조', // 28 같은 법 — 묶음 안에 법령 없음
    '> 근로기준법 제999조', // 29 인용블록
    '',
    '법 제60조처럼 이름 없이 쓴 인용', // 31 unbound
  ].join('\n');

  it('verify_law_citations — 판정표(차단·보류·대조 대상 아님), gate·summary, 줄 번호', async () => {
    const r = await run('verify_law_citations', { text: VERIFY_DOC, asOf: '2026-12-10' });
    expect(r.ok).toBe(true);
    const v = r.rows.map((x: { citation: string; verdict: string; line: number }) => `${x.line} ${x.citation} → ${x.verdict}`);
    expect(v).toEqual([
      '1 근로기준법 제60조 제1항 → 일치',
      '2 근로기준법 제60조 제1항 → 일치',
      '2 근로기준법 제60조 제2항 → 일치',
      '2 근로기준법 제200조 → 조문 없음',
      '3 근로기준법 제60조 제3항 → 삭제된 항',
      '4 근로기준법 제60조(연차 유급휴가) 제9항 → 항 없음',
      '5 근로기준법 제60조(휴게) 제1항 → 제목 다름',
      '6 근로기준법 제60조 제0항 → 항 없음',
      '7 근로기준법 제1조 제1항 → 확인 못 함',
      '7 근로기준법 제1조 제2항 → 항 없음',
      '8 근로기준법 제116조 제2항 제4호 → 삭제된 호',
      '9 근로기준법 제116조 제2항 제9호 → 호 없음',
      '10 근로기준법 제116조 제3호 → 확인 못 함',
      '11 근로기준법 제116조 제1항 제2호 → 확인 못 함',
      '12 근로기준법 제102조 → 삭제된 조문',
      '13 근로기준법 제60조 제5항 단서 → 일치',
      '13 근로기준법 제60조 제1항 단서 → 확인 못 함',
      '14 취업규칙 제12조 → 대조 대상 아님',
      '15 주식회사 가나다물산 인사규정 제5조 → 대조 대상 아님',
      '16 구 근로기준법 제102조 → 대조 대상 아님',
      '17 근로기준법 시행령 제2조 → 확인 못 함',
      '18 근로자퇴직급여 보장법 제8조 → 확인 못 함',
      '19 최저임금법 제6조 제3항 제3호의2 → 일치',
      '20 최저임금법 제6조 제3항 제3호 → 확인 못 함',
      '21 최저임금법 제6조 제3항 제2호 → 일치',
      '22 최저임금법 제6조 제3항 제1호 가목 → 일치',
      '22 최저임금법 제6조 제3항 제1호 나목 → 삭제된 목',
      '22 최저임금법 제6조 제3항 제1호 다목 → 목 없음',
      '23 최저임금법 제6조 제2항 단서 → 일치',
      '24 최저임금법 제7조 → 삭제된 조문',
      '26 근로기준법 제54조 제1항 → 일치',
      '28 같은 법 제999조 → 확인 못 함',
      '29 근로기준법 제999조 → 대조 대상 아님',
    ]);
    const r20 = r.rows.find((x: { line: number }) => x.line === 20);
    expect(r20.resolvedFrom).toBe('같은 법');
    expect(r20.note).toMatch(/삭제된 호.*물려받은 인용이라 차단하지 않습니다/);
    expect(r.summary).toMatchObject({ total: 33, ok: 9, blocking: 11, review: 9, skipped: 4, unbound: 1 });
    expect(r.gate).toBe('block');
    expect(r.unboundLines).toEqual([31]);
    expect(r.version['근로기준법']).toMatchObject({ mst: '285279', effective: '2026-12-08' });
    expect(r.version['최저임금법']).toMatchObject({ mst: '900129', effective: '2026-01-01' });
  });

  it('verify_law_citations — 법제처에는 목록의 법령 이름만 나간다(문서 글·회사명·목록 밖 이름 없음)', async () => {
    const { LAW_NAMES } = await import('../../tools/k-labor/lib/law-names.mjs');
    const allowed = new Set(LAW_NAMES.flatMap(([law]: string[]) => [law, `${law} 시행령`, `${law} 시행규칙`]));
    await run('verify_law_citations', { text: VERIFY_DOC, asOf: '2026-12-10' });
    const queries = calls.filter((c) => c.query != null).map((c) => c.query);
    expect(queries.length).toBeGreaterThan(0);
    for (const q of queries) expect(allowed.has(q)).toBe(true);
    expect(JSON.stringify(calls)).not.toMatch(/가나다물산|취업규칙|인사규정|연차휴가|징계/);
  });

  it('G4 4차 — 이름 왼쪽이 다른 법령을 가리키면 일치도 차단도 아님, 범위는 끝 단위만 확인했다고 적는다', async () => {
    const foreign = await run('verify_law_citations', { text: '러시아 근로기준법 제60조 제1항. 러시아 근로기준법 제60조 제3항', asOf: '2026-12-10' });
    expect(foreign.rows.map((r: { verdict: string }) => r.verdict)).toEqual(['확인 못 함', '확인 못 함']);
    expect(foreign.rows[0].note).toMatch(/확신하지 못합니다/);
    expect(foreign.gate).toBe('hold');
    const direct = await run('verify_law_citations', { text: '근로기준법 제60조 제3항', asOf: '2026-12-10' });
    expect(direct.rows[0].verdict).toBe('삭제된 항');
    const range = await run('verify_law_citations', { text: '근로기준법 제60조 제2항부터 제4항까지', asOf: '2026-12-10' });
    expect(range.rows.map((r: { verdict: string }) => r.verdict)).toEqual(['일치', '일치']);
    expect(range.rows[0].note).toMatch(/범위 인용의 끝 단위만/);
    // 판 목록은 연혁·시행예정·현행을 다 받는다(nw 를 빼면 법제처가 현행판 하나만 준다, 2026-12-02)
    const lists = calls.filter((c) => c.target === 'eflaw' && !c.MST);
    expect(lists.length).toBeGreaterThan(0);
    expect(lists.every((c) => c.nw === '1,2,3')).toBe(true);
  });

  it('verify_law_citations — 통과·보류 gate, 응답 고장은 「확인 못 함」(부존재로 차단하지 않음), 시간 한도', async () => {
    const pass = await run('verify_law_citations', { text: '근로기준법 제60조 제1항과 제54조에 따른다.\n취업규칙 제3조', asOf: '2026-12-10' });
    expect(pass).toMatchObject({ gate: 'pass', summary: { ok: 2, blocking: 0, review: 0, skipped: 1 } });
    expect(pass.notice).toBeUndefined();
    const hold = await run('verify_law_citations', { text: '근로기준법 시행령 제2조', asOf: '2026-12-10' });
    expect(hold).toMatchObject({ gate: 'hold', summary: { review: 1, blocking: 0 } });
    expect(hold.notice).toMatch(/내보내지 않습니다/);
    // 법령 검색이 HTTP 200 + {} → 법령 없음이 아니라 확인 못 함
    lawSearchEmpty = true;
    const empty = await run('verify_law_citations', { text: '근로기준법 제999조', asOf: '2026-12-10' });
    expect(empty.rows[0].verdict).toBe('확인 못 함');
    expect(empty.gate).toBe('hold');
    lawSearchEmpty = false;
    // 판 본문의 조문이 {} → 조문 없음이 아니라 확인 못 함
    mwArticlesEmpty = true;
    const noArts = await run('verify_law_citations', { text: '최저임금법 제999조', asOf: '2026-12-10' });
    expect(noArts.rows[0]).toMatchObject({ verdict: '확인 못 함' });
    mwArticlesEmpty = false;
    // 시간 한도 0 → 조회하지 않고 확인 못 함
    process.env.K_LABOR_LAW_VERIFY_DEADLINE_MS = '0';
    calls.length = 0;
    const late = await run('verify_law_citations', { text: '근로기준법 제999조', asOf: '2026-12-10' });
    expect(late.rows[0].verdict).toBe('확인 못 함');
    expect(calls.length).toBe(0);
    delete process.env.K_LABOR_LAW_VERIFY_DEADLINE_MS;
  });

  it('verify_law_citations — 법제처 연결 실패는 「확인 못 함」(일치로 통과시키지 않음)', async () => {
    process.env.K_LABOR_LAW_VERIFY_DEADLINE_MS = '200';
    vi.stubGlobal('fetch', async () => { throw new TypeError('fetch failed'); });
    const r = await run('verify_law_citations', { text: '근로기준법 제60조 제1항', asOf: '2026-12-10' });
    expect(r.rows[0].verdict).toBe('확인 못 함');
    expect(r.gate).toBe('hold');
  });

  it('verify_law_citations G4 2차 A1 — 검색 응답의 다른 공식 이름으로 다시 묻지 않는다(보류), 법령 ID 가 다르면 보류', async () => {
    officialMismatch = true;
    const r = await run('verify_law_citations', { text: '근로기준법 시행령 제102조', asOf: '2026-12-10' });
    expect(r.rows[0].verdict).toBe('확인 못 함');
    expect(r.gate).toBe('hold');
    expect(calls.some((c) => c.query === '합성확인규정')).toBe(false);
    mwIdMismatch = true;
    const id = await run('verify_law_citations', { text: '최저임금법 제999조', asOf: '2026-12-10' });
    expect(id.rows[0].verdict).toBe('확인 못 함');
  });

  it('verify_law_citations G4 2차 A1 — 판 목록을 끝까지 읽어 기준일에 시행 중인 판과 대조한다', async () => {
    mwPaged = true;
    const r = await run('verify_law_citations', { text: '최저임금법 제8조', asOf: '2026-12-10' });
    expect(r.rows[0].verdict).toBe('일치');
    expect(r.version['최저임금법']).toMatchObject({ mst: '900130', effective: '2026-12-01' });
  });

  it('verify_law_citations G4 3차 — 판 목록이 총건수보다 적게 오면 보류, 뒤 조회에도 목록 이름, 본문 법령명이 다르면 보류', async () => {
    mwShort = true;
    const short = await run('verify_law_citations', { text: '최저임금법 제999조', asOf: '2026-12-10' });
    expect(short.rows[0].verdict).toBe('확인 못 함');
    expect(short.gate).toBe('hold');
    mwShort = false;
    mwSpaced = true;
    calls.length = 0;
    const spaced = await run('verify_law_citations', { text: '최저임금법 제6조', asOf: '2026-12-10' });
    expect(spaced.rows[0].verdict).toBe('일치');
    expect(calls.filter((c) => c.query).every((c) => c.query === '최저임금법')).toBe(true);
    mwSpaced = false;
    mwBodyName = true;
    const body = await run('verify_law_citations', { text: '최저임금법 제999조', asOf: '2026-12-10' });
    expect(body.rows[0].verdict).toBe('확인 못 함');
    expect(body.gate).toBe('hold');
  });

  it('verify_law_citations G4 2차 A15 — 인용 300개 한도는 대조할 인용만 센다', async () => {
    const many = `${Array.from({ length: 301 }, (_, i) => `취업규칙 제${i + 1}조`).join('\n')}\n근로기준법 제60조 제1항`;
    const r = await run('verify_law_citations', { text: many, asOf: '2026-12-10' });
    expect(r.ok).toBe(true);
    expect(r.summary).toMatchObject({ ok: 1, skipped: 301 });
  });

  it('verify_law_citations — 법령 한도 15개 넘으면 확인 못 함, 인용 300개 넘으면 거절, 주민번호·잘못된 날짜 멈춤', async () => {
    const { LAW_NAMES } = await import('../../tools/k-labor/lib/law-names.mjs');
    process.env.K_LABOR_LAW_VERIFY_DEADLINE_MS = '60000';
    const many = LAW_NAMES.slice(0, 16).map(([law]: string[]) => `${law} 제1조`).join('\n');
    const r = await run('verify_law_citations', { text: many, asOf: '2026-12-10' });
    expect(r.rows[15]).toMatchObject({ verdict: '확인 못 함', note: expect.stringMatching(/15개/) });
    expect(new Set(calls.filter((c) => c.target === 'law').map((c) => c.query)).size).toBeLessThanOrEqual(15);
    const over = Array.from({ length: 301 }, (_, i) => `근로기준법 제${i + 1}조`).join('\n');
    expect((await run('verify_law_citations', { text: over, asOf: '2026-12-10' })).ok).toBe(false);
    expect((await run('verify_law_citations', { text: '근로기준법 제60조\n900101-1234567' })).ok).toBe(false);
    expect((await run('verify_law_citations', { text: '근로기준법 제60조', asOf: '2026-02-30' })).ok).toBe(false);
    expect(await run('verify_law_citations', { text: '인용 없는 글', asOf: '2026-12-10' })).toMatchObject({ ok: true, rows: [], gate: 'pass' });
  });

  it('get_law_articles — 법령 ID 만으로, 시행 예정 판의 신설 조문', async () => {
    const r = await run('get_law_articles', { lawId: '001872', articles: ['제44조의4'], asOf: '2027-01-01' });
    expect(r.ok).toBe(true);
    expect(r.law).toBe('근로기준법');
    expect(r.version.mst).toBe('900001');
    expect(r.articles[0].article).toBe('제44조의4');
    // 법령 ID 로 받은 현행 본문이 고른 판과 같으면 그 본문을 다시 쓴다(본문 수신 1번, interrogate 후속 ⑤)
    expect(calls.filter((c) => c.target === 'eflaw' && (c.MST || c.ID)).length).toBe(1);
  });

  it('get_law_articles — 법령 ID 로 받은 현행 본문이 고른 판과 다르면 그 판 본문을 따로 받는다', async () => {
    idBody = '../drf/law-285279-20261208.json';
    try {
      const r = await run('get_law_articles', { lawId: '001872', articles: ['제44조의4'], asOf: '2027-01-01' });
      expect(r.ok).toBe(true);
      expect(r.version.mst).toBe('900001');
      expect(calls.filter((c) => c.target === 'eflaw' && c.MST === '900001').length).toBe(1);
    } finally {
      idBody = '../drf/law-900001-20270101.json';
    }
  });

  it('get_upcoming_changes — 시행 예정 목록과 가장 이른 예정일에 바뀌는 조문(그 전날 시행 판과 비교)', async () => {
    process.env.LLG_TODAY = '2026-12-02';
    const r = await run('get_upcoming_changes', { law: '근로기준법' });
    expect(r.ok).toBe(true);
    expect(r.law).toBe('근로기준법');
    expect(r.current.effective).toBe('2026-10-08');
    expect(r.upcoming.map((u: { effective: string }) => u.effective)).toEqual(['2026-12-08', '2027-01-01']);
    expect(r.upcoming[1].promulgations.map((p: { mst: string }) => p.mst).sort()).toEqual(['285279', '900001']);
    expect(r.target.effective).toBe('2026-12-08');
    expect(r.base.effective).toBe('2026-10-08');
    const kinds = Object.fromEntries(r.changes.map((c: { article: string; kind: string }) => [c.article, c.kind]));
    expect(kinds).toEqual({ '제43조의6': '신설', '제54조': '개정' });
    const c54 = r.changes.find((c: { article: string }) => c.article === '제54조');
    expect(c54.before).toBe('제54조(휴게) 합성 종전 휴게 조문이다.');
    expect(c54.after).toContain('제54조(휴게)');
    expect(r.notice).toContain('아직 효력이 없습니다');
    // 목록은 연혁·시행예정·현행을 다 달라고 한다(nw)
    expect(calls.filter((c) => c.target === 'eflaw' && !c.MST && !c.ID).every((c) => c.nw === '1,2,3')).toBe(true);
  });

  it('get_upcoming_changes — 예정일을 고르면 그날 시행 판(같은 날 공포 둘이면 나중 공포)과 그 전날 판을 비교, article 로 좁힌다', async () => {
    process.env.LLG_TODAY = '2026-12-02';
    const r = await run('get_upcoming_changes', { law: '근로기준법', effective: '2027-01-01' });
    expect(r.ok).toBe(true);
    expect(r.target.mst).toBe('900001');
    expect(r.base.effective).toBe('2026-12-08');
    expect(r.changes.map((c: { article: string; kind: string }) => `${c.article}:${c.kind}`)).toContain('제44조의4:신설');
    const one = await run('get_upcoming_changes', { lawId: '001872', effective: '2027-01-01', article: '44조의4' });
    expect(one.changes.map((c: { article: string }) => c.article)).toEqual(['제44조의4']);
  });

  it('get_upcoming_changes — 목록에 없는 예정일은 목록과 함께 실패, 예정 개정이 없으면 빈 목록과 안내, 날짜 꼴 검사', async () => {
    process.env.LLG_TODAY = '2026-12-02';
    const bad = await run('get_upcoming_changes', { law: '근로기준법', effective: '2026-12-31' });
    expect(bad.ok).toBe(false);
    expect(bad.upcoming.map((u: { effective: string }) => u.effective)).toEqual(['2026-12-08', '2027-01-01']);
    expect((await run('get_upcoming_changes', { law: '근로기준법', effective: '2026/12/08' })).ok).toBe(false);
    expect((await run('get_upcoming_changes', { law: '근로기준법', article: '제가조' })).ok).toBe(false);
    process.env.LLG_TODAY = '2027-06-01';
    calls.length = 0;
    const none = await run('get_upcoming_changes', { law: '근로기준법' });
    expect(none.ok).toBe(true);
    expect(none.upcoming).toEqual([]);
    expect(none.notice).toContain('시행 예정인 개정이 없습니다');
    expect(calls.some((c) => c.target === 'eflaw' && c.MST && c.efYd !== '20270101')).toBe(false);
    expect(none.complete).toBe(true);
  });

  it('get_upcoming_changes — 판 목록을 끝까지 못 읽었으면 「없음」이라 하지 않고 확인하지 못했다고 한다(#341 리뷰)', async () => {
    lsaShort = true;
    process.env.LLG_TODAY = '2027-06-01';
    const r = await run('get_upcoming_changes', { law: '근로기준법' });
    expect(r.upcoming).toEqual([]);
    expect(r.complete).toBe(false);
    expect(r.notice).not.toContain('없습니다');
    expect(r.notice).toContain('확인하지 못했습니다');
    // 목록에 없는 예정일을 골랐을 때도 미완료를 함께 알린다
    process.env.LLG_TODAY = '2026-12-02';
    const bad = await run('get_upcoming_changes', { law: '근로기준법', effective: '2026-12-31' });
    expect(bad.ok).toBe(false);
    expect(bad.complete).toBe(false);
    expect(bad.error).toContain('끝까지 읽지 못해');
  });

  it('get_law_article·compare_law_versions 도 받은 본문의 판을 목록과 대조한다(interrogate 후속 ③)', async () => {
    const s = fakeServer();
    registerWorkRules(s);
    const call = async (name: string, a: Record<string, unknown>) => JSON.parse((await s.tools.find((t) => t.name === name)!.handler(a)).content[0].text);
    const ok = await call('get_law_article', { law: '근로기준법', article: '제44조의4', date: '2027-01-01' });
    expect(ok.ok).toBe(true);
    mismatch900001 = true;
    try {
      const g = await call('get_law_article', { law: '근로기준법', article: '제44조의4', date: '2027-01-01' });
      expect(g.ok).toBe(false);
      expect(g.error).toMatch(/공포번호 21533≠99999/);
      const cv = await call('compare_law_versions', { law: '근로기준법', dateA: '2026-12-08', dateB: '2027-01-01' });
      expect(cv.ok).toBe(false);
      expect(cv.error).toMatch(/판이 맞지 않습니다/);
    } finally {
      mismatch900001 = false;
    }
  });

  it('searchVersionAt — 공포일로 일찍 멈춘 목록에서 판을 못 찾으면 끝까지 다시 읽는다(interrogate 후속 ④)', async () => {
    // 1쪽 = 다른 법령 100줄(전부 기준일 3년 전보다 오래 공포), 2쪽 = 찾는 법령의 오래된 판. 멈춤 조건만 믿으면 「판 없음·목록 완료」가 된다
    const other = Array.from({ length: 100 }, (_, k) => ({ 법령ID: '009999', 법령일련번호: String(100000 + k), 법령명한글: '근로기준법 관련 다른 법령', 공포일자: '20200101', 공포번호: '1', 시행일자: '20200101' }));
    const mine = { 법령ID: '001872', 법령일련번호: '111111', 법령명한글: '근로기준법', 공포일자: '20190101', 공포번호: '7', 시행일자: '20190701' };
    const pages: string[] = [];
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const u = new URL(String(input));
      pages.push(u.searchParams.get('page') ?? '');
      const page = Number(u.searchParams.get('page'));
      const body = { LawSearch: { totalCnt: '101', page: String(page), law: page === 1 ? other : [mine] } };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const r = await searchVersionAt({ query: '근로기준법' }, (x) => x.lawId === '001872', '20261231', { stopBefore: '20231231' });
    expect(r.version?.mst).toBe('111111');
    expect(r.complete).toBe(true);
    expect(pages).toEqual(['1', '1', '2']);
  });

  it('get_law_articles — 목록에서 고른 판과 받은 본문의 공포번호가 다르면 원문을 내지 않는다(interrogate 261127 #11)', async () => {
    mismatch900001 = true;
    try {
      const r = await run('get_law_articles', { law: '근로기준법', articles: ['제44조의4'], asOf: '2027-01-01' });
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/공포번호 21533≠99999/);
    } finally {
      mismatch900001 = false;
    }
  });

  it('get_law_articles — 본문에 기본정보(판 식별정보)가 없으면 판을 증명하지 못해 원문을 내지 않는다(interrogate 2차)', async () => {
    noInfo900001 = true;
    try {
      const r = await run('get_law_articles', { law: '근로기준법', articles: ['제44조의4'], asOf: '2027-01-01' });
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/법령 ID 없음/);
    } finally {
      noInfo900001 = false;
    }
  });

  it('get_law_articles — 탭으로 나눈 주민번호 모양도 외부로 보내기 전에 막는다(interrogate 2차)', async () => {
    const r = await run('get_law_articles', { law: '900101	1234567', articles: ['제1조'] });
    expect(r.ok).toBe(false);
    expect(calls.length).toBe(0);
  });

  it('get_law_articles — 거절: 법령 없음·조문 꼴·전부 없음·주민번호 모양·못 찾은 법령', async () => {
    expect((await run('get_law_articles', { articles: ['제60조'] })).ok).toBe(false);
    const bad = await run('get_law_articles', { law: '근로기준법', articles: ['제60조', '연차'] });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/연차/);
    const none = await run('get_law_articles', { law: '근로기준법', articles: ['제999조'], asOf: '2026-12-10' });
    expect(none.ok).toBe(false);
    expect(none.version?.effective).toBe('2026-12-08');
    calls.length = 0;
    const rrn = await run('get_law_articles', { law: '900101-1234568', articles: ['제1조'] });
    expect(rrn.ok).toBe(false);
    expect(calls.length).toBe(0);
    const unknown = await run('get_law_articles', { law: '가상법', articles: ['제1조'] });
    expect(unknown.ok).toBe(false);
    expect(Array.isArray(unknown.candidates)).toBe(true);
    expect((await run('get_law_articles', { law: '근로기준법', articles: ['제60조'], asOf: '2026-13-01' })).ok).toBe(false);
  });

  it('등록 이름 = lawTools 21개, 전부 읽기 전용·외부 조회 표시, 원격판에 없음', () => {
    const t = reg();
    expect(t.map((x) => x.name)).toEqual(lawTools);
    expect(lawTools.length).toBe(21);
    for (const x of t) expect(x.cfg.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: true });
    for (const n of lawTools) expect(REMOTE_TOOLS).not.toContain(n);
  });

  it('도구 이름이 다른 묶음과 겹치지 않는다(전 묶음을 한 서버에 켠다)', () => {
    const all = [...nhisTools, ...popbillTools, ...contractTools, ...calcTools, ...leaveTools, ...taxTools, ...dutiesTools, ...workRulesTools, ...nosaTools, ...nosaRecordsTools, ...docsTools, ...lawTools];
    expect(all.length).toBe(new Set(all).size);
  });

  it('설명·제목·입력 설명에 금지어가 없다', () => {
    const words = [...SERVICE_BANNED, ...RESULT_BANNED, '포괄'];
    for (const x of reg()) {
      const s = [x.cfg.title, x.cfg.description, ...Object.values(x.cfg.inputSchema ?? {}).map((v) => v?.description ?? '')].join('\n');
      expect(bannedHits(s, words), x.name).toEqual([]);
      expect(s, x.name).not.toMatch(/대신|대행|대리/);
    }
  });

  it('search_laws — 판 화면 주소를 붙인다', async () => {
    const r = await run('search_laws', { query: '근로기준법' });
    expect(r.ok).toBe(true);
    expect(r.laws[0].link).toBe('https://www.law.go.kr/lsInfoP.do?lsiSeq=285279&efYd=20261008');
    expect(calls[0]).toMatchObject({ target: 'law', type: 'JSON', search: '1' });
  });

  it('list_law_forms — 이름이 같은 법령만, 제목 거르기', async () => {
    const r = await run('list_law_forms', { law: '근로기준법 시행규칙', kind: '서식', title: '인가' });
    expect(r.ok).toBe(true);
    expect(r.forms.length).toBe(2);
    expect(r.forms.every((x: { title: string }) => x.title.includes('인가'))).toBe(true);
    expect(calls[0]).toMatchObject({ target: 'licbyl', knd: '2', search: '2' });
  });

  it('get_article_history — 법령명으로 ID 를 찾아 6자리 조문 코드로 부른다', async () => {
    const r = await run('get_article_history', { law: '근로기준법', article: '60조' });
    expect(r).toMatchObject({ ok: true, lawId: '001872', article: '제60조' });
    expect(r.history.length).toBe(4);
    expect(calls.map((c) => c.target)).toEqual(['law', 'lsJoHstInf']);
    expect(calls[1]).toMatchObject({ ID: '001872', JO: '006000' });
    const bad = await run('get_article_history', { law: '근로기준법', article: '별표 1' });
    expect(bad.ok).toBe(false);
    const none = await run('get_article_history', { law: '가상법', article: '제1조' });
    expect(none.ok).toBe(false);
    expect(Array.isArray(none.candidates)).toBe(true);
  });

  it('위임 3단 비교 — 같은 법률 조문의 위임을 모으고 원문과 빈 목록을 보존한다', async () => {
    const r = await run('get_three_tier_comparison', { law: '근로기준법', articles: ['제33조', '제60조', '제999조'] });
    expect(calls.map((c) => c.target)).toEqual(['law', 'thdCmp']);
    expect(calls[1]).toMatchObject({ ID: '001872', knd: '2' });
    expect(r).toMatchObject({ ok: true, mode: 'delegation', missing: ['제999조'], source: expect.stringContaining('법제처'),
      basic: { law: { name: '근로기준법', id: '001872', summary: expect.stringContaining('21533호') },
        decree: { name: '근로기준법 시행령', id: null, summary: null }, rule: { name: '근로기준법 시행규칙' } } });
    expect(r.rows.map((x: { article: string }) => x.article)).toEqual(['제33조', '제60조']);
    const [row, leave] = r.rows;
    const raw = fix('thdCmp-001872-k2.json').LspttnThdCmpLawXService.위임조문삼단비교.법률조문
      .find((x: { 조번호: string }) => x.조번호 === '0033');
    expect(row).toMatchObject({ title: raw.조제목, lawText: raw.조내용 });
    expect(row.decree.map((x: { article: string }) => x.article)).toEqual(['제12조', '제13조', '제14조', '제15조']);
    expect(row.rule.map((x: { article: string }) => x.article)).toEqual(['제6조', '제7조']);
    expect(row.decree[0]).toEqual({ article: '제12조', title: raw.시행령조문.조제목, text: raw.시행령조문.조내용 });
    expect(row.rule[0]).toEqual({ article: '제6조', title: raw.시행규칙조문.조제목, text: raw.시행규칙조문.조내용 });
    expect(leave).toMatchObject({ decree: [], rule: [] });
  });

  it('인용 3단 비교 — 목록 안의 단건·여러 건과 가지번호를 읽는다', async () => {
    const r = await run('get_three_tier_comparison', { lawId: '001872', mode: 'citation', articles: ['제43조의2', '제60조'] });
    expect(calls).toEqual([expect.objectContaining({ target: 'thdCmp', knd: '1', ID: '001872' })]);
    expect(r).toMatchObject({ ok: true, mode: 'citation', missing: [], basic: {
      decree: { name: '근로기준법 시행령', id: '003058', summary: expect.stringContaining('35436호') },
      rule: { name: '근로기준법 시행규칙', id: '006859', summary: expect.stringContaining('436호') } } });
    expect(r.rows).toMatchObject([
      { article: '제43조의2', decree: [{ article: '제23조의2' }, { article: '제23조의3' }], rule: [{ article: '제7조의2' }] },
      { article: '제60조', decree: [{ article: '제7조의2' }, { article: '제33조' }], rule: [] },
    ]);
  });

  it.each(['citation', 'delegation'])('3단 비교(%s) — 장 제목을 빼고 기본 20개, 잘린 조문은 missing 에 넣지 않는다', async (mode) => {
    const r = await run('get_three_tier_comparison', { lawId: '001872', mode });
    expect(r.rows).toHaveLength(20);
    expect(r.rows[0]).toMatchObject({ article: '제1조', title: '제1조(목적)' });
    expect(r.rows.every((x: { title: string }) => x.title.length > 0)).toBe(true);
    const filtered = await run('get_three_tier_comparison', { lawId: '001872', mode, articles: ['제60조', '제76조의2', '제999조'], limit: 1 });
    expect(filtered.rows).toHaveLength(1);
    expect(filtered.missing).toEqual(['제999조']);
  });

  it('체계도 — 기본정보와 중첩된 상하위법을 읽고 같은 판은 한 번 싣는다', async () => {
    const r = await run('get_law_hierarchy', { law: '근로기준법' });
    expect(calls.map((c) => c.target)).toEqual(['law', 'lsStmd']);
    expect(calls[1].ID).toBe('001872');
    expect(r).toMatchObject({ ok: true, source: expect.stringContaining('법제처'), notice: expect.stringContaining('get_admin_rule'),
      basic: { name: '근로기준법', id: '001872', serial: '285279', effectiveAt: '2026-10-08', issuedAt: '2026-04-07', promulgationNo: '21533' } });
    expect(r.rows).toEqual(expect.arrayContaining([
      { kind: '시행령', name: '근로기준법 시행령', id: '003058', serial: '270551', issuedAt: '2025-04-08', effectiveAt: '2025-10-23' },
      expect.objectContaining({ kind: '시행규칙', name: '근로감독관증 규칙' }),
      expect.objectContaining({ kind: '훈령', id: '40504', serial: '2100000015166', issuedAt: '2015-02-27' }),
      expect.objectContaining({ kind: '예규', name: '퇴직의 효력발생시기' }),
      expect.objectContaining({ kind: '고시', name: '평균임금산정 특례 고시' }),
    ]));
    expect(r.rows).toHaveLength(15);
    expect(new Set(r.rows.map((x: { serial: string }) => x.serial)).size).toBe(15);
  });

  it.each(['get_law_hierarchy', 'get_three_tier_comparison'])('%s — 이름·ID 누락, 불일치, 없는 ID 를 알린다', async (tool) => {
    expect((await run(tool, {})).ok).toBe(false);
    expect(calls).toHaveLength(0);
    expect((await run(tool, { law: '근로기준법', lawId: '999999' })).ok).toBe(false);
    expect(calls.map((c) => c.target)).toEqual(['law']);
    expect((await run(tool, { lawId: '999999' })).ok).toBe(false);
  });

  it('list_law_forms — 한 쪽 100개를 넘으면 쪽을 넘겨 모으고, 5쪽에서 멈추면 incomplete 로 알린다', async () => {
    const row = (i: number) => ({ 관련법령명: '가상법 시행규칙', 별표종류: '서식', 별표번호: String(i).padStart(4, '0') + '00', 별표명: `가상 서식 ${i}`, 별표서식파일링크: `/LSW/flDownload.do?flSeq=${i}` });
    const pageOf = (total: number) => (u: URL) => {
      const p = Number(u.searchParams.get('page'));
      const start = (p - 1) * 100;
      const n = Math.max(0, Math.min(100, total - start));
      return { licBylSearch: { totalCnt: String(total), licbyl: Array.from({ length: n }, (_, k) => row(start + k + 1)) } };
    };
    for (const [total, pages, complete] of [[150, 2, true], [700, 5, false]] as const) {
      calls.length = 0;
      const page = pageOf(total);
      vi.stubGlobal('fetch', async (input: string | URL) => {
        const u = new URL(String(input));
        calls.push(Object.fromEntries(u.searchParams));
        return new Response(JSON.stringify(page(u)), { status: 200 });
      });
      const r = await run('list_law_forms', { law: '가상법 시행규칙', limit: 100 });
      expect(calls.map((c) => c.page)).toEqual(Array.from({ length: pages }, (_, k) => String(k + 1)));
      expect(r.total).toBe(Math.min(total, pages * 100));
      expect(Boolean(r.incomplete)).toBe(!complete);
    }
  });

  it('search_precedents·get_precedent — 법제처 화면 주소, 없는 번호는 오류, 전문 자르기', async () => {
    const s = await run('search_precedents', { query: '통상임금', sort: 'date_desc' });
    expect(s.precedents[0].link).toBe('https://www.law.go.kr/LSW/precInfoP.do?precSeq=608505');
    expect(calls[0]).toMatchObject({ target: 'prec', sort: 'ddes', search: '2' });
    await run('search_precedents', { query: '통상임금', nameOnly: true });
    expect(calls[1]).toMatchObject({ target: 'prec', search: '1' });
    calls.length = 0;
    const p = await run('get_precedent', { id: '608505', maxChars: 1000 });
    expect(p.ok).toBe(true);
    expect(p.fullText.length).toBe(1000);
    expect(p.truncated).toMatch(/1000자/);
    const no = await run('get_precedent', { id: '1' });
    expect(no.ok).toBe(false);
    expect(no.error).toMatch(/일치하는 판례가 없습니다/);
    const neither = await run('search_precedents', {});
    expect(neither.ok).toBe(false);
  });

  it('search_interpretations·get_interpretation — 기본은 고용노동부, moleg 는 법제처', async () => {
    const m = await run('search_interpretations', { query: '연차' });
    expect(m).toMatchObject({ ok: true, source: 'moel', sourceName: '고용노동부 법령해석' });
    expect(calls[0]).toMatchObject({ target: 'moelCgmExpc', search: '2' });
    const e = await run('search_interpretations', { query: '연차', source: 'moleg' });
    expect(e.interpretations[0].id).toBe('325381');
    expect(calls[1].target).toBe('expc');
    const d = await run('get_interpretation', { id: '15234' });
    expect(d.answer).toContain('제61조');
  });

  it.each([
    ['nlrc', 'nlrc', '15269', '2016부해OOO', '○ ○ ○ 부당해고 구제신청', '2016-05-09', null, null, '판정요지', '판정요지'],
    ['detc', 'detc', '165679', '2021헌바101', '구 근로기준법 제109조 제1항 위헌소원', '2021-05-18', null, null, '전문', '전문'],
    ['decc', 'decc', '227517', '2002-05604', '고용ㆍ산업재해보상보험관계성립신고서반려처분취소청구', '2002-10-28', '국민권익위원회', null, '청구취지', '청구취지'],
    ['ftc', 'ftc', '15369', '2012카총2871', '“GS건설 발주 해외정유시설공사 중 여과시스템설치 하도급 입찰”관련 4개 사업자의 부당한 공동행위에 대한 건', '2013-07-24', '공정거래위원회', '의결서', '이유', '이유'],
    ['ppc', 'ppc', '1283', '제2020-203-038호', '「건설근로자의 고용개선 등에 관한 법률 시행규칙」 일부개정안에 대한 개인정보 침해요인 평가 결과', '2020-09-09', '개인정보보호위원회', '심의ㆍ의결', '의결서', '주문'],
    ['acr', 'acr', '509', '제2019-1소위33-복01호', '임금체불 신고사건 재조사 요구', '2019-09-30', '국민권익위원회', '의    결', '의결서', '이유'],
    ['tax', 'ttSpecialDecc', '1017548', '조심 2022지1837', '1세대 2주택 취득세 중과세율 적용시, 세대별 주민등록표상 함께 기재되지 아니한 30세 미만 자녀의 국외근로소득을 포함하여 별도세대 여부를 판단하여야 한다는 청구주장의 당부', '2023-06-09', '조세심판원', '조세', '주문', '주문'],
  ] as const)('%s 결정례 검색·본문 — 같은 기관의 일련번호로 원문 조회', async (source, target, id, caseNo, title, date, agency, kind, label, field) => {
    const s = await run('search_decisions', { source, query: '근로', display: 5, page: 2, sort: 'date_desc' });
    expect(s.ok).toBe(true);
    expect(s.decisions[0]).toEqual({ id, caseNo, title, date, agency, kind });
    expect(calls[0]).toMatchObject({ target, query: '근로', display: '5', page: '2', sort: 'ddes' });
    const d = await run('get_decision', { source, id: s.decisions[0].id });
    expect(calls[1]).toMatchObject({ target, ID: id });
    expect(d).toMatchObject({ ok: true, source, id, caseNo: source === 'tax' ? '' : caseNo, title, date });
    const [body] = Object.values<Record<string, string> & { 의결서?: Record<string, string> }>(fix(`${target}-${id}.json`));
    const section = d.sections.find((x: { label: string }) => x.label === label);
    if (body.의결서) {
      expect(section.text).toContain(body.의결서[field]);
      expect(d.agency).toBe(body.의결서.기관명);
    } else {
      expect(section.text).toBe(body[field]);
      expect(d.agency).toBe(body.기관명 || body.재결청 || null);
    }
  });

  it('결정례 한 행 객체·검색 강조·오래된 순서', async () => {
    const { Nlrc } = fix('nlrc-search.json');
    const row = { ...Nlrc.nlrc[0], 제목: '<strong class="tbl_tx_type">부당해고</strong>' };
    vi.stubGlobal('fetch', async (url: URL) => {
      expect(url.searchParams.get('sort')).toBe('dasc');
      return Response.json({ Nlrc: { totalCnt: '1', nlrc: row } });
    });
    const s = await run('search_decisions', { source: 'nlrc', query: '부당해고', sort: 'date_asc' });
    expect(s.total).toBe(1);
    expect(s.decisions).toHaveLength(1);
    expect(s.decisions[0].title).toBe('부당해고');
  });

  it('결정례 검색 0건은 안내를 준다', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ Decc: { totalCnt: '0' } }));
    expect(await run('search_decisions', { source: 'tax', query: '빈 검색' })).toMatchObject({
      ok: true, total: 0, decisions: [], notice: expect.stringContaining('없습니다'),
    });
  });

  it.each([{}, { Law: '일치하는 결정문이 없습니다.' }, { PpcService: { 의결서: { 결정문일련번호: '1283', 이유: ' ' } } }])(
    '결정문 원문이 없으면 번호와 기관을 확인하도록 안내한다 %#', async (body) => {
      vi.stubGlobal('fetch', async () => Response.json(body));
      expect(await run('get_decision', { source: 'ppc', id: '1283' })).toMatchObject({
        ok: false, error: '법제처가 이 번호의 결정문을 주지 않았습니다. id 와 source 를 확인해 주세요.',
      });
    },
  );

  it('의결서 배열의 문서·본문 조각 순서와 원문 공백을 보존한다', async () => {
    const doc = fix('ppc-1283.json').PpcService.의결서;
    vi.stubGlobal('fetch', async () => Response.json({ PpcService: { 의결서: [
      { 결정문일련번호: doc.결정문일련번호, 주문: [' 첫 줄 ', '둘째 줄'], 이유: '이유.' }, { 별지: doc.별지 },
    ] } }));
    const d = await run('get_decision', { source: 'ppc', id: '1283' });
    expect(d.sections).toEqual([{ label: '의결서', text: [' 첫 줄 ', '둘째 줄', '이유.', doc.별지].join('\n') }]);
  });

  it('search_admin_rules — 현행 행과 출처, 연혁 포함·부처 조건과 쪽 요청', async () => {
    const r = await run('search_admin_rules', { query: '최저임금', display: 5, page: 1 });
    expect(r).toMatchObject({ ok: true, total: 7, from: expect.stringContaining('법제처') });
    expect(r.rules.map((x: { status: string }) => x.status)).toEqual(['현행', '현행', '현행']);
    expect(r.rules[0]).toEqual({
      id: '2100000269386', ruleId: '2002396', name: '2026년 선원 최저임금 고시', kind: '고시', ministry: '해양수산부',
      issuedAt: '2025-12-08', issueNo: '2025-200', effectiveAt: '2026-01-01', status: '현행', revisionType: '폐지제정',
    });
    expect(calls[0]).toMatchObject({ target: 'admrul', query: '최저임금', display: '5', page: '1' });
    // 현행만 볼 때는 연혁 요청 인자를 보내지 않는다
    expect(calls[0].nw).toBeUndefined();
    calls.length = 0;
    const h = await run('search_admin_rules', { query: '최저임금', ministry: '고용노동부', history: true });
    expect(h.rules.map((x: { id: string }) => x.id)).toEqual(['2100000262710', '2100000283564', '2100000282670', '2100000118064']);
    // 연혁은 nw=2 로 달라고 해야 온다(인자 없으면 법제처가 7건, nw=2 면 66건 — 2026-12-02 실측, #342 리뷰)
    expect(calls[0]).toMatchObject({ target: 'admrul', nw: '2' });
  });

  it('search_admin_rules — 검색 0건과 이 쪽의 조건 일치 0건 모두 안내한다', async () => {
    expect(await run('search_admin_rules', { query: '가상규칙' })).toMatchObject({
      ok: true, total: 0, rules: [], notice: expect.stringContaining('찾은 행정규칙이 없습니다'),
    });
    expect(await run('search_admin_rules', { query: '최저임금', ministry: '기상청' })).toMatchObject({
      ok: true, total: 7, rules: [], notice: expect.stringContaining('이 쪽에는'),
    });
    vi.stubGlobal('fetch', async () => Response.json(fix('not-found.json')));
    expect(await run('search_admin_rules', { query: '가상규칙' })).toMatchObject({
      ok: true, total: 0, rules: [], notice: expect.stringContaining('찾은 행정규칙이 없습니다'),
    });
  });

  it('get_admin_rule — 일련번호로 받은 조문·별표 제목·부칙·이유와 첨부 이름', async () => {
    const body = fix('admrul-2100000269386.json').AdmRulService;
    const r = await run('get_admin_rule', { id: '2100000269386' });
    expect(calls[0]).toMatchObject({ target: 'admrul', ID: '2100000269386' });
    expect(r).toMatchObject({
      ok: true, id: '2100000269386', ruleId: '2002396', name: '2026년 선원 최저임금 고시', kind: '고시',
      ministry: '해양수산부', issuedAt: '2025-12-08', issueNo: '2025-200', effectiveAt: '2026-01-01', current: 'Y',
      articles: [body.조문내용], supplementary: [body.부칙.부칙내용], reason: body.제개정이유.제개정이유내용.flat(),
      attachments: body.첨부파일.첨부파일명, from: expect.stringContaining('법제처'),
    });
    expect(r.annexes).toEqual([{ number: '0000', title: '선원 최저임금에 산입하거나 산입하지 않는 임금의 범위' }]);
  });

  it('행정규칙 검색 한 건이 객체여도 읽고, 조문 배열의 문단·공백을 보존한다', async () => {
    const row = fix('admrul-search.json').AdmRulSearch.admrul[0];
    const body = fix('admrul-2100000269386.json').AdmRulService;
    const paragraphs = body.제개정이유.제개정이유내용[0];
    vi.stubGlobal('fetch', async (input: URL) => Response.json(input.pathname.endsWith('lawSearch.do')
      ? { AdmRulSearch: { totalCnt: '1', admrul: row } }
      : { AdmRulService: { ...body, 조문내용: paragraphs } }));
    expect((await run('search_admin_rules', { query: '최저임금' })).rules).toHaveLength(1);
    expect((await run('get_admin_rule', { id: row.행정규칙일련번호 })).articles).toEqual(paragraphs);
  });

  it('get_admin_rule — 없는 번호와 조문이 빈 본문은 오류로 알린다', async () => {
    const missing = { ok: false, error: expect.stringContaining('법제처가 이 번호의 행정규칙 본문을 주지 않았습니다') };
    expect(await run('get_admin_rule', { id: '1' })).toMatchObject(missing);
    const body = fix('admrul-2100000269386.json').AdmRulService;
    vi.stubGlobal('fetch', async () => Response.json({ AdmRulService: { ...body, 조문내용: '  ' } }));
    expect(await run('get_admin_rule', { id: '2100000269386' })).toMatchObject(missing);
  });

  it('행정규칙 인증 오류는 빈 검색 결과와 구분하고, 응답에 포함된 요청 주소를 내보내지 않는다', async () => {
    const error = fix('../drf/auth-fail.json');
    const row = fix('admrul-search.json').AdmRulSearch.admrul[0];
    vi.stubGlobal('fetch', async () => Response.json({ ...error, msg: row.행정규칙상세링크 }));
    expect(await run('search_admin_rules', { query: '최저임금' })).toMatchObject({
      ok: false, error: expect.stringContaining('사용자 정보'),
    });
  });

  it('주민번호 모양 입력은 법제처에 보내지 않는다', async () => {
    const r = await run('search_precedents', { query: '900101-1234568 해고' });
    expect(r.ok).toBe(false);
    expect(calls.length).toBe(0);
  });

  it('search_ordinances — 일련번호와 자치법규ID, 날짜와 쪽 번호, 빈 검색', async () => {
    const r = await run('search_ordinances', { query: '생활임금', display: 5, page: 2 });
    expect(calls[0]).toMatchObject({ endpoint: 'lawSearch.do', target: 'ordin', query: '생활임금', display: '5', page: '2' });
    expect(r).toMatchObject({ ok: true, total: 146, from: expect.stringContaining('법제처') });
    expect(r.ordinances[0]).toEqual({
      id: '1367046', ordinanceId: '2165564', name: '가평군 생활임금 조례', government: '경기도 가평군', kind: '조례',
      field: '제5장 맑은도시', effective: '2018-11-05', promulgated: '2018-11-05', promulgationNo: '2704', revision: '일부개정',
    });
    expect(await run('search_ordinances', { query: '없는 조례' })).toMatchObject({ ok: true, total: 0, ordinances: [], notice: expect.any(String) });
  });

  it('get_ordinance — MST로 본문을 받아 담당부서와 조문·부칙 원문만 옮긴다', async () => {
    const raw = fix('ordin-1367046.json').LawService;
    const r = await run('get_ordinance', { id: '1367046' });
    expect(calls[0]).toMatchObject({ endpoint: 'lawService.do', target: 'ordin', MST: '1367046' });
    expect(calls[0]).not.toHaveProperty('ID');
    expect(r).toMatchObject({ ok: true, name: '가평군 생활임금 조례', government: '경기도 가평군', department: '경제산업국 일자리정책과',
      effective: '2018-11-05', promulgated: '2018-11-05', promulgationNo: '2704', supplementary: raw.부칙.부칙내용, from: expect.stringContaining('법제처') });
    expect(r.articles).toEqual(raw.조문.조.map((x: { 조제목: string; 조내용: string }) => ({ articleTitle: x.조제목, articleText: x.조내용 })));
    expect(JSON.stringify(r)).not.toContain(raw.자치법규기본정보.전화번호);
    expect(await run('get_ordinance', { id: '1' })).toMatchObject({ ok: false, error: expect.stringContaining('본문') });
  });

  it('explain_legal_term — 출처는 법령정의사전 행에만 순서대로 붙고 다른 사전 행은 비운다', async () => {
    const raw = fix('lstrm-20700.json').LsTrmService;
    const r = await run('explain_legal_term', { term: '통상임금' });
    const rows = r.definitions as { dictionary: string; definition: string; source: string | null }[];
    expect(rows[0]).toMatchObject({ dictionary: '법령용어사전', source: null });
    expect(rows[8]).toMatchObject({ dictionary: '법령한영사전', source: null });
    expect(rows[1].definition).toContain('선원에게');
    expect(rows[1].source).toContain('선원법');
    expect(rows[7].source).toContain('근로기준법 시행령');
    expect(rows.filter((x) => x.source).map((x) => x.source)).toEqual(raw.출처);
  });

  it('explain_legal_term — 입력한 용어로 뜻을 받아 같은 자리의 사전·한자와 묶고 반복과 공백을 보존한다', async () => {
    const raw = fix('lstrm-20700.json').LsTrmService;
    const r = await run('explain_legal_term', { term: '통상임금' });
    expect(calls.map(({ endpoint, target, query }) => [endpoint, target, query])).toEqual([
      ['lawSearch.do', 'lstrm', '통상임금'], ['lawService.do', 'lstrm', '통상임금'],
    ]);
    expect(r).toMatchObject({ ok: true, from: expect.stringContaining('법제처') });
    expect(r).not.toHaveProperty('everydayTerms');
    expect(r.definitions).toEqual(raw.법령용어정의.map((definition: string, i: number) => expect.objectContaining({
      definition, dictionary: raw.법령용어코드명[i], term: raw.법령용어명_한글[i], hanja: raw.법령용어명_한자[i],
    })));
    expect((await run('explain_legal_term', { term: '통상임금', limit: 2 })).definitions).toEqual(r.definitions.slice(0, 2));
    expect(await run('explain_legal_term', { term: '통상임금액' })).toMatchObject({ definitions: [], notice: expect.any(String) });
  });

  it('explain_legal_term — 사전 0건이어도 요청한 일상용어를 원래 검색어로 찾는다', async () => {
    const r = await run('explain_legal_term', { term: '월급', everyday: true });
    expect(calls.map(({ endpoint, target, query }) => [endpoint, target, query])).toEqual([
      ['lawSearch.do', 'lstrm', '월급'], ['lawSearch.do', 'dlytrm', '월급'],
    ]);
    expect(r).toMatchObject({ ok: true, definitions: [], notice: expect.any(String) });
    expect(r.everydayTerms).toEqual(fix('dlytrm-search.json').dlytrmSearch.일상용어.map((x: { 일상용어명: string; 출처: string }) => ({ term: x.일상용어명, source: x.출처 })));
  });

  it('search_articles_by_situation — 질문으로 받은 조문·가지번호·시행일과 안내, 빈 검색', async () => {
    const query = '연차휴가 미사용 수당';
    const r = await run('search_articles_by_situation', { query });
    expect(calls[0]).toMatchObject({ endpoint: 'lawSearch.do', target: 'aiSearch', query });
    expect(r).toMatchObject({ ok: true, total: 5, from: expect.stringContaining('법제처'),
      notice: '법제처 검색이 고른 조문이라 질문에 맞는 조문이 아닐 수 있습니다. get_law_articles 로 원문과 시행일을 확인하세요.' });
    expect(r.articles[0]).toEqual({ law: '근로기준법', lawId: '001872', mst: '285279', article: '제60조',
      articleText: fix('aiSearch-search.json').aiSearch.법령조문[0].조문내용, effective: '2026-10-08', ministry: '고용노동부' });
    expect(r.articles[2].article).toBe('제7조의2');
    expect(await run('search_articles_by_situation', { query: '없는 조문' })).toMatchObject({ ok: true, total: 0, articles: [], notice: expect.any(String) });
  });

  it.each(['900101-1234568', '900101\t1234568', '900101\n1234568'])('주민번호 모양이 든 질문은 조회 전에 멈춘다 (%#)', async (number) => {
    const r = await run('search_articles_by_situation', { query: `휴가 ${number} 질문` });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('주민등록번호') });
    expect(calls).toHaveLength(0);
  });

  it('OC 가 없으면 LAW_OC 를 알려 주고 부르지 않는다', async () => {
    delete process.env.LAW_OC;
    vi.spyOn(os, 'homedir').mockReturnValue(tmp); // ~/.claude/.env 도 읽지 않게
    const r = await run('search_laws', { query: '근로기준법' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/LAW_OC/);
    expect(calls.length).toBe(0);
  });

  it('법제처가 OC 를 거절하면 그 문구를 오류로', async () => {
    process.env.LAW_OC = 'other-synthetic-oc';
    const t = reg().find((x) => x.name === 'search_laws')!;
    const out = JSON.parse((await t.handler({ query: '근로기준법' })).content[0].text);
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/사용자 정보 검증에 실패/);
  });
});
