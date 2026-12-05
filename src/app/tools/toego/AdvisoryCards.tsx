import type { Advisory, AdvisoryGroup } from '@/lib/toego/highlight';
import { ADVICE, CHECK_LABELS, GRADE_LABELS } from './copy';

export function AdvisoryDetails({ items }: { items?: Advisory[] }) {
  return items?.map((item, i) => (
    <div className="mt-1 text-sm" key={i} data-toego-check={item.check}>
      <strong>{CHECK_LABELS[item.check]}</strong> · {item.line}{ADVICE.line} · 「{item.piece}」
      <p>{ADVICE[item.check]}</p>
    </div>
  ));
}

export function AdvisoryCards({ cards }: { cards: AdvisoryGroup[] }) {
  return cards.map((card, i) => (
    <article key={i} className="my-2 rounded-lg border border-[var(--color-border)] p-3 text-sm">
      <strong>{GRADE_LABELS[card.grade]}</strong>
      <AdvisoryDetails items={card.advisories} />
    </article>
  ));
}
