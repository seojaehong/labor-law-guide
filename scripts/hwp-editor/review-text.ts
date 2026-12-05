import type { HwpDocument } from '@rhwp/core';
import { cellParagraphEntries, listKey, paragraphEntries, type CellStep } from '../../src/lib/hwp/para-index';

interface RootControl {
  ctrlId: string;
  list: number;
  para: number;
  controlIndex: number;
}

interface RenderedControl {
  type: string;
  secIdx?: number;
  paraIdx?: number;
  controlIdx?: number;
  cellPath?: CellStep[];
  cellIdx?: number;
  cellParaIdx?: number;
  headerFooter?: { outerParaIdx: number; outerControlIdx: number };
  noteRef?: { kind: string; sectionIdx: number; paraIdx: number; controlIdx: number; noteParaIdx: number; innerControlIdx: number };
}

function objectWords(properties: string): string {
  const { description, script }: { description?: string; script?: string } = JSON.parse(properties);
  return [description, script].join('\n| |\n');
}

function nestedObjectWords(doc: HwpDocument, item: RenderedControl): string {
  const { secIdx: s, paraIdx: p, controlIdx: c, noteRef: n, headerFooter: h, cellPath } = item;
  if (n && item.type === 'equation') {
    return objectWords(doc.getNoteEquationProperties(n.kind, n.sectionIdx, n.paraIdx, n.controlIdx, n.noteParaIdx, n.innerControlIdx));
  }
  if (s === undefined || p === undefined || c === undefined) return '';
  if (h && item.type === 'image') {
    return objectWords(doc.getHeaderFooterPictureProperties(s, h.outerParaIdx, h.outerControlIdx, p, c));
  }
  if (cellPath?.length && item.type === 'image') {
    return objectWords(doc.getCellPicturePropertiesByPath(s, p, JSON.stringify(cellPath), c));
  }
  if (cellPath?.length && item.type === 'shape') {
    return objectWords(doc.getCellShapePropertiesByPath(s, p, JSON.stringify(cellPath), c));
  }
  if (item.type === 'equation' && item.cellIdx !== undefined && item.cellParaIdx !== undefined) {
    return objectWords(doc.getEquationProperties(s, p, c, item.cellIdx, item.cellParaIdx));
  }
  return '';
}

/** Additional text views for the privacy check only. Their offsets are not editable positions. */
function* privacySteps(doc: HwpDocument, indexedText?: string, nestedControls = true): Generator<void, string> {
  const parts: string[] = [];
  if (indexedText === undefined) {
    const words: string[] = [];
    nestedControls = false;
    for (const row of paragraphEntries(doc)) {
      words.push(row.text);
      if (row.loc.path.length && row.controls) nestedControls = true;
      yield;
    }
    indexedText = words.join('\n');
  }
  parts.push(indexedText);
  const controls: RootControl[] = JSON.parse(doc.getControls());
  // 0.8.7 has no ranged scan API. Keep the complete scan for sublists
  // without a reliable model address, including nested drawing objects.
  let needsScan = nestedControls && controls.some(c => c.ctrlId === 'tbl');
  const covered = new Set(['secd', 'cold', 'head', 'foot', 'fn', 'en', 'eqed', 'form', 'tbl', 'gso']);
  let drawingCount = 0;
  for (const c of controls) {
    if (!covered.has(c.ctrlId)) needsScan = true;
    if (c.ctrlId === 'gso') drawingCount++;
    yield;
  }

  // Include odd/even variants even when the current document has no corresponding page.
  const headers: { items: { sectionIdx: number; isHeader: boolean; applyTo: number }[] } =
    JSON.parse(doc.getHeaderFooterList(0, true, 0));
  for (const h of headers.items) {
    yield;
    parts.push(JSON.parse(doc.getHeaderFooter(h.sectionIdx, h.isHeader, h.applyTo)).text);
  }

  // Controls use global body paragraph numbers. Logical BreakSection markers
  // can exist inside a single WASM section, so use its physical paragraph counts.
  const starts = [0];
  for (let section = 1; section < doc.getSectionCount(); section++) {
    yield;
    starts.push(starts[section - 1] + doc.getParagraphCount(section - 1));
  }
  for (const c of controls) {
    yield;
    if (c.list !== 0) continue;
    const section = starts.findLastIndex(start => start <= c.para);
    const para = c.para - starts[section];
    if (c.ctrlId === 'fn' || c.ctrlId === 'en') {
      const note: { texts: string[] } = JSON.parse(doc.getFootnoteInfo(section, para, c.controlIndex));
      parts.push(note.texts.join('\n'));
    } else if (c.ctrlId === 'eqed') {
      parts.push(objectWords(doc.getEquationProperties(section, para, c.controlIndex, -1, -1)));
    } else if (c.ctrlId === 'form') {
      const form: { name?: string; text?: string; caption?: string; value?: number; items?: string[] } =
        JSON.parse(doc.getFormObjectInfo(section, para, c.controlIndex));
      parts.push(form.name ?? '', form.text ?? '', form.caption ?? '', String(form.value ?? ''), (form.items ?? []).join('\n'));
    }
  }

  yield;
  const objects: { para: number; controlIndex: number; kind: string; listId: number | null }[] = JSON.parse(doc.getObjects());
  for (const o of objects) {
    yield;
    const s = starts.findLastIndex(start => start <= o.para);
    const p = o.para - starts[s];
    if (o.kind === 'table' || o.kind === 'shape' || o.kind === 'picture') {
      const props = o.kind === 'table' ? doc.getTableProperties(s, p, o.controlIndex)
        : o.kind === 'shape' ? doc.getShapeProperties(s, p, o.controlIndex) : doc.getPictureProperties(s, p, o.controlIndex);
      parts.push(objectWords(props));
      if (JSON.parse(props).hasCaption) needsScan = true;
      if (o.kind !== 'table') drawingCount--;
      if (o.kind === 'shape') {
        if (o.listId == null) { needsScan = true; continue; }
        const cell = { controlIndex: o.controlIndex, cellIndex: 0, cellParaIndex: 0 };
        let previousList: string | undefined;
        for (const row of cellParagraphEntries(doc, s, p, [cell])) {
          const list = listKey(row.loc);
          if (list === previousList) parts[parts.length - 1] += '\n' + row.text;
          else parts.push(row.text);
          previousList = list;
          if (row.controls) needsScan = true;
          yield;
        }
      }
    }
  }
  if (needsScan || drawingCount !== 0) {
    const scan: { text: string }[] = JSON.parse(doc.getScanItems());
    const words: string[] = [];
    for (const item of scan) {
      words.push(item.text);
      yield;
    }
    parts.push(words.join(''));
  }
  yield;
  const fields: { fieldId: number; fieldType: string; cellField: boolean; guide: string; name: string; value: string; command: string }[] =
    JSON.parse(doc.getFieldList());
  for (const f of fields) {
    yield;
    parts.push(f.guide, f.name, f.value, f.command);
    if (f.fieldType === 'clickhere' && !f.cellField) {
      const props: { memo?: string } = JSON.parse(doc.getClickHereProps(f.fieldId));
      parts.push(props.memo ?? '');
    }
  }
  yield;
  const charts: { index: number }[] = JSON.parse(doc.listCharts());
  for (const { index } of charts) {
    yield;
    const chart: { labels?: string[]; series?: { name: string; values: string[] }[] } =
      JSON.parse(doc.getChartDataByIndex(index));
    parts.push((chart.labels ?? []).join('\n'));
    for (const series of chart.series ?? []) parts.push(series.name, series.values.join('\n'));
  }

  // Rendered runs also cover captions, master-page text, and shapes nested in other controls.
  // Do not serialize the file, its images, or the page render tree during a recheck.
  yield;
  const pages = doc.pageCount();
  for (let page = 0; page < pages; page++) {
    yield;
    const pageObjects: { controls: RenderedControl[] } = JSON.parse(doc.getPageControlLayout(page));
    for (const item of pageObjects.controls) {
      yield;
      const words = nestedObjectWords(doc, item);
      if (words) parts.push(words);
    }
    yield;
    const layout: { runs: { text: string; secIdx: number; paraIdx: number; charStart: number }[] } =
      JSON.parse(doc.getPageTextLayout(page));
    let previous: typeof layout.runs[number] | undefined;
    for (const run of layout.runs) {
      yield;
      if (!previous || previous.secIdx !== run.secIdx || previous.paraIdx !== run.paraIdx
        || previous.charStart >= run.charStart) parts.push('');
      parts[parts.length - 1] += run.text;
      previous = run;
    }
  }
  // Unrelated views or controls must never combine into one identifier.
  yield;
  return parts.join('\n| |\n');
}

/** The old host reads synchronously. Both hosts consume the same privacy views. */
export function legacyPrivacyText(doc: HwpDocument, text?: string, nestedControls?: boolean): string {
  const steps = privacySteps(doc, text, nestedControls);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export async function readInSlices<T>(steps: Generator<void, T>, isCurrent: () => boolean): Promise<T | undefined> {
  while (isCurrent()) {
    const until = performance.now() + 8;
    for (let n = 0; n < 512; n++) {
      const step = steps.next();
      if (step.done) return step.value;
      if (performance.now() >= until) break;
    }
    await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
}

export function reviewPrivacyText(doc: HwpDocument, isCurrent = () => true, indexedText?: string, nestedControls?: boolean) {
  return readInSlices(privacySteps(doc, indexedText, nestedControls), isCurrent);
}
