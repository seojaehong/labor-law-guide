'use client';

import { useEffect, useRef, useState } from 'react';
import { checkPngHeader, drawSeal, hasVisibleInk, inkBounds, removePaper, sealProblem, STAMP_EDGE, type SealInput } from '@/lib/seal/seal';
import { SEAL } from '@/app/tools/mandate-forms/copy';
import styles from '@/app/tools/mandate-forms/MandateForms.module.css';

type Mode = 'manual' | 'upload' | 'create';
export type StampChoice = { mode: Mode; png?: Uint8Array; preview?: string };

interface Props {
  label: string;
  owner: string;
  company: string;
  required: boolean;
  value: StampChoice;
  onChange: (value: StampChoice) => void;
}

async function makeImage(source: File | SealInput) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('seal_canvas');
  if (source instanceof File) {
    checkPngHeader(new Uint8Array(await source.slice(0, 24).arrayBuffer()), source.size);
    const bitmap = await createImageBitmap(source);
    try {
      const ratio = Math.min(1, STAMP_EDGE / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    } finally {
      bitmap.close();
    }
  } else {
    await drawSeal(canvas, source);
  }
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (source instanceof File) pixels.data.set(removePaper(pixels.data));
  if (!hasVisibleInk(pixels.data, canvas.width, canvas.height)) throw new Error('seal_blank');
  const bounds = inkBounds(pixels.data, canvas.width, canvas.height, 1);
  if (!bounds) throw new Error('seal_blank');
  canvas.width = bounds.width;
  canvas.height = bounds.height;
  ctx.putImageData(pixels, -bounds.x, -bounds.y);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('seal_png');
  return { png: new Uint8Array(await blob.arrayBuffer()), preview: canvas.toDataURL('image/png') };
}

export default function SealMaker({ label, owner, company, required, value, onChange }: Props) {
  const [kind, setKind] = useState<'person' | 'company'>('person');
  const [shape, setShape] = useState<'circle' | 'square'>('circle');
  const [name, setName] = useState(owner);
  const [business, setBusiness] = useState(company);
  const [title, setTitle] = useState(SEAL.defaultTitle);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const revision = useRef(0);
  useEffect(() => () => { revision.current++; }, []);

  function reset(mode: Mode = value.mode) {
    revision.current++;
    setError('');
    setBusy(false);
    onChange({ mode });
  }

  async function make(file?: File) {
    reset();
    const input: SealInput = kind === 'person' ? { kind, shape, name } : { kind, shape: 'circle', company: business, title };
    const problem = file ? '' : sealProblem(input);
    if (problem) { setError(problem); return; }
    const current = revision.current;
    setBusy(true);
    try {
      const image = await makeImage(file ?? input);
      if (revision.current === current) onChange({ mode: value.mode, ...image });
    } catch (e) {
      if (revision.current !== current) return;
      if (file) setError(e instanceof Error && e.message === 'seal_size' ? SEAL.sizeError : SEAL.uploadError);
      else setError(e instanceof Error && e.message === 'seal_font' ? SEAL.fontError : SEAL.error);
    } finally {
      if (revision.current === current) setBusy(false);
    }
  }

  return (
    <fieldset className={styles.seal}>
      <legend>{label}</legend>
      <div className={styles.choices}>
        {(['manual', 'upload', 'create'] as const).map(mode => (
          <button key={mode} type="button" aria-pressed={value.mode === mode}
            onClick={() => { if (mode !== value.mode) reset(mode); }}>{SEAL[mode]}</button>
        ))}
      </div>
      {value.mode === 'manual' && <p>{SEAL.manualHint}</p>}
      {value.mode === 'upload' && (
        <label>{SEAL.file}
          <input type="file" aria-required={required && !value.png} accept="image/png,.png" onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void make(file);
          }} />
        </label>
      )}
      {value.mode === 'create' && (
        <>
          <div role="group" aria-label={SEAL.kind} className={styles.choices}>
            {(['person', 'company'] as const).map(k => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => {
                if (kind !== k) { reset(); setKind(k); setShape('circle'); }
              }}>{SEAL[k]}</button>
            ))}
          </div>
          {kind === 'person' ? (
            <>
              <div role="group" aria-label={SEAL.shape} className={styles.choices}>
                {(['circle', 'square'] as const).map(s => (
                  <button key={s} type="button" aria-pressed={shape === s}
                    onClick={() => { if (shape !== s) { reset(); setShape(s); } }}>{SEAL[s]}</button>
                ))}
              </div>
              <label>{SEAL.name}<input aria-required="true" value={name} placeholder={SEAL.nameHint} autoComplete="off"
                onChange={e => { reset(); setName(e.target.value); }} /></label>
            </>
          ) : (
            <>
              <label>{SEAL.business}<input aria-required="true" value={business} placeholder={SEAL.companyHint} autoComplete="off"
                onChange={e => { reset(); setBusiness(e.target.value); }} /></label>
              <label>{SEAL.title}<input value={title} placeholder={SEAL.titleHint} autoComplete="off"
                onChange={e => { reset(); setTitle(e.target.value); }} /></label>
            </>
          )}
          <button className={styles.action} type="button" disabled={busy} onClick={() => make()}>{SEAL.make}</button>
        </>
      )}
      {busy && <p role="status">{SEAL.pending}</p>}
      {error && <p role="alert">{error}</p>}
      {value.preview && <div className={styles.preview}>
        <span role="img" aria-label={SEAL.preview} style={{ backgroundImage: `url("${value.preview}")` }} />
        <button type="button" className={styles.action} onClick={() => {
          const link = document.createElement('a');
          link.download = label + '.png';
          link.href = value.preview!;
          link.click();
        }}>{SEAL.download}</button>
      </div>}
    </fieldset>
  );
}
