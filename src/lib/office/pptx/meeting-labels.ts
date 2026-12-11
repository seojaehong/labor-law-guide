interface NumberedItem {
  id: string;
  displayId?: string | null;
}

export const shownId = (item: NumberedItem): string => item.displayId?.trim() || item.id;

export function priorLabel(prior: NumberedItem, current?: NumberedItem): string {
  if (!prior.displayId?.trim() && !current?.displayId?.trim()) return prior.id;
  const label = `전회 ${shownId(prior)}`;
  return current ? `${label} → ${shownId(current)}` : label;
}

export function meetingLabels(hazards: readonly NumberedItem[], prior: readonly NumberedItem[]) {
  const numbers = new Map(hazards.map(h => [h.id, h.displayId?.trim()]));
  const priorNumbers = new Map(prior.map(p => [p.id, p.displayId?.trim()]));
  const heading = hazards.some(h => h.displayId?.trim()) || prior.some(p => p.displayId?.trim()) ? '번호' : 'ID';
  const numberOf = (id: string) => {
    if (numbers.has(id)) return numbers.get(id);
    const previous = priorNumbers.get(id);
    return previous ? `전회 ${previous}` : undefined;
  };
  const reference = (id: string) => numberOf(id) || id;
  const rowId = (id: string, targets?: readonly string[] | null) =>
    targets?.includes(id) && numberOf(id) ? '' : id;
  return { heading, reference, rowId };
}
