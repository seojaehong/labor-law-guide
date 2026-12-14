"use client";

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { blockMarkdown } from '@/lib/interpretation-block-copy';

type Props = Omit<Parameters<typeof blockMarkdown>[0], 'text'>;

export default function BlockCopyButton(props: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  async function copy(event: MouseEvent<HTMLButtonElement>) {
    const text = event.currentTarget.closest('section')?.querySelector<HTMLElement>('[data-export]')?.innerText;
    if (!text?.trim()) return;
    try {
      await navigator.clipboard.writeText(blockMarkdown({ ...props, text }));
      window.clearTimeout(timer.current);
      setCopied(true);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      aria-label={props.heading + ' 복사'}
      onClick={copy}
      className="shrink-0 rounded-md border border-border/60 bg-muted/40 px-2 py-1 text-[11px] font-medium text-foreground/80 transition-colors hover:bg-muted"
    >
      {copied ? '복사됨' : '복사'}
    </button>
  );
}
