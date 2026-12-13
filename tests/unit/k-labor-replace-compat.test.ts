// doc_replace — expectedCount 를 주지 않은 호출은 master 와 같게 둔다(문자열 검사도 예상 횟수를 줄 때만).
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, makeDocxFromMarkdown } from '@/lib/office';
import { docReplaceJob } from '../../tools/k-labor/lib/doc-jobs.mjs';
import { pickMismatches } from '../../tools/k-labor/lib/replace-counts.mjs';

describe('doc_replace 호환 — 예상 횟수 없는 호출', () => {
  it('replace 가 문자열이 아니어도 예상 횟수가 없으면 master 처럼 고친다', async () => {
    const made = await makeDocxFromMarkdown('본문 AB', { limits: { ...DEFAULT_LIMITS } });
    const bytes = new Uint8Array((made as { files: { bytes: Uint8Array }[] }).files[0].bytes);
    const r = (await docReplaceJob(bytes, { replacements: [{ find: 'AB', replace: ['X'] as unknown as string }] })) as { ok: boolean; counts?: unknown; error?: string };
    expect(r.ok).toBe(true);
    expect(r.counts).toEqual([{ find: 'AB', replaced: 1 }]);
  });

  it('예상 횟수를 주면 문자열이 아닌 replace 를 거절한다', async () => {
    const made = await makeDocxFromMarkdown('본문 AB', { limits: { ...DEFAULT_LIMITS } });
    const bytes = new Uint8Array((made as { files: { bytes: Uint8Array }[] }).files[0].bytes);
    const r = await docReplaceJob(bytes, { replacements: [{ find: 'AB', replace: ['X'] as unknown as string, expectedCount: 1 }] });
    expect(r).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
  });
});

describe('pickMismatches — 작업자 불일치 목록에서 정한 칸만', () => {
  it('다른 칸은 버리고 숫자가 아닌 값은 null', () => {
    expect(pickMismatches([{ find: '갑', expected: 2, found: 3, replaced: 3, textBefore: '본문', crossRun: 1 }, { find: 1, expected: '2' }])).toEqual([
      { find: '갑', expected: 2, found: 3, replaced: 3, crossRun: 1 },
      { find: '', expected: null, found: null, replaced: null },
    ]);
    expect(pickMismatches(undefined)).toEqual([]);
  });
});
