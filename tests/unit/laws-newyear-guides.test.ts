// 새해 PT 의 표 네 장(해당표·시기별 할 일·고칠 서류·예고 현황)과 화면의 「하위법령 예고 현황」.
// 확정된 표와 예고안을 섞지 않는지, 예고안 숫자가 카드·계산기로 새지 않는지 본다.
import { readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { NEW_YEAR_EDITIONS } from '@/content/laws-newyear';
import { RATES } from '@/content/rates';
import data from '@/content/law-prenotices.json';
import { promulgationLabel, type LawIndex } from '@/lib/laws/format';
import { buildNewYear, institutionGuide, newYearGuides, payrollGuide } from '@/lib/laws/newyear';
import { longDate, noticeNumbers, prenoticeGuide, PRENOTICE_CAUTION, prenoticesFor, prenoticeStatus, type Prenotice } from '@/lib/laws/prenotices';
import { extractPptx } from '@/lib/office/pptx/extract';
import { makeCompanyDeck, makeNewYearPptx } from '@/lib/office/pptx/newyear';
import { makeNewYearPptxWithTemplate } from '@/lib/office/pptx/newyear-template';
import { bannedHits } from '@/lib/tool-kit/banned';

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('404'); }, usePathname: () => '/laws/2027', useRouter: () => ({}) }));

const edition = NEW_YEAR_EDITIONS.find(e => e.year === 2027)!;
const index = JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex;
const built = buildNewYear(edition, index);
const guides = newYearGuides(edition, built);
const prenotices = prenoticeGuide(2027)!;
const payroll = payrollGuide(edition)!;
const institution = institutionGuide(edition, built)!;
const pt = [payroll, ...guides, institution];
const model = { ...built, guides, prenotices, payroll, institution, brief: edition.brief };
const opts = { year: 2027, checked: edition.checked };
const flat = (s: string) => s.replace(/\s+/g, ' ');

async function read(bytes: Uint8Array) {
  const result = await extractPptx(bytes, undefined, { softBreak: ' ' });
  return result.slides.map(p => flat(p.shapes.flatMap(s => s.table?.flat() ?? [s.text]).filter(Boolean).join('\n')));
}

describe('확정된 내용으로 만든 표 세 장', () => {
  it('시행일과 숫자를 카드와 장부에서 채운다', () => {
    expect(guides.map(g => g.title)).toEqual(['우리 회사에 해당하는 것', '시기별 할 일', '고칠 규정과 서식', '임금비용 구분지급과 건설 전자대금지급']);
    const [who, when, papers] = guides;
    expect(flat(who.rows[0][1])).toBe('최저임금 10,700원, 국민연금 10%, 고용·산재보험 월 보수 신고(1. 1.), 위험성평가(지금도 의무), 작업중지 요구(4. 28.)');
    expect(when.rows.map(r => flat(r[0]))).toEqual(['1월 첫 급여 전', '1. 8. 전', '3. 15.까지', '4. 28. 전', '6. 10. 전', '7. 1. 전']);
    expect(flat(papers.rows.at(-1)![2])).toBe('1. 8. / 6. 10.');
    // 법률 제21374호 부칙 — 미뤄진 것은 과태료뿐이다
    expect(papers.rows.find(r => r[1].includes('위험성평가'))![2]).toMatch(/^2026\. 6\. 1\.부터 시행 중\(과태료는 /);
    expect(JSON.stringify(guides)).not.toMatch(/[{][a-zA-Z-]+[}]/);
    expect(bannedHits(JSON.stringify(guides))).toEqual([]);
  });
  it('모르는 이름과 어긋난 칸 수는 멈춘다', () => {
    const bad = (rows: string[][]) => ({ ...edition, guides: [{ ...edition.guides![0], rows }] });
    expect(() => newYearGuides(bad([['가', '{missing}']]), built)).toThrow(/missing/);
    expect(() => newYearGuides(bad([['가']]), built)).toThrow(/columns/);
  });
});

describe('PT 에만 싣는 표', () => {
  it('급여표의 확정 전 줄은 예고안 숫자 대신 전년 값을 「확정 전」과 함께 적는다', () => {
    const rows = Object.fromEntries(payroll.rows.map(([label, ...cells]) => [label, cells]));
    expect(rows['최저임금(시간급)'][0]).toBe('10,700원\n월 2,236,300원(주 40시간, 209시간)');
    // 장기요양·고용보험은 2027. 1. 1. 시행 시행령이 공포돼(제37003호·제37053호) 장부에 들어갔다 — 「확정 전」이 아니라 숫자가 나온다
    expect(rows['장기요양보험'].slice(0, 2)).toEqual(['0.9994%', '0.4997%\n(건강보험료의 13.9%)']);
    expect(rows['고용보험(실업급여)'][0]).toBe('2%');
    expect(rows['산재보험'][0]).toBe('확정 전');
    for (const value of ['1.41']) expect(JSON.stringify(payroll), value).not.toContain(value);
    expect(payroll.note).toContain('확정 전');
  });
  it('공공기관·대기업 표의 기준이 수집한 법령 원문과 같다', () => {
    const text = JSON.stringify(institution);
    expect(text).not.toMatch(/[{][a-zA-Z-]+[}]/);
    expect(bannedHits(text)).toEqual([]);
    for (const row of institution.rows) expect(row[3]).toMatch(/제\d+조/);
    // 표에 적은 숫자의 근거 문장. 원문이 바뀌면 여기서 알 수 있다
    const law = (id: string) => flat(readFileSync(`data/law-diffs/${id}.json`, 'utf8'));
    expect(law('001763')).toContain('2024년 이후: 1천분의 38');
    expect(law('001766')).toContain('제10조의2제1항에 따른 안전보건 현황을 공시하지 아니한 자');
    expect(law('003786')).toContain('상시근로자 수가 500명 이상인 사업주(건설업의 경우에는 연간 건설공사 금액이 1천200억원 이상인 사업주)');
    expect(law('002237')).toContain('2027년 7월 1일부터 2029년 6월 30일까지: 500명');
    expect(law('001872')).toContain('제44조의4의 개정규정은 같은 개정규정 시행 이후 도급계약을 체결하는 경우부터 적용한다');
  });
  it('한 장 요약에 올릴 카드가 모두 있다', () => {
    expect(edition.brief!.length).toBeLessThanOrEqual(5);
    for (const id of edition.brief!) expect(built.items.some(item => item.id === id), id).toBe(true);
  });
});

describe('하위법령 예고 현황', () => {
  const items = prenoticesFor(2027);
  it('항목마다 공고 번호와 확인한 날이 있고, 다른 해에는 싣지 않는다', () => {
    expect(new Set(items.map(p => p.id)).size).toBe(items.length);
    for (const p of items) {
      expect(p.checked, p.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.notices.length, p.id).toBeGreaterThan(0);
      for (const n of p.notices) {
        expect(n.no, p.id).toMatch(/^20\d{2}-\d+$/);
        if (n.to) expect(n.to > n.from, p.id).toBe(true);
        if (n.decreeId) expect(index.laws.some(l => l.lawId === n.decreeId && l.name === n.decree), n.decree).toBe(true);
      }
    }
    expect(prenoticesFor(2028)).toEqual([]);
    expect(prenoticeGuide(2028)).toBeUndefined();
    expect(bannedHits(JSON.stringify(data.items))).toEqual([]);
  });
  it('상태는 확인한 날을 기준으로 말한다', () => {
    // 주간 확인이 데이터의 상태와 날짜를 바꿔도 흔들리지 않게 본보기로 본다
    // 종류를 여기서 못 박는다 — 목록 첫 줄이 입법예고냐 행정예고냐에 따라 「공포 전」과 「고시 전」이 갈려 순서에 흔들렸다
    const notice = { ...items[0].notices[0], to: '2026-12-14', kind: '입법예고' };
    const base: Prenotice = { ...items[0], state: 'pending', promulgated: undefined, checked: '2026-12-22', notices: [notice] };
    const p = (change: Partial<Prenotice>): Prenotice => ({ ...base, ...change });
    // 마감일 전에 확인했든 뒤에 확인했든 같은 말이라, 마감일이 지나도 틀리지 않는다
    for (const checked of ['2026-12-10', '2026-12-14', '2026-12-22']) expect(prenoticeStatus(p({ checked }))).toBe('의견 마감일 2026. 12. 14., 공포 전');
    expect(JSON.stringify([prenotices, items.map(prenoticeStatus)])).not.toContain('받는 중');
    expect(prenoticeStatus(p({ notices: [{ ...notice, to: undefined }] }))).toBe('공포 전');
    expect(prenoticeStatus(p({ notices: [{ ...notice, kind: '행정예고' }] }))).toBe('의견 마감일 2026. 12. 14., 고시 전');
    expect(prenoticeStatus(p({ notices: [notice, { ...notice, kind: '행정예고' }] }))).toBe('의견 마감일 2026. 12. 14., 공포·고시 전');
    expect(prenoticeStatus(p({ state: 'promulgated', promulgated: { no: '1', date: '2026-12-30' } }))).toBe('공포됨(2026. 12. 30.). 확정 내용 확인 중');
    expect(prenoticeStatus(p({ state: 'withdrawn' }))).toBe('예고 철회');
    expect(noticeNumbers(items.find(i => i.id === 'foreign-worker-training')!)).toBe('고용노동부 공고 제2026-451호·제2026-452호');
  });
  it('예고안 숫자를 카드와 요율 장부에 쓰지 않는다', () => {
    const cards = JSON.stringify(built.items.map(({ title, points, who, action, pending }) => ({ title, points, who, action, pending }))) + JSON.stringify(guides);
    for (const value of ['80만원', '반일', '300만원 미만', '1.41', '한 명당 3만원', '134만', '225만원', '223만']) expect(cards, value).not.toContain(value);
  });
  it('확정된 장기요양·고용보험 요율은 예고에서 내리고 요율 장부에 둔다', () => {
    expect(items.map(p => p.id)).not.toContain('ltc-rate');
    expect(items.map(p => p.id)).not.toContain('employment-rate');
    for (const key of ['ltcEmployeePerMillion', 'ltcToHealthPerMillion', 'employmentEmployeePerMillion'] as const) {
      expect(RATES[key]).toHaveLength(2);
      expect(RATES[key].at(-1)!.from).toBe('2027-01-01');
    }
    // 근거 조문이 줄에 적혀 있어야 한다 — 숫자만 바꾸고 근거를 두고 오면 여기서 멈춘다
    expect(RATES.ltcEmployeePerMillion.at(-1)!.basis).toContain('제37003호');
    expect(RATES.employmentEmployeePerMillion.at(-1)!.basis).toContain('제37053호');
  });
  it('확정된 임금비용 구분지급과 건설 전자대금지급은 예고가 아니라 카드·안내에 반영한다', async () => {
    expect(items.map(p => p.id)).not.toContain('contract-wage-split');
    expect(items.map(p => p.id)).not.toContain('construction-e-payment');
    const card = built.items.find(i => i.id === 'contract-wage-split')!;
    expect(card.pending).toBeUndefined();
    expect(card.prenotice).toBeUndefined();
    const text = [card.points.join(' '), ...card.detailGuide!.rows.flat(), card.detailGuide!.note].join(' ');
    for (const value of ['공공 건설은 1건 도급금액 3천만원 이상', '최초 도급 사업 규모 3천만원 이상', '50억원 이상', '200위·전문 100위', '2028년부터', '2027년 500억원', '2028년 240억원', '2029년 이후 120억원', '30일 이내', '직접지급', '다른 도급인의 선박 작업', '두 기한의 토요일·공휴일 제외', '제37054호', '제499호', '제1663호']) expect(text).toContain(value);
    expect(text).not.toContain('발주자가 아닌 도급인의 사업장');
    const { default: Page } = await import('@/app/laws/[year]/page');
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ year: '2027' }) }));
    expect(html).toContain('2027년 500억원');
    expect(html).toContain('근로기준법 시행령 제37054호');
    expect(html).toContain('https://www.law.go.kr/lsRvsDocListP.do?lsId=003058');
    expect(html).not.toContain('id="prenotice-contract-wage-split"');
    expect(html).not.toContain('id="prenotice-construction-e-payment"');
  });
  it('화면에 공고 번호, 확인한 날, 바뀔 수 있다는 안내가 함께 나온다', async () => {
    const { default: Page } = await import('@/app/laws/[year]/page');
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ year: '2027' }) }));
    const section = html.slice(html.indexOf('id="prenotices"'), html.indexOf('이 페이지에 싣지 않은 것'));
    expect(section).toContain(PRENOTICE_CAUTION);
    for (const p of items) for (const text of [p.title, p.proposal, noticeNumbers(p), prenoticeStatus(p), p.effective, `확인 ${longDate(p.checked)}`]) expect(section, p.id).toContain(text);
  });
  it('카드와 급여 표의 「예고안 보기」는 목록에 있는 항목으로만 간다', async () => {
    const { default: Page } = await import('@/app/laws/[year]/page');
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ year: '2027' }) }));
    const targets = [...html.matchAll(/href="#(prenotice-[a-z-]+)"/g)].map(m => m[1]);
    const wanted = edition.items.filter(i => i.prenotice && items.some(p => p.id === i.prenotice)).length;
    expect(targets.length).toBeGreaterThanOrEqual(wanted);
    for (const id of targets) expect(html, id).toContain(`id="${id}"`);
    for (const item of edition.items) if (item.prenotice) expect(item.pending, item.id).toBeTruthy();
  });
  it('카드마다 법령번호와 공포일이 보인다', async () => {
    const { default: Page } = await import('@/app/laws/[year]/page');
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ year: '2027' }) }));
    for (const item of built.items) for (const e of item.events) expect(html, item.id).toContain(`「${e.law}」 ${promulgationLabel(e)}`);
    expect(html).toContain('「산업안전보건법」 법률 제21374호(2026. 2. 19. 공포)');
    expect(html).toContain('만든 사람 공인노무사 서재홍');
  });
});

describe('PT', () => {
  it.each(['report', 'toss', 'consulting', 'blue'] as const)('%s: 표가 제자리에 빠짐없이 실리고 예고안 장에 안내가 붙는다', async style => {
    const fonts = {
      regular: readFileSync('public/fonts/deck/present/YEDeckPresent-Regular.fntdata'),
      bold: readFileSync('public/fonts/deck/present/YEDeckPresent-Bold.fntdata'),
    };
    const result = await makeNewYearPptx(model, { ...opts, style, fonts, family: 'YE Deck Present' });
    if (process.env.GUIDE_OUTPUT) writeFileSync(`${process.env.GUIDE_OUTPUT}/${style}.pptx`, result.bytes);
    expect(result.warnings).toEqual([]);
    expect(result.slides.map(s => s.kind).join(' ')).toMatch(/^cover summary contents rates guide (overview )+(guide )+(checklist )+(item )+(others )+(recap )+(prenotice )+closing$/);
    const texts = await read(result.bytes);
    const chars = new Set<string>(JSON.parse(readFileSync('public/fonts/deck/present/characters.json', 'utf8')));
    expect([...new Set(texts.join(''))].filter(c => !chars.has(c))).toEqual([]);
    const at = (kind: string) => texts.filter((_, i) => result.slides[i].kind === kind);
    for (const g of pt) for (const cell of [g.lead, g.note!, ...g.rows.flat()]) expect(at('guide').join(' '), cell).toContain(flat(cell));
    for (const page of at('prenotice')) {
      expect(page).toContain(PRENOTICE_CAUTION);
      expect(page).toContain(prenotices.lead);
      expect(page).toContain('정부 입법·행정예고 공고 기준');
      expect(page).not.toContain('법제처 원문 기준');
    }
    for (const cell of prenotices.rows.flat()) expect(at('prenotice').join(' ')).toContain(flat(cell));
    const zip = await JSZip.loadAsync(result.bytes);
    for (const { index: n, kind } of result.slides.filter(s => s.kind === 'guide' || s.kind === 'prenotice')) {
      const xml = await zip.file(`ppt/slides/slide${n}.xml`)!.async('string');
      const frame = xml.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/)![0];
      const [, y, h] = frame.match(/<a:off x="\d+" y="(\d+)"\s*\/><a:ext cx="\d+" cy="(\d+)"/)!.map(Number);
      expect(y + h, `${kind} ${n}`).toBeLessThanOrEqual(6.5 * 914400);
      expect(Math.min(...[...xml.matchAll(/\bsz="(\d+)"/g)].map(m => Number(m[1])))).toBeGreaterThanOrEqual(1150);
    }
  });
  it('회사 색·장식만 쓰는 구성에도 같은 표가 실린다', async () => {
    const result = await makeCompanyDeck(model, opts);
    if (process.env.GUIDE_OUTPUT) writeFileSync(`${process.env.GUIDE_OUTPUT}/company.pptx`, result.bytes);
    expect(result.warnings).toEqual([]);
    const all = (await read(result.bytes)).join(' ');
    for (const cell of [...pt, prenotices].flatMap(g => [g.lead, g.note!, ...g.rows.flat()])) expect(all, cell).toContain(flat(cell));
  });
  it('회사 양식을 복제한 구성에도 같은 표가 실린다', async () => {
    const donor = new PptxGenJS();
    donor.layout = 'LAYOUT_WIDE';
    for (const title of ['START', 'one', 'two', 'three', 'END']) {
      const slide = donor.addSlide();
      slide.addText(title, { x: 0.6, y: 0.3, w: 12, h: 0.8, fontSize: ['START', 'END'].includes(title) ? 30 : 20 });
      if (!['START', 'END'].includes(title)) slide.addText('sample ' + title, { x: 1, y: 3, w: 10, h: 1, fontSize: 16 });
    }
    const bytes = new Uint8Array(await donor.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
    const result = await makeNewYearPptxWithTemplate(model, opts, bytes);
    if (process.env.GUIDE_OUTPUT) writeFileSync(`${process.env.GUIDE_OUTPUT}/clone.pptx`, result.bytes);
    expect(result.level, result.warnings.join(' ')).toBe(3);
    const pages = await read(result.bytes);
    const drafts = pages.filter(p => p.includes('공고와 상태'));
    expect(drafts.length).toBeGreaterThan(0);
    for (const p of drafts) expect(p).toContain('하위법령 예고 현황 · 확정 전');
    const all = pages.join(' ').replace(/ /g, '');
    for (const cell of [...pt, prenotices].flatMap(g => [g.lead, g.note!, ...g.rows.flatMap(row => row.flatMap(c => c.split('\n')))])) {
      expect(all, cell).toContain(cell.replace(/\s/g, ''));
    }
  });
});
