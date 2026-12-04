// 대책 뒤 점수 입력 칸 — 위험요인 선택 칸 residualFrequency·residualSeverity(1~5 정수, 둘 다 주거나 둘 다 비운다).
// 디자인 미지정·숨김 프리셋은 장에 그리지 않는다 — 칸을 받아도 덱 출력은 칸 없는 입력과 같다(editorial·consulting 의 표시 규칙은 office-pptx-design-p2.test.ts). 없으면(칸 없음·undefined·null) 그대로 동작.
// 같은 규칙을 엔진 검사(회의 사전·확정·전파본 / TBM·교안) · MCP zod 스키마 · 작업자 README 에 둔다.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeMeetingPptx } from '../../src/lib/office/pptx/meeting';
import { makeTbmPptx } from '../../src/lib/office/pptx/tbm';
import { makeEducationPptx } from '../../src/lib/office/pptx/education';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';
import { registerOffice } from '../../tools/k-labor/groups/office.mjs';
import type { HazardItem, TbmHazard } from '@/lib/office';
import { education, meetingFinal, meetingPre, tbm } from './office-pptx-decks.fixture';
import { deckHash } from './office-pptx-decks-pin.test';

type H = Record<string, unknown>;
type Snap = Record<string, unknown>;
type Out = { ok: boolean; bytes?: Uint8Array; errors?: string[] };
/** 덱 종류마다 — 스냅숏 · 위험요인 목록에 손대는 함수 · 만들기 */
const DECKS: Record<string, { snap: () => Snap; hazards: (s: Snap) => H[]; make: (s: Snap, design?: 'quiet') => Promise<Out> }> = {
  'meeting-pre': { snap: () => meetingPre() as unknown as Snap, hazards: (s) => s.hazards as H[], make: (s, design) => makeMeetingPptx(s as never, { kind: 'pre', design }) },
  'meeting-final': { snap: () => meetingFinal() as unknown as Snap, hazards: (s) => s.hazards as H[], make: (s, design) => makeMeetingPptx(s as never, { kind: 'final', design }) },
  broadcast: { snap: () => meetingFinal() as unknown as Snap, hazards: (s) => s.hazards as H[], make: (s, design) => makeBroadcastPptx(s as never, { design }) },
  tbm: { snap: () => tbm() as unknown as Snap, hazards: (s) => (s.tasks as { hazards: H[] }[]).flatMap((t) => t.hazards), make: (s, design) => makeTbmPptx(s as never, { design }) },
  education: { snap: () => education() as unknown as Snap, hazards: (s) => s.hazards as H[], make: (s, design) => makeEducationPptx(s as never, { design }) },
};
const withResidual = (name: string, f: (h: H, i: number) => void): Snap => {
  const s = DECKS[name].snap();
  DECKS[name].hazards(s).forEach(f);
  return s;
};

describe('대책 뒤 점수 — 엔진 검사', () => {
  for (const name of Object.keys(DECKS)) {
    const D = DECKS[name];
    it(`${name}: 1~5 정수 둘 다 주면 받고, 덱 출력은 칸 없는 입력과 같다(아직 그리지 않는다)`, async () => {
      expect(D.hazards(D.snap()).length).toBeGreaterThan(0);
      for (const design of [undefined, 'quiet'] as const) {
        const base = await D.make(D.snap(), design);
        expect(base.ok, (base.errors ?? []).join()).toBe(true);
        const r = await D.make(withResidual(name, (h, i) => Object.assign(h, { residualFrequency: (i % 5) + 1, residualSeverity: 5 - (i % 5) })), design);
        expect(r.ok, (r.errors ?? []).join()).toBe(true);
        expect(await deckHash(r.bytes!), String(design)).toBe(await deckHash(base.bytes!));
      }
    });

    it(`${name}: 없음 = 칸 없음·undefined·null(둘 다)`, async () => {
      for (const v of [undefined, null]) {
        const r = await D.make(withResidual(name, (h) => Object.assign(h, { residualFrequency: v, residualSeverity: v })));
        expect(r.ok, `${v} ${(r.errors ?? []).join()}`).toBe(true);
      }
    });

    it(`${name}: 1~5 정수가 아니면 오류(0·6·2.5·'3'·참·NaN·무한)`, async () => {
      for (const bad of [0, 6, 2.5, '3', true, Number.NaN, Infinity, -1]) {
        for (const key of ['residualFrequency', 'residualSeverity']) {
          const r = await D.make(withResidual(name, (h, i) => i === 0 && Object.assign(h, { residualFrequency: 2, residualSeverity: 2, [key]: bad })));
          expect(r.ok, `${key}=${String(bad)}`).toBe(false);
          expect((r.errors ?? []).join('\n'), `${key}=${String(bad)}`).toMatch(new RegExp(`\\.${key}: 1~5 정수`));
        }
      }
    });

    it(`${name}: 하나만 주면 오류 — 대책 뒤 점수는 빈도 × 강도라 둘 다 있어야 한다`, async () => {
      for (const one of [{ residualFrequency: 2 }, { residualSeverity: 3 }, { residualFrequency: 2, residualSeverity: null }]) {
        const r = await D.make(withResidual(name, (h, i) => i === 0 && Object.assign(h, one)));
        expect(r.ok, JSON.stringify(one)).toBe(false);
        expect((r.errors ?? []).join('\n')).toMatch(/residualFrequency·residualSeverity 는 둘 다 주거나 둘 다 비운다/);
      }
    });

    it(`${name}: 공개 타입도 null(없음)을 받는다 — 실행 규칙과 같게(strictNullChecks 소비자가 쓸 수 있게, tsc 가 본다)`, async () => {
      const none: Pick<HazardItem, 'residualFrequency' | 'residualSeverity'> & Pick<TbmHazard, 'residualFrequency' | 'residualSeverity'> = { residualFrequency: null, residualSeverity: null };
      const r = await D.make(withResidual(name, (h) => Object.assign(h, none)));
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
    });

    it(`${name}: 상속 속성은 칸으로 읽지 않는다(Object.hasOwn)`, async () => {
      const s = D.snap();
      const list = D.hazards(s);
      const proto = { residualFrequency: 9, residualSeverity: 'x' };
      const swapped = Object.assign(Object.create(proto), list[0]);
      if (name === 'tbm') (s.tasks as { hazards: H[] }[])[0].hazards[0] = swapped;
      else (s.hazards as H[])[0] = swapped;
      const r = await D.make(s);
      expect(r.ok, (r.errors ?? []).join()).toBe(true);
    });
  }
});

describe('대책 뒤 점수 — MCP zod 스키마·작업자 README', () => {
  type Z = { safeParse(v: unknown): { success: boolean; data?: Snap; error?: { issues: { message: string; path: (string | number)[] }[] } } };
  const schemas = new Map<string, Z>();
  registerOffice({
    registerTool(name: string, cfg: { inputSchema?: Record<string, unknown> }) {
      if (cfg.inputSchema?.snapshot) schemas.set(name, cfg.inputSchema.snapshot as Z);
    },
  });
  const TOOL: Record<string, { tools: string[]; snap: () => Snap; set: (s: Snap, v: H) => void; get: (s: Snap) => H }> = {
    meeting: { tools: ['make_meeting_pptx', 'make_meeting_pptx_bytes', 'make_broadcast_pptx', 'make_broadcast_pptx_bytes'], snap: () => meetingFinal() as unknown as Snap, set: (s, v) => Object.assign((s.hazards as H[])[0], v), get: (s) => (s.hazards as H[])[0] },
    tbm: { tools: ['make_tbm_pptx', 'make_tbm_pptx_bytes'], snap: () => tbm() as unknown as Snap, set: (s, v) => Object.assign((s.tasks as { hazards: H[] }[])[0].hazards[0], v), get: (s) => (s.tasks as { hazards: H[] }[])[0].hazards[0] },
    education: { tools: ['make_education_pptx', 'make_education_pptx_bytes'], snap: () => education() as unknown as Snap, set: (s, v) => Object.assign((s.hazards as H[])[0], v), get: (s) => (s.hazards as H[])[0] },
  };
  for (const [k, T] of Object.entries(TOOL)) {
    it(`${k}: ${T.tools.join('·')} — 엔진과 같은 규칙, 다른 칸은 그대로 지난다`, () => {
      for (const tool of T.tools) {
        const z = schemas.get(tool);
        expect(z, tool).toBeTruthy();
        const ok = (v: H) => {
          const s = T.snap();
          T.set(s, v);
          return z!.safeParse(s);
        };
        const good = ok({ residualFrequency: 2, residualSeverity: 5 });
        expect(good.success, tool).toBe(true);
        expect(T.get(good.data!), tool).toMatchObject({ id: T.get(T.snap()).id, situation: T.get(T.snap()).situation, residualFrequency: 2, residualSeverity: 5 });
        expect(ok({}).success, tool).toBe(true);
        expect(ok({ residualFrequency: null, residualSeverity: null }).success, tool).toBe(true);
        for (const bad of [0, 6, 2.5, '3', true, Number.NaN, Infinity]) {
          const r = ok({ residualFrequency: bad, residualSeverity: 2 });
          expect(r.success, `${tool} ${String(bad)}`).toBe(false);
          // 오류 글은 엔진과 같은 한국어(zod 기본 영어 문구가 아니다) — 범위 밖·소수·형식이 다른 값 모두
          const msgs = r.error!.issues.map((i) => i.message);
          expect(msgs.length, `${tool} ${String(bad)}`).toBeGreaterThan(0);
          for (const m of msgs) expect(m, `${tool} ${String(bad)}`).toBe('residualFrequency: 1~5 정수여야 한다');
        }
        const one = ok({ residualFrequency: 2 });
        expect(one.success, tool).toBe(false);
        expect(one.error!.issues.map((i) => i.message).join(), tool).toMatch(/둘 다 주거나 둘 다 비운다/);
      }
    });
  }

  it('작업자 README 의 위험요인 덱 op 설명에 같은 칸·범위를 적는다', () => {
    const readme = fs.readFileSync(path.join(process.cwd(), 'tools/convert-worker/README.md'), 'utf8');
    expect(readme).toMatch(/residualFrequency`?·`?residualSeverity[^\n]*1~5 정수[^\n]*둘 다 주거나 둘 다 비운다/);
  });
});
