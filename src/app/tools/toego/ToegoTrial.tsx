'use client';

// 퇴고 체험 — 글을 받아 브라우저 안에서 엔진 판정(engine.bundle.mjs = 엔진 checkProse·checkNorms 묶음)을 돌리고,
// 걸린 곳을 원문에 칠하고 목록으로 보여 준다. 글은 이 컴포넌트 밖(서버·저장소·주소·분석)으로 나가지 않는다 —
// 저장 API 를 부르지 않고 <form> 제출도 쓰지 않는다(분석 도구의 양식 추적에도 걸리지 않게).
// 하나뿐인 예외: serverCheck(서버 팩 설정이 다 있을 때)이고 사용자가 「AI 점검도 함께 돌리기」를 직접 켰을 때만
// /api/tools/toego 에 글을 보낸다. 서버는 줄·칸·등급만 돌려주고 글을 저장하지 않는다(src/lib/toego/server-pack.ts).
// 판례 인용 대조(CitationCheck)는 누를 때만 사건번호·법원·선고일을 사이트 중계(/api/tools/precedent)에 묻는다 — 문서 글은 그쪽으로 나가지 않는다.
import { recordBrowserToolUsage } from '@/lib/browser-tool-usage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { runToegoBrowser, type ToegoResult } from '@/lib/toego/engine.bundle.mjs';
import { CHECKS, hitRange, reviewLocations, segments, type Mark } from '@/lib/toego/highlight';
import { AdvisoryCards, AdvisoryDetails } from './AdvisoryCards';
import CitationCheck from './CitationCheck';
import { ADVICE, CHECK_LABELS, EXAMPLES, GENRE_OPTIONS, GRADE_LABELS, SERVER_CHECK, TRIAL, type ToegoGenre } from './copy';

const brandBtn = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-5 py-2.5 text-[15px] font-semibold transition-[background-color,transform] hover:-translate-y-px bg-[var(--color-brand-solid)] text-[#191f28] hover:bg-[var(--brand-500)] disabled:cursor-not-allowed disabled:opacity-50';
const subBtn = 'inline-flex min-h-[44px] items-center rounded-lg border border-[var(--color-border)] px-4 py-2 text-sm font-semibold text-[var(--color-text-primary)] hover:border-[var(--grey-400)]';

type Checked = { text: string; genre: ToegoGenre; result: ToegoResult };

// src/lib/toego/server-pack.ts 의 SERVER_TEXT_MAX 와 같은 값(그 파일은 서버 전용이라 들이지 않는다)
const SERVER_TEXT_MAX = 100_000;

const cpCount = (s: string) => {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xdc00 && c <= 0xdfff && i > 0 && (s.charCodeAt(i - 1) & 0xfc00) === 0xd800) continue;
    n++;
  }
  return n;
};

function basisOf(m: Mark): string {
  if (m.check === 'prose') return m.rule?.startsWith('kl-') ? 'k-labor 공개 규칙(판례·노동부 회신 빈도로 정함)' : 'im-not-ai 사전(MIT 라이선스)';
  if (m.check === 'spacing') return `한글 맞춤법 ${m.basis ?? ''}`.trim();
  if (m.check === 'punct') return `한글 맞춤법 부록 「문장 부호」 ${m.basis ?? ''}`.trim();
  return '업무 문서 관행(맞춤법 규정이 아님)';
}

/** 점검을 끝낸 응답(멈춤이 아닌 것) */
type Done = ToegoResult & { prose: NonNullable<ToegoResult['prose']>; norms: NonNullable<ToegoResult['norms']> };
const isDone = (r: ToegoResult | undefined): r is Done => Boolean(r?.prose && r.norms);

type ServerHit = { line: number; col?: number; len?: number; grade?: 'A' | 'B'; reason?: string };
type ServerPart = { ok: boolean; counts?: { A: number; B: number }; count?: number; hits?: ServerHit[]; notes?: { text: string }[]; truncated?: boolean };
type ServerState =
  | { state: 'running' }
  | { state: 'error'; message: string }
  | { state: 'done'; text: string; prose: ServerPart; semantic: ServerPart; rhetoric: ServerPart };

async function fetchServerCheck(text: string, genre: ToegoGenre): Promise<ServerState> {
  try {
    const res = await fetch('/api/tools/toego', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, genre }),
      cache: 'no-store',
    });
    const body = await res.json().catch(() => null);
    if (res.status === 429) return { state: 'error', message: SERVER_CHECK.limited };
    if (body?.reason === '10만 자 초과') return { state: 'error', message: SERVER_CHECK.tooLong };
    if (body?.error === 'CHECK_TIMEOUT') return { state: 'error', message: SERVER_CHECK.timeout };
    if (body?.rrnLines) return { state: 'error', message: `${body.error} ${TRIAL.rrnLines}: ${body.rrnLines.map((n: number) => `${n}줄`).join(', ')}` };
    if (!res.ok || !body?.prose || !body.semantic || !body.rhetoric) return { state: 'error', message: SERVER_CHECK.failed };
    return { state: 'done', text, prose: body.prose, semantic: body.semantic, rhetoric: body.rhetoric };
  } catch {
    return { state: 'error', message: SERVER_CHECK.failed };
  }
}

export default function ToegoTrial({ serverCheck = false }: { serverCheck?: boolean } = {}) {
  const [useServer, setUseServer] = useState(false);
  const [server, setServer] = useState<ServerState | null>(null);
  // 마지막 요청의 답만 화면에 올린다(지우거나 다시 점검한 뒤 앞선 답이 늦게 와도 덮지 않게)
  const serverRun = useRef(0);
  // 글을 보내기 직전에 다시 보는 동의 — 누를 때(useServer)와 보낼 때(consent) 모두 켜져 있어야 보낸다
  const consent = useRef(false);
  useEffect(() => () => { consent.current = false; }, []);
  const [genre, setGenre] = useState<ToegoGenre>('legal');
  const [text, setText] = useState('');
  const [running, setRunning] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const originalRef = useRef<HTMLDivElement>(null);
  const count = useMemo(() => cpCount(text), [text]);

  const run = (t: string, g: ToegoGenre) => {
    setRunning(true);
    setFocus(null);
    const id = ++serverRun.current;
    setServer(null);
    // 「점검 중입니다」가 먼저 그려지게 한 박자 미룬다(긴 글은 수백 ms 걸린다)
    window.setTimeout(() => {
      try {
        const result = runToegoBrowser({ text: t, genre: g });
        setChecked({ text: t, genre: g, result });
        // 사용자가 직접 켰을 때만, 그리고 브라우저 점검이 멈추지 않은 글만 서버로 보낸다 — 주민등록번호 모양이 있는 글은 나가지 않는다
        if (serverCheck && useServer && consent.current && isDone(result) && serverRun.current === id) {
          if (cpCount(t) > SERVER_TEXT_MAX) setServer({ state: 'error', message: SERVER_CHECK.tooLong });
          else {
            setServer({ state: 'running' });
            fetchServerCheck(t, g).then((s) => { if (serverRun.current === id) setServer(s); });
          }
        }
        recordBrowserToolUsage('toego', result.ok ? 'ok' : 'error');
      } catch (error) {
        recordBrowserToolUsage('toego', 'error');
        throw error;
      } finally {
        setRunning(false);
      }
    }, 0);
  };

  const loadExample = (i: number) => {
    const e = EXAMPLES[i];
    setText(e.text);
    setGenre(e.genre);
    run(e.text, e.genre);
  };

  const view = useMemo(() => {
    if (!checked || !isDone(checked.result)) return null;
    const locations = reviewLocations(checked.text, checked.result);
    return { ...locations, segs: segments(checked.text, locations.marks) };
  }, [checked]);

  const showMark = (id: number) => {
    setFocus(id);
    const el = originalRef.current?.querySelector(`[data-mark-first~="${id}"]`);
    if (el instanceof HTMLElement) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const r = checked?.result;

  return (
    <section aria-labelledby="toego-trial" className="mt-2">
      <h2 id="toego-trial" className="t-h3 mb-3" style={{ color: 'var(--color-text-primary)' }}>{TRIAL.heading}</h2>

      <fieldset className="mb-4">
        <legend className="mb-2 text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{TRIAL.genreLabel}</legend>
        <div className="toego-genres">
          {GENRE_OPTIONS.map((o) => (
            <button key={o.value} type="button" className="toego-genre" aria-pressed={genre === o.value} onClick={() => setGenre(o.value)}>
              <span className="text-sm font-semibold">{o.label}</span>
              <small>{o.hint}</small>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{TRIAL.examplesLabel}</span>
        {EXAMPLES.map((e, i) => (
          <button key={e.label} type="button" className={subBtn} onClick={() => loadExample(i)}>{`예시: ${e.label}`}</button>
        ))}
      </div>

      <label htmlFor="toego-text" className="mb-1.5 block text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{TRIAL.textLabel}</label>
      <textarea
        id="toego-text"
        className="toego-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={TRIAL.placeholder}
        spellCheck={false}
        autoComplete="off"
      />
      <p className="mt-1 text-xs tabular-nums" style={{ color: 'var(--grey-700)' }}>
        {`${count.toLocaleString('ko-KR')}자 · ${TRIAL.limit}`}
      </p>

      {serverCheck && (
        <div className="mt-3" data-toego-server-toggle>
          <label className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>
            <input type="checkbox" checked={useServer} onChange={(e) => { consent.current = e.target.checked; setUseServer(e.target.checked); }} />
            {SERVER_CHECK.toggle}
          </label>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--grey-700)' }}>{SERVER_CHECK.hint}</p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={brandBtn} disabled={running || !text} onClick={() => run(text, genre)}>{TRIAL.run}</button>
        <button type="button" className={subBtn} onClick={() => { setText(''); setChecked(null); setFocus(null); serverRun.current++; setServer(null); }}>{TRIAL.clear}</button>
      </div>

      <div className="mt-6">
        {running && <p role="status" className="text-sm" style={{ color: 'var(--grey-700)' }}>{TRIAL.running}</p>}
        {!running && r && <ResultView r={r} view={view} focus={focus} onShow={showMark} originalRef={originalRef} withServer={server !== null} />}
        {server && <ServerView s={server} />}
      </div>

      <CitationCheck text={text} />
    </section>
  );
}

function ResultView({ r, view, focus, onShow, originalRef, withServer }: {
  r: ToegoResult;
  view: (ReturnType<typeof reviewLocations> & { segs: ReturnType<typeof segments> }) | null;
  focus: number | null;
  onShow: (id: number) => void;
  originalRef: React.RefObject<HTMLDivElement | null>;
  /** 서버 AI 점검도 함께 돌렸는가 — 「걸린 곳 없음」이 전체 결과로 읽히지 않게 이름을 나눈다 */
  withServer: boolean;
}) {
  if (!isDone(r)) {
    // 멈춤 — 엔진과 같은 문구를 그대로 보인다
    if (r.rrnLines?.length) {
      return (
        <div role="alert" data-toego-stop className="rounded-lg border-l-4 border-[var(--color-warn)] bg-[var(--color-warn-bg)] p-4 text-sm" style={{ color: 'var(--color-text-primary)' }}>
          <p>{r.error}</p>
          <p className="mt-1">{`${TRIAL.rrnLines}: ${r.rrnLines.map((n) => `${n}줄`).join(', ')}`}</p>
        </div>
      );
    }
    const msg = r.reason === '빈 글' ? TRIAL.empty : r.reason ? `${r.reason} — ${TRIAL.tooLong}` : TRIAL.failed;
    return <p role="alert" data-toego-stop className="text-sm" style={{ color: 'var(--color-warn-ink)' }}>{msg}</p>;
  }
  if (!r.ok) return <p role="alert" data-toego-stop className="text-sm" style={{ color: 'var(--color-warn-ink)' }}>{TRIAL.failed}</p>;

  const marks = view?.marks ?? [];
  const totals = view?.counts;
  const firstSeg = new Map<number, number>();
  view?.segs.forEach((s, k) => s.marks.forEach((id) => { if (!firstSeg.has(id)) firstSeg.set(id, k); }));

  return (
    <div data-toego-result>
      <h3 className="t-h4 mb-2">{withServer ? SERVER_CHECK.basicHeading : TRIAL.resultHeading}</h3>
      <p role="status" className="text-base font-semibold" style={{ color: 'var(--color-text-primary)' }} data-toego-summary>
        {view?.displayedOnly && ADVICE.displayed + ' · '}
        {totals && totals.A + totals.B > 0
          ? `${GRADE_LABELS.A} ${totals.A}곳 · ${GRADE_LABELS.B} ${totals.B}곳`
          : withServer ? SERVER_CHECK.basicNone : TRIAL.none}
      </p>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm" style={{ color: 'var(--grey-700)' }} data-toego-counts>
        {CHECKS.map((c) => {
          const n = (c === 'prose' ? r.prose : r.norms[c]).counts;
          return <li key={c}>{`${CHECK_LABELS[c]} ${GRADE_LABELS.A} ${n.A} · ${GRADE_LABELS.B} ${n.B}`}</li>;
        })}
        {r.semantic?.ok && <li>{CHECK_LABELS.semantic} {GRADE_LABELS.B} {r.semantic.count}</li>}
        {r.rhetoric?.ok && <li>{CHECK_LABELS.rhetoric} {GRADE_LABELS.A} {r.rhetoric.counts.A} · {GRADE_LABELS.B} {r.rhetoric.counts.B}</li>}
      </ul>
      <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--grey-700)' }}>{TRIAL.gradeNote}</p>
      {view?.limited && <p className="mt-1 text-xs" style={{ color: 'var(--grey-700)' }}>{TRIAL.truncated}</p>}

      {marks.length > 0 && view && (
        <>
          <h4 className="mb-2 mt-5 text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{TRIAL.originalHeading}</h4>
          <div ref={originalRef} className="toego-original" data-toego-original tabIndex={0} aria-label={TRIAL.originalHeading}>
            {view.segs.map((s, k) => {
              if (!s.marks.length) return <span key={k}>{s.text}</span>;
              const grade = s.marks.some((id) => marks[id].grade === 'A') ? 'A' : 'B';
              const firsts = s.marks.filter((id) => firstSeg.get(id) === k);
              const title = s.marks.map((id) => `${CHECK_LABELS[marks[id].check]} · ${GRADE_LABELS[marks[id].grade]} · ${marks[id].reason}`).join('\n');
              return (
                <mark key={k} data-grade={grade} title={title} data-mark-first={firsts.length ? firsts.join(' ') : undefined}
                  className={focus !== null && s.marks.includes(focus) ? 'is-focus' : undefined}>
                  {s.text}
                </mark>
              );
            })}
          </div>

          <h4 className="mb-1 mt-5 text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{TRIAL.listHeading}</h4>
          {CHECKS.map((c) => {
            const mine = marks.map((m, id) => ({ m, id })).filter((x) => x.m.check === c);
            if (!mine.length) return null;
            return (
              <div key={c} className="mt-3" data-toego-check={c}>
                <p className="text-sm font-semibold" style={{ color: 'var(--color-text-primary)' }}>{CHECK_LABELS[c]}</p>
                <ul className="toego-hits">
                  {mine.map(({ m, id }) => (
                    <li key={id} data-grade={m.grade}>
                      <div className="toego-hit-head">
                        <span className="toego-badge" data-grade={m.grade}>{GRADE_LABELS[m.grade]}</span>
                        <span className="toego-piece">{`「${m.piece}」`}</span>
                        <button type="button" className="toego-hit-pos" onClick={() => onShow(id)} aria-label={`${m.line}줄 ${m.col}칸 원문에서 보기`}>
                          {`${m.line}줄 ${m.col}칸`}
                        </button>
                      </div>
                      <p className="mt-1 text-sm" style={{ color: 'var(--color-text-primary)' }}>{m.reason}</p>
                      <AdvisoryDetails items={m.advisories} />
                      {m.fix && <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--grey-700)' }}>{`${TRIAL.fixLabel}: ${m.fix}`}</p>}
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--grey-700)' }}>{`${TRIAL.basisLabel}: ${basisOf(m)}`}</p>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      )}
      <AdvisoryCards cards={view?.advisories ?? []} />
      {r.prose.notes.length > 0 && (
        <ul className="mt-4 list-disc pl-5 text-sm" style={{ color: 'var(--color-text-primary)' }}>
          {r.prose.notes.map((n, i) => <li key={i}>{n.text}</li>)}
        </ul>
      )}
      <p className="mt-4 text-xs" style={{ color: 'var(--grey-700)' }}>{TRIAL.caption}</p>
    </div>
  );
}

/** 서버 AI 점검 결과 — 서버는 줄·칸·등급만 주므로, 걸린 글자는 이 브라우저에 있는 원문에서 잘라 보인다 */
function ServerView({ s }: { s: ServerState }) {
  if (s.state === 'running') return <p role="status" className="mt-6 text-sm" style={{ color: 'var(--grey-700)' }}>{SERVER_CHECK.running}</p>;
  if (s.state === 'error') return <p role="alert" className="mt-6 text-sm" style={{ color: 'var(--color-warn-ink)' }} data-toego-server-error>{s.message}</p>;
  const { prose, semantic, rhetoric, text } = s;
  const rows: { key: string; label: string; grade: 'A' | 'B'; where: string; piece?: string; reason?: string }[] = [];
  if (prose.ok) for (const h of prose.hits ?? []) {
    // 공개 팩 걸림은 브라우저 점검이 이미 보인다 — 서버 응답은 모두 brief 라 규칙 이름이 없다. 같은 자리는 위 목록과 겹칠 수 있다
    const { start, end } = hitRange(text, 'prose', { line: h.line, col: h.col ?? 1, len: h.len ?? 0 });
    rows.push({ key: `p${h.line}-${h.col}`, label: CHECK_LABELS.prose, grade: h.grade ?? 'B', where: `${h.line}${SERVER_CHECK.lineOnly} ${h.col}칸`, piece: text.slice(start, end), reason: h.reason });
  }
  if (rhetoric.ok) for (const [i, h] of (rhetoric.hits ?? []).entries()) {
    rows.push({ key: `r${i}`, label: CHECK_LABELS.rhetoric, grade: h.grade ?? 'B', where: `${h.line}${SERVER_CHECK.lineOnly}` });
  }
  if (semantic.ok) for (const [i, h] of (semantic.hits ?? []).entries()) {
    rows.push({ key: `s${i}`, label: CHECK_LABELS.semantic, grade: 'B', where: `${h.line}${SERVER_CHECK.lineOnly}` });
  }
  const failed = [[prose, CHECK_LABELS.prose], [semantic, CHECK_LABELS.semantic], [rhetoric, CHECK_LABELS.rhetoric]]
    .filter(([p]) => !(p as ServerPart).ok).map(([, name]) => name as string);
  const notes = [prose, semantic, rhetoric].flatMap((p) => (p.ok ? p.notes ?? [] : []));
  const cut = [prose, semantic, rhetoric].some((p) => p.ok && p.truncated);
  return (
    <div className="mt-8" data-toego-server>
      <h3 className="t-h4 mb-2">{SERVER_CHECK.heading}</h3>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" style={{ color: 'var(--grey-700)' }} data-toego-server-counts>
        {prose.ok && prose.counts && <li>{`${CHECK_LABELS.prose} ${GRADE_LABELS.A} ${prose.counts.A} · ${GRADE_LABELS.B} ${prose.counts.B}`}</li>}
        {semantic.ok && <li>{`${CHECK_LABELS.semantic} ${GRADE_LABELS.B} ${semantic.count ?? 0}`}</li>}
        {rhetoric.ok && rhetoric.counts && <li>{`${CHECK_LABELS.rhetoric} ${GRADE_LABELS.A} ${rhetoric.counts.A} · ${GRADE_LABELS.B} ${rhetoric.counts.B}`}</li>}
      </ul>
      <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--grey-700)' }}>{SERVER_CHECK.note}</p>
      {failed.length > 0 && <p role="alert" className="mt-2 text-sm" style={{ color: 'var(--color-warn-ink)' }} data-toego-server-failed>{SERVER_CHECK.partFailed(failed.join('·'))}</p>}
      {rows.length === 0
        ? failed.length === 0 && notes.length === 0 && <p className="mt-2 text-sm">{SERVER_CHECK.none}</p>
        : (
          <ul className="toego-hits">
            {rows.map((row) => (
              <li key={row.key} data-grade={row.grade}>
                <div className="toego-hit-head">
                  <span className="toego-badge" data-grade={row.grade}>{GRADE_LABELS[row.grade]}</span>
                  <span className="text-sm font-semibold">{row.label}</span>
                  {row.piece && <span className="toego-piece">{`「${row.piece}」`}</span>}
                  <span className="text-xs" style={{ color: 'var(--grey-700)' }}>{row.where}</span>
                </div>
                {row.reason && <p className="mt-1 text-sm">{row.reason}</p>}
              </li>
            ))}
          </ul>
        )}
      {cut && <p className="mt-2 text-xs" style={{ color: 'var(--grey-700)' }} data-toego-server-cut>{SERVER_CHECK.truncated}</p>}
      {notes.length > 0 && (
        <div className="mt-3 text-sm" data-toego-server-notes>
          <p className="font-semibold">{SERVER_CHECK.notesHeading}</p>
          <ul className="mt-1 list-disc pl-5">{notes.map((n, i) => <li key={i}>{n.text}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
