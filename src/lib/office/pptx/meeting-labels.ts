interface NumberedItem {
  id: string;
  displayId?: string;
}

export const shownId = (item: NumberedItem): string => item.displayId?.trim() || item.id;

export function riskOrNumber(text: string, item: NumberedItem): string {
  return text.trim() ? text : item.displayId?.trim() || text;
}

export function priorLabel(prior: NumberedItem, current?: NumberedItem): string {
  if (!prior.displayId?.trim() && !current?.displayId?.trim()) return prior.id;
  const label = `전회 ${shownId(prior)}`;
  return current ? `${label} → ${shownId(current)}` : label;
}

export function meetingLabels(hazards: readonly NumberedItem[], prior: readonly NumberedItem[]) {
  const numbers = new Map(hazards.map(h => [h.id, h.displayId?.trim()]));
  const priorNumbers = new Map(prior.map(p => [p.id, p.displayId?.trim()]));
  const heading = hazards.some(h => h.displayId?.trim()) || prior.some(p => p.displayId?.trim()) ? '번호' : 'ID';
  const target = (id: string) => numbers.get(id) || id;
  const reference = (id: string) => numbers.has(id) ? target(id) : priorNumbers.get(id) || id;
  const rowId = (id: string, targets: readonly string[] = []) =>
    targets.some(t => numbers.get(t) && target(t) === target(id)) ? '' : target(id);
  return { heading, target, reference, rowId };
}

export function broadcastRiskText(hazards: readonly (NumberedItem & { situation?: string })[], prior: readonly (NumberedItem & { hazard?: string })[]) {
  const current = new Map(hazards.map(h => [h.id, h]));
  const previous = new Map(prior.map(p => [p.id, p]));
  return (id: string, given?: string): string => {
    const hazard = current.get(id);
    const old = previous.get(id);
    const text = given ?? hazard?.situation ?? old?.hazard;
    const number = (hazard ?? old)?.displayId?.trim();
    if (!number) return text ?? id;
    return text?.trim() ? `${number}  ${text}` : number;
  };
}
