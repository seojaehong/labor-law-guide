import { DEFAULT_LIMITS, makeXlsxFromSpec } from '@/lib/office';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { docReplaceJob } from '../../tools/k-labor/lib/doc-jobs.mjs';
import { readAsMarkdown } from '../../tools/k-labor/lib/doc-desk.mjs';

const ab = { find: 'AB', replace: 'X', expectedCount: 1 };

async function docx(...runs: string[]) {
  const zip = new JSZip();
  const parts = runs.map(t => `<w:r><w:t>${t}</w:t></w:r>`).join('');
  zip.file('word/document.xml', `<w:document><w:body><w:p>${parts}</w:p></w:body></w:document>`);
  return zip.generateAsync({ type: 'uint8array' });
}

describe('expectedCount uses engine results', () => {
  it('keeps repeated terms distinct when the engine returns different counts', async () => {
    const r = await docReplaceJob(await docx('AB'), { replacements: [{ ...ab, replace: 'ABAB' }, { ...ab, expectedCount: 2 }] });
    expect(r).toMatchObject({ ok: true, counts: [{ find: 'AB', index: 0, replaced: 1 }, { find: 'AB', index: 1, replaced: 2 }] });
  });

  it('rejects a crossRun warning even when the engine changed the expected number', async () => {
    const r = await docReplaceJob(await docx('SECRET AB ', 'A', 'B'), { replacements: [ab], previewPdf: true });
    expect(r).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ find: 'AB', expected: 1, found: 2, replaced: 1, crossRun: 1 }] });
    expect(r).not.toHaveProperty('bytes');
    expect(r).not.toHaveProperty('preview');
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });

  it('does not infer extra warnings when the replacement includes the search term', async () => {
    const input = await docx('AB ', 'A', 'B');
    const plain = await docReplaceJob(input, { replacements: [{ find: 'AB', replace: 'AB!' }] });
    const checked = await docReplaceJob(input, { replacements: [{ ...ab, replace: 'AB!' }] });
    expect(plain).toMatchObject({ ok: true, counts: [{ replaced: 1 }] });
    expect(plain).not.toHaveProperty('crossRun');
    expect(checked).toEqual(plain);
  });
});

it('counts one shared string definition and reopens both changed cells', async () => {
  const book = await makeXlsxFromSpec({
    sheets: [{ name: 'Sheet1', columns: [{ key: 'a', header: 'Company' }], rows: [{ a: 'ACME' }, { a: 'ACME' }] }],
  }, { limits: { ...DEFAULT_LIMITS } });
  if (!book.ok) throw new Error(book.message);
  const input = book.files![0].bytes;
  const item = { find: 'ACME', replace: 'NEW' };
  const no = await docReplaceJob(input, { replacements: [{ ...item, expectedCount: 2 }] });
  expect(no).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ replaced: 1 }] });
  expect(no).not.toHaveProperty('bytes');
  const r = await docReplaceJob(input, { replacements: [{ ...item, expectedCount: 1 }] });
  expect(r).toMatchObject({ ok: true, reopened: true, counts: [{ find: 'ACME', replaced: 1 }] });
  if (!('bytes' in r)) throw new Error('Missing XLSX output');
  const { markdown } = await readAsMarkdown(r.bytes, 'xlsx');
  expect(markdown.match(/NEW/g)).toHaveLength(2);
  expect(markdown).not.toContain('ACME');
});
