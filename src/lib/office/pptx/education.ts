// 위험성평가 교육 교안 — 우리 사업장 위험성평가 결과를 근로자 안전보건교육 자료로 다시 그린다(전파 덱 3종 중 3).
// 근거(시행 2026-08-01): 산업안전보건법 시행규칙 별표 5
//   제1호 가목(근로자 정기교육)·다목(채용 시 교육 및 작업내용 변경 시 교육) 「위험성 평가에 관한 사항」 · 고시 제17조②.
// 문장은 입력 원문 그대로(지어 쓰지 않음). 사례는 입력이 준 것만, 출처를 장에 적는다. 서명부는 빈칸. fs·네트워크 없음.
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';
import { MEETING_THEME } from './meeting-theme';
import { capacityOf, textUnits, type OverflowEstimate } from './meeting';
import { hazardErrors, pick, type TbmHazard } from './tbm';
import { deckOptErrors, neutralDocProps } from './deck-common';
import { DESIGN_IDS, designScale, designValueError, getDeckDesign, isDesignId, type DeckDesign, type DesignId } from './design/index';
import { bodyRoomFor, drawHead, summaryHeadline, type HeadlinePart } from './design/head';
import { scalePages } from './design/special';
import { isConclusionDesign } from './design/conclusion';
import { drawB1, type Kpi } from './design/parts';
import { koSlide } from './design/lang';
import { drawSign, shortId, splitTallRow, tableRowBudget, type ListRow, type ListSpec } from './design/lists';
import { checkCallout, drawCallout, listPages, pagedTitle, pickLayout, recordChecks, roomPxOf, type Kit, type Page } from './design/deck';
import { LINE_H, measureGroups, wrapLines } from './design/b3-geometry';
import { CONTINUED, nativeTableLayout } from './design/native-table';
import { cleanXmlText, PHOTOS_MAX, readDeckPhotos, type DeckPhoto } from './photo';
import { designSiteBox, designSiteStyle, drawSitePages, siteShots, siteWarnings, type SiteShot } from './site-photos';

export const EDUCATION_TEMPLATE_VERSION = 'education-v0';

export type EducationCourse = 'regular' | 'hire' | 'change';

export interface EducationCase {
  id: string;
  title: string;
  text: string;
  accidentType?: string;
  /** 출처(재해 사례집·사내 기록 등). 장에 그대로 적는다 */
  source?: string;
}

export interface EducationQuiz {
  question: string;
  answer?: string;
}

export interface EducationSnapshot {
  site: string;
  basisDate: string;
  educationDate: string;
  course: EducationCourse;
  cycle?: string;
  /** process(선택) = 이 위험이 나오는 작업 이름 — E3 에서 같은 위험을 한 행으로 묶을 때 그 행에 함께 적는다. 글자가 아니면 적지 않는다 */
  hazards: (TbmHazard & { process?: string })[];
  cases?: EducationCase[];
  quiz?: EducationQuiz[];
  /**
   * 현장 사진(선택) — side 는 'site' 만, itemId = 위험요인 id(hazards[].id). E3 에 실린 위험(topN)의 사진만
   * E3 뒤 「현장 사진」 장에 두 장씩. topN 밖 위험·없는 id 의 사진은 경고
   */
  photos?: DeckPhoto[];
}

export interface EducationOptions {
  /** 주요 위험 장에 싣는 개수 1~12. 기본 6 */
  topN?: number;
  /** 교육 확인 서명부 행 수 1~30. 기본 16 */
  signatureRows?: number;
  /** 글꼴. 기본 「맑은 고딕」 */
  fontFace?: string;
  /** 판형. 기본 A4 가로 — 단 design 을 고르고 판형을 주지 않으면 16:9 */
  layout?: 'A4' | '16:9';
  /** 디자인 프리셋. 미지정이면 지금 출력 그대로 */
  design?: DesignId;
}

export interface EducationSlideInfo {
  no: number;
  code: string;
  title: string;
}

export interface EducationSummary {
  total: number;
  unacceptable: number;
  conditional: number;
  acceptable: number;
  unknown: number;
  /** 재해 유형(consequence) 별 개수, 많은 순(같으면 입력 순) */
  byConsequence: [string, number][];
}

export interface EducationPptxResult {
  ok: boolean;
  bytes?: Uint8Array;
  slides: EducationSlideInfo[];
  summary?: EducationSummary;
  shown: string[];
  omitted: string[];
  overflowEstimates: OverflowEstimate[];
  warnings: string[];
  errors?: string[];
}

const T = MEETING_THEME;
export const COURSE: Record<EducationCourse, { label: string; basis: string }> = {
  regular: { label: '정기교육', basis: '산업안전보건법 시행규칙 별표 5 제1호 가목 「위험성 평가에 관한 사항」' },
  hire: { label: '채용 시 교육', basis: '산업안전보건법 시행규칙 별표 5 제1호 다목 「위험성 평가에 관한 사항」' },
  change: { label: '작업내용 변경 시 교육', basis: '산업안전보건법 시행규칙 별표 5 제1호 다목 「위험성 평가에 관한 사항」' },
};
const ACC_LABEL = { unacceptable: '허용 불가', conditional: '조건부', acceptable: '허용' } as const;
const isStr = (v: unknown): v is string => typeof v === 'string';
const filled = (v: unknown) => isStr(v) && v.trim().length > 0;
const optStr = (v: unknown) => v === undefined || isStr(v);

/** 개수 상한 — MCP 스키마(zod)와 같은 값. 작업자·라이브러리 직접 호출도 그리기 전에 거른다 */
export const EDUCATION_MAX = Object.freeze({ hazards: 1000, cases: 20, quiz: 20, photos: PHOTOS_MAX });

/** 현장 사진 — E3 에 실린 위험(topN)의 사진만. 싣지 않은 사진(topN 밖·없는 id)은 경고로 */
function educationSite(s: EducationSnapshot, shown: TbmHazard[], warnings: string[]): SiteShot[] {
  const shots = siteShots(s.photos, shown.map((h) => ({ id: h.id, subject: h.situation, label: h.situation })));
  warnings.push(...siteWarnings(s.photos, new Set(shots.map((x) => x.at)), new Set(s.hazards.map((h) => h.id)), '꼭 알아야 할 위험(topN)에 실리지 않는다'));
  return shots;
}
const SITE_LEAD = '꼭 알아야 할 위험의 현장 사진';

/** E3 한 행 — h = 표에 적는 위험(묶음의 첫 건), ids = 묶인 위험요인 id, note = 위험 칸에 덧붙이는 줄(없으면 빈 글) */
interface LessonRow {
  h: TbmHazard;
  ids: string[];
  note: string;
}
/**
 * E3 에 실을 행 — 작업만 다르고 같은 위험(상황·원인)이며 표에 적는 값(허용 여부·재해 유형·대책)까지 같은 위험요인은 한 행으로 묶는다.
 * 묶기는 표를 그리는 자리에서만 한다: 고르기(topN)·요약·사진·척도 장은 원래 위험요인 그대로다. 대책은 원문 배열 그대로 비교하고 나머지 글은 NFC·공백을 정리한다.
 * 작업 이름(process)은 글자일 때만, 겹치지 않게 모두 적는다. 표에 적는 값이 하나라도 다르면 묶지 않는다(행마다 제 작업 이름)
 */
function lessonRows(shown: TbmHazard[], warnings: string[]): LessonRow[] {
  const norm = (v: unknown) => (typeof v === 'string' ? v.normalize('NFC').trim().replace(/\s+/g, ' ') : '');
  const groups = new Map<string, { h: TbmHazard; ids: string[]; tasks: string[] }>();
  for (const h of shown) {
    const key = JSON.stringify([norm(h.situation), norm(h.cause), h.acceptability ?? '', norm(h.consequence), h.measures]);
    const g = groups.get(key) ?? { h, ids: [], tasks: [] };
    groups.set(key, g);
    g.ids.push(h.id);
    const task = norm(cleanXmlText((h as { process?: unknown }).process));
    if (task && !g.tasks.includes(task)) g.tasks.push(task);
  }
  return [...groups.values()].map(({ h, ids, tasks }) => {
    if (ids.length > 1) warnings.push(`E3: 같은 위험 ${ids.length}건(${ids.map(shortId).join('·')})을 한 행으로 묶었다${tasks.length ? ` — 작업 ${tasks.length}개를 함께 적었다` : ''}`);
    // 작업 이름 수가 묶인 건수보다 적으면(이름이 없거나 같은 이름) 건수도 적는다 — 「N건」 안내와 행 수가 어긋나 보이지 않게
    const parts = [tasks.length ? `작업: ${tasks.join(' · ')}` : '', ids.length > 1 && tasks.length < ids.length ? `같은 위험 ${ids.length}건` : ''].filter(Boolean);
    return { h, ids, note: parts.join(' · ') };
  });
}
const withNote = (text: string, note: string) => (note ? `${text}\n${note}` : text);

/** photoErrors = 사진 목록 읽기(readDeckPhotos)의 오류 — 사진은 make 에서 한 번만 읽는다 */
function validate(s: unknown, opts: EducationOptions, photoErrors: readonly string[]): string[] {
  const e: string[] = deckOptErrors(opts);
  if (!s || typeof s !== 'object') return ['스냅숏이 객체가 아니다', ...e];
  const o = s as Record<string, unknown>;
  for (const k of ['site', 'basisDate', 'educationDate']) if (!filled(o[k])) e.push(`${k}: 글자 필수`);
  if (!optStr(o.cycle)) e.push('cycle: 글자여야 한다');
  // 현장 사진 — side·caption 과 머리(형식·크기)까지 그리기 전에 읽는다
  e.push(...photoErrors);
  // 자기 속성만(「constructor」 같은 상속 속성 이름은 받지 않는다)
  if (!(isStr(o.course) && Object.hasOwn(COURSE, o.course))) e.push('course: regular·hire·change 중 하나');
  const n = opts.topN ?? 6;
  if (!Number.isInteger(n) || n < 1 || n > 12) e.push('topN 은 1~12');
  const sr = opts.signatureRows ?? 16;
  if (!Number.isInteger(sr) || sr < 1 || sr > 30) e.push('signatureRows 는 1~30');
  if (!Array.isArray(o.hazards) || !o.hazards.length) e.push('hazards: 위험요인이 하나 이상 있어야 한다 — 원장에서 먼저 고른다');
  else if (o.hazards.length > EDUCATION_MAX.hazards) e.push(`hazards: ${EDUCATION_MAX.hazards}개까지(받은 수 ${o.hazards.length})`);
  // 위험요인 모양은 TBM 과 같은 검사(고르는 순서 pick 이 seriousConcern·kind·빈도·강도를 읽는다)
  else (o.hazards as unknown[]).forEach((h, i) => e.push(...hazardErrors(h, `hazards[${i}]`)));
  if (o.cases !== undefined) {
    if (!Array.isArray(o.cases)) e.push('cases: 배열이어야 한다');
    else if (o.cases.length > EDUCATION_MAX.cases) e.push(`cases: ${EDUCATION_MAX.cases}개까지`);
    else
      (o.cases as unknown[]).forEach((c, i) => {
        const cs = (c ?? {}) as Record<string, unknown>;
        for (const k of ['id', 'title', 'text']) if (!filled(cs[k])) e.push(`cases[${i}].${k}: 글자 필수`);
        for (const k of ['accidentType', 'source']) if (!optStr(cs[k])) e.push(`cases[${i}].${k}: 글자여야 한다`);
      });
  }
  if (o.quiz !== undefined) {
    if (!Array.isArray(o.quiz)) e.push('quiz: 배열이어야 한다');
    else if (o.quiz.length > EDUCATION_MAX.quiz) e.push(`quiz: ${EDUCATION_MAX.quiz}개까지`);
    else
      (o.quiz as unknown[]).forEach((q, i) => {
        const qz = (q ?? {}) as Record<string, unknown>;
        if (!filled(qz.question)) e.push(`quiz[${i}].question: 글자 필수`);
        if (!optStr(qz.answer)) e.push(`quiz[${i}].answer: 글자여야 한다`);
      });
  }
  return e;
}

/** 한 장에 싣는 확인 문제 수 */
const QUIZ_SHOWN = 5;
/** 확인 문제 — 앞 QUIZ_SHOWN 개만 싣고, 넘으면 조용히 버리지 않고 경고 */
function quizShown(s: EducationSnapshot, warnings: string[]): NonNullable<EducationSnapshot['quiz']> {
  const all = s.quiz ?? [];
  if (all.length > QUIZ_SHOWN) warnings.push(`확인 문제 ${all.length}개 중 ${QUIZ_SHOWN}개만 실었다 — 나머지 ${all.length - QUIZ_SHOWN}개는 장에 없다`);
  return all.slice(0, QUIZ_SHOWN);
}

export function summarize(hazards: TbmHazard[]): EducationSummary {
  const count = (a?: string) => hazards.filter((h) => h.acceptability === a).length;
  const by = new Map<string, number>();
  for (const h of hazards) if (h.consequence?.trim()) by.set(h.consequence.trim(), (by.get(h.consequence.trim()) ?? 0) + 1);
  const byConsequence = [...by.entries()].map((x, i) => ({ x, i })).sort((a, b) => b.x[1] - a.x[1] || a.i - b.i).map((v) => v.x);
  return { total: hazards.length, unacceptable: count('unacceptable'), conditional: count('conditional'), acceptable: count('acceptable'), unknown: count(undefined), byConsequence };
}

// A single acceptance rule even when a different design or the default aspect
// ratio changes line capacity. Compare complete plans, never sum alternatives.
function lessonPlan(shown: TbmHazard[], lead: boolean, opts: EducationOptions, warnings: string[]) {
  const groupsForTable = lessonRows(shown, warnings);
  const nativeWarnings: string[] = [];
  const W = opts.layout === '16:9' ? 13.33 : 11.69;
  const H = opts.layout === '16:9' ? 7.5 : 8.27;
  const BODY = T.typeScale.body + 2;
  const countRows = tableRowBudget();
  const tone = (a?: string): 'negative' | 'caution' | 'positive' | 'ink2' => (a === 'unacceptable' ? 'negative' : a === 'conditional' ? 'caution' : a === 'acceptable' ? 'positive' : 'ink2');
  const spec: ListSpec = {
    code: 'E3',
    cols: [
      { key: 'acceptability', caption: '허용 여부', ratio: 1.1, status: true },
      { key: 'situation', caption: '위험', ratio: 3.6, dot: true },
      { key: 'consequence', caption: '재해 유형', ratio: 1.2 },
      { key: 'measures', caption: '대책', ratio: 3.6 },
    ],
  };
  const listRows: ListRow[] = groupsForTable.map(({ h, note, ids }) => ({
    id: h.id,
    cells: [
      { text: h.acceptability ? ACC_LABEL[h.acceptability] : '-', bold: true, color: tone(h.acceptability) },
      { text: withNote(h.situation, note), bold: true, continuation: ids.length > 1 ? CONTINUED : undefined },
      { text: h.consequence || '-' },
      { text: h.measures.length ? h.measures.join(' / ') : '-', measures: h.measures },
    ],
  }));
  const widths = () => {
    const sum = spec.cols.reduce((n, c) => n + c.ratio, 0);
    return spec.cols.map(c => (c.ratio / sum) * (W - 0.9));
  };
  const accColor = (a?: string) => (a === 'unacceptable' ? T.colors.negative : a === 'conditional' ? T.colors.caution : a === 'acceptable' ? T.colors.positive : T.colors.muted);
  const tableTop = 1.6;
  const margin = [4, 6, 4, 6];
  const header = spec.cols.map(c => ({ text: c.caption }));
  const native = () => nativeTableLayout(header, widths(), BODY, H - 0.6 - tableTop, margin, countRows);
  let layout = native();
  // For a type longer than a full page, use vacant measure width instead
  // of multiplying rows in the narrowest column. Keep ordinary widths intact.
  if (listRows.some(r => !layout.fits(2, r.cells[2].text)) && listRows.every(r => layout.fits(2, r.cells[3].text))) {
    [spec.cols[2].ratio, spec.cols[3].ratio] = [spec.cols[3].ratio, spec.cols[2].ratio];
    layout = native();
  }
  const w = widths();
  const rows = groupsForTable.flatMap(({ h, note, ids }) => {
    const groups = measureGroups(h.measures, ' / ', text => layout.fits(3, text));
    return groups.map((text, group) => ({
      id: h.id,
      cells: [
        { text: h.acceptability ? ACC_LABEL[h.acceptability] : '-', options: { bold: true, align: 'center', color: accColor(h.acceptability) } },
        { text: (group && ids.length > 1 ? CONTINUED + ' ' : '') + withNote(h.situation, note) },
        { text: h.consequence || '-', options: { align: 'center' } },
        { text: h.measures.length ? text : '-' },
      ],
    }));
  });
  const split = { carry: 1, context: 'E3', idOf: (r: { id: string }) => r.id, onSplit: (r: { id: string }, n: number) => void nativeWarnings.push(`E3: ${shortId(r.id)} 한 행의 글이 본문 높이를 넘어 ${n}행으로 나눠 이어지는 장에 실었다(원문 그대로)`) };
  const pages = layout.pages(rows, Infinity, split);
  if (!opts.design) warnings.push(...nativeWarnings);
  const scale = opts.layout === 'A4' ? designScale(11.69, 8.27) : designScale(13.33, 7.5);
  for (const id of DESIGN_IDS) {
    const design = getDeckDesign(id);
    const room = roomPxOf(design, scale, lead);
    const check = tableRowBudget();
    for (const row of listRows) check('E3', splitTallRow(design, scale, spec, row, room).length);
  }
  return { spec, listRows, w, tableTop, margin, rows, pages, tone };
}

// PptxGenJS passes XML strings to JSZip, whose 16 KiB string chunks can split
// a surrogate pair. Escape supplementary characters only after layout, then
// write the restored XML as UTF-8 bytes. Keep the escape itself reversible.
function lessonOutput(pptx: PptxGenJS) {
  let escaped = false;
  function protect(value: unknown): unknown {
    if (typeof value === 'string') {
      return value.replace(/[\uE000\u{10000}-\u{10FFFF}]/gu, ch => {
        escaped = true;
        return '\uE000' + ch.codePointAt(0)!.toString(16).padStart(6, '0');
      });
    }
    if (Array.isArray(value)) return value.map(protect);
    if (value && typeof value === 'object' && 'text' in value) return { ...value, text: protect(value.text) };
    return value;
  }
  function addSlide() {
    const slide = pptx.addSlide();
    return new Proxy(slide, {
      get(target, key, receiver) {
        if (key === 'addTable' || key === 'addText' || key === 'addNotes') {
          return (content: unknown, ...args: unknown[]) => Reflect.apply(target[key], target, [protect(content), ...args]);
        }
        return Reflect.get(target, key, receiver);
      },
    });
  }
  async function write() {
    const bytes = await pptx.write({ outputType: 'arraybuffer' }) as ArrayBuffer;
    if (!escaped) return bytes;
    const zip = await JSZip.loadAsync(bytes);
    for (const file of zip.file(/^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/)) {
      const xml = await file.async('string');
      if (!xml.includes('\uE000')) continue;
      const restored = xml.replace(/<a:t>[^<]*<\/a:t>/g, run =>
        run.replace(/\uE000([0-9a-f]{6})/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16))));
      zip.file(file.name, new TextEncoder().encode(restored));
    }
    return zip.generateAsync({ type: 'arraybuffer' });
  }
  return { addSlide, write };
}

export async function makeEducationPptx(snapshot: EducationSnapshot, opts: EducationOptions = {}): Promise<EducationPptxResult> {
  // 사진은 여기서 한 번 읽는다 — 검사를 지난 사진은 정리한 그림을 붙여 그리기에 넘긴다
  const read = readDeckPhotos(snapshot && typeof snapshot === 'object' ? snapshot.photos : undefined, ['site']);
  const errors = validate(snapshot, opts, read.errors);
  if (opts.design !== undefined && !isDesignId(opts.design)) errors.push(designValueError(opts.design));
  if (errors.length) return { ok: false, slides: [], shown: [], omitted: [], overflowEstimates: [], warnings: [], errors };
  if (read.photos.length) snapshot = { ...snapshot, photos: read.photos };
  if (opts.design) return makeEducationDesign(snapshot, opts, getDeckDesign(opts.design));

  const s = snapshot;
  const topN = opts.topN ?? 6;
  const signatureRows = opts.signatureRows ?? 16;
  const fontFace = opts.fontFace ?? T.fonts.fallback;
  const course = COURSE[s.course];
  const warnings: string[] = [];
  const pptx = new PptxGenJS();
  const output = lessonOutput(pptx);
  neutralDocProps(pptx, '위험성평가 교육');
  let W = 11.69;
  let H = 8.27;
  if (opts.layout === '16:9') {
    pptx.layout = 'LAYOUT_WIDE';
    W = 13.33;
    H = 7.5;
  } else {
    pptx.defineLayout({ name: 'A4_LANDSCAPE', width: W, height: H });
    pptx.layout = 'A4_LANDSCAPE';
  }
  const X0 = 0.45;
  const contentW = W - X0 * 2;
  const BODY = T.typeScale.body + 2;
  const slides: EducationSlideInfo[] = [];
  const overflow: OverflowEstimate[] = [];
  const NONE = { type: 'none' as const };
  const INNER = { type: 'solid' as const, pt: T.table.innerLinePt, color: T.colors.line };
  const RULE = { type: 'solid' as const, pt: T.table.ruleLinePt, color: T.colors.primary };

  const newSlide = (code: string, title: string, lead?: string) => {
    const slide = output.addSlide();
    const no = slides.length + 1;
    slides.push({ no, code, title });
    slide.background = { color: T.colors.bg };
    slide.addText(`안전보건교육 · ${course.label} · 위험성평가  ·  ${s.educationDate}`, { x: X0, y: 0.28, w: contentW, h: 0.28, fontFace, fontSize: T.typeScale.kicker, bold: true, color: T.colors.accent, charSpacing: 0.5 });
    slide.addText(title, { objectName: 'title', x: X0, y: 0.55, w: contentW, h: 0.6, fontFace, fontSize: T.typeScale.title + 2, bold: true, color: T.colors.primary });
    if (lead) slide.addText(lead, { x: X0, y: 1.12, w: contentW, h: 0.34, fontFace, fontSize: T.typeScale.lead, color: T.colors.muted });
    slide.addShape(pptx.ShapeType.line, { x: X0, y: H - 0.5, w: contentW, h: 0, line: { color: T.colors.line, width: 0.5 } });
    slide.addText(`${s.site}  ·  위험성평가 교육`, { x: X0, y: H - 0.46, w: contentW / 2, h: 0.28, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted });
    slide.addText(`데이터 기준 ${s.basisDate}${s.cycle ? ` · ${s.cycle}` : ''} · ${EDUCATION_TEMPLATE_VERSION}   ${no}`, {
      x: X0 + contentW / 2, y: H - 0.46, w: contentW / 2, h: 0.28, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted, align: 'right',
    });
    return { slide, no };
  };
  const fit = (ratio: number[]) => {
    const sum = ratio.reduce((a, b) => a + b, 0);
    return ratio.map((r) => (r / sum) * contentW);
  };
  const head = (labels: string[]) => labels.map((t) => ({ text: t, options: { bold: true, fill: { color: T.table.headerFill }, color: T.colors.primary, align: 'center' } }));
  const style = (rows: { text: string; options?: Record<string, unknown> }[][], margin: number[]) =>
    rows.map((row, ri) => row.map((cell) => ({ ...cell, options: { color: T.colors.text, margin, ...cell.options, border: [ri <= 1 ? RULE : INNER, NONE, ri === 0 || ri === rows.length - 1 ? RULE : INNER, NONE] } })));

  const summary = summarize(s.hazards);
  const { shown, omitted } = pick(s.hazards, topN);

  // E1 표지 — 교육 종류·근거
  {
    const { slide } = newSlide('E1', '우리 사업장 위험성평가 결과', `${s.site} · ${course.label} · ${s.educationDate}`);
    slide.addShape(pptx.ShapeType.rect, { x: X0, y: 2.0, w: contentW, h: 2.2, fill: { color: T.colors.band }, line: { color: T.colors.band, width: 0 } });
    slide.addShape(pptx.ShapeType.rect, { x: X0, y: 2.0, w: 0.08, h: 2.2, fill: { color: T.colors.primary }, line: { color: T.colors.primary, width: 0 } });
    slide.addText(
      [
        { text: '이 교육은', options: { fontSize: BODY, color: T.colors.muted, breakLine: true } },
        { text: course.basis, options: { fontSize: BODY + 2, bold: true, color: T.colors.primary, breakLine: true } },
        { text: '에 따라 우리 사업장 위험성평가 결과를 함께 확인하는 시간입니다.', options: { fontSize: BODY, color: T.colors.text } },
      ],
      { x: X0 + 0.35, y: 2.15, w: contentW - 0.6, h: 1.9, fontFace, valign: 'middle', paraSpaceAfter: 6 },
    );
    slide.addText('순서: 결과 요약 → 주요 위험과 대책 → 사고 사례 → 확인 문제 → 교육 확인 서명', { x: X0, y: 4.6, w: contentW, h: 0.4, fontFace, fontSize: BODY, color: T.colors.text });
  }

  // E2 결과 요약 — 허용 여부별 개수 + 재해 유형 상위
  {
    const { slide } = newSlide('E2', '평가 결과 한눈에', `평가한 위험요인 ${summary.total}건`);
    const kpis: [string, number, string][] = [
      ['허용 불가 — 바로 줄여야 할 위험', summary.unacceptable, T.colors.negative],
      ['조건부 — 대책을 지키면 작업 가능', summary.conditional, T.colors.caution],
      ['허용 — 지금 대책 유지', summary.acceptable, T.colors.positive],
    ];
    const cw = (contentW - 0.3 * 2) / 3;
    kpis.forEach(([label, value, color], i) => {
      const x = X0 + i * (cw + 0.3);
      slide.addShape(pptx.ShapeType.rect, { x, y: 1.7, w: cw, h: 1.9, fill: { color: T.colors.band }, line: { color: T.colors.band, width: 0 } });
      slide.addShape(pptx.ShapeType.rect, { x, y: 1.7, w: cw, h: 0.06, fill: { color }, line: { color, width: 0 } });
      slide.addText(label, { x: x + 0.2, y: 1.85, w: cw - 0.4, h: 0.45, fontFace, fontSize: T.typeScale.body, bold: true, color: T.colors.muted });
      slide.addText(String(value), { x: x + 0.2, y: 2.4, w: cw - 0.4, h: 1.0, fontFace, fontSize: T.typeScale.kpi - 6, bold: true, color });
    });
    if (summary.unknown) slide.addText(`허용 여부 판정 전 ${summary.unknown}건`, { x: X0, y: 3.7, w: contentW, h: 0.3, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted });
    const top = summary.byConsequence.slice(0, 5);
    if (top.length) {
      const w = fit([4, 1]);
      slide.addTable(style([head(['많이 나온 재해 유형', '위험요인 수']), ...top.map(([k, v]) => [{ text: k }, { text: `${v}건`, options: { align: 'center' } }])], [4, 6, 4, 6]) as never, {
        x: X0, y: 4.15, w: contentW, colW: w, fontFace, fontSize: BODY, valign: 'middle',
      });
    }
  }

  // E3 주요 위험과 대책 — TBM 과 같은 고르는 순서
  {
    const lead = omitted.length ? `위험이 큰 순서로 ${shown.length}건 — 나머지 ${omitted.length}건은 위험성평가표에서 확인` : undefined;
    const { w, tableTop, margin, rows, pages, spec } = lessonPlan(shown, !!lead, opts, warnings);
    const header = head(spec.cols.map(c => c.caption));
    pages.forEach((page, pi, pages) => {
      const { slide, no } = newSlide('E3', pagedTitle('꼭 알아야 할 위험과 대책', pi, pages.length), lead);
      slide.addTable(style([header, ...page.map(row => row.cells)], margin) as never, { x: X0, y: tableTop, w: contentW, colW: w, fontFace, fontSize: BODY, valign: 'middle' });
      const capacity = capacityOf(w[3], BODY, 3);
      for (const { id, cells } of page) {
        const text = cells[3].text;
        if (textUnits(text) > capacity) overflow.push({ slide: no, code: 'E3', ref: id, field: 'measures', chars: text.length, capacity });
      }
      if (pi === 0 && pages.length > 1) {
        overflow.push({ slide: no, code: 'E3', ref: 'table', field: 'table', chars: rows.length, capacity: page.length });
        warnings.push(`E3 ${no}장: 표 ${rows.length}행이 본문 높이를 넘어 ${pages.length}장에 나누어 실었습니다.`);
      }
    });
  }

  // E3 현장 사진 — E3 에 실린 위험의 사진(side site)을 두 장씩
  drawSitePages(
    educationSite(s, shown, warnings),
    (pi) => {
      const { slide, no } = newSlide('E3', pi === 0 ? '현장 사진' : '현장 사진 (계속)', SITE_LEAD);
      return { slide, no, box: { x: X0, y: 1.6, w: contentW, h: H - 0.75 - 1.6 } };
    },
    { fontFace, labelPt: T.typeScale.h2, subPt: T.typeScale.body, ink: T.colors.primary, muted: T.colors.muted, gapIn: 0.5 },
    (no, checks, note) => {
      for (const k of checks) if (textUnits(k.text) > capacityOf(k.wIn, k.pt, k.lines)) overflow.push({ slide: no, code: 'E3', ref: k.ref, field: k.field, chars: k.text.length, capacity: capacityOf(k.wIn, k.pt, k.lines) });
      if (note) warnings.push(`E3 ${no}장: ${note}`);
    },
  );

  // E4 사고 사례 — 입력이 준 것만, 출처 표시
  const cases = s.cases ?? [];
  if (!cases.length) warnings.push('사례가 없어 E4 를 뺐다(사례는 지어 쓰지 않음 — 재해 사례집 등 출처가 있는 것을 넣는다)');
  cases.slice(0, 2).forEach((c, i, all) => {
    const { slide, no } = newSlide('E4', `이런 사고가 있었습니다${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, c.accidentType ? `재해 유형: ${c.accidentType}` : undefined);
    slide.addText(c.title, { x: X0, y: 1.6, w: contentW, h: 0.45, fontFace, fontSize: BODY + 2, bold: true, color: T.colors.primary });
    slide.addText(c.text, { x: X0, y: 2.15, w: contentW, h: H - 3.3, fontFace, fontSize: BODY, color: T.colors.text, valign: 'top', fill: { color: T.colors.band }, margin: 10 });
    slide.addText(`출처: ${c.source?.trim() || '미기재'}`, { x: X0, y: H - 1.0, w: contentW, h: 0.3, fontFace, fontSize: T.typeScale.caption, color: T.colors.muted });
    const capacity = capacityOf(contentW, BODY, 10);
    if (textUnits(c.text) > capacity) overflow.push({ slide: no, code: 'E4', ref: c.id, field: 'text', chars: c.text.length, capacity });
  });
  if (cases.length > 2) warnings.push(`사례 ${cases.length}건 중 2건만 실었다`);

  // E5 확인 문제 — 입력 원문, 없으면 빈 줄
  {
    const quiz = quizShown(s, warnings);
    const { slide } = newSlide('E5', '확인 문제', '교육 내용을 이해했는지 함께 확인합니다.');
    if (!quiz.length) {
      warnings.push('확인 문제가 없어 빈 줄로 두었다(지어 쓰지 않음)');
      for (let i = 0; i < 3; i++) {
        slide.addText(`${i + 1}.`, { x: X0, y: 1.8 + i * 1.0, w: 0.4, h: 0.4, fontFace, fontSize: BODY, bold: true, color: T.colors.primary });
        slide.addShape(pptx.ShapeType.line, { x: X0 + 0.45, y: 2.15 + i * 1.0, w: contentW - 0.45, h: 0, line: { color: T.colors.line, width: 0.75 } });
      }
    } else {
      quiz.forEach((q, i) => {
        const y = 1.75 + i * 1.0;
        slide.addText(`${i + 1}. ${q.question}`, { x: X0, y, w: contentW, h: 0.45, fontFace, fontSize: BODY, bold: true, color: T.colors.text });
        slide.addShape(pptx.ShapeType.line, { x: X0 + 0.3, y: y + 0.8, w: contentW - 0.3, h: 0, line: { color: T.colors.line, width: 0.75, dashType: 'dash' } });
      });
      // 답은 발표자 노트에만 — 장에는 빈 줄
      const notes = quiz.map((q, i) => `${i + 1}. ${q.answer?.trim() || '(답 미기재)'}`).join('\n');
      slide.addNotes(`답(입력 원문)\n${notes}`);
    }
  }

  // E6 교육 확인 서명부(빈칸)
  {
    const { slide } = newSlide('E6', '교육 확인 서명부', `${course.label} · ${s.educationDate} · 교육 시간과 교육자는 사업장 기록 서식에 적는다`);
    const half = Math.ceil(signatureRows / 2);
    const colW = [0.6, 2.0, 1.5, 1.2];
    const tw = colW.reduce((a, b) => a + b, 0);
    for (let part = 0; part < 2; part++) {
      const start = part * half;
      const n = Math.min(half, signatureRows - start);
      if (n <= 0) break;
      const rows = [head(['번호', '소속·역할', '날짜', '서명']), ...Array.from({ length: n }, (_, i) => [{ text: String(start + i + 1), options: { align: 'center' } }, { text: '' }, { text: '' }, { text: '' }])];
      const rowH = Math.min(0.42, (H - 0.95 - 1.7) / (half + 1));
      slide.addTable(style(rows, [2, 5, 2, 5]) as never, { x: X0 + part * (tw + 0.4), y: 1.7, w: tw, colW, rowH, fontFace, fontSize: T.typeScale.table, valign: 'middle' });
    }
  }

  const out = await output.write();
  return {
    ok: true,
    bytes: new Uint8Array(out),
    slides,
    summary,
    shown: shown.map((h) => h.id),
    omitted: omitted.map((h) => h.id),
    overflowEstimates: overflow,
    warnings,
  };
}

// ───── 프리셋 판(design) — 전 장 프리셋 부품 배치 · 글 언어 ko-KR · 장 순서·내용은 기본 출력과 같다 ─────
// E1 안내 상자 · E2 요약 수 부품(drawB1) + 재해 유형 목록 · E3 목록 · E4 사례 상자 · E5 문제 목록(답은 노트) · E6 서명란.
async function makeEducationDesign(s: EducationSnapshot, opts: EducationOptions, D: DeckDesign): Promise<EducationPptxResult> {
  const topN = opts.topN ?? 6;
  const signatureRows = opts.signatureRows ?? 16;
  const fontFace = opts.fontFace ?? T.fonts.fallback;
  const course = COURSE[s.course];
  const warnings: string[] = [];
  const overflow: OverflowEstimate[] = [];
  const slides: EducationSlideInfo[] = [];
  const pptx = new PptxGenJS();
  const output = lessonOutput(pptx);
  neutralDocProps(pptx, '위험성평가 교육');
  const { S } = pickLayout(pptx, opts.layout, true);
  const kit: Kit = { pptx, d: D, s: S, fontFace };
  const X = D.head.left;
  const BW = D.head.right - D.head.left;
  const meta = `안전보건교육 · ${course.label} · 위험성평가  ·  ${s.educationDate}`;
  // 결론 제목(보이는 기본 프리셋만) — 부르는 쪽이 입력에서 센 수·입력 글로 넘긴다. 숨김 프리셋은 받지 않는다
  const cd = isConclusionDesign(D);
  const page = (code: string, title: string, lead?: string, headline?: HeadlinePart[], conclusion?: string): Page => {
    const slide = koSlide(output.addSlide());
    const no = slides.length + 1;
    slides.push({ no, code, title });
    const box = drawHead(pptx, slide, D, S, {
      no,
      meta,
      title,
      lead,
      headline,
      fontFace,
      grow: true,
      conclusion: cd ? conclusion : undefined,
      footLeft: `${s.site}  ·  위험성평가 교육`,
      footRight: `데이터 기준 ${s.basisDate}${s.cycle ? ` · ${s.cycle}` : ''} · ${EDUCATION_TEMPLATE_VERSION}   ${no}`,
    });
    return { slide, no, box };
  };
  const titled = pagedTitle;
  const summary = summarize(s.hazards);
  const { shown, omitted } = pick(s.hazards, topN);
  const ink2 = D.tokens.colors.ink2;

  // E1 표지 — 교육 종류·근거
  {
    const p = page('E1', '우리 사업장 위험성평가 결과', `${s.site} · ${course.label} · ${s.educationDate}`);
    const top = p.box.top / S.k;
    const parts = [
      { text: '이 교육은', tone: 'ink2' as const, breakLine: true },
      { text: course.basis, bold: true, breakLine: true },
      { text: '에 따라 우리 사업장 위험성평가 결과를 함께 확인하는 시간입니다.' },
    ];
    const h = drawCallout({ ...kit, slide: p.slide }, { x: X, y: top, w: BW }, parts);
    const order = '순서: 결과 요약 → 주요 위험과 대책 → 사고 사례 → 확인 문제 → 교육 확인 서명';
    const note = D.tokens.type.note;
    const oh = wrapLines(order, capacityOf(S.x(BW), S.pt(note), 1)) * note * LINE_H + 12;
    p.slide.addText(order, { x: S.x(X), y: S.y(top + h + 32), w: S.x(BW), h: S.y(oh), fontFace, fontSize: S.pt(D.tokens.type.note), color: ink2, valign: 'top', margin: 0 });
  }

  // E2 결과 요약 — 허용 여부별 개수(요약 수 부품) · 재해 유형 상위는 다음 장 목록
  {
    // app — 제목 자리에 두 줄 요약 문장(이 장의 허용 불가 수 · 없으면 평가한 수). 문장이 요점 줄을 대신한다
    const headline = summaryHeadline(D, S, summary.unacceptable ? [{ text: '평가한 위험요인 중', breakLine: true }, { text: `허용 불가 ${summary.unacceptable}건`, accent: true }, { text: '을 먼저 줄여요' }] : [{ text: '평가한 위험요인', breakLine: true }, { text: `${summary.total}건`, accent: true }, { text: '을 함께 살펴봐요' }]);
    const sc = [summary.unacceptable ? `허용 불가 ${summary.unacceptable}건` : '', summary.conditional ? `조건부 ${summary.conditional}건` : ''].filter(Boolean).join(' · ');
    const p = page('E2', '평가 결과 한눈에', headline ? undefined : `평가한 위험요인 ${summary.total}건`, headline, sc || undefined);
    const kpis: Kpi[] = [
      { key: 'unacceptable', label: '허용 불가 — 바로 줄여야 할 위험', value: String(summary.unacceptable), risk: true },
      // 고정 라벨은 가장 좁은 카드(quiet)에도 들게 짧게
      { key: 'conditional', label: '조건부 — 대책 지키며 작업', value: String(summary.conditional), risk: false },
      { key: 'acceptable', label: '허용 — 지금 대책 유지', value: String(summary.acceptable), risk: false },
      ...(summary.unknown ? [{ key: 'unknown', label: '허용 여부 판정 전', value: String(summary.unknown), risk: false }] : []),
    ];
    const r = drawB1({ ...kit, slide: p.slide }, kpis, {
      note: summary.byConsequence.length ? '많이 나온 재해 유형은 다음 장에서 이어 봅니다.' : '',
      accentKey: 'unacceptable',
      mutedKey: 'unknown',
      flowLabels: ['바로 줄일 위험', '대책으로 관리하는 위험'],
    });
    if (r.shrunk.length) warnings.push(`E2(${D.id}): 한 번 축소 — ${r.shrunk.join(', ')}`);
    recordChecks(p.no, 'E2', D.id, r.checks, overflow, warnings);
  }
  const top5 = summary.byConsequence.slice(0, 5);
  if (top5.length)
    listPages({
      kit,
      code: 'E2',
      cap: 5,
      emptyText: '',
      overflow,
      warnings,
      roomPx: roomPxOf(D, S, false),
      spec: { code: 'E2', cols: [{ key: 'consequence', caption: '많이 나온 재해 유형', ratio: 4 }, { key: 'count', caption: '위험요인 수', ratio: 1 }] },
      rows: top5.map(([k, v]) => ({ id: k, cells: [{ text: k, bold: true }, { text: `${v}건` }] })),
      newPage: (pi, n) => page('E2', titled('많이 나온 재해 유형', pi, n)),
    });

  // E3 주요 위험과 대책 — TBM 과 같은 고르는 순서
  {
    const lead = omitted.length ? `위험이 큰 순서로 ${shown.length}건 — 나머지 ${omitted.length}건은 위험성평가표에서 확인` : undefined;
    const { spec, listRows: rows, tone } = lessonPlan(shown, !!lead, opts, warnings);
    listPages({ kit, code: 'E3', spec, rows, cap: 12, emptyText: '', overflow, warnings, roomPx: roomPxOf(D, S, !!lead), newPage: (pi, n) => page('E3', titled('꼭 알아야 할 위험과 대책', pi, n), lead, undefined, shown.length ? `꼭 알아야 할 위험 ${shown.length}건` : undefined) });
    // E3 빈도·강도 점 척도(위험 4건까지 표, 5건부터 두 단 카드) — 보이는 기본 프리셋만, E3 에 실린 위험만. 대책 뒤 값은 교안에 싣지 않는다 · 알약 = 허용 여부
    if (cd) {
      const title = '빈도·강도로 본 위험';
      const lead3 = '채운 점의 수가 빈도·강도 값입니다.';
      scalePages({
        kit,
        code: 'E3',
        pillCaption: '허용 여부',
        warnings,
        roomPx: bodyRoomFor(D, S, { title: `${title} (9/9)`, lead: lead3, grow: true }) - 12,
        entries: shown.map((h) => ({
          id: h.id,
          name: h.situation || '-',
          states: [{ when: '대책 전' as const, f: h.frequency, s: h.severity }],
          ...(h.acceptability ? { pill: { text: ACC_LABEL[h.acceptability], tone: tone(h.acceptability) } } : {}),
        })),
        newPage: (pi, n) => page('E3', titled(title, pi, n), lead3, undefined, shown.length ? `꼭 알아야 할 위험 ${shown.length}건` : undefined),
      });
    }
  }
  // E3 현장 사진 — E3 에 실린 위험의 사진(side site)을 두 장씩
  drawSitePages(
    educationSite(s, shown, warnings),
    (pi, n) => {
      const p = page('E3', titled('현장 사진', pi, n), SITE_LEAD);
      return { slide: p.slide, no: p.no, box: designSiteBox(kit, p.box) };
    },
    designSiteStyle(kit),
    (no, checks, note) => {
      recordChecks(no, 'E3', D.id, checks, overflow, warnings);
      if (note) warnings.push(`E3(${D.id}) ${no}장: ${note}`);
    },
  );

  // E4 사고 사례 — 입력이 준 것만, 출처 표시
  const cases = s.cases ?? [];
  if (!cases.length) warnings.push('사례가 없어 E4 를 뺐다(사례는 지어 쓰지 않음 — 재해 사례집 등 출처가 있는 것을 넣는다)');
  cases.slice(0, 2).forEach((c, i, all) => {
    const p = page('E4', `이런 사고가 있었습니다${all.length > 1 ? ` (${i + 1}/${all.length})` : ''}`, c.accidentType ? `재해 유형: ${c.accidentType}` : undefined);
    const top = p.box.top / S.k;
    const h = drawCallout({ ...kit, slide: p.slide }, { x: X, y: top, w: BW }, [{ text: c.title, bold: true, breakLine: true }, { text: c.text }]);
    const src = `출처: ${c.source?.trim() || '미기재'}`;
    const sh = D.tokens.type.note * 1.2 + 4;
    p.slide.addText(src, { x: S.x(X), y: S.y(top + h + 20), w: S.x(BW), h: S.y(sh), fontFace, fontSize: S.pt(D.tokens.type.note), color: ink2, valign: 'top', margin: 0 });
    checkCallout(kit, p.no, 'E4', c.id, 'text', c.text, BW, h + 20 + sh, (p.box.bottom - p.box.top) / S.k, overflow, warnings);
  });
  if (cases.length > 2) warnings.push(`사례 ${cases.length}건 중 2건만 실었다`);

  // E5 확인 문제 — 입력 원문, 없으면 빈 줄 · 답은 발표자 노트에만
  {
    const quiz = quizShown(s, warnings);
    if (!quiz.length) warnings.push('확인 문제가 없어 빈 줄로 두었다(지어 쓰지 않음)');
    const qs = quiz.length ? quiz.map((q) => q.question) : ['', '', ''];
    const rows: ListRow[] = qs.map((q, i) => ({ id: `quiz[${i}]`, cells: [{ text: q ? `${i + 1}. ${q}` : `${i + 1}.`, bold: true }, { text: '' }] }));
    const lead = '교육 내용을 이해했는지 함께 확인합니다.';
    const pages = listPages({
      kit,
      code: 'E5',
      cap: 5,
      emptyText: '',
      overflow,
      warnings,
      roomPx: roomPxOf(D, S, true),
      spec: { code: 'E5', cols: [{ key: 'question', caption: '문제', ratio: 6 }, { key: 'answer', caption: '답 적는 칸', ratio: 3 }] },
      rows,
      newPage: (pi, n) => page('E5', titled('확인 문제', pi, n), lead, undefined, quiz.length ? `확인 문제 ${quiz.length}개` : undefined),
    });
    if (quiz.length) {
      const notes = quiz.map((q, i) => `${i + 1}. ${q.answer?.trim() || '(답 미기재)'}`).join('\n');
      for (const pg of pages) (pg.slide as unknown as { addNotes(t: string): void }).addNotes(`답(입력 원문)\n${notes}`);
    }
  }

  // E6 교육 확인 서명부(빈칸)
  {
    const p = page('E6', '교육 확인 서명부', `${course.label} · ${s.educationDate} · 교육 시간과 교육자는 사업장 기록 서식에 적는다`);
    const r = drawSign({ ...kit, slide: p.slide }, p.box, signatureRows);
    if (r.shrunk) warnings.push(`E6(${D.id}) ${p.no}장: 서명부 ${r.drawn}행이 본문 높이에 들도록 글자를 ${r.pt}pt 로 줄였다`);
    // 다 들지 않으면 남은 행은 이어지는 장에(번호 이어서)
    if (r.rest > 0) warnings.push(`E6(${D.id}) ${p.no}장: 서명부 ${signatureRows}행 중 ${r.drawn}행만 본문 높이에 들어 ${r.rest}행은 이어지는 장에 실었다`);
    for (let next = r.drawn + 1, rest = r.rest; rest > 0; ) {
      const q = page('E6', '교육 확인 서명부(이어서)', `${course.label} · ${s.educationDate} · 교육 시간과 교육자는 사업장 기록 서식에 적는다`);
      const rr = drawSign({ ...kit, slide: q.slide }, q.box, rest, { startNo: next });
      // 머리가 같은 장이라 자리가 늘지 않는다 — 한 행도 못 그리면 멈춘다(끝없이 장을 만들지 않는다)
      if (!rr.drawn) {
        warnings.push(`E6(${D.id}) ${q.no}장: 서명부 ${rest}행(${next}번부터)을 실을 자리가 없다`);
        break;
      }
      next += rr.drawn;
      rest = rr.rest;
    }
  }

  const out = await output.write();
  return { ok: true, bytes: new Uint8Array(out), slides, summary, shown: shown.map((h) => h.id), omitted: omitted.map((h) => h.id), overflowEstimates: overflow, warnings };
}
