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
function routeFixture(u: URL): unknown {
  const p = Object.fromEntries(u.searchParams);
  calls.push(p);
  if (p.OC !== SYN_OC) return fix('../drf/auth-fail.json');
  const svc = u.pathname.endsWith('lawService.do');
  switch (p.target) {
    case 'law': return fix('law-search.json');
    case 'licbyl': return fix('licbyl-search.json');
    case 'lsJoHstInf': return fix('johst-001872-006000.json');
    case 'prec': return svc ? (p.ID === '608505' ? fix('prec-608505.json') : fix('not-found.json')) : fix('prec-search.json');
    case 'moelCgmExpc': return svc ? fix('moel-15234.json') : fix('moel-search.json');
    case 'expc': return svc ? fix('expc-325381.json') : fix('expc-search.json');
    // get_law_articles — 시행일 판 목록·판 본문(tests/fixtures/laws/drf). 900001 은 smoke 와 같이 2027. 1. 1. 본문을 쓴다
    case 'eflaw': {
      if (!svc) return (p.query ?? '').includes('근로기준법') ? fix('../drf/search-lsa.json') : { LawSearch: { totalCnt: '0' } };
      if (p.ID) return p.ID === '001872' ? fix(idBody) : {};
      const files: Record<string, string> = { '285279-20261208': 'law-285279-20261208.json', '285279-20270101': 'law-285279-20270101.json', '900001-20270101': 'law-900001-20270101.json' };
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
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'k-labor-law-'));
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
    const stop = await run('check_citations', { text: `${doc}\n900101-1234567` });
    expect(stop.ok).toBe(false);
    const none = await run('check_citations', { text: '판례 블록이 없는 글' });
    expect(none.ok).toBe(false);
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

  it('verify_law_citations — 조문 인용을 원문과 대조(실존·삭제·항·호·숫자), 법제처에는 법령명만 보낸다', async () => {
    const doc = [
      '근로기준법 제60조제1항에 따라 1년간 80퍼센트 이상 출근한 근로자에게 15일의 유급휴가를 준다.',
      '같은 법 제54조 제1항은 근로시간이 4시간이면 30분 이상의 휴게를 주도록 한다.',
      '「근로기준법」 제43조의6에 따라 자료를 요청한다.',
      '근로기준법 제116조 제1항에 따라 1천만원 이하의 과태료를 부과한다.',
      '근로기준법 제60조 제1항에 따라 20일의 유급휴가를 준다.',
      '근로기준법 제102조에 따른다.',
      '근로기준법 제60조 제3항에 따른다.',
      '근로기준법 제60조 제9항에 따른다.',
      '근로기준법 제116조 제2항 제9호를 위반한 자.',
      '근로기준법 제200조에 따른다.',
      '없는특별법 제3조에 따른다.',
      '「근로감독관 집무규정」 제68조에 따른다.',
    ].join('\n');
    const r = await run('verify_law_citations', { text: doc, asOf: '2026-12-10' });
    expect(r.ok).toBe(true);
    const v = r.rows.map((x: { citation: string; verdict: string }) => `${x.citation} → ${x.verdict}`);
    expect(v).toEqual([
      '근로기준법 제60조 제1항 → 일치',
      '근로기준법 제54조 제1항 → 일치',
      '근로기준법 제43조의6 → 일치',
      '근로기준법 제116조 제1항 → 일치',
      '근로기준법 제60조 제1항 → 숫자 원문에 없음',
      '근로기준법 제102조 → 삭제된 조문',
      '근로기준법 제60조 제3항 → 삭제된 항',
      '근로기준법 제60조 제9항 → 항 없음',
      '근로기준법 제116조 제2항 제9호 → 호 없음',
      '근로기준법 제200조 → 조문 없음',
      '없는특별법 제3조 → 법령 없음',
      '근로감독관 집무규정 제68조 → 대조 대상 아님',
    ]);
    expect(r.rows[4].numbers).toEqual(['20일']);
    expect(r.summary).toMatchObject({ total: 12, ok: 4, blocking: 6, warning: 1, unverified: 0, skipped: 1 });
    expect(r.version['근로기준법']).toMatchObject({ mst: '285279', effective: '2026-12-08' });
    // 문서 글은 법제처로 나가지 않는다 — 법령명 질의뿐
    expect(JSON.stringify(calls)).not.toMatch(/유급휴가|휴게|과태료|자료를 요청/);
    // 주민번호 모양이 있으면 멈춘다(로컬 처리여도 같은 규칙)
    expect((await run('verify_law_citations', { text: `${doc}\n900101-1234567` })).ok).toBe(false);
    // 인용이 없으면 ok·빈 목록
    expect(await run('verify_law_citations', { text: '인용 없는 글', asOf: '2026-12-10' })).toMatchObject({ ok: true, rows: [] });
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

  it('등록 이름 = lawTools 9개, 전부 읽기 전용·외부 조회 표시, 원격판에 없음', () => {
    const t = reg();
    expect(t.map((x) => x.name)).toEqual(lawTools);
    expect(lawTools.length).toBe(10);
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

  it('주민번호 모양 입력은 법제처에 보내지 않는다', async () => {
    const r = await run('search_precedents', { query: '900101-1234568 해고' });
    expect(r.ok).toBe(false);
    expect(calls.length).toBe(0);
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
