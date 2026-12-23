// 사람이 쓴 대책 문장은 앞뒤 공백까지 그대로 싣는다 — 전각 공백 들여쓰기·끝 공백을 걷으면 원문과 다른 글이 된다.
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

describe('대책 문장 앞뒤 공백', () => {
  for (const design of [undefined, 'editorial', 'consulting', 'quiet'] as const) {
    for (const kind of ['TBM', '교육', '확정본', '전파본'] as const) {
      it(`${kind}(${design ?? '기본'}) 은 전각 들여쓰기와 끝 공백을 걷지 않는다`, async () => {
        const cells = await shown(await make(kind, indented, design), '작업 전 통로 분리');
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) expect(cell).toContain(indented);
      });

      it(`${kind}(${design ?? '기본'}) 은 줄바꿈이 섞인 대책의 줄머리·줄끝 공백도 그대로 둔다`, async () => {
        const cells = await shown(await make(kind, mixed, design), '😀');
        expect(cells.length).toBeGreaterThan(0);
        for (const cell of cells) expect(cell).toContain(mixed);
      });
    }
  }
});
