// 노동 업무 도구(k-labor)를 여러 AI 에이전트 앱에 붙이는 방법 — `npx -y k-labor setup <앱>` 과 같은 자료(tools/k-labor/lib/onboarding.mjs).
// 서버 컴포넌트. 설정 파일을 바꾸지 않고 붙여 넣을 내용만 보여 준다.
import { AGENTS, LOCAL_CMD, REMOTE_PUBLIC_URL, setupFor } from '../../../tools/k-labor/lib/onboarding.mjs';

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const ink = { color: 'var(--color-text-primary)' } as const;
const sub = { color: 'var(--color-text-secondary)' } as const;

function Snip({ title, code }: { title: string; code: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs" style={sub}>{title}</p>
      <pre
        className="mt-1 whitespace-pre-wrap rounded-lg border px-4 py-3 text-[13px] leading-6 [overflow-wrap:anywhere]"
        style={{ fontFamily: MONO, borderColor: 'var(--color-border)', background: 'var(--color-bg-primary)', ...ink }}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

export default function AgentRoutes() {
  const rows = AGENTS.filter((a) => a.id !== 'generic').map((a) => {
    const remote = a.remote ? setupFor(a, { mode: 'remote' }) : null;
    const local = a.local ? setupFor(a, { mode: 'local' }) : null;
    return { a, remote: remote?.ok ? remote : null, local: local?.ok ? local : null };
  });
  return (
    <section aria-labelledby="dev-agents">
      <h3 id="dev-agents" className="text-base font-semibold" style={ink}>에이전트 앱별 연결 — 노동 업무 도구(k-labor)</h3>
      <p className="mt-1 text-sm leading-7" style={sub}>
        터미널에서 <code style={{ fontFamily: MONO }}>npx -y k-labor setup 앱이름</code> 을 실행하면 같은 안내를 보여 줍니다(설정 파일은 바꾸지 않습니다).
        원격 주소는 <code style={{ fontFamily: MONO }}>{REMOTE_PUBLIC_URL}</code>, PC 설치판은 <code style={{ fontFamily: MONO }}>{LOCAL_CMD.join(' ')}</code> 입니다.
        한글 문서 미리보기는 앱마다 보이는 모양이 다릅니다 — 대화 안 뷰어를 지원하는 앱은 쪽을 넘겨 보고, 아니면 그림이나 일의 무늬 편집기 링크로 봅니다.
      </p>
      <div className="mt-3 divide-y" style={{ borderColor: 'var(--color-border)' }}>
        {rows.map(({ a, remote, local }) => (
          <div key={a.id} className="grid gap-2 py-4 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-6" style={{ borderColor: 'var(--color-border)' }}>
            <div>
              <p className="text-sm font-semibold" style={ink}>{a.name}</p>
              <p className="mt-1 text-xs leading-5" style={sub}>미리보기: {(remote ?? local)!.preview}</p>
              {a.verified !== 'docs' && <p className="mt-1 text-xs leading-5" style={sub}>공식 문서로 다 확인하지 못했습니다.</p>}
            </div>
            <div className="min-w-0 space-y-3">
              {remote && (
                <div className="space-y-2">
                  <ol className="list-decimal space-y-1 pl-5 text-sm leading-6" style={sub}>{remote.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                  {remote.snippets.map((s) => <Snip key={s.title} title={`원격 — ${s.title}`} code={s.code} />)}
                </div>
              )}
              {local && local.snippets.slice(0, 1).map((s) => <Snip key={s.title} title={`PC 설치판 — ${s.title}`} code={s.code} />)}
              {a.note && <p className="text-xs leading-5" style={sub}>{a.note}</p>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
