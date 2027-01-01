import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NEW_YEAR_AREA_LABEL, NEW_YEAR_EDITIONS, newYearEdition } from '@/content/laws-newyear';
import { SITE_URL } from '@/lib/constants';
import { fmtDate, type LawIndex } from '@/lib/laws/format';
import { buildNewYear, institutionGuide, newYearDescription, newYearGuides, newYearPayroll, payrollGuide, type NewYearModel } from '@/lib/laws/newyear';
import { noticeNumbers, PRENOTICE_CAUTION, longDate, prenoticeGuide, prenoticesChecked, prenoticesFor, prenoticeStatus, type Prenotice } from '@/lib/laws/prenotices';
import NewYearClient from './NewYearClient';
import '../laws.css';

type Props = { params: Promise<{ year: string }> };

export const dynamicParams = false;
// 261230 마케팅 — 소개·설명 문구가 1월 1일(한국 시간)에 바뀌므로 미리 만든 화면을 10분마다 다시 만든다.
export const revalidate = 600;

export function generateStaticParams() {
  return NEW_YEAR_EDITIONS.map(({ year }) => ({ year: String(year) }));
}

async function getEdition({ params }: Props) {
  const { year } = await params;
  const edition = newYearEdition(Number(year));
  if (!edition || String(edition.year) !== year) notFound();
  return edition;
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { year } = await getEdition(props);
  const title = `${year}년 새해 달라지는 노동관계법령 | 일의 무늬`;
  const description = newYearDescription(year);
  const url = `${SITE_URL}/laws/${year}`;
  const image = SITE_URL + '/og/laws';
  return {
    title, description, alternates: { canonical: url },
    openGraph: { title, description, url, type: 'website', locale: 'ko_KR',
      images: [{ url: image, width: 1200, height: 630, alt: title }] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

function EventList({ title, events }: { title: string; events: NewYearModel['others'] }) {
  return (
    <details className="ny-details">
      <summary>{title}</summary>
      {events.length === 0 && <p>해당하는 개정이 없습니다.</p>}
      {events.map(e => (
        <a className="ny-event" key={e.id} href={`/laws?view=all&event=${encodeURIComponent(e.id)}`}>
          <span>{fmtDate(e.date)}</span>
          <strong>{e.law}</strong>
          <span>{e.headline}</span>
        </a>
      ))}
    </details>
  );
}

function PrenoticeList({ items }: { items: Prenotice[] }) {
  return (
    <section id="prenotices" className="ny-prenotices" aria-labelledby="ny-prenotices-title">
      <h2 id="ny-prenotices-title">하위법령 예고 현황</h2>
      <p className="ny-pending"><b>확정 전</b> {longDate(prenoticesChecked(items))}에 확인한 정부 예고안입니다. {PRENOTICE_CAUTION}</p>
      <ul>
        {items.map(item => (
          <li key={item.id} id={`prenotice-${item.id}`}>
            <h3>{item.title}</h3>
            <p>{item.proposal}</p>
            <p className="ny-notice">{noticeNumbers(item)} · {prenoticeStatus(item)} · 시행 예정: {item.effective} · 확인 {longDate(item.checked)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

type PayrollRows = ReturnType<typeof newYearPayroll>;

/** 화면 표의 값만 써서 한 문장으로 답한다(261227 마케팅). 새 숫자를 만들지 않는다 */
function payrollAnswer(year: number, rows: PayrollRows) {
  const settled = rows.filter(r => r.settled && r.total);
  const pending = rows.filter(r => !r.settled);
  const share = (r: PayrollRows[number]) => r.employee && r.employee.endsWith('%') ? `(근로자 ${r.employee})` : '';
  const lines = settled.map(r => `${r.label}은 ${r.total}${r.monthly ? `, ${r.monthly}` : share(r)}입니다.`);
  if (pending.length) lines.push(`${pending.map(r => r.label).join(', ')}은 아직 확정 전입니다.`);
  return lines.length ? `${year}년 1월 1일 기준 ${lines.join(' ')}` : '';
}

/** FAQ 구조화 데이터 — 화면에 보이는 표와 카드 글만 옮긴다 */
function faqJsonLd(year: number, rows: PayrollRows, items: NewYearModel['items']) {
  const payroll = rows.filter(r => r.settled && r.total).map(r => ({
    '@type': 'Question',
    name: `${year}년 ${r.label}, 얼마인가요?`,
    acceptedAnswer: {
      '@type': 'Answer',
      text: [
        `${year}년 ${r.label}: ${r.total}${r.monthly ? `(${r.monthly})` : ''}.`,
        r.employee && r.employee !== '해당 없음' ? `근로자 몫: ${r.employee}${r.multiplier ? `(${r.multiplier})` : ''}.` : '',
        r.note ? `${r.note}.` : '',
      ].filter(Boolean).join(' '),
    },
  }));
  const cards = items.map(item => ({
    '@type': 'Question',
    name: `${year}년 바뀌는 것: ${item.title}`,
    acceptedAnswer: {
      '@type': 'Answer',
      text: [...item.points, ...(item.detailGuide?.rows.map(row => row.join(': ')) ?? []), ...(item.pending ? [`하위법령 확정 전: ${item.pending}`] : []), `해당: ${item.who}.`, `할 일: ${item.action}`].join(' '),
    },
  }));
  const mainEntity = [...payroll, ...cards];
  return mainEntity.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity } : null;
}

function PayrollTable({ year, rows, linked }: { year: number; rows: ReturnType<typeof newYearPayroll>; linked: Set<string> }) {
  return (
    <section id="payroll" className="ny-payroll" aria-labelledby="ny-payroll-title">
      <h2 id="ny-payroll-title">{year}년 1월 급여에 쓸 숫자</h2>
      {payrollAnswer(year, rows) && <p className="ny-payroll-answer">{payrollAnswer(year, rows)}</p>}
      <table>
        <thead><tr><th scope="col">항목</th><th scope="col">{year}년 값</th><th scope="col">근로자 몫</th></tr></thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.label}>
              <th scope="row">{row.label}{row.note && <small>{row.note}</small>}</th>
              <td>
                {row.settled ? <>{row.total}{row.monthly && <small>{row.monthly}</small>}</> : <>
                  <span className="ny-unsettled">확정 전</span>{' '}
                  {row.previous && <small>{year - 1}년 {row.previous.total}</small>}
                  {row.prenotice && linked.has(row.prenotice) && <a href={`#prenotice-${row.prenotice}`}>예고안 보기</a>}
                </>}
              </td>
              <td>
                {row.employee ?? (row.previous ? <small>{year - 1}년 {row.previous.employee}</small> : null)}
                {row.multiplier && <small>({row.multiplier})</small>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>확정 전인 요율은 공포나 고시를 확인한 뒤 급여에 쓰세요.</p>
      {/* 새해 법령 페이지 독자를 계산기로 잇는다(261224 마케팅). 법령 문장·숫자는 건드리지 않는다 */}
      <p className="ny-payroll-tools">
        직원 한 명의 1월 급여로 바로 맞춰 보기:{' '}
        <a href="/tools/min-wage">최저임금 확인 계산기</a>{' · '}
        <a href="/tools/take-home-pay">실수령액 계산기</a>
      </p>
    </section>
  );
}

export default async function NewYearPage(props: Props) {
  const edition = await getEdition(props);
  const { year, checked, notIncluded } = edition;
  const index = JSON.parse(readFileSync(path.join(process.cwd(), 'public/data/laws/index.json'), 'utf8')) as LawIndex;
  const { rates, items, others, recap, counts, warnings } = buildNewYear(edition, index);
  for (const warning of warnings) console.warn(`/laws/${year}: ${warning}`);

  // Keep article changes and rule details out of the client payload.
  const prenotices = prenoticesFor(year);
  const linked = new Set(prenotices.map(p => p.id));
  const cards = items.map(item => ({
    ...item,
    prenotice: item.prenotice && linked.has(item.prenotice) ? item.prenotice : undefined,
    events: item.events.map(({ id, law, lawKind, date, promulgations }) => ({ id, law, lawKind, date, promulgations })),
  }));
  const eventRow = ({ id, law, date, headline }: NewYearModel['others'][number]) => ({ id, law, date, headline });
  const model = { rates, items: cards, others: others.map(eventRow), recap: recap.map(eventRow), warnings,
    guides: newYearGuides(edition, { items, rates }), prenotices: prenoticeGuide(year),
    brief: edition.brief, payroll: payrollGuide(edition), institution: institutionGuide(edition, { items, rates }) };
  const payroll = newYearPayroll(edition);
  const faq = faqJsonLd(year, payroll, items);
  return (
    <div className="lr">
      {faq && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faq).replace(/</g, '\\u003c') }} />}
      <div className="lr-wrap ny-wrap">
        <NewYearClient year={year} description={newYearDescription(year)} checked={checked} model={model} areaLabels={NEW_YEAR_AREA_LABEL}
          prenoticesChecked={prenoticesChecked(prenotices)}
          payroll={payroll.length > 0 && <PayrollTable year={year} rows={payroll} linked={linked} />}>
          <EventList title={`그 밖의 ${year}년 시행 개정 ${counts.others}건`} events={others} />
          <EventList title={`지난 하반기 다시 보기(${year - 1}년 7월~12월)`} events={recap} />
          {prenotices.length > 0 && <PrenoticeList items={prenotices} />}
          {notIncluded.length > 0 && (
            <section className="ny-exclusions">
              <h2>이 페이지에 싣지 않은 것</h2>
              <ul className="ny-points">{notIncluded.map(line => <li key={line}>{line}</li>)}</ul>
            </section>
          )}
        </NewYearClient>
      </div>
    </div>
  );
}
