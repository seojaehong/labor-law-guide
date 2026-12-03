// 덱 디자인 선택지 — 프리셋 목록 구분(기본/숨김) · 고를 수 있는 선택지를 기계가 읽는 JSON 스키마(draft-07)로 · 값 검사기.
// 기존 5종(quiet·field·app·report·story)은 숨김(legacy) — 이름으로 부르면 그대로 작동하고 선택지 스키마에는 싣지 않는다.
// 새 기본 5종 이름은 정해 두되 그리기 전이라 부를 수도 고를 수도 없다. 디자인 기능 축(variant·palette·density·icons·schedule)은
// 정의와 값 검사만 있고 아직 덱에 적용하지 않는다('x-applied': false). 입구 함수는 던지지 않는다.
import { describe, expect, it } from 'vitest';
import {
  DESIGN_IDS,
  DESIGN_VISIBILITY,
  NEXT_DEFAULT_DESIGN_IDS,
  designsFor,
  getDeckDesign,
  isDesignId,
  visibleDesignIds,
} from '../../src/lib/office/pptx/design';
import { deckDesignOptionErrors, describeDeckDesignOptions } from '../../src/lib/office/pptx/design/options';
import * as office from '@/lib/office';
import { registerOffice } from '../../tools/k-labor/groups/office.mjs';
import { finalSnapshotForDesign } from './office-pptx-design.fixture';

const AXES = ['variant', 'palette', 'density', 'icons', 'schedule'];

describe('프리셋 목록 구분', () => {
  it('기존 5종은 숨김(legacy) — DESIGN_IDS·이름 호출은 그대로', () => {
    expect([...DESIGN_IDS]).toEqual(['quiet', 'field', 'app', 'report', 'story']);
    expect({ ...DESIGN_VISIBILITY }).toEqual({ quiet: 'legacy', field: 'legacy', app: 'legacy', report: 'legacy', story: 'legacy' });
    expect(Object.isFrozen(DESIGN_VISIBILITY)).toBe(true);
    for (const id of DESIGN_IDS) expect(getDeckDesign(id).id).toBe(id);
    expect(designsFor(finalSnapshotForDesign()).map((f) => f.id)).toEqual([...DESIGN_IDS]);
  });

  it('보이는 프리셋은 지금 없다 — 새 기본 5종을 그려 등록하기 전까지', () => {
    expect(visibleDesignIds()).toEqual([]);
  });

  it('새 기본 5종 이름은 정해 두되 그리기 전이라 부를 수도 고를 수도 없다', () => {
    expect([...NEXT_DEFAULT_DESIGN_IDS]).toEqual(['safety', 'dashboard', 'editorial', 'consulting', 'friendly']);
    const schema = JSON.stringify(describeDeckDesignOptions());
    let designEnum: { safeParse(v: unknown): { success: boolean } } | undefined;
    registerOffice({
      registerTool(name: string, cfg: { inputSchema?: Record<string, unknown> }) {
        if (name === 'make_tbm_pptx') designEnum = cfg.inputSchema?.design as typeof designEnum;
      },
    });
    for (const id of NEXT_DEFAULT_DESIGN_IDS) {
      expect(isDesignId(id), id).toBe(false);
      expect((DESIGN_IDS as readonly string[]).includes(id), id).toBe(false);
      expect(Object.hasOwn(DESIGN_VISIBILITY, id), id).toBe(false);
      expect(schema.includes(`"${id}"`), id).toBe(false);
      expect(() => getDeckDesign(id as never), id).toThrow();
      expect(designsFor(finalSnapshotForDesign(), [id as never])[0], id).toMatchObject({ ok: false });
      expect(designEnum!.safeParse(id).success, id).toBe(false);
    }
  });
});

describe('describeDeckDesignOptions — 선택지 JSON 스키마', () => {
  it('draft-07 객체 스키마 · 모르는 칸 금지 · 축마다 제목·설명·적용 여부', () => {
    const s = describeDeckDesignOptions();
    expect(s.$schema).toBe('http://json-schema.org/draft-07/schema#');
    expect(s.type).toBe('object');
    expect(s.additionalProperties).toBe(false);
    // 보이는 프리셋이 없으면 design 축을 싣지 않는다(빈 enum 은 스키마 검사기가 거절한다)
    expect(Object.keys(s.properties)).toEqual(AXES);
    for (const [k, p] of Object.entries(s.properties)) {
      expect(typeof p.title, k).toBe('string');
      expect(p.description.length, k).toBeGreaterThan(10);
      expect(p['x-applied'], k).toBe(false);
    }
    expect(s.properties.density.enum).toEqual(['compact', 'normal', 'airy']);
    expect(s.properties.schedule.enum).toEqual(['table', 'timeline', 'steps']);
    expect(s.properties.icons.type).toBe('boolean');
    expect(s.properties.variant).toMatchObject({ type: 'integer', minimum: 1, maximum: 3 });
    expect(s.properties.palette).toMatchObject({ type: 'array', minItems: 1, maxItems: 5, items: { type: 'string', pattern: '^[0-9A-Fa-f]{6}$' } });
  });

  it('순수 JSON 이고 부를 때마다 새 사본(고쳐도 다음 결과에 번지지 않는다)', () => {
    const a = describeDeckDesignOptions();
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    (a.properties.density.enum as string[]).push('x');
    a.title = '바뀜';
    const b = describeDeckDesignOptions();
    expect(b.properties.density.enum).toEqual(['compact', 'normal', 'airy']);
    expect(b.title).not.toBe('바뀜');
  });

  it('라이브러리 입구에서 내보내고 던지지 않는다', () => {
    expect(office.describeDeckDesignOptions()).toEqual(describeDeckDesignOptions());
    expect(office.deckDesignOptionErrors({})).toEqual([]);
    expect({ ...office.DESIGN_VISIBILITY }).toEqual({ ...DESIGN_VISIBILITY });
  });
});

describe('deckDesignOptionErrors — 값 검사기(스키마와 같은 축 데이터에서 만든다)', () => {
  it('맞는 값은 빈 목록', () => {
    for (const v of [{}, { variant: 1 }, { variant: 3, palette: ['14213D'], density: 'airy', icons: false, schedule: 'timeline' }, { palette: ['14213d', 'C0392B', 'FFFFFF', '000000', '2E7D32'] }, { icons: true, density: 'compact', schedule: 'steps' }, { variant: undefined }])
      expect(deckDesignOptionErrors(v), JSON.stringify(v)).toEqual([]);
  });

  it('스키마의 enum 값은 전부 받고, 밖의 값은 거절한다', () => {
    const s = describeDeckDesignOptions();
    for (const [k, p] of Object.entries(s.properties)) {
      if (!p.enum) continue;
      for (const v of p.enum) expect(deckDesignOptionErrors({ [k]: v }), `${k}=${v}`).toEqual([]);
      expect(deckDesignOptionErrors({ [k]: '없는값' }).join(), k).toMatch(new RegExp(`^${k}:`));
    }
  });

  it('틀린 값은 칸 이름과 함께 이유를 돌려준다', () => {
    const cases: [unknown, RegExp][] = [
      [{ variant: 0 }, /^variant:/],
      [{ variant: 4 }, /^variant:/],
      [{ variant: 1.5 }, /^variant:/],
      [{ variant: '2' }, /^variant:/],
      [{ variant: null }, /^variant:/],
      [{ palette: [] }, /^palette:/],
      [{ palette: ['#FFFFFF'] }, /^palette:/],
      [{ palette: ['FFF'] }, /^palette:/],
      [{ palette: 'FFFFFF' }, /^palette:/],
      [{ palette: ['FFFFFF', 'FFFFFF', 'FFFFFF', 'FFFFFF', 'FFFFFF', 'FFFFFF'] }, /^palette:/],
      [{ palette: [1] }, /^palette:/],
      [{ density: 'tight' }, /^density:/],
      [{ icons: 'yes' }, /^icons:/],
      [{ schedule: 'gantt' }, /^schedule:/],
      [{ design: 'quiet' }, /^design: 모르는 선택지/],
      [{ design: 'safety' }, /^design: 모르는 선택지/],
      [{ colour: 'red' }, /^colour: 모르는 선택지/],
    ];
    for (const [v, re] of cases) {
      const e = deckDesignOptionErrors(v);
      expect(e.length, JSON.stringify(v)).toBe(1);
      expect(e[0], JSON.stringify(v)).toMatch(re);
    }
  });

  it('객체가 아니거나 이상한 입력에도 던지지 않는다', () => {
    const weird: unknown[] = [null, undefined, 3, 'x', [], [1], true, () => 1, JSON.parse('{"__proto__":{"variant":9}}'), Object.create(null), Object.create({ variant: 0 }), new Date(0), new Map()];
    for (const [i, v] of weird.entries()) {
      let e: string[] = [];
      expect(() => (e = deckDesignOptionErrors(v)), `weird[${i}]`).not.toThrow();
      expect(Array.isArray(e)).toBe(true);
    }
    expect(deckDesignOptionErrors(null)).toEqual(['선택지는 객체여야 한다']);
    expect(deckDesignOptionErrors([])).toEqual(['선택지는 객체여야 한다']);
    expect(deckDesignOptionErrors(JSON.parse('{"__proto__":{"variant":9}}')).join()).toMatch(/^__proto__: 모르는 선택지/);
    // 상속 속성은 읽지 않는다
    expect(deckDesignOptionErrors(Object.create({ variant: 0 }))).toEqual([]);
    expect(deckDesignOptionErrors(Object.create(null))).toEqual([]);
  });
});
