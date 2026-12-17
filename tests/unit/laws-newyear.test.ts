import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { NEW_YEAR_EDITIONS, type NewYearEdition } from '@/content/laws-newyear';
import { citation, headlineOf, type LawEvent, type LawIndex } from '@/lib/laws/format';
import { buildNewYear, copyNewYear, termsLine } from '@/lib/laws/newyear';
import { bannedHits } from '@/lib/tool-kit/banned';

const edition: NewYearEdition = {
  year: 2027, checked: '2026-12-15',
  rates: [
    { key: 'minWageHourly', label: '시간급', format: 'won', note: '한 시간 기준' },
    { key: 'npsEmployeePerMillion', label: '보험료율', format: 'perMillionToPercentTotal', note: '양쪽 합계' },
  ],
  items: [], recap: [], notIncluded: [],
};
const index: LawIndex = {
  generated: '2026-12-15', since: '', source: '', scopeNote: '', lawCount: 0,
  art93: {}, laws: [], groups: [], subCount: 0, events: [],
};

describe('buildNewYear', () => {
  it('compares January wages and combined contributions with the previous January', () => {
    expect(buildNewYear(edition, index).rates).toMatchObject([
      { previous: '10,320원', current: '10,700원' },
      { previous: '9.5%', current: '10%' },
    ]);
  });
});

it('omits missing cells and empty cards, warning for each missing date', () => {
  const rates = edition.rates.slice(0, 1);
  const partial = buildNewYear({ ...edition, year: 2026, rates }, index);
  expect(partial.rates).toMatchObject([{ previous: null, current: '10,320원' }]);
  expect(partial.warnings).toEqual([expect.stringContaining('2025-01-01')]);
  const missing = buildNewYear({ ...edition, year: 2024, rates }, index);
  expect(missing.rates).toEqual([]);
  expect(missing.warnings).toHaveLength(2);
});

function event(law: string, date: string, level: LawEvent['level'] = '법률'): LawEvent {
  return {
    id: `${law}-${date}`, lawId: law, law, short: law, group: law, level, lawKind: level, scope: null, date,
    promulgations: [{ no: '1', date: '20260601', kind: '개정', mst: '123' }], kinds: [],
    cause: null, headline: null, summary: '첫 문장입니다. 다음 문장입니다.',
    counts: { 신설: 0, 개정: 0, 삭제: 0 }, changes: [{ key: '1', article: '제1조', title: '', kind: '개정', rule: null }], rules: [],
  };
}
const jan = event('가법', '20270101');
const june = event('나법', '20270601');
const linked = event('가법 시행령', '20270201', '시행령');
const dec = event('다법', '20261231');
const july = event('라법', '20260701');
const fixture: NewYearEdition = {
  ...edition,
  items: [
    { id: 'late', area: 'leave', events: [june.id], basis: [{ event: june.id, articles: ['제1조'] }], title: '휴가 안내', points: ['신청서를 확인합니다.'], who: '신청자', action: '서식 확인' },
    { id: 'early', area: 'wage', events: [jan.id, linked.id], basis: [{ event: jan.id, articles: ['제1조'] }], title: '임금 안내', points: ['기준을 확인합니다.'], who: '담당자', action: '대장 확인', pending: '세부 내용은 추후 안내합니다.' },
  ],
  recap: [dec.id, july.id],
};
const data: LawIndex = { ...index, events: [
  dec, july, june, linked, jan, event('바규칙', '20270101', '시행규칙'), event('다법', '20280101'),
  event('마법', '20271231'), event('가령', '20270301', '시행령'), event('다법', '20271231'), event('하법', '20270101'),
] };

it('orders cards by first event and recap by date, and counts unused events within the year', () => {
  const model = buildNewYear(fixture, data);
  expect(model.items.map(i => i.events)).toEqual([[jan, linked], [june]]);
  expect(model.recap.map(e => e.id)).toEqual([july.id, dec.id]);
  expect(model.others.map(e => e.law)).toEqual(['하법', '다법', '마법', '가령', '바규칙']);
  expect(model.others[0].headline).toBe('첫 문장입니다');
  expect(model.counts).toEqual({ items: 2, others: 5, total: 8 });
});

it.each(['items', 'recap'] as const)('rejects unknown event ids in %s', field => {
  const bad = field === 'items' ? { items: [{ ...fixture.items[0], events: [jan.id, 'missing'] }] } : { recap: ['missing'] };
  expect(() => buildNewYear({ ...fixture, ...bad }, data)).toThrow(/missing/);
});

it.each<[string, Partial<NewYearEdition>, RegExp]>([
  ['items', { items: [{ ...fixture.items[0], events: [dec.id] }] }, /2027/],
  ['recap', { recap: [jan.id] }, /2026/],
])('rejects %s events outside the edition period', (_field, bad, message) => {
  expect(() => buildNewYear({ ...fixture, ...bad }, data)).toThrow(message);
});

it('validates every published edition against the collected index and word list', () => {
  const real = JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex;
  for (const issue of NEW_YEAR_EDITIONS) {
    expect(buildNewYear(issue, real).items).toHaveLength(issue.items.length);
    const text = JSON.stringify(issue);
    expect(bannedHits(text)).toEqual([]);
    expect(text).not.toContain('적중률');
  }
});

it('checks every basis against its own event and rejects an unrelated article', () => {
  const real = JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex;
  const issue = NEW_YEAR_EDITIONS.find(e => e.year === 2027)!;
  expect(issue.items).toHaveLength(15);
  for (const item of issue.items) {
    expect(item.basis, item.id).toBeDefined();
    expect(item.basis.length).toBeGreaterThan(0);
    for (const { event, articles } of item.basis) {
      expect(item.events).toContain(event);
      expect(articles.length).toBeGreaterThan(0);
      const changes = real.events.find(e => e.id === event)!.changes;
      for (const article of articles) expect(changes.map(c => c.article), event).toContain(article);
    }
  }
  const bad = structuredClone(issue);
  bad.items[0].basis[0].articles[0] = '제999조';
  expect(() => buildNewYear(bad, real)).toThrow(/제999조/);
});

it('formats the same article references for the page and copies', () => {
  const real = JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex;
  const { items } = buildNewYear(NEW_YEAR_EDITIONS.find(e => e.year === 2027)!, real);
  const labels = new Map(items.map(item => [item.id, item.basisText]));
  expect(labels.get('risk-assessment-fine')).toBe('산업안전보건법 제175조, 같은 법 시행령 별표 35');
  expect(labels.get('annual-leave-hourly')).toBe('근로기준법 제60조·제61조, 가사근로자의 고용개선 등에 관한 법률 제6조');
  expect(labels.get('contract-wage-split')).toBe('근로기준법 제44조의4');
  for (const item of items) expect(copyNewYear([item])).toContain('근거 조문: ' + item.basisText);
});

it('preserves headline priority, cause, first sentence and truncation on /laws', () => {
  const caused = { ...jan, cause: '나법' };
  expect(headlineOf({ ...caused, headline: '제목' })).toBe('제목');
  expect(headlineOf(caused)).toBe('「나법」에 따라 함께 고쳐지는 조문');
  expect(headlineOf(jan)).toBe('첫 문장입니다');
  expect(headlineOf({ ...jan, summary: '가'.repeat(91) })).toBe('가'.repeat(88) + '…');
});

it('copies all cards with the same content and source tail as single copies', () => {
  const { items } = buildNewYear(fixture, data);
  const all = copyNewYear(items);
  expect(all).toBe(items.map(item => copyNewYear([item])).join('\n\n'));
  for (const item of items) {
    for (const line of [item.title, ...item.points, item.action, item.who]) expect(all).toContain(line);
    for (const e of item.events) expect(all).toContain(citation(e.law, e.promulgations[0], e.date, e.lawKind));
  }
  expect(all).toContain('세부 내용은 추후 안내합니다.');
  expect(all.endsWith(citation(june.law, june.promulgations[0], june.date))).toBe(true);
});

it('generates exactly the edition paths and rejects missing years', async () => {
  const route = await import('@/app/laws/[year]/page');
  expect(route.generateStaticParams()).toEqual(NEW_YEAR_EDITIONS.map(e => ({ year: String(e.year) })));
  await expect(route.default({ params: Promise.resolve({ year: 'invalid' }) })).rejects.toThrow(/404/);
  for (const { year } of NEW_YEAR_EDITIONS) {
    const meta = await route.generateMetadata({ params: Promise.resolve({ year: String(year) }) });
    expect(meta.title).toBe(`${year}년 새해 달라지는 노동관계법령 | 일의 무늬`);
    expect(meta.alternates?.canonical).toEqual(expect.stringContaining(`/laws/${year}`));
  }
});

it('labels subordinate legislation with its own promulgation type in copies', () => {
  const events = data.events.map(e => e === linked ? { ...e, lawKind: '대통령령' } : e);
  const text = copyNewYear(buildNewYear(fixture, { ...data, events }).items);
  expect(text).toContain('「가법 시행령」 대통령령 제1호');
});

// Static sitemap entries do not depend on the blog or news feeds.
vi.mock('@/lib/supabase-server', () => {
  const query = {
    select: () => query, order: () => query,
    range: () => ({ data: [], error: null }), limit: () => ({ data: [] }),
  };
  return { supabaseServer: { from: () => query } };
});

it('lists each edition once in the static sitemap chunk', async () => {
  const { GET } = await import('@/app/sitemap/[id]/route');
  const response = await GET(new Request('http://localhost/sitemap/0.xml'), { params: Promise.resolve({ id: '0.xml' }) });
  const xml = await response.text();
  const years = [...xml.matchAll(/\/laws\/(\d+)<\/loc>/g)].map(match => Number(match[1]));
  expect(years).toEqual(NEW_YEAR_EDITIONS.map(edition => edition.year));
});

it('낱말 풀이는 그 카드 글에 실제로 나오는 낱말만 풀고, 복사 글에 한 줄로 붙는다', () => {
  const real = NEW_YEAR_EDITIONS.find(e => e.year === 2027)!;
  const withTerms = real.items.filter(item => item.terms?.length);
  expect(withTerms.length).toBeGreaterThanOrEqual(5);
  for (const item of withTerms) {
    const body = [item.title, ...item.points, item.who, item.action, item.pending ?? ''].join('\n');
    for (const [word, plain] of item.terms!) {
      expect(body, `${item.id}: ${word}`).toContain(word);
      expect(plain.length).toBeGreaterThan(0);
    }
  }
  expect(termsLine([['도급인', '일을 맡기는 사업주'], ['계상', '미리 넣어 잡는 것']]))
    .toBe('낱말 풀이: 도급인 — 일을 맡기는 사업주 · 계상 — 미리 넣어 잡는 것');
  const { items } = buildNewYear({ ...fixture, items: fixture.items.map((item, i) => i === 0 ? { ...item, terms: [['기준', '정해 둔 잣대']] as [string, string][] } : item) }, data);
  const termed = items.find(i => i.id === fixture.items[0].id)!;
  expect(copyNewYear([termed])).toContain('낱말 풀이: 기준 — 정해 둔 잣대');
  expect(copyNewYear(items.filter(i => i !== termed))).not.toContain('낱말 풀이');
});
