// 쪽 그림 렌더러 — pdf 를 Node Buffer 로 받아도 그리고(#412), 없는 쪽 번호는 건너뛴다
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { renderPdfPages, renderHangulPages } from '../../tools/k-labor/lib/doc-preview.mjs';

const req = createRequire(import.meta.url);
const CANVAS = (() => { try { req('@napi-rs/canvas'); return true; } catch { return false; } })();
const fx = (n: string) => fs.readFileSync(path.join(__dirname, '../fixtures/laws', n));

describe.skipIf(!CANVAS)('쪽 그림 렌더러', () => {
  it('pdf 를 Buffer 로 넘겨도 그린다(pdf.js 는 Buffer 를 거절한다)', async () => {
    const buf = fx('sample-rules.pdf');
    expect(Buffer.isBuffer(buf)).toBe(true);
    const r = await renderPdfPages(buf, { maxPages: 2 });
    expect(r.pageCount).toBeGreaterThanOrEqual(1);
    expect(r.pages[0].page).toBe(1);
    expect(r.pages[0].png?.length).toBeGreaterThan(1000);
    expect(buf.length).toBe(fx('sample-rules.pdf').length); // 원본을 건드리지 않는다
  });
  it('없는 쪽은 건너뛰고 있는 쪽만, 하나도 없으면 실패', async () => {
    const pdf = await renderPdfPages(fx('sample-rules.pdf'), { pages: [1, 1, 50] } as never);
    expect(pdf.pages.map((p: { page: number }) => p.page)).toEqual([1]);
    const hwp = await renderHangulPages(fx('sample-rules.hwp'), { pages: [2, 1] } as never);
    expect(hwp.pages.map((p: { page: number }) => p.page)).toEqual([1]);
    await expect(renderPdfPages(fx('sample-rules.pdf'), { pages: [50] } as never)).rejects.toThrow(/없는 쪽 번호/);
  });
});
