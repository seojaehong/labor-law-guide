'use client';

import { recordBrowserToolUsage } from '@/lib/browser-tool-usage';
import { useEffect, useRef, useState } from 'react';
import { AdvisoryCards, AdvisoryDetails, NumberChangesCard } from '../tools/toego/AdvisoryCards';
import { ADVICE, CHECK_LABELS, EDITOR_REVIEW as copy, GENRE_OPTIONS, type ToegoGenre } from '../tools/toego/copy';
import type { LegacyReviewBridge, IssuedLocation, IssuedReview, ReviewBridge } from '@/lib/toego/editor-review';

type Props = {
  bridge?: ReviewBridge | LegacyReviewBridge;
  engine: 'loading' | 'ready' | 'error';
  retryEngine: () => void;
  loaded: boolean;
  writable: boolean;
  genre: ToegoGenre;
  onGenre: (genre: ToegoGenre) => void;
  onClose: () => void;
};

export function revealReviewLine(top: number, bottom: number, focusedCard?: HTMLButtonElement) {
  const menuBottom = document.querySelector('.editorial-nav')?.getBoundingClientRect().bottom ?? 0;
  const viewport = window.visualViewport;
  const viewportTop = Math.max(viewport?.offsetTop ?? 0, menuBottom);
  const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
  if (focusedCard) {
    const card = focusedCard.getBoundingClientRect();
    const bothTop = Math.min(top, card.top);
    const bothBottom = Math.max(bottom, card.bottom);
    const bothFit = Math.ceil(bothBottom - viewportBottom) <= Math.floor(bothTop - viewportTop);
    top = bothFit ? bothTop : card.top;
    bottom = bothFit ? bothBottom : card.bottom;
  }
  // A scroll delta in this interval keeps both ends in the unobscured viewport.
  const minDelta = Math.ceil(bottom - viewportBottom);
  const maxDelta = Math.floor(top - viewportTop);
  const delta = Math.min(maxDelta, Math.max(0, minDelta));
  if (delta) window.scrollBy({ top: delta, behavior: 'instant' });
}

export default function ReviewPanel({ bridge, engine, retryEngine, loaded, writable, genre, onGenre, onClose }: Props) {
  const [review, setReview] = useState<IssuedReview>();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<IssuedLocation>();
  const [choosing, setChoosing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const counted = useRef(false);

  const report = (result: 'ok' | 'error') => {
    if (counted.current) return;
    counted.current = true;
    recordBrowserToolUsage('hwp-editor-review', result);
  };

  useEffect(() => {
    let live = true;
    let revision = 0;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const version = ++revision;
      clearTimeout(timer);
      setSelected(undefined);
      setReview(undefined);
      setError('');
      bridge?.invalidate();
      if (loaded && engine === 'error') report('error');
      if (!bridge || engine !== 'ready') return;
      const source = bridge;
      timer = setTimeout(async () => {
        try {
          if (!live || revision !== version || !loaded) return;
          const checked = await source.read(genre);
          if (!checked || !live || revision !== version) return;
          setReview(checked);
          if (checked.ok || checked.message !== '빈 글') report(checked.ok ? 'ok' : 'error');
        } catch {
          if (live && revision === version) {
            setError(copy.failed);
            report('error');
          }
        }
      }, 350);
    }
    const unsubscribe = bridge?.subscribe(schedule);
    schedule();
    return () => { live = false; clearTimeout(timer); unsubscribe?.(); bridge?.invalidate(); };
  }, [bridge, genre, attempt, engine, loaded]);

  function visit(card: IssuedLocation, replace = false, focusedCard?: HTMLButtonElement) {
    if (!bridge || !card.target) return;
    try {
      const ok = replace && card.replacement !== undefined
        ? bridge.replace(card)
        : bridge.select(card, (top, bottom) => revealReviewLine(top, bottom, focusedCard));
      if (!ok) { setError(copy.stale); setSelected(undefined); return; }
      setError('');
      if (replace) setAttempt(n => n + 1);
      else setSelected(card);
    } catch { setError(copy.stale); setSelected(undefined); }
  }

  const message = review?.message === '빈 글' ? copy.empty : review?.message;
  const status = error || (engine === 'error' ? copy.failed : !loaded ? copy.waiting : !bridge ? copy.failed : !review ? copy.checking : !review.ok ? message ?? copy.failed : undefined);
  const notes = review?.notes ?? [];
  return (
    <aside className="he-review" data-engine-ready={engine === 'ready'} aria-label={copy.title}>
      <header className="he-review-head">
        <div className="he-review-title"><h2>{copy.title}</h2><button onClick={onClose}>{copy.close}</button></div>
        {review?.displayedOnly && <small>{ADVICE.displayed}</small>}
        <div className="he-counts">{(['A', 'B', 'note'] as const).map(g => (
          <div key={g} data-grade={g}><b>{review?.counts[g] ?? (loaded ? '–' : 0)}</b><span>{copy.grades[g]}{g !== 'note' && ' ' + g}</span></div>
        ))}</div>
        <div className="he-genre">{copy.genre}
          {choosing ? <select aria-label={copy.genre} autoFocus value={genre} onChange={e => {
            const option = GENRE_OPTIONS.find(o => o.value === e.target.value);
            if (option && option.value !== genre) { counted.current = false; onGenre(option.value); }
            setChoosing(false);
          }} onBlur={() => setChoosing(false)}>{GENRE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            : <><b>{GENRE_OPTIONS.find(o => o.value === genre)?.label}</b><button onClick={() => setChoosing(true)}>{copy.change}</button></>}
        </div>
      </header>
      <div className="he-review-items">
        {status && <p className="he-review-status" role="status">{status}</p>}
        {engine === 'error' && <button className="he-review-retry" onClick={() => { counted.current = false; retryEngine(); }}>{copy.retry}</button>}
        {error && bridge && <button className="he-review-retry" onClick={() => { counted.current = false; setAttempt(n => n + 1); }}>{copy.retry}</button>}
        <NumberChangesCard comparison={review?.comparison} selected={selected} visit={(card, focused) => visit(card, false, focused)} />
        {review?.ok && !review.comparison && !review.cards.length && !review.advisories.length && !notes.length && <p className="he-review-status">{copy.clean}</p>}
        {review?.limited && <p className="he-review-status">{copy.limited}</p>}
        {(['A', 'B'] as const).map(g => review?.cards.filter(c => c.grade === g).map((card, i) => (
          <div className={'he-review-card' + (selected === card ? ' selected' : '')} key={g + i}>
            <button className="he-card-main" disabled={!card.target}
              onClick={event => visit(card, false, event.detail === 0 ? event.currentTarget : undefined)}>
              <span className="he-card-label" data-grade={g}>{copy.grades[g]} · {CHECK_LABELS[card.check]}</span>
              {card.replacement !== undefined ? <span><s>{card.piece}</s> → <ins>{card.replacement}</ins></span> : <span>{card.piece}</span>}
              <small>{card.reason}</small>
              {card.fix && <small>{copy.hint} · {card.fix}</small>}
            </button>
            <AdvisoryDetails items={card.advisories} />
            {selected === card && writable && card.replacement !== undefined && bridge?.canReplace(card) &&
              <button className="he-replace" onClick={() => visit(card, true)}>{copy.change}</button>}
            {selected === card &&
              <button className="he-show-location" onClick={() => visit(card)}>본문 위치 보기</button>}
          </div>
        )))}
        {review?.ok && <AdvisoryCards cards={review.advisories} />}
        {notes.length > 0 && <details key={attempt + genre}><summary>{copy.grades.note} {notes.length}{copy.unit}</summary>
          {notes.map((n, i) => <p className="he-review-status" key={i}>{n.text}</p>)}</details>}
      </div>
      <footer>{copy.footer}</footer>
    </aside>
  );
}

