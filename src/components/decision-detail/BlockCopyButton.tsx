"use client";

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { blockCopyText, blockMarkdown } from '@/lib/interpretation-block-copy';

type Props = Omit<Parameters<typeof blockMarkdown>[0], 'text'>;

export default function BlockCopyButton(props: Props) {
  const [status, setStatus] = useState('복사');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    const el = event.currentTarget.closest('section')?.querySelector<HTMLElement>('[data-export], [data-block-copy]');
    try {
      const text = el && blockCopyText(el);
      if (!text?.trim()) throw new Error('Empty interpretation block');
      await navigator.clipboard.writeText(blockMarkdown({ ...props, text }));
      setStatus('복사됨');
    } catch (error) {
      console.warn('Could not copy interpretation block', error);
      setStatus('복사 실패');
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus('복사'), 1500);
  }

  return (
    <button
      type="button"
      aria-label={props.heading + ' 복사'}
      onClick={copy}
      className="min-w-16 shrink-0 rounded-md border border-border/60 bg-muted/40 px-2 py-1 text-[11px] font-medium text-foreground/80 transition-colors hover:bg-muted"
    >
      <span aria-live="polite">{status}</span>
    </button>
  );
}
