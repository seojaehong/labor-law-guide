import { useEffect, useMemo, useRef, useState } from 'react';
import type { TemplatePreview } from '@/lib/office/pptx/newyear-template';

type Props = {
  preview?: TemplatePreview;
  busy: boolean;
  error: string;
  onMake: (choice: TemplatePreview['choice'], phrases: Record<string, boolean>, manual: boolean) => void;
  canApply?: boolean;
  onDefault: () => void;
  onDecor?: (phrases: Record<string, boolean>) => void;
  onCancel: () => void;
};

const roles = [['cover', '표지'], ['body', '본문틀'], ['closing', '끝장']] as const;

export default function TemplatePicker({ preview, busy, error, onMake, onDefault, onDecor, onCancel, canApply }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(!preview?.choice);
  const initial = preview && (preview.choice ?? {
    cover: preview.slides[0].number, body: preview.slides[1].number, closing: preview.slides.at(-1)!.number,
  });
  const [choice, setChoice] = useState(initial);
  const [manual, setManual] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const phrases = useMemo(() => preview?.phrases(choice) ?? [], [preview, choice]);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const duplicate = choice && new Set(Object.values(choice)).size !== roles.length;
  return (
    <dialog ref={dialog} className="ny-picker" aria-labelledby="ny-picker-title"
      onCancel={e => { e.preventDefault(); if (!busy) onCancel(); }}>
      <div className="ny-row">
        <h2 id="ny-picker-title">{preview ? '이 장들을 사용할까요?' : '양식을 그대로 복제할 수 없어요'}</h2>
        <button type="button" disabled={busy} onClick={onCancel} aria-label="닫기">×</button>
      </div>
      {preview && choice ? <>
        {!preview.choice && <p>자동으로 장을 구분하기 어려워요. 표지와 본문틀, 끝장을 바꿀 수 있어요. 그대로 만들면 복제가 어려울 때 가능한 장식과 색을 적용합니다.</p>}
        <p>그림과 글상자의 위치만 간단히 보여 드려요.</p>
        <div className="ny-thumbs">
          {roles.map(([key, label]) => {
            const slide = preview.slides.find(s => s.number === choice[key])!;
            return <div key={key}>
              <svg viewBox={'0 0 ' + preview.width + ' ' + preview.height} role="img" aria-label={label + ' ' + slide.number + '장'}>
                <rect width={preview.width} height={preview.height} fill={'#' + slide.background} />
                {slide.shapes.map(({ x, y, w, h, fill, image }, i) => (
                  <g key={i}>
                    <rect x={x} y={y} width={w} height={h} fill={'#' + fill} />
                    {image && <path d={`M${x} ${y + h}l${w * 0.38} ${-h * 0.6}l${w * 0.18} ${h * 0.25}L${x + w} ${y + h * 0.25}V${y + h}Z`} fill="#75979b" />}
                  </g>
                ))}
              </svg>
              <label>{label} {editing ?
                <select disabled={busy} aria-label={label + ' 장 번호'} value={choice[key]}
                  onChange={e => {
                    setManual(true);
                    setChoice({ ...choice, [key]: Number(e.target.value) });
                  }}>
                  {preview.slides.map(s => <option key={s.number} value={s.number}>{s.number}장</option>)}
                </select> : <span>{slide.number}장</span>}</label>
            </div>;
          })}
        </div>
        {phrases.length > 0 && <fieldset className="ny-phrases" disabled={busy}>
          <legend>{phrases.some(item => item.key) ? '유지할 문구와 로고' : '유지되는 반복 문구'}</legend>
          <p>체크를 해제하면 결과에서 빠집니다. 긴 문장과 초안은 미리 해제했어요.</p>
          {phrases.map(({ text, keep, key = text }) => (
            <label key={key}>
              <input type="checkbox" checked={Object.hasOwn(overrides, key) ? overrides[key] : keep}
                onChange={e => setOverrides({ ...overrides, [key]: e.target.checked })} />
              {text}
            </label>
          ))}
        </fieldset>}
      </> : canApply && <p>사용할 수 있는 색과 글꼴을 기본 PPT에 적용할게요.</p>}
      {(duplicate || error) && <p role="alert">{duplicate ? '서로 다른 장을 골라 주세요.' : error}</p>}
      <div className="ny-picker-actions">
        {preview && !editing && <button type="button" className="lr-btn lr-btn-ghost" disabled={busy}
          onClick={() => setEditing(true)}>다른 장 고르기</button>}
        {error && preview && onDecor && <button type="button" className="lr-btn lr-btn-ghost" disabled={busy}
          onClick={() => onDecor(overrides)}>회사 장식과 색상만 적용하기</button>}
        {(!preview?.choice || error) && <button type="button" className="lr-btn lr-btn-ghost" disabled={busy}
          onClick={onDefault}>기본 PPT로 받기</button>}
        {(preview || canApply) && <button type="button" className="lr-btn" disabled={busy || duplicate} onClick={() => onMake(choice, overrides, manual)}>
          {busy ? '만드는 중…' : preview ? '이대로 만들기' : '양식 색상 적용하기'}
        </button>}
      </div>
    </dialog>
  );
}
