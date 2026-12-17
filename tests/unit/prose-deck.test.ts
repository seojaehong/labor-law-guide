import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { checkProse } from '../../tools/k-labor/lib/prose/check.mjs';
import { runToego, runToegoPptx, PROSE_RRN_STOP } from '../../tools/k-labor/lib/prose/toego.mjs';
import { toyRhetoric } from '../fixtures/prose/toy-rhetoric';

// Synthetic vocabulary and simplified patterns, independent of the private pack.
const rule = (id: string, re: string, grade = 'B') => ({ id, re, grade, reason: id });
const deck = {
  version: 'toy',
  rules: [
    rule('d1', '(?:[가-힣]?[듭립눕씁]니다|[엮담]습니다)[.]?$', 'A'),
    rule('d2', '^.{2,12} (?:아닙니다|됩니다|되지 않습니다)[.]?$', 'A'),
    rule('d3', '실험의 포부입니다'),
    rule('d4', '색깔별로 늘어놓았습니다'),
    rule('d5', '생각을 반죽'),
  ],
  parallel: { ...rule('d6', '니다[.]?$'), maxDelta: 3 },
};
const pack = { pack: 'toy', private: true, deck };
const opts = { packs: [pack], genre: 'deck', allowFull: true };
const leads = ['흙으로 접시를 만듭니다.', '종이 지도를 드립니다', '꽃씨를 함께 나눕니다.', '오후에 시를 씁니다', '바구니에 귤을 담습니다.'];
const slogans = ['장식이 아닙니다.', '한 줌이 씨앗이 됩니다', '비밀이 되지 않습니다.'];

describe('deck tone', () => {
  it.each([...leads, ...slogans])('blocks an isolated lead or slogan — %s', (line) => {
    expect(checkProse(line, opts)).toMatchObject({ counts: { A: 1, B: 0 }, hits: [{ grade: 'A' }] });
  });

  it('warns for declarations, slide narration and figurative verbs', () => {
    const lines = ['텃밭을 늘리는 것이 실험의 포부입니다.', '표본을 색깔별로 늘어놓았습니다', '생각을 반죽하는 교실'];
    expect(checkProse(lines.join('\n'), opts)).toMatchObject({
      counts: { A: 0, B: 3 }, hits: [{ rule: 'd3' }, { rule: 'd4' }, { rule: 'd5' }],
    });
  });

  it('ignores labels, notes, dialogue and embedded quotations, preserving outside columns', () => {
    const clean = ['화단 4곳 점검 완료', '주말 이용객 동선과 출입 제한 구역', '모종 교체 필요', '작업 중 출입 금지',
      '「오늘도 물을 주시나요?」', '“생각을 반죽하는 교실”', '문구 「생각을 반죽」 검토함', '“「씨앗」 생각을 반죽”'];
    expect(checkProse(clean.join('\n'), opts).hits).toEqual([]);
    expect(checkProse('「🌷」 생각을 반죽하는 날', opts).hits).toMatchObject([{ col: 5, rule: 'd5' }]);
  });

  it('requires one valid section and keeps private details out of brief responses', () => {
    for (const packs of [[], [{ pack: 'empty' }], [pack, pack], [{ ...pack, deck: {} }],
      [{ ...pack, deck: { ...deck, parallel: { ...deck.parallel, re: '(' } } }]]) {
      expect(checkProse(leads[0], { ...opts, packs })).toMatchObject({ incomplete: true, hits: [] });
    }
    const r = checkProse(leads[0], { ...opts, allowFull: false, detail: 'full' });
    expect(r.withheld).toBe(true);
    expect(r.hits[0]).toHaveProperty('ref');
    expect(r.hits[0]).not.toHaveProperty('word');
  });

  it.each(['legal', 'lecture', 'consulting', 'general', 'official'])('leaves %s unchanged', (genre) => {
    const text = [...leads, ...slogans].join('\n');
    const before = { pack: 'toy', rules: [rule('old', '접시')] };
    const baseline = checkProse(text, { genre, packs: [before] });
    expect(baseline.counts.B).toBe(1);
    expect(checkProse(text, { genre, packs: [{ ...before, deck }] })).toEqual(baseline);
  });

  it('reports a single trio only for similarly sized titles on distinct shapes of one slide', () => {
    const titles = leads.slice(0, 3).map((text, i) => ({ slide: 4, shape: i + 1, text }));
    const r = checkProse(titles, opts);
    expect(r.counts).toEqual({ A: 3, B: 1 });
    expect(r.hits).toContainEqual(expect.objectContaining({ rule: 'd6', slide: 4, shape: 1, line: 1 }));
    const first = titles.slice(0, 2);
    for (const other of [{ slide: 5 }, { shape: 2 }, { shape: '2' }, { text: '산책로 입구에 있던 아주 오래된 정원을 꾸밉니다.' }]) {
      expect(checkProse([...first, { ...titles[2], ...other }], opts).counts.B).toBe(0);
    }
    expect(checkProse(titles.map((t) => t.text).join('\n'), opts).counts.B).toBe(0);
    const header = { slide: 4, shape: 7, text: '다음 시간에는 야외에서 마을 전체의 지도를 그립니다.' };
    expect(checkProse([header, ...titles], opts).counts.B).toBe(1);
    expect(checkProse([...titles, { ...header, text: '유리병을 씻습니다.' }], opts).counts.B).toBe(0);
  });

  it('keeps adjacent paragraphs separate even when rhetoric is requested', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-test-'));
    const rhetoric = toyRhetoric({ re: { r45: ['않습니다[.]\\s*왼쪽', ''] } });
    try {
      fs.writeFileSync(path.join(dir, 'toy.json'), JSON.stringify({ ...pack, rhetoric }));
      vi.stubEnv('PROSE_PACK_DIR', dir);
      const a = '잉크가 번지지 않습니다.';
      const b = '왼쪽 칸에 날짜 기입';
      const flat = runToego({ text: a + ' ' + b, rhetoric: {} });
      expect(flat.rhetoric.counts.B).toBe(1);
      const text = [a, b, a, b, leads[0]].map((line, i) => ({ slide: i < 2 ? 1 : 2, shape: i < 2 ? 1 : i, text: line }));
      const result = runToego({ genre: 'deck', text, rhetoric: {} });
      expect(result).toMatchObject({
        ok: true, prose: { hits: [{ slide: 2, shape: 4, line: 5, grade: 'A' }] }, rhetoric: { hits: [] },
      });
      expect(runToego({ genre: 'deck', text: leads[0] }).prose.counts.A).toBe(1);
      expect(runToego({ genre: 'legal', text }).error).toBe('INVALID_ARGS');
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads PPTX frames, joining runs and preserving quotes across soft breaks', async () => {
    const zip = new JSZip();
    zip.file('ppt/presentation.xml', '<p:presentation/>');
    zip.file('ppt/slides/slide1.xml', `<p:sld>
      <p:sp><p:cNvPr id="6"/><p:txBody>
        <a:p><a:r><a:t>「생각을 반죽</a:t></a:r><a:br/><a:r><a:t>하는 교실」</a:t></a:r></a:p>
        <a:p><a:r><a:t>옛 노래를 엮</a:t></a:r><a:r><a:t>습니다</a:t></a:r></a:p>
        <a:p><a:r><a:t>수업 준비물</a:t></a:r></a:p>
      </p:txBody></p:sp>
      <p:sp><p:cNvPr id="8"/><p:txBody><a:p><a:r><a:t>장식이 아닙니다.</a:t></a:r></a:p></p:txBody></p:sp>
    </p:sld>`);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-pptx-'));
    try {
      fs.writeFileSync(path.join(dir, 'toy.json'), JSON.stringify(pack));
      vi.stubEnv('PROSE_PACK_DIR', dir);
      const bytes = await zip.generateAsync({ type: 'uint8array' });
      expect(await runToegoPptx(bytes)).toMatchObject({
        ok: true, prose: { counts: { A: 2, B: 0 }, hits: [{ line: 2, shape: '6' }, { line: 4, shape: '8' }] },
      });
      expect(await runToegoPptx(new Uint8Array())).toMatchObject({ ok: false, error: 'UNSUPPORTED_INPUT' });
    } finally {
      vi.unstubAllEnvs();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates structured input and checks privacy before masking quotations', () => {
    const row = { slide: 1, shape: '7', text: leads[0] };
    const run = (text: unknown) => runToego({ genre: 'deck', text }, { publicOnly: true });
    expect(run([row]).prose).toMatchObject({ ok: false, incomplete: true });
    expect(run([row, { ...row, text: '“900101-1234567”' }])).toEqual({
      ok: false, error: PROSE_RRN_STOP, rrnLines: [2],
    });
    for (const bad of [[], [row, { ...row, text: '가'.repeat(400_000) }], [{ ...row, text: '가\n나' }]]) {
      expect(run(bad).error).toBe('INVALID_ARGS');
    }
  });
});
