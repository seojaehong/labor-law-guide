// 하위법령 예고 현황 — 데이터는 src/content/law-prenotices.json 한 파일이다. 확정 전 숫자는 여기와 PT 한 장에만 싣는다
// (카드 제목·본문·계산기에는 쓰지 않는다). 상태는 확인한 날(checked)을 기준으로만 말한다 — 오늘 날짜로 넘겨짚지 않는다.
import data from '@/content/law-prenotices.json';
import type { NewYearGuide } from './newyear';

export interface PrenoticeSource {
  ministry: string;
  /** 공고 번호 「2026-357」 */
  no: string;
  kind: string;
  decree: string;
  /** 법제처 법령ID — 공포 여부를 수집 데이터와 맞춰 볼 때 쓴다. 고시처럼 수집 대상이 아니면 빈 글자 */
  decreeId: string;
  from: string;
  /** 의견 마감일. 확인하지 못했으면 없다 */
  to?: string;
}

export interface Prenotice {
  id: string;
  title: string;
  proposal: string;
  effective: string;
  state: 'pending' | 'promulgated' | 'withdrawn';
  checked: string;
  notices: PrenoticeSource[];
  /** 공포를 찾았을 때 — 내용이 예고안과 같은지는 사람이 본다 */
  promulgated?: { no: string; date: string };
}

export const PRENOTICE_CAUTION = '확정될 때 바뀔 수 있으니 규정과 급여에 바로 쓰지 마세요.';

export function prenoticesFor(year: number): Prenotice[] {
  return data.year === year ? (data.items as Prenotice[]) : [];
}

const parts = (iso: string) => iso.split('-').map(Number);
export const longDate = (iso: string) => { const [y, m, d] = parts(iso); return `${y}. ${m}. ${d}.`; };

/** 「고용노동부 공고 제2026-451호·제2026-452호」 */
export function noticeNumbers({ notices }: Pick<Prenotice, 'notices'>): string {
  const byMinistry = new Map<string, string[]>();
  for (const n of notices) byMinistry.set(n.ministry, [...(byMinistry.get(n.ministry) ?? []), `제${n.no}호`]);
  return [...byMinistry].map(([ministry, list]) => `${ministry} 공고 ${list.join('·')}`).join(', ');
}

const lastDeadline = (p: Prenotice) => p.notices.map(n => n.to).filter((to): to is string => !!to).sort().at(-1);

/** 확인한 날 기준 상태 한 줄. 의견 마감은 날짜로만 적는다 — 「받는 중」이라고 쓰면 마감일이 지난 뒤 틀린 말이 된다 */
export function prenoticeStatus(p: Prenotice): string {
  if (p.state === 'withdrawn') return '예고 철회';
  if (p.state === 'promulgated') return `공포됨${p.promulgated ? `(${longDate(p.promulgated.date)})` : ''}. 확정 내용 확인 중`;
  const last = lastDeadline(p);
  // 고시는 공포가 아니라 고시로 확정된다
  const rules = p.notices.filter(n => n.kind === '행정예고').length;
  const before = !rules ? '공포 전' : rules === p.notices.length ? '고시 전' : '공포·고시 전';
  if (!last) return before;
  return `의견 마감일 ${longDate(last)}, ${before}`;
}

/** PT 칸은 좁아 같은 해 공고 번호를 줄여 적는다 — 「고용노동부 공고 제2026-451·452호」 */
function slideNumbers({ notices }: Prenotice): string {
  const [first] = notices;
  const sameSeries = notices.every(n => n.ministry === first.ministry && n.no.slice(0, 5) === first.no.slice(0, 5));
  return sameSeries ? `${first.ministry} 공고 제${first.no}${notices.slice(1).map(n => '·' + n.no.slice(5)).join('')}호` : noticeNumbers({ notices });
}

/** PT 칸은 좁고 장 전체가 「확정 전」이라 마감일만 적는다 */
function slideStatus(p: Prenotice): string {
  const last = lastDeadline(p);
  return p.state === 'pending' && last ? `의견 마감일 ${longDate(last)}` : prenoticeStatus(p);
}

/** 항목마다 확인한 날이 다르면 가장 이른 날 — 더 늦은 날로 말하지 않는다 */
export function prenoticesChecked(items: Prenotice[]): string {
  return items.map(p => p.checked).sort()[0] ?? '';
}

/** PT 「하위법령 예고 현황」 장 */
export function prenoticeGuide(year: number): NewYearGuide | undefined {
  const items = prenoticesFor(year);
  if (!items.length) return undefined;
  return {
    id: 'prenotices',
    title: '하위법령 예고 현황',
    lead: `${longDate(prenoticesChecked(items))}에 확인한 정부 예고안입니다. 아직 확정되지 않았습니다.`,
    head: ['항목', '예고안 내용', '공고와 상태', '시행 예정'],
    ratio: [18, 41, 25, 16],
    rows: items.map(p => [p.title, p.proposal, `${slideNumbers(p)}\n${slideStatus(p)}`, p.effective]),
    note: `예고안입니다. ${PRENOTICE_CAUTION}`,
  };
}
