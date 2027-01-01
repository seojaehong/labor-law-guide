import type { NewYearEdition, NewYearGuideSource, NewYearItem } from '@/content/laws-newyear';
import { rateOn, staleRateKeys } from '@/content/rates';
import { citation, headlineOf, todayKST, type LawEvent, type LawIndex } from './format';

/** 261230 마케팅 — 그해 1월 1일(한국 시간)부터는 「미리」를 뺀다. today 는 todayKST() 모양(YYYYMMDD) */
export const newYearDescription = (year: number, today: string = todayKST()) =>
  `${year}년에 시행되는 노동관계법령 개정 가운데 회사가 ${today < `${year}0101` ? '미리 ' : ''}챙길 것을 골랐습니다.`;

/** 근거는 카드의 이벤트이거나, 그해 1월 1일 전에 이미 시행된 이벤트여야 한다 */
function formatBasis(item: NewYearItem, year: number, resolve: (id: string) => LawEvent): string {
  if (!item.basis?.length) throw new Error(item.id + ': missing basis');
  const laws = new Map<string, string[]>();
  for (const { event, articles } of item.basis) {
    const source = resolve(event);
    if ((!item.events.includes(event) && source.date >= `${year}0101`) || !articles.length) throw new Error(item.id + ': invalid basis for ' + event);
    for (const article of articles) {
      if (!source.changes.some(change => change.article === article)) {
        throw new Error(item.id + ': unknown article ' + article + ' in ' + event);
      }
    }
    laws.set(source.law, [...(laws.get(source.law) ?? []), ...articles]);
  }
  const entries = [...laws];
  return entries.map(([law, articles], i) => {
    const label = i === 1 && law === entries[0][0] + ' 시행령' ? '같은 법 시행령' : law;
    return label + ' ' + articles.join('·');
  }).join(', ');
}

export function buildNewYear(edition: NewYearEdition, index: LawIndex) {
  const { year } = edition;
  const warnings: string[] = [];
  const rates = edition.rates.flatMap(({ key, format, label, note }) => {
    const read = (y: number) => {
      const date = `${y}-01-01`;
      const rate = rateOn(key, date);
      if (!rate) {
        warnings.push(`${date} ${key} (${label}) 값이 없습니다.`);
        return null;
      }
      const display = format === 'won'
        ? `${rate.value.toLocaleString('ko-KR')}원`
        : `${rate.value * 2 / 10_000}%`;
      return { display, basis: rate.basis };
    };
    const prior = read(year - 1);
    const previous = prior?.display ?? null;
    const rate = read(year);
    const current = rate?.display ?? null;
    return previous || current ? [{ label, note, previous, current, previousBasis: prior?.basis, basis: rate?.basis }] : [];
  });

  const byId = new Map(index.events.map(e => [e.id, e]));
  function resolve(id: string): LawEvent {
    const event = byId.get(id);
    if (!event) throw new Error(`/laws/${year}: unknown event ${id}`);
    return event;
  }
  function within(from: string, to: string) {
    return (id: string): LawEvent => {
      const event = resolve(id);
      if (event.date < from || event.date > to) throw new Error(`/laws/${year}: ${id} is outside ${from}~${to}`);
      return event;
    };
  }
  const items = edition.items.map(item => {
    const events = item.events.map(within(`${year}0101`, `${year}1231`));
    if (!events.length) throw new Error(`/laws/${year}: no events for ${item.id}`);
    return { ...item, basisText: formatBasis(item, year, resolve), events, date: events[0].date };
  }).sort(byDate);
  const used = new Set(edition.items.flatMap(i => i.events));
  const inYear = index.events.filter(e => e.date >= `${year}0101` && e.date <= `${year}1231`);
  const levels = { 법률: 0, 시행령: 1, 시행규칙: 2 };
  const others = inYear.filter(e => !used.has(e.id))
    .sort((a, b) => levels[a.level] - levels[b.level] || byDate(a, b) || a.law.localeCompare(b.law, 'ko'))
    .map(withHeadline);
  const recap = edition.recap.map(within(`${year - 1}0701`, `${year - 1}1231`)).sort(byDate).map(withHeadline);
  const counts = { items: items.length, others: others.length, total: inYear.length };
  return { rates, items, others, recap, counts, warnings };
}

/** 월 환산 기준 — 주 40시간에 유급 주휴시간을 더한 209시간 */
const MONTHLY_HOURS = 209;

/** 「1월 급여에 쓸 숫자」 — 그해 값을 확인하지 못한 줄은 전년 값과 함께 「확정 전」으로 둔다 */
export function newYearPayroll({ year, payroll = [] }: NewYearEdition) {
  const date = `${year}-01-01`;
  const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
  const percent = (perMillion: number) => `${perMillion / 10_000}%`;
  return payroll.map(({ label, key, format, employee, note, prenotice, ofHealth }) => {
    const rate = key && rateOn(key, date);
    const settled = !!rate && !staleRateKeys([key], date).length;
    const before = key && rateOn(key, `${year - 1}-12-31`);
    const show = (value: number) => format === 'won'
      ? { total: won(value), monthly: `월 ${won(value * MONTHLY_HOURS)}(주 40시간, ${MONTHLY_HOURS}시간)`, employee: null }
      : { total: percent(value * 2), employee: percent(value) };
    // 근로자 몫 비율을 건강보험료에 곱하는 일이 없게, 실제로 곱할 비율을 옆에 적는다
    const multiplier = (at: string) => {
      // 소득 대비 요율만 갱신되고 이 비율은 아직이면 적지 않는다(두 해의 값이 한 칸에 섞인다)
      const r = ofHealth && !staleRateKeys([ofHealth], at).length && rateOn(ofHealth, at);
      return r ? `${settled ? '' : `${year - 1}년 `}건강보험료의 ${percent(r.value)}` : undefined;
    };
    const current = settled ? show(rate.value) : null;
    return {
      label, note, settled,
      total: current?.total ?? null,
      monthly: current?.monthly,
      employee: employee ?? current?.employee ?? null,
      multiplier: multiplier(settled ? date : `${year - 1}-12-31`),
      previous: !settled && before ? show(before.value) : null,
      prenotice: settled ? undefined : prenotice,
    };
  });
}

/** PT 표 한 장(빈칸을 모두 채운 것) */
export type NewYearGuide = NewYearGuideSource;

/** 표 칸의 {카드 id}·{장부 키} 를 시행일과 숫자로 채운다. 모르는 이름이면 멈춘다 — 날짜가 빠진 표를 내보내지 않는다 */
export function newYearGuides(edition: NewYearEdition, source: GuideInput): NewYearGuide[] {
  return fillGuides(edition, [...(edition.guides ?? []), ...edition.items.flatMap(item => item.detailGuide ? [item.detailGuide] : [])], source);
}

/** PT 에만 싣는 「공공기관과 대기업이 따로 볼 것」 */
export function institutionGuide(edition: NewYearEdition, source: GuideInput): NewYearGuide | undefined {
  return edition.institution && fillGuides(edition, [edition.institution], source)[0];
}

/** 화면의 「1월 급여에 쓸 숫자」를 PT 표로 옮긴다. 확정 전인 줄은 예고안 숫자 대신 전년 값을 적는다 */
export function payrollGuide(edition: NewYearEdition): NewYearGuide | undefined {
  const rows = newYearPayroll(edition);
  if (!rows.length) return undefined;
  const { year } = edition;
  return {
    id: 'payroll',
    title: `${year}년 1월 급여에 쓸 숫자`,
    lead: '회사와 근로자가 함께 내는 보험료율은 두 몫을 더한 값입니다.',
    head: ['항목', `${year}년 값`, '근로자 몫', '알아둘 것'],
    ratio: [19, 35, 19, 27],
    rows: rows.map(({ label, note, settled, total, monthly, employee, multiplier, previous }) => [
      label,
      settled ? [total, monthly].filter(Boolean).join('\n') : ['확정 전', previous && `${year - 1}년 ${previous.total}`].filter(Boolean).join('\n'),
      (employee ?? (previous ? `확정 전\n${year - 1}년 ${previous.employee}` : '확정 전')) + (multiplier ? `\n(${multiplier})` : ''),
      note ?? '',
    ]),
    note: '확정 전인 요율은 공포나 고시를 확인한 뒤 급여에 쓰세요. 예고안은 「하위법령 예고 현황」에 있습니다.',
  };
}

type GuideInput = Pick<NewYearModel, 'rates'> & { items: { id: string; date: string }[] };

function fillGuides(edition: NewYearEdition, guides: NewYearGuideSource[], { items, rates }: GuideInput): NewYearGuide[] {
  // 월과 일 사이는 줄이 갈라지지 않는 빈칸(U+00A0)
  const values = new Map(items.map(({ id, date }) => [id, `${Number(date.slice(4, 6))}.\u00a0${Number(date.slice(6))}.`]));
  for (const { key, label } of edition.rates) {
    const current = rates.find(r => r.label === label)?.current;
    if (current) values.set(key, current);
  }
  const fill = (text: string) => text.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const value = values.get(name);
    if (!value) throw new Error(`/laws/${edition.year}: unknown guide value ${name}`);
    return value;
  });
  return guides.map(guide => {
    if (guide.ratio.length !== guide.head.length || guide.rows.some(row => row.length !== guide.head.length)) {
      throw new Error(`/laws/${edition.year}: guide ${guide.id} columns do not match`);
    }
    return { ...guide, rows: guide.rows.map(row => row.map(fill)) };
  });
}

function byDate(a: { date: string }, b: { date: string }) {
  return a.date.localeCompare(b.date);
}

function withHeadline(event: LawEvent) {
  return { ...event, headline: headlineOf(event) };
}

export type NewYearModel = ReturnType<typeof buildNewYear>;

export type NewYearCard = Omit<NewYearModel['items'][number], 'events'> & {
  events: Pick<LawEvent, 'id' | 'law' | 'lawKind' | 'date' | 'promulgations'>[];
};

export function termsLine(terms: [string, string][]): string {
  return `낱말 풀이: ${terms.map(([word, plain]) => `${word} — ${plain}`).join(' · ')}`;
}

export function copyNewYear(items: NewYearCard[]): string {
  return items.map(item => [
    item.title,
    ...item.points.map(point => `• ${point}`),
    ...(item.detailGuide ? [item.detailGuide.title, item.detailGuide.lead, ...item.detailGuide.rows.map(row => row.join(': ')), item.detailGuide.note ?? ''] : []),
    ...(item.detailSources ?? []).map(source => `${source.label}: ${source.url}`),
    `해당: ${item.who}`,
    `할 일: ${item.action}`,
    ...(item.pending ? [`하위법령 확정 전: ${item.pending}`] : []),
    ...(item.terms?.length ? [termsLine(item.terms)] : []),
    '근거 조문: ' + item.basisText,
    ...item.events.map(e => citation(e.law, e.promulgations[0], e.date, e.lawKind)),
  ].join('\n')).join('\n\n');
}
