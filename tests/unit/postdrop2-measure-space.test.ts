// 사람이 쓴 대책 문장의 앞 공백(전각 들여쓰기)은 어느 덱에서도 걷지 않는다. 끝 공백은 전파본 editorial·consulting 만 걷는다
// (보이지 않는 글자이고, office-pptx-design-overflow.test.ts 가 기한별 열의 끝 공백 걷기를 고정하고 있다) — 나머지 경로는 끝 공백도 그대로.
// 검수(rev) 재현 입력: '　작업 전 통로 분리  ' · '  가　😀\n 둘  '. 합성 입력만.
import { describe, expect, it } from 'vitest';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import type { DesignId } from '../../src/lib/office/pptx/design/index';
import { educationBare, meetingFinalEmpty, tbm } from './office-pptx-decks.fixture';
import { cellText, readDeck, type DeckResult } from './postdrop2-geometry.fixture';

type Kind = 'TBM' | '교육' | '확정본' | '전파본';

function make(kind: Kind, measure: string, design?: DesignId): Promise<DeckResult> {
  const o = design ? { design } : {};
  const hazard = { id: 'H-0', situation: '운반 위험', cause: '시야 가림', consequence: '부딪힘', kind: 'new' as const, measures: [measure] };
  if (kind === 'TBM') return makeTbmPptx({ ...tbm(), tasks: [{ id: 'T-1', process: '운반 작업', hazards: [hazard] }] }, o);
  if (kind === '교육') return makeEducationPptx({ ...educationBare(), hazards: [hazard] }, o);
  const snapshot = {
    ...meetingFinalEmpty(), prior: [],
    hazards: [{ id: 'H-0', situation: '운반 위험', cause: '시야 가림', consequence: '부딪힘', kind: 'new' as const }],
    actions: [{ id: 'A-0', targetId: 'H-0', measure, owner: '담당', due: '2027-01-10' }],
  };
  return kind === '확정본' ? makeMeetingPptx(snapshot, { kind: 'final', ...o }) : makeBroadcastPptx(snapshot, o);
}

/** 대책 글이 실린 글 상자·표 칸마다 그 글(문단은 '\n') */
async function shown(r: DeckResult, mark: string): Promise<string[]> {
  const deck = await readDeck(r);
  const out: string[] = [];
  for (const { xml } of deck.slides) {
    for (const part of xml.match(/<a:tc\b[^>]*>[\s\S]*?<\/a:tc>|<p:sp>[\s\S]*?<\/p:sp>/g) ?? []) {
      const t = cellText(part);
      if (t.includes(mark)) out.push(t);
    }
  }
  return out;
}

const indented = '　작업 전 통로 분리  ';
const mixed = '  가　😀\n 둘  ';
/** 전파본 editorial·consulting 은 끝 공백을 걷는다(기존 고정) */
const expected = (text: string, kind: Kind, design?: DesignId) => (kind === '전파본' && (design === 'editorial' || design === 'consulting') ? text.trimEnd() : text);

describe('대책 문장 앞뒤 공백', () => {
  for (const design of [undefined, 'editorial', 'consulting', 'quiet'] as const) {
    for (const kind of ['TBM', '교육', '확정본', '전파본'] as const) {
      it(`${kind}(${design ?? '기본'}) 은 전각 들여쓰기를 걷지 않는다`, async () => {
        const cells = await shown(await make(kind, indented, design), '작업 전 통로 분리');
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) expect(cell).toContain(expected(indented, kind, design));
      });

      it(`${kind}(${design ?? '기본'}) 은 줄바꿈이 섞인 대책의 줄머리 공백을 그대로 둔다`, async () => {
        const cells = await shown(await make(kind, mixed, design), '😀');
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) expect(cell).toContain(expected(mixed, kind, design));
      });
    }
  }
});
