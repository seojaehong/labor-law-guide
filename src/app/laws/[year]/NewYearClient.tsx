'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, ClipboardCopy, FileDown } from 'lucide-react';
import { NEW_YEAR_AREA_LABEL, type NewYearArea } from '@/content/laws-newyear';
import { copyRich, ddayLabel, download, fmtDate, todayKST } from '@/lib/laws/format';
import { copyNewYear, type NewYearCard } from '@/lib/laws/newyear';
import type { NewYearDeckModel } from '@/lib/office/pptx/newyear';
import SubscribeButton from '../SubscribeButton';

type Props = {
  year: number;
  checked: string;
  model: NewYearDeckModel;
  children: ReactNode;
};

export default function NewYearClient({ year, checked, model, children }: Props) {
  const { rates, items } = model;
  const [makingPpt, setMakingPpt] = useState(false);
  const [area, setArea] = useState<string | null>(null);
  const [today, setToday] = useState('');
  const [message, setMessage] = useState('');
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

  const areas = (Object.keys(NEW_YEAR_AREA_LABEL) as NewYearArea[]).filter(a => items.some(i => i.area === a));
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

  async function copy(cards: NewYearCard[]) {
    const ok = await copyRich(copyNewYear(cards));
    toast(ok ? '출처와 함께 복사했습니다.' : '복사하지 못했습니다. 클립보드 권한을 확인해 주세요.');
  }

  async function downloadPpt() {
    setMakingPpt(true);
    try {
      const { makeNewYearPptx } = await import('@/lib/office/pptx/newyear');
      const { bytes, warnings } = await makeNewYearPptx(model, { year, checked });
      for (const warning of warnings) console.warn(`/laws/${year} PPT: ${warning}`);
      download(`${year}_새해_달라지는_노동관계법령.pptx`, new Uint8Array(bytes),
        'application/vnd.openxmlformats-officedocument.presentationml.presentation');
    } catch (error) {
      console.error('PPT download failed', error);
      toast('PPT를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setMakingPpt(false);
    }
  }

  return (
    <>
      <header className="lr-hero">
        <p className="lr-eyebrow">법제처 원문 기준 · {checked} 확인</p>
        <h1 className="lr-h1">{year}년 새해 달라지는 노동관계법령</h1>
        <p className="lr-lead">{year}년에 시행되는 노동관계법령 개정 가운데 회사가 미리 챙길 것을 골랐습니다.</p>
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
      <section className="ny-core">
        <div className="ny-row">
          <h2 aria-live="polite">핵심 항목 {visible.length}건</h2>
          {items.length > 0 && (
            <div className="ny-row">
              <button className="lr-btn lr-btn-ghost" onClick={() => copy(items)} title="모든 분야의 핵심 항목 복사">
                <ClipboardCopy size={16} aria-hidden />전체 복사
              </button>
              <button className="lr-btn" onClick={downloadPpt} disabled={makingPpt} title="전체 항목을 담습니다">
                <FileDown size={16} aria-hidden />{makingPpt ? '만드는 중…' : 'PPT로 받기'}
              </button>
            </div>
          )}
        </div>
        <div className="ny-areas" role="group" aria-label="분야">
          <button className="lr-chip" aria-pressed={!selected} onClick={() => choose()}>전체</button>
          {areas.map(a => (
            <button key={a} className="lr-chip" aria-pressed={selected === a} onClick={() => choose(a)}>
              {NEW_YEAR_AREA_LABEL[a]}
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
              <button className="lr-btn lr-btn-ghost lr-btn-sm" onClick={() => copy([item])}>
                <ClipboardCopy size={15} aria-hidden />복사
              </button>
            </div>
            <h3>{item.title}</h3>
            <ul className="ny-points">{item.points.map(point => <li key={point}>{point}</li>)}</ul>
            <div className="ny-tasks">
              <p><b>해당:</b> {item.who}</p>
              <p><b>할 일:</b> {item.action}</p>
            </div>
            {item.pending && <p className="ny-pending"><b>하위법령 확정 전</b> {item.pending}</p>}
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
            </div>
          </article>
        ))}
      </section>
      {children}
      <footer className="lr-foot">
        <p>출처: 국가법령정보센터(법제처) Open API. 법령 검수 전 참고 자료입니다.</p>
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
