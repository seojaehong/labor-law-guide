import { expect, it } from 'vitest';
import { checkProse, GENERIC_PACK } from '../../tools/k-labor/lib/prose/check.mjs';
import { checkRhetoric, compileRhetoricPack, RHETORIC_TRACKS } from '../../tools/k-labor/lib/prose/rhetoric.mjs';
import { PUBLIC_PACK_SET, rhetoricFromSet, semanticFromSet } from '../../tools/k-labor/lib/prose/section-results.mjs';

const semanticPiece = '잠재력을 잠금 해제';
const rhetoricPiece = '이는 협업의 중요성을 강조한다';
const semantic = (text: string) => semanticFromSet({ text }, PUBLIC_PACK_SET);
const rhetoric = (text: string) => rhetoricFromSet({ text }, PUBLIC_PACK_SET);

it('excludes judicial quotations but keeps the same rhetoric outside them', () => {
  const text = `재판부는 “${rhetoricPiece}.”라고 판시했다. ${rhetoricPiece}.`;
  expect(rhetoric(text)).toMatchObject({ counts: { B: 1 }, hits: [{ start: text.lastIndexOf(rhetoricPiece) }] });
});

it.each([semanticPiece, rhetoricPiece])('carries nested quotation spans across lines for %s', (piece) => {
  const text = `그는 “「인용」\r\n${piece}.\n인용 끝”이라고 했다. ${piece}.`;
  const result = piece === semanticPiece ? semantic(text) : rhetoric(text);
  expect(result).toMatchObject({ hits: [{ line: 3, start: text.lastIndexOf(piece), end: text.lastIndexOf(piece) + piece.length }] });
});

it.each(['보이는', '붙이것은', 'A이는', '1이것은', '例이는'])('requires a word boundary after %s for both L-51 checks', (word) => {
  const text = `증인은 피고로 ${word} 사람에게 진술의 중요성을 강조한다.`;
  expect(rhetoric(text)).toMatchObject({ counts: { B: 0 } });
  expect(checkProse(text, { packs: [GENERIC_PACK] }).hits.filter((h: { rule?: string }) => h.rule === 'gen-L-51')).toEqual([]);
});

it('keeps separate semantic occurrences and their original UTF-16 ranges', () => {
  const text = `😀 ${semanticPiece}한다. ${semanticPiece}한다.`;
  expect(semantic(text)).toMatchObject({ count: 2, hits: [text.indexOf(semanticPiece), text.lastIndexOf(semanticPiece)].map(start => ({
    sourceRule: 'AST-01', line: 1, start, end: start + semanticPiece.length,
  })) });
});

it('uses original Unicode lines in both public sections', () => {
  const text = `안내 사항\u2028😀 ${semanticPiece}한다. ${rhetoricPiece}.`;
  expect(semantic(text)).toMatchObject({ hits: [{ line: 2 }] });
  expect(rhetoric(text)).toMatchObject({ hits: [{ line: 2, sourceRule: 'L-51', start: text.indexOf(rhetoricPiece) }] });
});

it('preserves the engine treatment of markup, wrapped lines, tracks and character counts', () => {
  const text = ['---', rhetoricPiece, '---', '# 안내', '> ' + rhetoricPiece, '```', rhetoricPiece, '```',
    '  😀 **이는** 협업의 중요성을 강조한다.  ', '', '아래 설명은 안내를 위한 합성 문장이다. 이는 매우 긴 사례에서 공동 작업의 ', '중요성을 강조한다.'].join('\r\n');
  const compiled = compileRhetoricPack(GENERIC_PACK.rhetoric);
  if (!('pack' in compiled)) throw new Error('Invalid public rhetoric pack');
  for (const track of RHETORIC_TRACKS) {
    const expected = checkRhetoric(text, { pack: compiled.pack, track });
    expect(expected.hits).toHaveLength(2);
    const actual = rhetoricFromSet({ text, track }, PUBLIC_PACK_SET);
    expect(actual).toMatchObject({ chars: expected.chars, hits: expected.hits });
    expect(actual).toMatchObject({ hits: [
      { start: text.indexOf('이는**'), end: text.indexOf('강조한다.  ') + '강조한다'.length },
      { start: text.indexOf('이는 매우'), end: text.lastIndexOf('강조한다') + '강조한다'.length },
    ] });
  }
});

it('bounds work on a punctuation-free paragraph made from many short lines', () => {
  const text = '본문의 절차를 거친 뒤 다음과 같은 방법에 따라 다시 자료를 읽고 처리한다\n' + '가\n조항에 따라 자료를 처리한다\n'.repeat(5000);
  const start = performance.now();
  expect(rhetoric(text)).toMatchObject({ counts: { A: 0, B: 0 } });
  const milliseconds = performance.now() - start;
  console.info(`short-line public rhetoric chars=${text.length} ms=${milliseconds.toFixed(2)}`);
  expect(milliseconds).toBeLessThan(2000);
});

it('scans the 298889-character unpunctuated specimen within the long-input budget', () => {
  const text = Array.from({ length: 10000 }, (_, i) => `제${i}조 근로자가 정해진 절차에 따라 서류를 제출`).join('\n');
  expect(text.length).toBe(298889);
  const start = performance.now();
  const result = rhetoric(text);
  const milliseconds = performance.now() - start;
  console.info(`public rhetoric chars=${text.length} ms=${milliseconds.toFixed(2)}`);
  expect(result).toMatchObject({ counts: { A: 0, B: 0 } });
  expect(milliseconds).toBeLessThan(2000);
});
