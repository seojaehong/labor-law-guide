import { useEffect, useRef, useState } from 'react';
import type { TemplatePreview } from '@/lib/office/pptx/newyear-template';

type Props = {
  preview?: TemplatePreview;
  busy: boolean;
  error: string;
  onMake: (choice?: TemplatePreview['choice']) => void;
  onCancel: () => void;
};

const roles = [['cover', '표지'], ['body', '본문틀'], ['closing', '끝장']] as const;

export default function TemplatePicker({ preview, busy, error, onMake, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState(preview?.choice);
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
        <h2 id="ny-picker-title">{preview ? '이 장들을 사용할까요?' : '장 구성을 찾지 못했어요'}</h2>
        <button type="button" disabled={busy} onClick={onCancel} aria-label="닫기">×</button>
      </div>
      {preview && choice ? <>
        <p>그림과 글상자의 위치만 간단히 보여 드려요.</p>
        <div className="ny-thumbs">
          {roles.map(([key, label]) => {
            const slide = preview.slides.find(s => s.number === choice[key])!;
            return <div key={key}>
              <svg viewBox="0 0 320 180" role="img" aria-label={label + ' ' + slide.number + '장'}>
                <rect width="320" height="180" fill={'#' + slide.background} />
                {slide.shapes.map(({ x, y, w, h, fill, image }, i) => (
                  <g key={i}>
                    <rect x={x} y={y} width={w} height={h} fill={'#' + fill} />
                    {image && <path d={`M${x} ${y + h}l${w * 0.38} ${-h * 0.6}l${w * 0.18} ${h * 0.25}L${x + w} ${y + h * 0.25}V${y + h}Z`} fill="#75979b" />}
                  </g>
                ))}
              </svg>
              <label>{label} {editing ?
                <select disabled={busy} aria-label={label + ' 장 번호'} value={choice[key]}
                  onChange={e => setChoice({ ...choice, [key]: Number(e.target.value) })}>
                  {preview.slides.map(s => <option key={s.number} value={s.number}>{s.number}장</option>)}
                </select> : <span>{slide.number}장</span>}</label>
            </div>;
          })}
        </div>
      </> : <p>사용할 수 있는 색과 글꼴을 기본 PPT에 적용할게요.</p>}
      {(duplicate || error) && <p role="alert">{duplicate ? '서로 다른 장을 골라 주세요.' : error}</p>}
      <div className="ny-picker-actions">
        {preview && !editing && <button type="button" className="lr-btn lr-btn-ghost" disabled={busy}
          onClick={() => setEditing(true)}>다른 장 고르기</button>}
        <button type="button" className="lr-btn" disabled={busy || duplicate} onClick={() => onMake(choice)}>
          {busy ? '만드는 중…' : preview ? '이대로 만들기' : '기본 PPT로 만들기'}
        </button>
      </div>
    </dialog>
  );
}
