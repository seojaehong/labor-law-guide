// 식별 칸(위험) 자체가 한 장보다 길어 나뉠 때 — 이어지는 행의 그 칸 앞에 「(계속)」을 적는다. 표시를 빼고 이으면 원문.
// 합성 입력만.
import { describe, expect, it } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { educationBare, meetingFinalEmpty } from './office-pptx-decks.fixture';
import { deckTables, readDeck, tablesOutside } from './postdrop2-geometry.fixture';

const situation = '곰\n'.repeat(39) + '솔솔';

describe('기본 표 — 식별 칸이 나뉘는 행', () => {
  it('교육 E3 중간 조각은 긴 낱말 앞에 계속을 붙이고 첫 들여쓰기와 개행을 보존한다', async () => {
    const measure = '　\n\n' + '가'.repeat(1600);
    for (const h of [{ situation: '굴'.repeat(2000) }, { situation: 'A', process: '굴'.repeat(600) }]) {
      const deck = await readDeck(await makeEducationPptx({
        ...educationBare(), hazards: [{ ...h, id: 'H', measures: [measure] }],
      }));
      const cells = deckTables(deck).filter(t => t.code === 'E3').flatMap(t => t.rows.slice(1));
      for (const row of cells.slice(1)) expect.soft(row[1]).toContain('(계속)');
      expect(cells.map(row => row[3]).join('')).toBe(measure);
      expect(tablesOutside(deck)).toEqual([]);
    }
  });

  it('교육 E3: 40줄 위험 상황', async () => {
    const r = await makeEducationPptx({ ...educationBare(), hazards: [{ id: 'H-0', situation, cause: '시야 가림', consequence: '부딪힘', kind: 'new' as const, measures: ['통로 분리'] }] });
    const d = await readDeck(r);
    expect(tablesOutside(d)).toEqual([]);
    const parts = deckTables(d).filter((t) => t.code === 'E3' && t.rows[0].includes('위험'));
    expect(parts.length).toBeGreaterThan(1);
    const column = parts[0].rows[0].indexOf('위험');
    const cells = parts.flatMap((t) => t.rows.slice(1).map((row) => row[column]));
    for (const cell of cells.slice(1)) expect(cell.startsWith('(계속)')).toBe(true);
    expect(cells[0].startsWith('(계속)')).toBe(false);
    const joined = cells.map((c) => c.replace(/^\(계속\)\s*/, '')).join('');
    expect(joined.split('곰').length - 1).toBe(39);
    expect(joined).toContain('솔솔');
  });

  it('전파본 B3: 40줄 대상 위험', async () => {
    const r = await makeBroadcastPptx({
      ...meetingFinalEmpty(), prior: [],
      hazards: [{ id: 'H-0', situation, cause: '시야 가림', consequence: '부딪힘', kind: 'new' as const }],
      actions: [{ id: 'A-0', targetId: 'H-0', measure: '통로 분리', owner: '담당', due: '2027-01-10' }],
    });
    const d = await readDeck(r);
    // B2(무엇이 바뀌었나)는 행 수로만 나누는 표라 이 시험 범위 밖 — B3 만 본다
    expect(tablesOutside(d).filter((x) => x.startsWith('B3'))).toEqual([]);
    const parts = deckTables(d).filter((t) => t.code === 'B3');
    expect(parts.length).toBeGreaterThan(1);
    const cells = parts.flatMap((t) => t.rows.slice(1).map((row) => row[0]));
    for (const cell of cells.slice(1)) expect(cell.startsWith('(계속)')).toBe(true);
    const joined = cells.map((c) => c.replace(/^\(계속\)\s*/, '')).join('');
    expect(joined.split('곰').length - 1).toBe(39);
    expect(joined).toContain('솔솔');
  });
});
