'use client';

import { recordBrowserToolUsage } from '@/lib/browser-tool-usage';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Download, FilePlus2, FileUp, MonitorSmartphone, Send } from 'lucide-react';
import type { RhwpEditor } from '@rhwp/editor';
import { EDITOR_REVIEW, type ToegoGenre } from '../tools/toego/copy';
import studioVersion from '@/lib/toego/studio-version.json';
import workerVersion from '@/lib/toego/worker-version.json';
import { REVIEW_PROTOCOL_VERSION, joinParagraphs, makeReview, type LegacyReviewBridge, type ReviewBridge } from '@/lib/toego/editor-review';
import { createEditorRunner } from '@/lib/toego/editor-runner';
import ReviewPanel from './ReviewPanel';
import type { HwpKind } from '@/lib/hwp/hwp-doc';
import { allowedHosts, parseOpenLink, stripOpenLink, type OpenLink } from '@/lib/hwp/open-link';

/** public/hwp-editor/ 의 편집기(rhwp-studio). 같은 출처라 next.config 의 SAMEORIGIN 헤더로 iframe 에 뜬다 */
const STUDIO_URL = `/hwp-editor/index.${studioVersion}.html?chrome=embed&lang=ko`;
const LEGACY_URL = '/hwp-editor/index.html?chrome=embed&lang=ko';
const NEW_DOCUMENT_NAME = '새 문서.hwpx';
const HWP_WARNING = 'hwp 저장본은 한글에서 열리지 않을 수 있고, 바탕쪽(둘째 이후)·메모·수식 캡션이 빠질 수 있습니다(rhwp 0.8.7 알려진 한계). 제출본은 hwpx 를 권합니다';

type Msg = { kind: 'info' | 'error'; text: string };

/** 편집기의 자동 복구(문서 초안을 이 브라우저 저장소에 남기는 기능)를 끄고, 첫 실행 안내를 건너뛴다.
 *  편집기는 같은 출처라 localStorage 'rhwp-settings' 를 함께 본다. 다른 설정은 그대로 둔다 */
function prepareStudioSettings() {
  try {
    const raw = localStorage.getItem('rhwp-settings');
    const s = raw ? JSON.parse(raw) : { version: 1 };
    s.autosave = { ...(s.autosave ?? {}), recoveryEnabled: false, idleSaveEnabled: false };
    s.theme = { ...(s.theme ?? {}), skinChosen: true };
    localStorage.setItem('rhwp-settings', JSON.stringify(s));
  } catch { /* 저장소를 못 쓰면 편집기 기본값으로 뜬다 */ }
}

function download(bytes: Uint8Array, fileName: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/octet-stream' }));
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** embedded = 대화 안 뷰어가 iframe 으로 띄운 편집 화면(/doc-edit). 머리말·바닥글·다른 파일 열기를 빼고 편집과 「대화로 보내기」만 둔다 */
export default function HwpEditorClient({ embedded = false }: { embedded?: boolean } = {}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Promise<RhwpEditor> | null>(null);
  const startup = useRef<AbortController | null>(null);
  const [name, setName] = useState('');
  const [isNewDocument, setIsNewDocument] = useState(false);
  const [kind, setKind] = useState<HwpKind | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState<'' | 'engine' | 'open' | 'save' | 'send'>('');
  const [panelOpen, setPanelOpen] = useState(!embedded);
  /** 「대화로 보내기」 표 — 문서 도구 링크로 연 문서에만 있다. 다른 파일을 열면 버린다(엉뚱한 문서가 대화로 가지 않게) */
  const [saveToken, setSaveToken] = useState<string | null>(null);
  const [sentFileId, setSentFileId] = useState<string | null>(null);
  const runner = useRef<ReturnType<typeof createEditorRunner> | null>(null);
  const [engine, setEngine] = useState<'loading' | 'ready' | 'error'>('loading');
  const [engineAttempt, setEngineAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    import('@/lib/toego/engine.bundle.mjs').then(async module => {
      if (!active) return;
      runner.current = createEditorRunner(module, workerVersion);
      await runner.current.ready;
      if (active) setEngine('ready');
    }).catch(() => { if (active) setEngine('error'); });
    return () => { active = false; runner.current?.dispose(); runner.current = null; };
  }, [engineAttempt]);
  const [genre, setGenre] = useState<ToegoGenre>('general');
  const [documentVersion, setDocumentVersion] = useState(0);
  const [bridge, setBridge] = useState<ReviewBridge | LegacyReviewBridge>();
  const [msg, setMsg] = useState<Msg | null>(null);

  useEffect(() => () => {
    startup.current?.abort();
    editorRef.current?.then(e => e.destroy(), () => {});
    editorRef.current = null;
  }, []);

  /** 편집기는 처음 파일을 열 때 만든다 — 페이지만 보고 가는 사람에게 엔진(약 5MB)을 받게 하지 않는다 */
  const getEditor = () => {
    if (!editorRef.current) {
      prepareStudioSettings();
      const host = hostRef.current!;
      const controller = new AbortController();
      startup.current = controller;
      const pending = import('@/lib/hwp/open-studio').then(({ openStudio }) =>
        openStudio(host, STUDIO_URL, LEGACY_URL, controller.signal));
      editorRef.current = pending;
      pending.catch(() => { if (editorRef.current === pending) editorRef.current = null; });
    }
    return editorRef.current;
  };

  /** file: 고른 파일, 'blank': 새 문서, OpenLink: 문서 도구가 준 「편집기에서 열기」 링크(서명된 내려받기 주소) */
  const openDocument = async (file: File | 'blank' | OpenLink) => {
    setMsg(null);
    setBusy(editorRef.current ? 'open' : 'engine');
    const fromLink = typeof file === 'object' && 'url' in file;
    try {
      const { sniffKind, hasViewText, editLimitBytesHere, tooBigMessage } = await import('@/lib/hwp/hwp-doc');
      const limit = editLimitBytesHere();
      let bytes: Uint8Array;
      let fileName = file === 'blank' ? NEW_DOCUMENT_NAME : file.name;
      if (file === 'blank') {
        const template = await fetch('/hwp-editor/blank.hwpx');
        if (!template.ok) throw new Error('새 문서를 열지 못했습니다. 다시 시도해 주세요.');
        bytes = new Uint8Array(await template.arrayBuffer());
      } else if (fromLink) {
        const { fetchLinkBytes } = await import('@/lib/hwp/open-link');
        bytes = await fetchLinkBytes(file.url, limit, tooBigMessage(limit));
      } else {
        if (file.size > limit) throw new Error(tooBigMessage(limit));
        bytes = new Uint8Array(await file.arrayBuffer());
      }
      const k = sniffKind(bytes);
      if (!k) throw new Error('한글(hwp·hwpx) 파일 형식이 아닙니다');
      // 링크에 이름이 없거나 확장자가 맞지 않으면 파일 형식으로 이름을 붙인다
      if (fromLink && !fileName.toLowerCase().endsWith(`.${k}`)) fileName = `링크로 받은 문서.${k}`;
      const viewText = hasViewText(bytes);

      const editor = await getEditor();
      if (kind) {
        const ctx = await editor.commands.context();
        if (ctx.isDirty && !window.confirm('지금 문서에 저장하지 않은 수정이 있습니다. 버리고 다른 문서를 열까요?')) return;
      }
      setBusy('open');
      // @rhwp/editor 의 전달 모듈이 사본을 떠서 넘기므로 여기서는 더 복사하지 않는다(큰 파일에서 메모리 한 벌을 아낀다).
      // 고른 파일 자체는 바뀌지 않는다
      const r = await editor.loadFile(bytes, fileName, { skipUnsavedGuard: true });
      recordBrowserToolUsage('hwp-editor', 'ok');
      setDocumentVersion(n => n + 1);
      setGenre('general');
      setIsNewDocument(file === 'blank');
      setName(fileName); setKind(k); setPageCount(r.pageCount); setBlocked(viewText);
      setSaveToken(fromLink ? (file as OpenLink).save ?? null : null);
      setSentFileId(null);
      setMsg(viewText
        ? { kind: 'error', text: `${fileName} — 변경 내용 추적 또는 배포용 문서라 저장은 막아 두었습니다. 이 형식의 기록을 다시 쓰지 못해 한글이 저장본을 거부하기 때문입니다. 보기와 글자 복사만 됩니다` }
        : { kind: 'info', text: file === 'blank' ? '새 문서를 열었습니다. 본문을 누르고 글을 붙여 넣으세요.'
          : `${fileName} — ${r.pageCount}쪽을 열었습니다${fromLink ? '(링크로 받은 사본)' : ''}. 편집기 안을 눌러 고치세요` });
      const frame = editor.element.contentWindow as (Window & { llgReviewV2?: ReviewBridge; llgReview?: LegacyReviewBridge }) | null;
      const modern = frame?.llgReviewV2;
      if (modern && modern.protocolVersion === REVIEW_PROTOCOL_VERSION) {
        modern.bindDocument(viewText, (text, privacyText, genre, signal, original) => {
          if (!runner.current) throw new Error('Review engine is unavailable');
          return runner.current.check({ text, privacyText, genre, original }, signal);
        }, file !== 'blank');
        setBridge(modern);
      } else {
        // A tab can outlive its hashed assets. The fixed entry retains the synchronous host protocol.
        const legacy = frame?.llgReview;
        legacy?.bindDocument(viewText, (rows, privacyText, genre, original) => {
          const text = joinParagraphs(rows);
          if (!runner.current) throw new Error('Review engine is unavailable');
          return makeReview(rows, runner.current.checkSync({ text, privacyText, genre, original }), text);
        }, file !== 'blank');
        setBridge(legacy);
      }
    } catch (e) {
      recordBrowserToolUsage('hwp-editor', 'error');
      setMsg({ kind: 'error', text: e instanceof Error && e.message ? e.message : '문서를 열지 못했습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다' });
    } finally { setBusy(''); }
  };

  // 「편집기에서 열기」 링크로 들어왔으면 바로 연다. 서명 주소는 주소창에서 먼저 지운다
  useEffect(() => {
    const parsed = parseOpenLink(window.location.hash, allowedHosts(process.env.NEXT_PUBLIC_HWP_OPEN_HOSTS));
    if (!parsed) return;
    stripOpenLink(window.location, window.history);
    if (parsed.ok) void openDocument(parsed.link);
    else setMsg({ kind: 'error', text: parsed.error });
    // 처음 한 번만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSave = async (target: HwpKind) => {
    if (!editorRef.current || blocked) return;
    setBusy('save'); setMsg(null);
    try {
      const editor = await editorRef.current;
      const ctx = await editor.commands.context();
      if (ctx.passwordProtected) {
        recordBrowserToolUsage('hwp-editor', 'error');
        setMsg({ kind: 'error', text: '암호가 걸린 문서입니다. 이 편집기는 저장할 때 암호를 다시 걸지 못해 암호 없는 사본이 나가므로 저장을 막았습니다. 한글에서 저장하세요' });
        return;
      }
      const { editedName } = await import('@/lib/hwp/hwp-doc');
      const fileName = isNewDocument && target === 'hwpx' ? NEW_DOCUMENT_NAME : editedName(name, target);
      if (target === 'hwp') {
        const v = await editor.exportHwpVerify();
        if (!v.recovered) throw new Error('hwp 로 저장한 결과를 다시 열지 못했습니다. hwpx 로 저장하세요');
        if (v.pageCountAfter !== v.pageCountBefore
          && !window.confirm(`hwp 로 저장하면 쪽수가 ${v.pageCountBefore}쪽에서 ${v.pageCountAfter}쪽으로 달라집니다. 그래도 저장하시겠습니까?`)) return;
        download(await editor.exportHwp(), fileName);
        setMsg({ kind: 'info', text: `${fileName} 을 내려받았습니다. ${HWP_WARNING}` });
      } else {
        download(await editor.exportHwpx(), fileName);
        setMsg({ kind: 'info', text: `${fileName} 을 내려받았습니다. 제출 전에 한글에서 한 번 열어 쪽 나눔을 확인하세요` });
      }
      await editor.notifySaved(fileName).catch(() => {});
      recordBrowserToolUsage('hwp-editor', 'ok');
    } catch (e) {
      recordBrowserToolUsage('hwp-editor', 'error');
      setMsg({ kind: 'error', text: (e as Error).message || '저장하지 못했습니다' });
    } finally { setBusy(''); }
  };

  /** 고친 문서를 hwpx 로 문서 도구의 같은 사람 칸에 올린다. 대화 안 뷰어 안이면 뷰어에 fileId 를 알린다 */
  const onSend = async () => {
    if (!editorRef.current || blocked || !saveToken) return;
    setBusy('send'); setMsg(null);
    try {
      const editor = await editorRef.current;
      const ctx = await editor.commands.context();
      if (ctx.passwordProtected) {
        setMsg({ kind: 'error', text: '암호가 걸린 문서입니다. 이 편집기는 암호를 다시 걸지 못해 암호 없는 사본이 나가므로 보내기를 막았습니다. 한글에서 저장하세요' });
        return;
      }
      const { editedName } = await import('@/lib/hwp/hwp-doc');
      const { sendToConversation, notifyHost } = await import('@/lib/hwp/save-back');
      const fileName = editedName(name, 'hwpx');
      const { fileId } = await sendToConversation(saveToken, await editor.exportHwpx());
      setSentFileId(fileId);
      const told = embedded && notifyHost(fileId, fileName);
      setMsg({ kind: 'info', text: told
        ? `${fileName} 을 대화로 보냈습니다. 대화에서 이어서 다룹니다. 다시 보내면 마지막 저장본으로 바뀝니다`
        : `${fileName} 을 대화로 보냈습니다. 대화로 돌아가 보냈다고 알리면 이어서 읽습니다(fileId ${fileId}). 다시 보내면 마지막 저장본으로 바뀝니다` });
      await editor.notifySaved(fileName).catch(() => {});
      recordBrowserToolUsage('hwp-editor', 'ok');
    } catch (e) {
      recordBrowserToolUsage('hwp-editor', 'error');
      setMsg({ kind: 'error', text: (e as Error).message || '대화로 보내지 못했습니다' });
    } finally { setBusy(''); }
  };

  const label = busy === 'engine' ? '처음 한 번 편집기(약 5MB)를 받는 중…' : busy === 'open' ? '여는 중…' : name ? '다른 파일 열기' : 'hwp·hwpx 파일 열기';
  const newDocumentButton = <button type="button" className="he-btn" onClick={() => openDocument('blank')} disabled={!!busy}><FilePlus2 size={16} aria-hidden /> 새 문서로 시작</button>;

  return (
    <main className={embedded ? 'he is-embedded' : 'he'}>
      <div className="he-wrap">
        {!embedded && <header className="he-hero">
          <p className="he-eyebrow"><Link href="/tools">계산·점검 도구</Link> · 한글 문서</p>
          <h1 className="he-h1">한글 문서 편집기</h1>
          <p className="he-lead">hwp·hwpx 문서를 브라우저에서 열어 쪽 모양 그대로 글자를 고치고 내려받습니다. 한글 프로그램이 없어도 됩니다. 글자만 찾아 바꾸려면 <Link href="/tools/hwp">한글 문서 열기·고치기</Link>가 더 빠릅니다.</p>
          <ul className="he-note">
            <li>원본 파일은 바뀌지 않습니다. 수정본은 「_수정」을 붙인 새 파일로 내려받습니다.</li>
            <li>저장은 hwpx 를 권합니다. hwp 저장본은 한글에서 열리지 않을 수 있고, 바탕쪽(둘째 이후)·메모·수식 캡션이 빠질 수 있습니다.</li>
            <li>쪽 나눔과 글꼴은 한컴 한글과 다르게 보일 수 있습니다. 제출 전에는 한글에서 한 번 열어 확인하세요.</li>
            <li>파일을 처음 열 때 편집기 엔진(약 5MB)을 받습니다. 문서는 이 브라우저에서 편집합니다. 자동 저장과 자동 복구를 끄는 설정을 적용할 수 없으면 편집 중 초안이 브라우저에 남을 수 있습니다.</li>
          </ul>
          <p className="he-mobile"><MonitorSmartphone size={16} aria-hidden /> 화면이 좁으면 편집이 불편합니다. 고치는 일은 데스크톱 브라우저를 권합니다.</p>
        </header>}

        <section className="he-bar">
          <input ref={fileRef} type="file" accept=".hwp,.hwpx" hidden onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void openDocument(file);
          }} />
          {!embedded && <button className="he-btn he-btn-primary" onClick={() => fileRef.current?.click()} disabled={!!busy}><FileUp size={16} /> {label}</button>}
          {!embedded && newDocumentButton}
          {embedded && !kind && <span className="he-file" role="status">{busy ? '편집기를 준비하고 있습니다…' : '문서를 기다리는 중'}</span>}
          {kind && <>
            <span className="he-file">{name} · {pageCount}쪽</span>
            <span className="sp" />
            {saveToken && <button className="he-btn he-btn-primary" onClick={onSend} disabled={!!busy || blocked}
              title="고친 문서를 hwpx 로 대화에 돌려보냅니다"><Send size={15} /> {busy === 'send' ? '보내는 중…' : sentFileId ? '다시 보내기' : '대화로 보내기'}</button>}
            <button className={saveToken ? 'he-btn' : 'he-btn he-btn-primary'} onClick={() => onSave('hwpx')} disabled={!!busy || blocked}><Download size={15} /> hwpx 로 저장</button>
            {!isNewDocument && !embedded && <button className="he-btn" onClick={() => onSave('hwp')} disabled={!!busy || blocked} title={HWP_WARNING}><Download size={15} /> hwp 로 저장</button>}
          </>}
          {!panelOpen && <button className="he-btn" onClick={() => setPanelOpen(true)}>{EDITOR_REVIEW.open}</button>}
        </section>
        {msg && <p className={`he-msg ${msg.kind === 'error' ? 'is-error' : ''}`} role={msg.kind === 'error' ? 'alert' : 'status'}>{msg.text}</p>}

        <div className={'he-stage' + (panelOpen ? ' with-review' : '')}>
          <section className="he-frame" aria-label="한글 문서 편집 영역">
            <div ref={hostRef} className="he-host" />
            {!kind && !embedded && (
              <div className="he-empty">
                {newDocumentButton}
                <p role="status">{busy ? '편집기를 준비하고 있습니다…' : '다른 곳의 글을 붙여 넣어 퇴고할 수 있습니다.'}</p>
              </div>
            )}
          </section>
          {panelOpen && <ReviewPanel key={documentVersion} bridge={bridge} engine={engine}
            retryEngine={() => { setEngine('loading'); setEngineAttempt(n => n + 1); }} loaded={!!kind} writable={!blocked && !busy}
            genre={genre} onGenre={setGenre} onClose={() => setPanelOpen(false)} />}
        </div>

        {embedded && <p className="he-foot">편집기: 오픈소스 <a href="https://github.com/edwardkim/rhwp" target="_blank" rel="noreferrer">rhwp</a>(MIT). 쪽 나눔과 글꼴은 한컴 한글과 다르게 보일 수 있습니다.</p>}
        {!embedded && <footer className="he-foot">
          편집기는 오픈소스 <a href="https://github.com/edwardkim/rhwp" target="_blank" rel="noreferrer">rhwp</a>(<a href="/hwp-editor/LICENSE-rhwp.txt" target="_blank">MIT</a>)의 rhwp-studio 를 이 사이트에서 빌드해 씁니다.
          글꼴은 Noto Sans KR(<a href="/hwp-editor/fonts/OFL-NotoSansKR.txt" target="_blank">SIL OFL 1.1</a>)·Noto Serif KR(<a href="/hwp-editor/fonts/OFL-NotoSerifKR.txt" target="_blank">SIL OFL 1.1</a>)입니다.
          빌드 방식은 <a href="https://github.com/pblsketch/openoffice" target="_blank" rel="noreferrer">이음오피스</a>(Apache-2.0)를 참고했습니다.
          본 제품은 한글과컴퓨터의 HWP 문서 파일(.hwp) 공개 문서를 참고하여 개발하였습니다.
        </footer>}
      </div>
    </main>
  );
}
