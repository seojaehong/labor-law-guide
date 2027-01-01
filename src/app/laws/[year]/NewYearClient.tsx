'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, ClipboardCopy, FileDown } from 'lucide-react';
import type { NewYearArea } from '@/content/laws-newyear';
import { BYLINE } from '@/lib/byline';
import { copyRich, ddayLabel, download, fmtDate, lawGoUrl, promulgationLabel, todayKST } from '@/lib/laws/format';
import { copyNewYear, newYearDescription, type NewYearCard } from '@/lib/laws/newyear';
import { recordNewYearClick } from '@/lib/laws/newyear-clicks';
import type { AnnualFont, NewYearDeckModel, NewYearStyle } from '@/lib/office/pptx/newyear';
import type { TemplatePreview } from '@/lib/office/pptx/newyear-template';
import TemplatePicker from './TemplatePicker';
import SubscribeButton from '../SubscribeButton';
import AiPromptPanel from './AiPromptPanel';
import FeedbackForm from './FeedbackForm';

const styles = {
  report: '보고서형', toss: '카드형', consulting: '컨설팅형', blue: '공공 보고서형(블루)',
} satisfies Record<NewYearStyle, string>;
const fonts = {
  present: { name: '프리젠테이션체', family: 'YE Deck Present' },
  square: { name: '나눔스퀘어 네오', family: 'YE Deck Square' },
} as const satisfies Record<string, { name: string; family: AnnualFont }>;

type Props = {
  year: number;
  /** 서버가 만든 소개 문구. 화면에서 날짜를 읽은 뒤에는 그날 기준 문구로 바꾼다 */
  description: string;
  checked: string;
  model: NewYearDeckModel;
  areaLabels: Record<NewYearArea, string>;
  /** 「하위법령 예고 현황」을 확인한 날. 예고가 없는 해면 빈 글자 */
  prenoticesChecked: string;
  /** 「바뀌는 숫자」 아래 급여 표 */
  payroll: ReactNode;
  children: ReactNode;
};

export default function NewYearClient({ year, description, checked, model, areaLabels, prenoticesChecked, payroll, children }: Props) {
  const { rates, items } = model;
  const [makingPpt, setMakingPpt] = useState(false);
  const [style, setStyle] = useState<NewYearStyle>('report');
  const [font, setFont] = useState<keyof typeof fonts>('present');
  const templateButton = useRef<HTMLButtonElement>(null);
  const template = useRef<HTMLInputElement>(null);
  const [upload, setUpload] = useState<{ source?: TemplatePreview['source']; preview?: TemplatePreview }>();
  const [pickerError, setPickerError] = useState('');
  const [area, setArea] = useState<string | null>(null);
  const [today, setToday] = useState('');
  const [message, setMessage] = useState('');
  const [feedbackItem, setFeedbackItem] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const syncDate = () => setToday(todayKST());
    const restore = () => {
      syncDate();
      setArea(new URLSearchParams(location.search).get('area'));
    };
    restore();
    window.addEventListener('popstate', restore);
    const tick = setInterval(syncDate, 60_000);
    return () => {
      window.removeEventListener('popstate', restore);
      clearInterval(tick);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const areas = (Object.keys(areaLabels) as NewYearArea[]).filter(a => items.some(i => i.area === a));
  const selected = areas.find(a => a === area);
  const visible = selected ? items.filter(i => i.area === selected) : items;

  function choose(next?: NewYearArea) {
    const url = new URL(location.href);
    if (next) url.searchParams.set('area', next);
    else url.searchParams.delete('area');
    if (url.href !== location.href) history.pushState(null, '', url);
    setArea(next ?? null);
  }

  function toast(text: string) {
    setMessage(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(''), 2800);
  }

  async function copy(cards: NewYearCard[], action: 'copy-all' | 'copy-item') {
    const ok = await copyRich(copyNewYear(cards));
    toast(ok ? '출처와 함께 복사했습니다.' : '복사하지 못했습니다. 클립보드 권한을 확인해 주세요.');
    recordNewYearClick(action, ok);
  }

  async function deckFonts(company: boolean) {
    const path = company ? 'YEDeckSans' : font + '/' + fonts[font].family.replaceAll(' ', '');
    async function load(weight: 'Regular' | 'Bold') {
      const response = await fetch(`/fonts/deck/${path}-${weight}.fntdata`, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error('Font download failed: ' + response.status);
      const buffer = await response.arrayBuffer();
      const header = new DataView(buffer);
      if (header.getUint32(0, true) !== buffer.byteLength || header.getUint16(34, true) !== 0x504c) {
        throw new Error('Invalid EOT font');
      }
      return new Uint8Array(buffer);
    }
    try {
      const [regular, bold] = await Promise.all([load('Regular'), load('Bold')]);
      return { regular, bold };
    } catch (error) {
      console.warn('PPT font embedding unavailable', error);
      return undefined;
    }
  }

  function closePicker() {
    setUpload(undefined);
    requestAnimationFrame(() => templateButton.current?.focus());
  }

  async function openTemplate(file: File) {
    const refusal = !/\.pptx$/i.test(file.name) ? '.pptx 파일만 사용할 수 있습니다.'
      : file.size > 80 * 1024 ** 2 ? '80MB 이하의 PPTX 파일을 골라 주세요.' : '';
    if (refusal) {
      recordNewYearClick('ppt-company-open', false);
      return toast(refusal);
    }
    setMakingPpt(true);
    setPickerError('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { inspect, previewTemplate } = await import('@/lib/office/pptx/newyear-template');
      const source = await inspect(bytes);
      recordNewYearClick('ppt-company-open', true);
      try {
        setUpload({ source, preview: await previewTemplate(source) });
      } catch (error) {
        console.warn('Template preview unavailable', error);
        setPickerError(error instanceof Error ? error.message : '장 미리보기를 열지 못했어요.');
        setUpload({ source });
      }
    } catch (error) {
      console.error('Template read failed', error);
      recordNewYearClick('ppt-company-open', false);
      setUpload({});
      setPickerError('파일을 열지 못했습니다. 다른 양식을 고르거나 기본 PPT로 받아 주세요.');
    } finally {
      setMakingPpt(false);
    }
  }

  async function downloadPpt(choice?: TemplatePreview['choice'], phrases?: Record<string, boolean>, mode: 'auto' | 'manual' | 'default' | 'decor' = 'auto') {
    setMakingPpt(true);
    setPickerError('');
    const source = mode !== 'default' && upload?.source;
    const action = source ? 'ppt-company' : `ppt-${style}-${font}` as const;
    try {
      let request: ReturnType<typeof deckFonts> | undefined;
      const loadFonts = () => request ??= deckFonts(!!source);
      const result = source
        ? await (await import('@/lib/office/pptx/newyear-template')).makeNewYearPptxWithTemplate(
          model, { year, checked, loadFonts, decorOnly: mode === 'decor', allowFallback: mode === 'auto' }, source, choice, phrases)
        : await (await import('@/lib/office/pptx/newyear')).makeNewYearPptx(model, {
          year, checked, style, fonts: await loadFonts(), family: fonts[font].family,
        });
      const systemFont = request && !(await request);
      const { bytes, warnings } = result;
      for (const warning of warnings) console.warn(`/laws/${year} PPT: ${warning}`);
      const notices: string[] = [];
      let suffix: string;
      if ('level' in result) {
        const applied = ['기본', '회사색상', '회사장식', '회사양식'][result.level];
        suffix = '_' + applied + (systemFont ? '_맑은 고딕' : '');
        if (result.fallbackReason) notices.push(result.fallbackReason);
        if (result.level === 0) notices.push('회사 양식을 읽지 못해 기본 PPT로 만들었습니다.');
        if (result.level === 1) notices.push(systemFont
          ? '회사 장표를 복제할 수 없어 회사 색상만 적용했습니다.'
          : '회사 장표를 복제할 수 없어 색과 글꼴만 적용했습니다.');
        if (result.level === 2) notices.push('회사 장표를 복제할 수 없어 기본 구성에 회사 장식과 색을 적용했습니다.');
      } else {
        suffix = '_' + styles[style] + '_' + (systemFont ? '맑은 고딕' : fonts[font].name);
      }
      if (systemFont) notices.push('글꼴을 받지 못해 맑은 고딕으로 만들었습니다.');
      download(`${year}_새해_달라지는_노동관계법령${suffix}.pptx`, new Uint8Array(bytes),
        'application/vnd.openxmlformats-officedocument.presentationml.presentation');
      recordNewYearClick('level' in result ? `ppt-company-${result.level}` : action, true);
      if (upload) closePicker();
      if (notices.length) toast(notices.join(' '));
    } catch (error) {
      console.error('PPT download failed', error);
      recordNewYearClick(action, false);
      if (upload) setPickerError('선택한 장으로 만들지 못했어요. 다른 장이나 파일을 골라 주세요.');
      else toast('PPT를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setMakingPpt(false);
    }
  }

  return (
    <>
      <header className="lr-hero">
        <p className="lr-eyebrow">법제처 원문 기준 · {checked} 확인</p>
        <h1 className="lr-h1">{year}년 새해 달라지는 노동관계법령</h1>
        <p className="lr-lead">{today ? newYearDescription(year, today) : description}</p>
      </header>
      {rates.length > 0 && (
        <section className="ny-numbers">
          <h2>바뀌는 숫자</h2>
          <div className="ny-rates">
            {rates.map(rate => (
              <div className="ny-rate" key={rate.label}>
                <h3>{rate.label}</h3>
                <div className="ny-value">
                  {rate.previous && <span><small>{year - 1}년</small>{rate.previous}</span>}
                  {rate.previous && rate.current && <ArrowRight size={20} aria-hidden />}
                  {rate.current && <strong><small>{year}년</small>{rate.current}</strong>}
                </div>
                <p>{rate.note}</p>
              </div>
            ))}
          </div>
        </section>
      )}
      {payroll}
      <section className="ny-core">
        <div className="ny-row">
          <h2 aria-live="polite">핵심 항목 {visible.length}건</h2>
          {items.length > 0 && (
            <button className="lr-btn lr-btn-ghost" onClick={() => copy(items, 'copy-all')} title="모든 분야의 핵심 항목 복사">
              <ClipboardCopy size={16} aria-hidden />전체 복사
            </button>
          )}
        </div>
        {items.length > 0 && (
          <div className="ny-export">
            <fieldset className="ny-styles" disabled={makingPpt}>
              <legend>디자인</legend>
              {(Object.keys(styles) as NewYearStyle[]).map(value => (
                <label key={value}>
                  <Image unoptimized src={`/newyear/${value}.png`} alt="" width={128} height={72} />
                  <span><input type="radio" name="ppt-style" value={value} checked={style === value}
                    onChange={() => setStyle(value)} />{styles[value]}</span>
                </label>
              ))}
            </fieldset>
            <div className="ny-row">
              <fieldset className="ny-fonts" disabled={makingPpt}>
                <legend>글꼴</legend>
                {(Object.keys(fonts) as (keyof typeof fonts)[]).map(value => (
                  <label key={value}>
                    <input type="radio" name="ppt-font" value={value} checked={font === value}
                      onChange={() => setFont(value)} />
                    {fonts[value].name}
                  </label>
                ))}
              </fieldset>
              <button className="lr-btn" onClick={() => downloadPpt()} disabled={makingPpt} title="전체 항목을 담습니다">
                <FileDown size={16} aria-hidden />{makingPpt ? '만드는 중…' : 'PPT 내려받기'}
              </button>
            </div>
            <p className="ny-howto">받은 PPT에서 바꾸기(Ctrl+H)로 [기관명], [부서명], [작성일]을 채우세요. 기관명은 모든 장에, 부서명과 작성일은 표지에 들어갑니다.</p>
          </div>
        )}
        {items.length > 0 && (
          <div className="ny-template">
            <button ref={templateButton} type="button" disabled={makingPpt} onClick={() => template.current?.click()} aria-describedby="ny-privacy">
              우리 회사 양식으로 받기
            </button>
            <input ref={template} hidden type="file" accept=".pptx" onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void openTemplate(file);
            }} />
            <span id="ny-privacy">올린 파일은 이 브라우저 안에서만 읽고 어디에도 보내지 않습니다.</span>
          </div>
        )}
        {upload && <TemplatePicker canApply={!!upload.source} preview={upload.preview} busy={makingPpt} error={pickerError}
          onCancel={closePicker} onMake={(choice, phrases, manual) => downloadPpt(choice, phrases, manual ? 'manual' : 'auto')}
          onDefault={() => downloadPpt(undefined, undefined, 'default')}
          onDecor={phrases => downloadPpt(undefined, phrases, 'decor')} />}
        <AiPromptPanel year={year} checked={checked} model={model} />
        <div className="ny-areas" role="group" aria-label="분야">
          <button className="lr-chip" aria-pressed={!selected} onClick={() => choose()}>전체</button>
          {areas.map(a => (
            <button key={a} className="lr-chip" aria-pressed={selected === a} onClick={() => choose(a)}>
              {areaLabels[a]}
            </button>
          ))}
        </div>
        {visible.map(item => (
          <article key={item.id} id={item.id} className="ny-card">
            <div className="ny-row">
              <div className="ny-when">
                <span>{fmtDate(item.date)}</span>
                {today && <strong>{item.date < today ? '시행 중' : ddayLabel(item.date, today)}</strong>}
              </div>
              <button className="lr-btn lr-btn-ghost lr-btn-sm" onClick={() => copy([item], 'copy-item')}>
                <ClipboardCopy size={15} aria-hidden />복사
              </button>
            </div>
            <h3>{item.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-[var(--lr-body)]">근거 {item.basisText}</p>
            <ul className="ny-promul">
              {item.events.filter(e => e.promulgations.length).map(e => (
                <li key={e.id}>
                  <a href={lawGoUrl(e.promulgations[0].mst, e.date)} target="_blank" rel="noreferrer">
                    {`「${e.law}」 ${promulgationLabel(e)}`}
                  </a>
                </li>
              ))}
            </ul>
            <ul className="ny-points">{item.points.map(point => <li key={point}>{point}</li>)}</ul>
            {item.detailGuide && <details open className="mt-3 text-sm leading-relaxed">
              <summary className="font-semibold cursor-pointer">{item.detailGuide.title}</summary>
              <p className="mt-2">{item.detailGuide.lead}</p>
              <dl className="ny-terms mt-2">{item.detailGuide.rows.map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}</dl>
              <p className="mt-2">{item.detailGuide.note}</p>
              <ul className="ny-promul">{item.detailSources?.map(source => (
                <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.label}</a></li>
              ))}</ul>
            </details>}
            <div className="ny-tasks">
              <p><b>해당:</b> {item.who}</p>
              <p><b>할 일:</b> {item.action}</p>
            </div>
            {item.pending && <p className="ny-pending"><b>하위법령 확정 전</b> {item.pending}
              {item.prenotice && <> <a href={`#prenotice-${item.prenotice}`}>예고안 보기</a></>}</p>}
            {item.terms?.length ? (
              <dl className="ny-terms">
                {item.terms.map(([word, plain]) => (
                  <div key={word}><dt>{word}</dt><dd>{plain}</dd></div>
                ))}
              </dl>
            ) : null}
            <div className="ny-links">
              {item.events.map(e => (
                <a key={e.id} href={`/laws?view=all&event=${encodeURIComponent(e.id)}`}>
                  {e.law} · {fmtDate(e.date)}
                </a>
              ))}
              <a href="#feedback" onClick={() => setFeedbackItem(item.id)}>틀리거나 빠진 내용 알려 주기</a>
            </div>
          </article>
        ))}
      </section>
      {children}
      <FeedbackForm year={year} items={items} item={feedbackItem} onItem={setFeedbackItem} />
      <footer className="lr-foot">
        <p>만든 사람 {BYLINE} · 출처 국가법령정보센터(법제처) Open API</p>
        <p>핵심 항목 {items.length}건은 {fmtDate(checked.replaceAll('-', ''))}에 법제처 원문과 맞춰 봤습니다.
          {prenoticesChecked && <> 하위법령 예고 현황은 {fmtDate(prenoticesChecked.replaceAll('-', ''))}에 정부 공고로 확인했습니다.</>}
          {' '}그 밖의 개정 목록은 자동으로 모은 것이라 따로 맞춰 보지 않았습니다.</p>
        <p>법적 효력은 관보와 <a href="https://www.law.go.kr" target="_blank" rel="noreferrer">국가법령정보센터</a> 원문을 따릅니다. 복사한 글에는 출처와 원문 링크가 붙습니다.</p>
        <div className="ny-row">
          <Link href="/laws">법령 개정 전체 보기 →</Link>
          <SubscribeButton laws={[]} rulesOnly={false} lawsOnly={false}
            onDownload={(path) => location.assign(path)} toast={toast} />
        </div>
      </footer>
      {message && <div className="lr-toast" role="status">{message}</div>}
    </>
  );
}
