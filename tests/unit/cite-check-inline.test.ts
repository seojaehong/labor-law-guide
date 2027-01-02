// 본문 괄호 인용 대조(261219) — 서면처럼 「…라고 하였습니다(대법원 … 선고 … 판결)」로 적은 인용도 읽는다.
// 합성 판결문·합성 인용 — 실제 사건이 아니다(사건 연도 2090년대).
import { describe, expect, it, vi } from 'vitest';
import { CASE, checkCitations, listCitedCases, parseInlineCitations, siteFetchBody, VERDICT } from '../../tools/k-labor/lib/cite-check.mjs';

const BODY_1 = [
  '【이 유】',
  '피징계자에게 징계사유가 있어 징계처분을 하는 경우 어떠한 처분을 할 것인가는 징계권자의 재량에 맡겨진 것이다.',
  '해고가 정당하려면 사회통념상 고용관계를 계속할 수 없을 정도로 근로자에게 책임 있는 사유가 있어야 한다.',
].join('\n');
const BODY_2 = '근로자가 무단결근을 반복한 것은 근로계약상 의무를 저버린 것이다.';

const DOC = [
  '1. 징계양정',
  '대법원은 “피징계자에게 징계사유가 있어 징계처분을 하는 경우 어떠한 처분을 할 것인가는 징계권자의 재량에 맡겨진 것이다.”라고 판시하였습니다(대법원 2099. 1. 9. 선고 2099다1 판결).',
  '나아가 해고가 정당하려면 사회통념상 고용관계를 계속할 수 없을 정도로 근로자에게 책임 있는 사유가 있어야 합니다(대법원 2099. 1. 9. 선고 2099다1 판결, 서울고등법원 2097. 3. 1. 선고 2096누22 판결 등 참조).',
  '대법원 2095. 2. 2. 선고 2094다33 판결은 "근로자가 무단결근을 반복한 것은 근로계약상 의무를 저버린 것이다"라고 보았습니다.',
  '피신청인은 신청인이 지각을 여러 번 하였다는 점을 들어 징계가 무겁지 않다고 주장합니다(대법원 2093. 3. 3. 선고 2092다55 판결).',
  '초심 판정도 같습니다(중앙노동위원회 2096. 4. 4. 중앙2096부해44 판정).',
].join('\n');

const fetchBody = vi.fn(async (...a: [court: string, no: string, o?: { date?: string | null }]) => {
  const no = a[1];
  if (no === '2099다1') return { court: '대법원', date: '2099-01-09', text: BODY_1, source: '법제처' };
  if (no === '2094다33') return { court: '대법원', date: '2095-02-02', text: BODY_2, source: '법제처' };
  if (no === '2092다55') return { court: '대법원', date: '2093-03-03', text: BODY_1, source: '법제처' };
  return null;
});

describe('본문 인용 읽기', () => {
  it('괄호 인용의 법원·선고일·사건번호와 그 앞 문장을 읽는다 — 따옴표가 있으면 따옴표 안만 조각으로 본다', () => {
    const c = parseInlineCitations(DOC);
    expect(c.map((x) => [x.line, x.court, x.caseNo, x.date])).toEqual([
      [2, '대법원', '2099다1', '2099-01-09'],
      [3, '대법원', '2099다1', '2099-01-09'],
      [4, '대법원', '2094다33', '2095-02-02'],
      [5, '대법원', '2092다55', '2093-03-03'],
      [6, '중앙노동위원회', '중앙2096부해44', '2096-04-04'],
    ]);
    expect(c[0]).toMatchObject({ quoted: true, pieces: ['피징계자에게 징계사유가 있어 징계처분을 하는 경우 어떠한 처분을 할 것인가는 징계권자의 재량에 맡겨진 것이다.'] });
  });

  it('한 괄호의 여러 사건은 한 묶음이고, 「나아가」·「합니다」 같은 앞뒤 말은 조각에서 뺀다', () => {
    const c = parseInlineCitations(DOC)[1];
    expect(c.caseNos).toEqual(['2099다1', '2096누22']);
    expect(c.cases[1]).toEqual({ court: '서울고등법원', caseNo: '2096누22', date: '2097-03-01' });
    expect(c.quoted).toBe(false);
    expect(c.pieces[0]).toMatch(/^해고가 정당하려면/);
    expect(c.pieces[0]).not.toMatch(/합니다/);
  });

  it('인용이 문장 머리에 오면(「… 판결은 "…"라고」) 뒤의 따옴표 글을 조각으로 본다', () => {
    expect(parseInlineCitations(DOC)[2]).toMatchObject({ quoted: true, pieces: ['근로자가 무단결근을 반복한 것은 근로계약상 의무를 저버린 것이다'] });
  });

  it('선고일 없이 적은 인용·결정(자)도 읽는다', () => {
    const c = parseInlineCitations('같은 취지입니다(대법원 2091다7 판결; 대법원 2090. 5. 6.자 2090마8 결정).');
    expect(c).toHaveLength(1);
    expect(c[0].cases).toEqual([
      { court: '대법원', caseNo: '2091다7', date: null },
      { court: '대법원', caseNo: '2090마8', date: '2090-05-06' },
    ]);
  });

  it('[관련 판결] 블록의 머리줄·인용 줄은 본문 인용으로 다시 세지 않는다', () => {
    const doc = '> [관련 판결] 대법원 2099. 1. 9. 선고 2099다1 판결\n> 피징계자에게 징계사유가 있어 (대법원 2088다1 판결 참조) 징계처분을 하는 경우';
    expect(parseInlineCitations(doc)).toEqual([]);
    expect(listCitedCases(doc)).toEqual([{ court: '대법원', caseNo: '2099다1', date: '2099-01-09' }]);
  });

  it('PDF 에서 옮긴 글처럼 문장 중간 줄바꿈은 잇고, 제목 줄·목록 머리에서는 끊는다', () => {
    const doc = [
      '2. 해고의 정당성',
      '해고가 정당하려면 사회통념상 고용관계를 계속할 수 없을 정도로',
      '근로자에게 책임 있는 사유가 있어야 합니다(대법원 2099. 1. 9. 선고 2099다1 판결).',
    ].join('\n');
    expect(parseInlineCitations(doc)[0].pieces).toEqual(['해고가 정당하려면 사회통념상 고용관계를 계속할 수 없을 정도로\n근로자에게 책임 있는 사유가 있어야']);
  });

  it('따옴표 안에 짝이 안 맞는 따옴표가 있어도 바깥 따옴표 글을 조각으로 본다', () => {
    const c = parseInlineCitations('대법원은 “시행령 제6조는 통상임금을 "정기적이고 일률적으로 지급하는 임금으로 정하고 있다”라고 보았습니다(대법원 2099다1 판결).');
    expect(c[0]).toMatchObject({ quoted: true, pieces: ['시행령 제6조는 통상임금을 "정기적이고 일률적으로 지급하는 임금으로 정하고 있다'] });
  });

  it('법원 이름이 없으면 인용으로 보지 않는다', () => {
    expect(parseInlineCitations('계약 번호 2024가1234 와 2023다5 를 적었다.')).toEqual([]);
  });
});

describe('본문 인용 대조', () => {
  it('따옴표 인용은 일치, 풀어 쓴 문장도 판결 글과 같으면 일치로 센다', async () => {
    const r = await checkCitations(DOC, { fetchBody });
    const inline = r.rows.filter((x) => x.kind === 'inline');
    expect(inline.map((x) => [x.line, x.verdict])).toEqual([
      [2, VERDICT.SAME],
      [3, VERDICT.SAME],
      [4, VERDICT.SAME],
      [5, VERDICT.PARAPHRASE],
    ]);
  });

  it('풀어 쓴 문장이 판결 글과 다르면 「불일치」가 아니라 「따옴표 없는 서술(대조 제외)」 — 따옴표 글이 다르면 불일치', async () => {
    const r = await checkCitations('그 판결은 "근로자가 지각을 한 번 한 것만으로 해고할 수는 없다"라고 하였습니다(대법원 2095. 2. 2. 선고 2094다33 판결).', { fetchBody });
    expect(r.rows[0]).toMatchObject({ kind: 'inline', verdict: VERDICT.DIFF, quoted: true });
    expect(r.counts[VERDICT.PARAPHRASE] ?? 0).toBe(0);
  });

  it('사건마다 법원·선고일을 맞춰 본다 — 선고일이 다르면 「선고일 다름」, 못 받으면 「전문 못 찾음」', async () => {
    const doc = '근로자가 무단결근을 반복한 것은 근로계약상 의무를 저버린 것입니다(대법원 2095. 2. 3. 선고 2094다33 판결). 같은 취지(서울고등법원 2097. 3. 1. 선고 2096누22 판결).';
    const r = await checkCitations(doc, { fetchBody });
    expect(r.caseChecks.map((c) => [c.caseNo, c.status, c.citedDate, c.foundDate])).toEqual([
      ['2094다33', CASE.DATE_DIFF, '2095-02-03', '2095-02-02'],
      ['2096누22', CASE.NOT_FOUND, '2097-03-01', null],
    ]);
    expect(r.caseCounts).toEqual({ [CASE.DATE_DIFF]: 1, [CASE.NOT_FOUND]: 1 });
    expect(JSON.stringify(r)).not.toMatch(/없는 판결|존재하지|검증 완료|적법/);
  });

  it('동일 사건번호라도 다른 인용일은 각각 확인하고 붙여 넣은 글의 서지정보는 확인하지 않는다', async () => {
    const doc = ['2099. 1. 9.', '2099. 1. 10.'].map(date => `“${BODY_1.split('\n')[1]}”라고 하였습니다(대법원 ${date} 선고 2099다1 판결).`).join('\n');
    expect(listCitedCases(doc).map(c => c.date)).toEqual(['2099-01-09', '2099-01-10']);
    const r = await checkCitations(doc, { fetchBody });
    expect(r.caseChecks.map(c => c.status)).toEqual([CASE.OK, CASE.DATE_DIFF]);
    const manual = await checkCitations(doc, { bodies: { '2099다1': BODY_1 } });
    expect(manual.caseChecks.map(c => c.status)).toEqual([CASE.UNVERIFIED, CASE.UNVERIFIED]);
    expect(manual.rows.every(row => row.verdict === VERDICT.SAME)).toBe(true);
    expect(manual.caseChecks.every(c => c.statusDetail?.includes('전문의 출처·법원·선고일은 확인하지 않았습니다'))).toBe(true);
  });

  it('같은 사건번호의 서로 다른 선고일별 전문을 각각 조회한다', async () => {
    const a = BODY_1.split('\n')[1];
    const b = BODY_2;
    const doc = `“${a}”라고 하였습니다(대법원 2099. 1. 9. 선고 2099다1 판결).\n“${b}”라고 하였습니다(대법원 2099. 1. 10. 선고 2099다1 판결).`;
    const provider = vi.fn(async (court: string, no: string, { date }: { date?: string | null } = {}) => ({
      court, date, text: date === '2099-01-09' ? a : b, source: '합성',
    }));
    const result = await checkCitations(doc, { fetchBody: provider });
    expect(provider.mock.calls.map(c => c[2]?.date)).toEqual(['2099-01-09', '2099-01-10']);
    expect(result.caseChecks.map(c => c.status)).toEqual([CASE.OK, CASE.OK]);
    expect(result.rows.map(r => r.verdict)).toEqual([VERDICT.SAME, VERDICT.SAME]);
  });

  it('다른 법원 판결만 있으면 대조하지 않고 따로 알린다', async () => {
    const r = await checkCitations('근로자가 무단결근을 반복한 것은 근로계약상 의무를 저버린 것입니다(대전고등법원 2095. 2. 2. 선고 2094나9 판결).', {
      fetchBody: async () => ({ court: '청주지방법원', date: '2095-02-02', text: BODY_2, source: '법제처' }),
    });
    expect(r.rows[0].verdict).toBe(VERDICT.OTHER_COURT);
    expect(r.caseChecks[0].status).toBe(CASE.OTHER_COURT);
  });

  it('사건마다 조회는 한 번 — 블록과 본문이 같은 사건을 인용해도 다시 부르지 않는다', async () => {
    fetchBody.mockClear();
    await checkCitations(`${DOC}\n\n> [관련 판결] 대법원 2099. 1. 9. 선고 2099다1 판결\n> 해고가 정당하려면 사회통념상 고용관계를 계속할 수 없을 정도`, { fetchBody });
    expect(fetchBody.mock.calls.filter((c) => c[1] === '2099다1')).toHaveLength(1);
    expect(fetchBody.mock.calls.find((c) => c[1] === '2099다1')?.[2]).toEqual({ date: '2099-01-09' });
  });

  it('조회가 실패하면 그 이유를 lookupError 로 돌려준다(전문 못 찾음과 함께)', async () => {
    const r = await checkCitations(DOC, { fetchBody: async () => { throw new Error('판례 전문 중계 응답 503'); } });
    expect(r.lookupError).toBe('판례 전문 중계 응답 503');
    expect(r.counts[VERDICT.NOT_FOUND]).toBeGreaterThan(0);
  });
});

describe('siteFetchBody — 키 없는 이용자용 사이트 중계', () => {
  it('사건번호·법원·선고일만 보내고 받은 전문을 돌려준다', async () => {
    const calls: string[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (u: URL) => {
      calls.push(String(u));
      return new Response(JSON.stringify({ ok: true, found: true, court: '대법원', date: '2099-01-09', text: BODY_1, source: '법제처' }), { status: 200 });
    }) as typeof fetch;
    try {
      const got = await siteFetchBody('https://example.test/')('대법원', '2099다1', { date: '2099-01-09' });
      expect(got).toEqual({ court: '대법원', date: '2099-01-09', text: BODY_1, source: '법제처' });
      const u = new URL(calls[0]);
      expect(u.pathname).toBe('/api/tools/precedent');
      expect(Object.fromEntries(u.searchParams)).toEqual({ caseNo: '2099다1', court: '대법원', date: '2099-01-09' });
    } finally {
      globalThis.fetch = orig;
    }
  });

  it('사이트가 조회를 못 하면 그 문구로 던진다', async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: false, message: '이 서버에는 법제처 조회가 설정되지 않았습니다.' }), { status: 503 })) as typeof fetch;
    try {
      await expect(siteFetchBody('https://example.test')('대법원', '2099다1')).rejects.toThrow('설정되지 않았습니다');
    } finally {
      globalThis.fetch = orig;
    }
  });
});
