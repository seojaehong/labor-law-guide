// 기본(네이티브) 표 — 한 행이 한 장보다 클 때(줄바꿈 수십 개·아주 긴 문장) 줄 경계에서 이어지는 행으로 나눠 다음 장에 싣는다.
// 검수(rev·rev2) 재현 입력: 대책 '조\n'×39+'치치'(40줄), 확정본 '조\n'×50+'치끝'(51줄), 5,001줄. 합성 입력만.
import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import type { DesignId } from '../../src/lib/office/pptx/design/index';
import { educationBare, meetingFinalEmpty, tbm } from './office-pptx-decks.fixture';
import { deckTables, readDeck, tablesOutside, type DeckResult } from './postdrop2-geometry.fixture';

type Kind = 'TBM' | '교육' | '확정본' | '전파본';
const CODES: Record<Kind, string[]> = { TBM: ['T1'], 교육: ['E3'], 확정본: ['F4', 'F7'], 전파본: ['B3'] };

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

const squeeze = (s: string) => s.replace(/\s+/g, '');
const lines40 = '조\n'.repeat(39) + '치치';
const lines51 = '조\n'.repeat(50) + '치끝';
const sentence = '점검 기록 '.repeat(500) + '끝';
const sibling = '곰\n'.repeat(39) + '솔솔';

describe('기본 표 — 한 장보다 큰 한 행', () => {
  for (const kind of ['TBM', '교육', '확정본', '전파본'] as const) {
    for (const [name, measure] of [['40줄', lines40], ['51줄', lines51], ['띄어 쓴 3,001자', sentence]] as const) {
      it(`${kind} ${name} 대책은 줄 경계에서 나눠 모든 표가 장 안에 있고 머리행·원문·「(계속)」 표시를 지킨다`, async () => {
        const r = await make(kind, measure);
        const deck = await readDeck(r);
        expect(tablesOutside(deck)).toEqual([]);
        for (const code of CODES[kind]) {
          const parts = deckTables(deck).filter((t) => t.code === code && !t.rows[0].includes('서명'));
          expect(parts.length, code + ' 대책 표 장 수').toBeGreaterThan(1);
          const header = parts[0].rows[0];
          const column = header.findIndex((cell) => cell.startsWith('대책'));
          expect(column, code + ' 대책 열').toBeGreaterThanOrEqual(0);
          for (const t of parts) expect(t.rows[0], `${code} ${t.no}장 머리행`).toEqual(header);
          // 조각을 이으면 원문(나눈 자리의 띄어쓰기·줄바꿈만 걷힌다) — 글자 하나도 빠지거나 바뀌지 않는다
          const pieces = parts.flatMap((t) => t.rows.slice(1).map((row) => row[column]));
          expect(squeeze(pieces.join('')), code + ' 원문').toBe(squeeze(measure));
          for (const piece of pieces) expect(piece.trim(), code + ' 빈 조각 없음').not.toBe('');
          // 이어지는 장 — 제목이나 행에 이어짐 표시
          for (const t of parts.slice(1)) expect(t.title + t.rows[1].join(' '), `${code} ${t.no}장 이어짐 표시`).toMatch(/\(계속\)|\(\d+\/\d+\)/);
          for (const t of parts.slice(1)) expect(t.rows[1].join(' '), `${code} ${t.no}장 행 이어짐 표시`).toContain('(계속)');
        }
        expect(r.warnings?.some((w) => w.includes('나눠')), '나눔 경고').toBe(true);
      });
    }
  }

  it('A4 교안 51줄씩 3건의 이모지와 ZIP 저장 전후 슬라이드 바이트가 일치한다', async () => {
    const lines = (i: number) => Array.from({ length: 51 }, (_, j) => `대${i}-${j}😀`);
    const hazards = [0, 1, 2].map(i => ({
      id: 'H' + i, kind: 'new' as const, situation: '접촉' + i, cause: '시야', consequence: '충돌', measures: [lines(i).join('\n')],
    }));
    const before = new Map<string, Buffer>();
    const file = vi.spyOn(JSZip.prototype, 'file');
    let result;
    try {
      result = await makeEducationPptx({ ...educationBare(), hazards }, { layout: 'A4' });
      for (const args of file.mock.calls as unknown[][]) {
        const [name, data] = args;
        if (typeof name === 'string' && /^ppt\/slides\/slide\d+\.xml$/.test(name)) {
          if (typeof data === 'string' || data instanceof Uint8Array) before.set(name, Buffer.from(data));
        }
      }
    } finally {
      file.mockRestore();
    }
    const zip = await JSZip.loadAsync(result.bytes!);
    expect(before.size).toBe(result.slides.length);
    const output: string[] = [];
    for (const [name, raw] of before) {
      const bytes = await zip.file(name)!.async('nodebuffer');
      expect(bytes.equals(raw), name).toBe(true);
      output.push(...(bytes.toString('utf8').match(/대\d+-\d+😀/gu) ?? []));
    }
    expect(output).toEqual([0, 1, 2].flatMap(lines));
  });

  it.each(['👍🏽', '👩‍🚒', 'e\u0301'])('교안은 결합 문자 %s 전체를 한 장에 둔다', async glyph => {
    const source = glyph.repeat(700);
    const deck = await readDeck(await make('교육', source));
    const parts = deckTables(deck).filter(t => t.code === 'E3').flatMap(t => t.rows.slice(1).map(row => row[3]));
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part.replaceAll(glyph, '')).toBe('');
    expect(parts.join('')).toBe(source);
  });

  it('한 장에 드는 행은 나누지 않는다 — 12줄 대책', async () => {
    const measure = '조\n'.repeat(11) + '치치';
    for (const kind of ['TBM', '교육', '확정본', '전파본'] as const) {
      const r = await make(kind, measure);
      const deck = await readDeck(r);
      expect(tablesOutside(deck)).toEqual([]);
      for (const code of CODES[kind]) {
        const cells = deckTables(deck).filter((t) => t.code === code).flatMap((t) => t.rows.slice(1).flat());
        expect(cells.filter((c) => c === measure), kind + ' ' + code + ' 원문 그대로 한 칸').toHaveLength(1);
        expect(cells.some((c) => c.includes('(계속)')), kind + ' ' + code).toBe(false);
      }
    }
  });

  for (const design of [undefined, 'editorial', 'consulting'] as const) {
    it(`교안 ${design ?? '기본'}은 대책 묶음과 위험을 합쳐 200행 상한을 적용한다`, async () => {
      const measures = Array.from({ length: 101 }, (_, i) => '가\n'.repeat(25) + '표식' + i);
      for (const groups of [[measures], [measures.slice(0, 50), measures.slice(50)]]) {
        const hazards = groups.map((items, i) => ({ id: 'H' + i, situation: '운반' + i, measures: items }));
        await expect(makeEducationPptx({ ...educationBare(), hazards }, { design }).then(r => r.slides.length)).rejects.toMatchObject({ code: 'WORKLOAD_TOO_LARGE' });
      }
    });
  }

  it('A4 25줄 대책의 200행 경계는 디자인과 무관하다', async () => {
    const measures = Array.from({ length: 101 }, (_, i) => '조\n'.repeat(24) + '끝' + i);
    const snapshot = { ...educationBare(), hazards: [{ id: 'H', situation: '운반', measures }] };
    for (const design of ['editorial', 'consulting', undefined] as const) {
      await expect(makeEducationPptx(snapshot, { design, layout: 'A4' }).then(r => r.slides.length), design ?? '기본')
        .rejects.toMatchObject({ code: 'WORKLOAD_TOO_LARGE' });
    }
  });

  it('전파본 200행은 허용하고 단일 표와 여러 표 모두 201행에서 중단한다', async () => {
    const snapshot = {
      ...meetingFinalEmpty(), prior: [], hazards: [{ id: 'H', situation: '차량', cause: '사각지대', consequence: '접촉', kind: 'new' as const }],
      actions: Array.from({ length: 201 }, (_, i) => ({ id: 'AC' + i, targetId: 'H', measure: '대책 ' + i, owner: '담당', due: '2027-01-10' })),
    };
    for (const design of [undefined, 'editorial', 'consulting'] as const) {
      const limit = { ...snapshot, actions: snapshot.actions.slice(0, 200), deferred: [] };
      expect((await makeBroadcastPptx(limit, { design })).ok).toBe(true);
      for (const over of [snapshot, { ...limit, deferred: [{ id: 'H', hazard: '차량', reason: '확인 중' }] }]) {
        await expect(makeBroadcastPptx(over, { design }).then(r => r.slides.length)).rejects.toMatchObject({ code: 'WORKLOAD_TOO_LARGE' });
      }
    }
  });

  it('5,001줄 대책은 일부만 싣지 않고 작업량 상한 오류로 멈춘다(기본·프리셋 같은 규칙)', async () => {
    const huge = '가\n'.repeat(5000) + '끝';
    for (const design of [undefined, 'editorial'] as const) {
      await expect(make('교육', huge, design), String(design)).rejects.toMatchObject({ code: 'WORKLOAD_TOO_LARGE' });
    }
    await expect(make('전파본', huge)).rejects.toMatchObject({ code: 'WORKLOAD_TOO_LARGE' });
  });
});

describe('프리셋 표 — 40줄 대책(형제 경로, 기존 동작 고정)', () => {
  for (const [kind, design] of [['교육', 'editorial'], ['전파본', 'editorial'], ['확정본', 'editorial'], ['TBM', 'quiet']] as const) {
    it(`${kind}(${design}) 은 표가 장 안에 있고 원문을 잃지 않는다`, async () => {
      const deck = await readDeck(await make(kind, sibling, design));
      expect(tablesOutside(deck)).toEqual([]);
      const all = deckTables(deck).flatMap((t) => t.rows.flat()).join('');
      // 확정본은 조치 계획(F4)과 넘길 목록(F7) 두 표에 같은 대책이 실린다
      expect(all.split('곰').length - 1, '곰 39자').toBe(kind === '확정본' ? 78 : 39);
      expect(all).toContain('솔솔');
    });
  }
});
