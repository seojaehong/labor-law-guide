import type { Advisory, AdvisoryGroup } from '@/lib/toego/highlight';
import type { IssuedLocation, IssuedReview } from '@/lib/toego/editor-review';
import { ADVICE, CHECK_LABELS, EDITOR_REVIEW as copy, GRADE_LABELS } from './copy';

export function NumberChangesCard({ comparison, visit, selected }: {
  comparison: IssuedReview['comparison'];
  selected?: IssuedLocation;
  visit: (card: IssuedLocation, focused?: HTMLButtonElement) => void;
}) {
  if (!comparison) return null;
  if (comparison.skipped) return <p className="he-review-card he-review-status">{copy.skippedAmounts}</p>;
  return <section className="he-review-card he-number-changes" aria-label={copy.amounts}>
    <h3>{copy.amounts} {comparison.total}{copy.unit}</h3>
    {comparison.changes.map((change, i) => {
      const content = <>
        <span>{copy.numberKinds[change.kind]} · {change.ambiguous ? copy.ambiguous :
          [change.value.before, change.value.after].filter(Boolean).join(' → ')}</span>
        {change.ambiguous ? change.candidates?.map((candidate, j) =>
          <small key={j}>{copy[candidate.side]} {candidate.line}줄 · {candidate.value} · {candidate.excerpt}</small>) :
          (['before', 'after'] as const).map(side => change.line[side] &&
            <small key={side}>{copy[side]} {change.line[side]}줄 · {change[side]}</small>)}
      </>;
      return change.target ? <button className="he-card-main" key={i} aria-pressed={selected === change}
        onClick={event => visit(change, event.detail === 0 ? event.currentTarget : undefined)}>{content}</button> :
        <div className="he-card-main" key={i}>{content}</div>;
    })}
    {comparison.changes.length < comparison.total && <small>처음 {comparison.changes.length}건을 표시합니다.</small>}
  </section>;
}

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
