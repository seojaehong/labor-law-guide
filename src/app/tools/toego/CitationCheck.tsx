'use client';

// 판례 인용 대조 — 사건 목록 뽑기와 글자 대조는 브라우저(engine.bundle.mjs)에서 한다.
// 판결 전문만 사이트 중계(/api/tools/precedent)에서 받는다. 그 요청에는 사건번호·법원·선고일만 싣는다(문서 글은 싣지 않는다).
import { useState } from 'react';
import { caseKey, checkCitationsBrowser, citedCases, type CitationResult, type FoundBody } from '@/lib/toego/engine.bundle.mjs';
import { CITE } from './copy';

const subBtn = 'inline-flex min-h-[44px] items-center rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:border-[var(--grey-400)] disabled:cursor-not-allowed disabled:opacity-50';

type Problem = 'notConfigured' | 'lookupFailed' | 'limited' | null;

async function fetchBody(c: { court: string; caseNo: string; date: string | null }): Promise<{ body: FoundBody; problem: Problem }> {
  const q = new URLSearchParams({ caseNo: c.caseNo });
  if (c.court) q.set('court', c.court);
  if (c.date) q.set('date', c.date);
  try {
    const res = await fetch(`/api/tools/precedent?${q}`, { headers: { accept: 'application/json' } });
    const j = await res.json().catch(() => null);
    if (res.status === 503) return { body: null, problem: 'notConfigured' };
    if (res.status === 429) return { body: null, problem: 'limited' };
    if (!res.ok || !j?.ok) return { body: null, problem: 'lookupFailed' };
    if (!j.found) return { body: j.court ? { court: j.court, date: j.date ?? null, text: null, source: j.source } : null, problem: null };
    return { body: { court: j.court ?? null, date: j.date ?? null, text: String(j.text ?? ''), source: j.source }, problem: null };
  } catch {
    return { body: null, problem: 'lookupFailed' };
  }
}

export default function CitationCheck({ text }: { text: string }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ count: number; r: CitationResult | null; problem: Problem } | null>(null);

  const run = async () => {
    setRunning(true);
    try {
      const cases = citedCases(text);
      if (!cases.length) {
        setResult({ count: 0, r: null, problem: null });
        return;
      }
      const found: Record<string, FoundBody> = {};
      let problem: Problem = null;
      for (const c of cases) {
        // 설정이 없거나 한도를 넘었으면 남은 사건은 묻지 않는다
        if (problem === 'notConfigured' || problem === 'limited') break;
        const got = await fetchBody(c);
        found[caseKey(c.court, c.caseNo, c.date)] = got.body;
        problem = got.problem ?? problem;
      }
      setResult({ count: cases.length, r: await checkCitationsBrowser(text, found), problem });
    } finally {
      setRunning(false);
    }
  };

  const r = result?.r;
  return (
    <section aria-labelledby="toego-cite" className="mt-8" data-toego-cite>
      <h3 id="toego-cite" className="t-h4 mb-1">{CITE.heading}</h3>
      <p className="text-sm leading-relaxed" style={{ color: 'var(--color-text-primary)' }}>{CITE.lead}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className={subBtn} disabled={running || !text} onClick={run}>{CITE.run}</button>
        <span className="text-xs" style={{ color: 'var(--grey-700)' }}>{CITE.sends}</span>
      </div>
      <div className="mt-3" aria-live="polite">
        {running && <p role="status" className="text-sm" style={{ color: 'var(--grey-700)' }}>{CITE.running}</p>}
        {!running && result && result.count === 0 && <p className="text-sm">{CITE.none}</p>}
        {!running && result?.problem && <p role="alert" className="text-sm" style={{ color: 'var(--color-warn-ink)' }}>{CITE[result.problem]}</p>}
        {!running && r && !r.ok && <p role="alert" className="text-sm" style={{ color: 'var(--color-warn-ink)' }}>{CITE.stopped}</p>}
        {!running && r?.ok && (
          <div data-toego-cite-result>
            <p className="text-base font-semibold" style={{ color: 'var(--color-text-primary)' }}>
              {`${CITE.found(result!.count)} · ${Object.entries(r.caseCounts).map(([k, v]) => `${k} ${v}`).join(' · ')}`}
            </p>
            <h4 className="mb-1 mt-4 text-sm font-semibold">{CITE.casesHeading}</h4>
            <ul className="toego-hits">
              {r.caseChecks.map((c) => (
                <li key={caseKey(c.court, c.caseNo, c.citedDate)}>
                  <p className="text-sm">
                    {`${c.line}${CITE.lineLabel} · ${c.court} ${c.citedDate ?? ''} ${c.caseNo} — ${c.status}`}
                    {c.status === '선고일 다름' && c.foundDate ? ` (전문 ${c.foundDate})` : ''}
                    {c.status !== '확인' && c.foundCourt && c.foundCourt !== c.court ? ` (전문 ${c.foundCourt})` : ''}
                    {c.statusDetail && <span className="block text-xs">{c.statusDetail}</span>}
                  </p>
                </li>
              ))}
            </ul>
            {r.rows.length > 0 && (
              <>
                <h4 className="mb-1 mt-4 text-sm font-semibold">
                  {`${CITE.rowsHeading} — ${Object.entries(r.counts).map(([k, v]) => `${k} ${v}`).join(' · ')}`}
                </h4>
                <ul className="toego-hits">
                  {r.rows.map((x, i) => (
                    <li key={i}>
                      <div className="toego-hit-head">
                        <span className="toego-badge">{x.verdict}</span>
                        <span className="toego-piece">{`「${x.piece}」`}</span>
                      </div>
                      <p className="mt-1 text-xs" style={{ color: 'var(--grey-700)' }}>
                        {`${x.line}${CITE.lineLabel} · ${x.court} ${x.date ?? ''} ${x.caseNo}${x.ratio !== null && x.ratio < 1 ? ` · ${CITE.similarity} ${x.ratio}` : ''}`}
                      </p>
                      {x.near && x.verdict !== '일치' && <p className="mt-0.5 text-xs" style={{ color: 'var(--grey-700)' }}>{`전문: ${x.near}`}</p>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="mt-3 text-xs leading-relaxed" style={{ color: 'var(--grey-700)' }}>{`${CITE.notFoundNote} ${CITE.paraphraseNote}`}</p>
          </div>
        )}
      </div>
    </section>
  );
}
