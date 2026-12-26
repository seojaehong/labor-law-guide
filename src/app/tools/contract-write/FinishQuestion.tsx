// 처음 끝낸 직후 한 번만 나오는 질문. 고르거나 건너뛰면 닫힌다. 글 입력칸은 두지 않는다.

export const FINISH_COPY = {
  question: '이 계약서를 어디에 쓰시나요?',
  work: '실제 업무',
  trial: '시험 삼아',
  skip: '건너뛰기',
  note: '고른 답이 몇 번 나왔는지만 셉니다. 계약서 내용은 보내지 않고, 다시 묻지 않습니다.',
  thanks: '답을 받았습니다.',
} as const;

const buttonClass = 'inline-flex min-h-[44px] items-center justify-center rounded-md border px-4 py-2 text-sm font-semibold';
const buttonStyle: React.CSSProperties = { borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' };

export function FinishQuestion({ answered, onAnswer, onSkip }: { answered: boolean; onAnswer: (answer: 'work' | 'trial') => void; onSkip: () => void }) {
  if (answered) return <p className="text-sm">{FINISH_COPY.thanks}</p>;
  return (
    <div role="group" aria-labelledby="cw-finish-question" className="space-y-3 rounded-xl border p-4" style={{ borderColor: 'var(--color-border)' }}>
      <p id="cw-finish-question" className="text-sm font-semibold">{FINISH_COPY.question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onAnswer('work')} className={buttonClass} style={buttonStyle}>{FINISH_COPY.work}</button>
        <button type="button" onClick={() => onAnswer('trial')} className={buttonClass} style={buttonStyle}>{FINISH_COPY.trial}</button>
        <button type="button" onClick={onSkip} className="min-h-[44px] px-3 text-sm underline" style={{ color: 'var(--grey-700)' }}>{FINISH_COPY.skip}</button>
      </div>
      <p className="text-xs" style={{ color: 'var(--grey-700)' }}>{FINISH_COPY.note}</p>
    </div>
  );
}
