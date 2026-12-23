// 교육 교안 E3 — 작업만 다르고 같은 위험은 한 행으로, 작업 이름은 그 행에 함께. 묶기는 표를 그리는 자리에서만 한다
// (고르기 topN·요약·사진·척도 장은 원래 위험요인 그대로). 지난 검수(rev·rev2)에서 회귀가 난 입력을 고정한다. 합성 입력만.
import { describe, expect, it } from 'vitest';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import type { DesignId } from '../../src/lib/office/pptx/design/index';
import { educationBare } from './office-pptx-decks.fixture';
import { cellText, readDeck, tablesOutside } from './postdrop2-geometry.fixture';

const situation = '운반차와 보행자 접촉';
const cause = '후방 시야 가림';
type Extra = Record<string, unknown>;
const hazard = (id: string, process: unknown, extra: Extra = {}) => ({ id, process, situation, cause, measures: ['통로 분리'], consequence: '부딪힘', acceptability: 'conditional' as const, ...extra });
const count = (s: string, part: string) => s.split(part).length - 1;

async function lesson(hazards: ReturnType<typeof hazard>[], o: { topN?: number; design?: DesignId } = {}) {
  const r = await makeEducationPptx({ ...educationBare(), hazards: hazards as never }, { topN: 12, ...o });
  const deck = await readDeck(r);
  const e3 = deck.slides.filter((s) => s.code === 'E3');
  const table = e3.filter((s) => s.title.startsWith('꼭 알아야 할 위험과 대책')).map((s) => cellText(s.xml)).join('\n');
  return { r, deck, e3, table, all: deck.slides.map((s) => cellText(s.xml)).join('\n') };
}

describe('교육 교안 E3 — 같은 위험 묶기', () => {
  for (const design of [undefined, 'quiet', 'editorial'] as const) {
    const name = design ?? '기본';
    it(`${name}: 네 작업의 같은 위험은 한 번만 적고 작업 이름 넷을 모두 싣는다`, async () => {
      const { r, deck, table } = await lesson(['자재 반입', '제품 출하', '팔레트 적재', '빈 용기 회수'].map((p, i) => hazard('ROWID-' + i, p)), { design });
      expect(count(table, situation)).toBe(1);
      for (const p of ['자재 반입', '제품 출하', '팔레트 적재', '빈 용기 회수']) expect(table, p).toContain(p);
      expect(tablesOutside(deck)).toEqual([]);
      expect(r.warnings?.some((w) => w.includes('E3') && w.includes('한 행으로')), '묶음 경고').toBe(true);
    });

    it(`${name}: 본문에 행 id 를 적지 않는다`, async () => {
      const { all } = await lesson([hazard('ROWID-AAA', '자재 반입'), hazard('ROWID-BBB', '제품 출하')], { design });
      expect(all).not.toContain('ROWID-');
    });

    it(`${name}: 작업 이름이 글자가 아니면(null·숫자) 오류 없이 만들고 적지 않는다`, async () => {
      const { r, table } = await lesson([hazard('H-1', null), hazard('H-2', 17), hazard('H-3', '   ')], { design });
      expect(r.ok).toBe(true);
      expect(count(table, situation)).toBe(1);
      expect(table).not.toContain('작업:');
      expect(table).not.toContain('17');
      expect(table).toContain('같은 위험 3건');
    });

    it(`${name}: 허용 여부·재해 유형·대책이 다르면 묶지 않고 행마다 제 작업 이름을 적는다`, async () => {
      const { table } = await lesson([
        hazard('H-1', '자재 반입'),
        hazard('H-2', '제품 출하', { acceptability: 'unacceptable' }),
        hazard('H-3', '팔레트 적재', { measures: ['신호수 배치'] }),
        hazard('H-4', '빈 용기 회수', { consequence: '깔림' }),
      ], { design });
      expect(count(table, situation)).toBe(4);
      for (const p of ['자재 반입', '제품 출하', '팔레트 적재', '빈 용기 회수']) expect(count(table, p), p).toBe(1);
    });
  }

  for (const design of [undefined, 'editorial', 'consulting'] as const) {
    it(`${design ?? '기본'} 대책은 개행과 들여쓰기까지 같아야 묶는다`, async () => {
      const measures = ['잠금 후 확인', '잠금\n　후 확인', '잠금  후 확인'];
      const { table } = await lesson(measures.map((text, i) => hazard('H' + i, '작업' + i, { measures: [text] })), { design });
      expect(count(table, situation)).toBe(3);
      for (const text of measures) expect(table).toContain(text);
    });

    it(`${design ?? '기본'} 같은 위험을 묶은 행이 다음 장으로 넘어가면 계속을 표시한다`, async () => {
      const measures = ['가\n'.repeat(17) + '가끝', '나\n'.repeat(17) + '나끝'];
      const { e3, table } = await lesson(['반입', '출하'].map((task, i) => hazard('H' + i, task, { measures })), { design });
      const rows = e3.filter(s => s.title.startsWith('꼭 알아야 할 위험과 대책'));
      expect(rows.length).toBeGreaterThan(1);
      expect(cellText(rows[0].xml)).not.toContain('(계속)');
      for (const page of rows.slice(1)) expect(cellText(page.xml)).toContain('(계속)');
      expect(count(table, '가끝')).toBe(1);
      expect(count(table, '나끝')).toBe(1);
    });
  }

  it('고르기(topN)는 묶기 전 위험요인 기준 그대로 — topN 1 이면 한 건만 싣고 나머지 수를 알린다', async () => {
    const { table, all } = await lesson([hazard('H-1', '자재 반입'), hazard('H-2', '제품 출하'), hazard('H-3', '팔레트 적재', { situation: '다른 위험' })], { topN: 1 });
    expect(count(table, situation)).toBe(1);
    expect(table).toContain('자재 반입');
    expect(table).not.toContain('제품 출하');
    expect(all).toContain('위험이 큰 순서로 1건 — 나머지 2건은 위험성평가표에서 확인');
  });

  it('editorial: 빈도·강도 척도 장은 작업별 값 그대로 — 묶인 두 위험이 각각 실린다', async () => {
    const { e3 } = await lesson([hazard('H-1', '자재 반입', { frequency: 2, severity: 3 }), hazard('H-2', '제품 출하', { frequency: 4, severity: 1 })], { design: 'editorial' });
    const scale = e3.filter((s) => s.title.startsWith('빈도·강도로 본 위험')).map((s) => cellText(s.xml)).join('\n');
    expect(count(scale, situation)).toBe(2);
  });

  it.each([undefined, 'editorial', 'consulting'] as const)('%s 작업명은 XML 1.0 금지 문자만 제거한다', async design => {
    const { table } = await lesson([hazard('H', '반입\uFFFF\u0002\uFFFE\uD800작업👍🏽')], { design });
    expect(table).toContain('작업: 반입작업👍🏽');
    expect(table).not.toMatch(/[\uFFFF\uFFFE\u0002\uFFFD]/u);
  });

  it('작업 이름이 없는 서로 다른 위험은 예전 표 그대로 — 위험 칸에 덧붙는 글이 없다', async () => {
    const { table, r } = await lesson([0, 1, 2].map((i) => hazard('H-' + i, undefined, { situation: '서로 다른 위험 ' + i })));
    expect(table).not.toContain('작업:');
    expect(table).not.toContain('같은 위험');
    expect(r.warnings?.filter((w) => w.includes('한 행으로')) ?? []).toEqual([]);
  });
});
