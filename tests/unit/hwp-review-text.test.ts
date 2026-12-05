import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, expect, it, vi } from 'vitest';
import { HwpDocument, initSync } from '@rhwp/core';
import { indexParagraphs } from '../../src/lib/hwp/para-index';
import { joinParagraphs, makeReview } from '../../src/lib/toego/editor-review';
import { runToegoBrowser, reviewPrivacyStop } from '../../src/lib/toego/entry.mjs';
import { reviewPrivacyText } from '../../scripts/hwp-editor/review-text';

const require = createRequire(import.meta.url);
beforeAll(() => { initSync({ module: readFileSync(require.resolve('@rhwp/core/rhwp_bg.wasm')) }); });

const marker = '900101-' + '1234567';
const areas = ['header', 'even footer', 'footnote', 'endnote', 'textbox', 'body', 'cell'] as const;

function writeMarker(doc: HwpDocument, area: typeof areas[number]) {
  if (area === 'body') {
    doc.insertText(0, 0, 0, marker);
  } else if (area === 'header' || area === 'even footer') {
    const header = area === 'header';
    const applies = header ? 0 : 1;
    doc.createHeaderFooter(0, header, applies);
    doc.insertTextInHeaderFooter(0, header, applies, 0, 0, marker);
    expect(JSON.parse(doc.getHeaderFooter(0, header, applies)).text).toContain(marker);
  } else if (area === 'footnote' || area === 'endnote') {
    const note = JSON.parse(area === 'footnote' ? doc.insertFootnote(0, 0, 2) : doc.insertEndnote(0, 0, 2));
    doc.insertTextInFootnote(0, 0, note.controlIdx, 0, 0, marker);
    expect(JSON.parse(doc.getFootnoteInfo(0, 0, note.controlIdx)).texts.join('')).toContain(marker);
  } else {
    const box = area === 'cell' ? doc.createTable(0, 0, 0, 1, 1) : doc.createShapeControl(JSON.stringify({
      sectionIdx: 0, paraIdx: 0, charOffset: 0, width: 8000, height: 3000, shapeType: 'textbox',
    }));
    const { paraIdx, controlIdx } = JSON.parse(box);
    doc.insertTextInCell(0, paraIdx, controlIdx, 0, 0, 0, marker);
    expect(doc.getTextInCell(0, paraIdx, controlIdx, 0, 0, 0, marker.length)).toBe(marker);
  }
}

it.each(areas)('stops the first check and recheck with a marker only in %s', async (area) => {
  const doc = HwpDocument.createEmpty();
  try {
    doc.insertText(0, 0, 0, '가다 . 뒤');
    writeMarker(doc, area);
    for (let check = 0; check < 2; check++) {
      const rows = indexParagraphs(doc);
      const text = joinParagraphs(rows);
      const result = reviewPrivacyStop((await reviewPrivacyText(doc, () => true, text))!) ?? runToegoBrowser({ text, genre: 'general' });
      const review = makeReview(rows, result, text);
      expect(review.message).toBe(runToegoBrowser({ text: marker }).error);
      expect(review.cards).toHaveLength(0);
    }
  } finally { doc.free(); }
});

it.each(['header', 'even footer', 'cell', 'textbox'] as const)('reads %s without serializing the full scan', async area => {
  const doc = HwpDocument.createEmpty();
  try {
    doc.insertText(0, 0, 0, '가다 . 뒤');
    writeMarker(doc, area);
    const scan = vi.spyOn(doc, 'getScanItems');
    expect(await reviewPrivacyText(doc)).toContain(marker);
    expect(scan).not.toHaveBeenCalled();
  } finally { doc.free(); }
});

it('reads a note after a logical section break in a single physical WASM section', async () => {
  const doc = HwpDocument.createEmpty();
  try {
    doc.insertText(0, 0, 0, '가다 . 뒤');
    doc.breakAtCursor(0, 0, 2, 'section');
    expect(doc.getSectionCount()).toBe(1);
    doc.splitParagraph(0, 1, doc.getParagraphLength(0, 1));
    expect(JSON.parse(doc.getSectionStarts())).toEqual([0, 1]);
    const { controlIdx } = JSON.parse(doc.insertFootnote(0, 2, 0));
    doc.insertTextInFootnote(0, 2, controlIdx, 0, 0, marker);
    expect(reviewPrivacyStop((await reviewPrivacyText(doc))!)?.error).toBe(runToegoBrowser({ text: marker }).error);
  } finally { doc.free(); }
});

it.each(['picture', 'shape', 'field memo'] as const)('checks the model text of %s with no marker in visible text', async (kind) => {
  const doc = HwpDocument.createEmpty();
  try {
    doc.insertText(0, 0, 0, '가다 . 뒤');
    if (kind === 'field memo') {
      doc.insertClickHereField(0, 0, 0, 'guide', marker, 'name', true);
      const [{ fieldId }] = JSON.parse(doc.getFieldList());
      expect(JSON.parse(doc.getClickHereProps(fieldId)).memo).toBe(marker);
    } else if (kind === 'shape') {
      const { controlIdx } = JSON.parse(doc.createShapeControl(JSON.stringify({
        sectionIdx: 0, paraIdx: 0, charOffset: 0, width: 1000, height: 1000, shapeType: 'textbox',
      })));
      doc.setShapeProperties(0, 0, controlIdx, JSON.stringify({ description: marker }));
      expect(JSON.parse(doc.getShapeProperties(0, 0, controlIdx)).description).toBe(marker);
    } else {
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/sp0AAAAASUVORK5CYII=', 'base64');
      const { controlIdx } = JSON.parse(doc.insertPicture(0, 0, 0, '[]', png, 1000, 1000, 1, 1, 'png', marker));
      expect(JSON.parse(doc.getPictureProperties(0, 0, controlIdx)).description).toBe(marker);
    }
    expect(reviewPrivacyStop((await reviewPrivacyText(doc))!)?.error).toBe(runToegoBrowser({ text: marker }).error);
  } finally { doc.free(); }
});

it('yields before scanning all 50,000 privacy entries and checks the round on resume', async () => {
  const doc = HwpDocument.createEmpty();
  try {
    doc.getParagraphCount = () => 50_000;
    doc.getParagraphLength = () => 0;
    doc.getControlTextPositions = () => '[]';
    let headersRead = false;
    doc.getHeaderFooterList = () => { headersRead = true; return '{"items":[]}'; };
    let current = true;
    setTimeout(() => { current = false; }, 0);
    expect(await reviewPrivacyText(doc, () => current)).toBeUndefined();
    expect(headersRead).toBe(false);
  } finally { doc.free(); }
});
