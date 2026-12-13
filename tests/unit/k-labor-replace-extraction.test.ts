import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import * as office from '@/lib/office';
import { docReplaceJob } from '../../tools/k-labor/lib/doc-jobs.mjs';
import { countMismatches } from '../../tools/k-labor/lib/replace-counts.mjs';
import { memoryStorage, userScope } from '../../tools/k-labor/lib/doc-links.mjs';
import { registerRemoteFiles, workerClient } from '../../tools/k-labor/lib/remote-files.mjs';

const ab = { find: 'AB', replace: 'X', expectedCount: 1 };
const pack = (z: JSZip) => z.generateAsync({ type: 'uint8array' });
const para = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
function word(xml: string) {
  const z = new JSZip();
  z.file('word/document.xml', `<w:document><w:body>${xml}</w:body></w:document>`);
  return pack(z);
}
describe('engine count checks', () => {
  it('uses literal, case- and normalization-sensitive sequential matches', async () => {
    const input = await word(para('é.* É.* e\u0301.*'));
    const r = await docReplaceJob(input, { replacements: [{ find: 'é.*', replace: 'AB' }, ab] });
    expect(r).toMatchObject({ ok: true, counts: [{ replaced: 1 }, { replaced: 1 }] });
  });
  it('refuses a count mismatch without reopening or returning output', async () => {
    const bytes = await word(para('AB A</w:t></w:r><w:r><w:t>B'));
    const read = vi.spyOn(office, 'extractDocx');
    try {
      const r = await docReplaceJob(bytes, { replacements: [{ ...ab, replace: 'AB!', expectedCount: 2 }] });
      expect(r).toMatchObject({ ok: false, code: 'COUNT_MISMATCH', mismatches: [{ replaced: 1 }] });
      expect(r).not.toHaveProperty('bytes');
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });
  it('only reopens once with or without expectedCount', async () => {
    const input = await word(para('AB'));
    const read = vi.spyOn(office, 'extractDocx');
    try {
      const replacements = [ab, { ...ab, find: 'X', replace: 'Y' }, { ...ab, find: 'Y', replace: 'Z' }];
      expect(await docReplaceJob(input, { replacements })).toMatchObject({ ok: true });
      expect(read).toHaveBeenCalledTimes(1);
      read.mockClear();
      expect(await docReplaceJob(input, { replacements: replacements.map(({ find, replace }) => ({ find, replace })) })).toMatchObject({ ok: true });
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      read.mockRestore();
    }
  });
  it('rejects a non-string find before counting', async () => {
    const options = JSON.parse('{"replacements":[{"find":1,"replace":"x","expectedCount":1}]}');
    expect(await docReplaceJob(await word(para('AB')), options)).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
  });
  it('checks all engine edits including headers in mixed requests', async () => {
    const z = await JSZip.loadAsync(await word(para('AB')));
    z.file('word/header1.xml', para('HEADER'));
    const input = await pack(z);
    const r = await docReplaceJob(input, { replacements: [ab, { find: 'HEADER', replace: 'CHANGED' }] });
    expect(r).toMatchObject({ ok: true, counts: [{ replaced: 1 }, { replaced: 1 }] });
  });
});

describe('worker count contract', () => {
  it('sums duplicate leftovers and rejects unrelated results', () => {
    const counts = [{ find: 'AB', replaced: 1 }];
    expect(countMismatches([ab], counts, [0, 1, 2].map(left => ({ find: 'AB', left })))).toMatchObject([{ found: 4, crossRun: 3 }]);
    expect(countMismatches([ab], counts, [{ find: 'C', left: 0 }])).toHaveLength(1);
    expect(countMismatches([ab, { find: 'B', replace: 'Y' }], [...counts, { find: 'C', replaced: 1 }])).toHaveLength(1);
    const repeated = [{ ...counts[0], index: 0 }, { ...counts[0], index: 1 }];
    expect(countMismatches([ab, ab], repeated, [0, 2].map(left => ({ find: 'AB', index: 1, left })))).toMatchObject([{ crossRun: 2 }, { crossRun: 2 }]);
  });
  type Handler = (args: object) => Promise<{ content: { text: string }[] }>;
  async function simulate(data: object, failedDelete = false) {
    const storage = memoryStorage();
    if (failedDelete) storage.deleteObject = async () => { throw new Error('503 PRIVATE'); };
    const tools = new Map<string, Handler>();
    const runJob = workerClient({ url: 'https://worker.test', token: 'fake', fetchImpl: async (_url, init) => {
      const { outputUrl } = JSON.parse(String(init?.body));
      await storage.put(new URL(outputUrl).pathname.slice(1), new Uint8Array(4));
      return Response.json({ ok: true, op: 'doc.replace', data, output: { bytes: 4 } });
    } });
    registerRemoteFiles({ registerTool(name: string, _cfg: object, handler: Handler) { tools.set(name, handler); } },
      { storage, sub: () => 'local', runJob });
    const call = async (name: string, args: object) => JSON.parse((await tools.get(name)!(args)).content[0].text);
    const { fileId } = await call('doc_upload_link', { name: 'a.docx', bytes: 4 });
    await storage.put(`files/${userScope('local')}/${fileId}`, new Uint8Array(4));
    const reply = await call('doc_replace', { fileId, replacements: [{ ...ab, replace: 'AB!' }] });
    if (!reply.ok) expect(reply).not.toHaveProperty('downloadUrl');
    return reply;
  }
  it('accepts matching engine counts without a version marker', async () => {
    expect(await simulate({ outKind: 'docx', counts: [{ find: 'AB', replaced: 1 }] })).toMatchObject({ ok: true });
  });
  it('rejects a later warning for the same term even when the replacement contains it', async () => {
    const counts = [{ find: 'AB', replaced: 1 }];
    const crossRun = [0, 1, 2].map(left => ({ find: 'AB', left }));
    const reply = await simulate({ outKind: 'docx', counts, crossRun });
    expect(reply).toMatchObject({ code: 'COUNT_MISMATCH', mismatches: [{ replaced: 1, crossRun: 3 }] });
    expect(await simulate({ counts, crossRun: [crossRun[0]] })).toMatchObject({ ok: true });
    expect(await simulate({ counts, crossRun: [{ find: 'C', left: 0 }] })).toMatchObject({ code: 'COUNT_MISMATCH' });
  });
  it('reports cleanup failure even when the output kind is also wrong', async () => {
    const r = await simulate({ outKind: 'hwpx', counts: [{ find: 'AB', replaced: 2 }] }, true);
    expect(r).toMatchObject({ code: 'COUNT_MISMATCH_CLEANUP_FAILED' });
    expect(JSON.stringify(r)).not.toMatch(/PRIVATE|남기지 않았습니다/);
  });
});
