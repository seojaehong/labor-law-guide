import type { HwpDocument } from '@rhwp/core';
import type { CellStep } from '../../src/lib/hwp/para-index';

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
export async function reviewPrivacyText(doc: HwpDocument, isCurrent: () => boolean = () => true) {
  let sliceStart = performance.now();
  const controls: RootControl[] = JSON.parse(doc.getControls());
  const parts: string[] = [];
  const scan: { text: string }[] = JSON.parse(doc.getScanItems());
  // The scan stream contains paragraph breaks and visits table and textbox sublists.
  parts.push(scan.map(item => item.text).join(''));

  // Include odd/even variants even when the current document has no corresponding page.
  const headers: { items: { sectionIdx: number; isHeader: boolean; applyTo: number }[] } =
    JSON.parse(doc.getHeaderFooterList(0, true, 0));
  for (const h of headers.items) {
    parts.push(JSON.parse(doc.getHeaderFooter(h.sectionIdx, h.isHeader, h.applyTo)).text);
  }

  // Controls use global body paragraph numbers. Logical BreakSection markers
  // can exist inside a single WASM section, so use its physical paragraph counts.
  const starts = [0];
  for (let section = 1; section < doc.getSectionCount(); section++) {
    starts.push(starts[section - 1] + doc.getParagraphCount(section - 1));
  }
  for (const c of controls) {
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

  const objects: { para: number; controlIndex: number; kind: string }[] = JSON.parse(doc.getObjects());
  for (const o of objects) {
    const s = starts.findLastIndex(start => start <= o.para);
    const p = o.para - starts[s];
    if (o.kind === 'picture') parts.push(objectWords(doc.getPictureProperties(s, p, o.controlIndex)));
    if (o.kind === 'shape') parts.push(objectWords(doc.getShapeProperties(s, p, o.controlIndex)));
    if (o.kind === 'table') parts.push(objectWords(doc.getTableProperties(s, p, o.controlIndex)));
  }
  const fields: { fieldId: number; fieldType: string; cellField: boolean; guide: string; name: string; value: string; command: string }[] =
    JSON.parse(doc.getFieldList());
  for (const f of fields) {
    parts.push(f.guide, f.name, f.value, f.command);
    if (f.fieldType === 'clickhere' && !f.cellField) {
      const props: { memo?: string } = JSON.parse(doc.getClickHereProps(f.fieldId));
      parts.push(props.memo ?? '');
    }
  }
  const charts: { index: number }[] = JSON.parse(doc.listCharts());
  for (const { index } of charts) {
    const chart: { labels?: string[]; series?: { name: string; values: string[] }[] } =
      JSON.parse(doc.getChartDataByIndex(index));
    parts.push((chart.labels ?? []).join('\n'));
    for (const series of chart.series ?? []) parts.push(series.name, series.values.join('\n'));
  }

  // Rendered runs also cover captions, master-page text, and shapes nested in other controls.
  // Do not serialize the file, its images, or the page render tree during a recheck.
  const pages = doc.pageCount();
  for (let page = 0; page < pages; page++) {
    if (performance.now() - sliceStart >= 16) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      // A file swap can free the old WASM document while the event loop is running.
      if (!isCurrent()) return;
      sliceStart = performance.now();
    }
    const pageObjects: { controls: RenderedControl[] } = JSON.parse(doc.getPageControlLayout(page));
    for (const item of pageObjects.controls) {
      const words = nestedObjectWords(doc, item);
      if (words) parts.push(words);
    }
    const layout: { runs: { text: string; secIdx: number; paraIdx: number; charStart: number }[] } =
      JSON.parse(doc.getPageTextLayout(page));
    let previous: typeof layout.runs[number] | undefined;
    for (const run of layout.runs) {
      if (!previous || previous.secIdx !== run.secIdx || previous.paraIdx !== run.paraIdx
        || previous.charStart >= run.charStart) parts.push('');
      parts[parts.length - 1] += run.text;
      previous = run;
    }
  }
  // Unrelated views or controls must never combine into one identifier.
  return parts.join('\n| |\n');
}
