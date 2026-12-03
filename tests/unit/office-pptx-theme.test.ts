import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  getDeckTheme, DECK_RULES, DECK_KINDS, COLOR_ROLES, DeckThemeError,
  type DeckKind, type DeckThemeOptions, type TableStyleName,
} from '@/lib/office/pptx/theme';
import * as office from '@/lib/office';

// 기대값 = deckkit(로컬 PPT 생성기)을 직접 돌려 얻은 값 — rules.resolve() 조합 90개, layout.paper_spec(),
// theme.DEFAULT 의 색·글꼴·크기, 원본 rules.json 표 값. 엔진판 rules.json 을 거치지 않고 뽑는다.
// 다시 뽑기: python3 scripts/office/gen_deck_theme.py <deckkit 폴더>
const FX = JSON.parse(fs.readFileSync('tests/fixtures/office/deck-theme-deckkit.json', 'utf8'));
// deckkit 표 이름 → 엔진 이름
const TABLE_NAME: Record<string, TableStyleName> = { line: 'line', report: 'report', brand: 'dark_head', brand_striped: 'navy_striped' };

const bad = (opts: unknown, kind: unknown = 'report') => () => getDeckTheme(kind as DeckKind, opts as DeckThemeOptions);
const expectInvalid = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DeckThemeError);
    expect((e as DeckThemeError).code).toBe('INVALID_ARGS');
    return;
  }
  throw new Error('던지지 않았다');
};

describe('office/pptx/theme — deckkit 과 같은 값', () => {
  it('덱 종류 = deckkit 덱 종류', () => {
    const kinds = new Set(Object.keys(FX.resolve).map((k) => k.split('|')[0]));
    expect([...DECK_KINDS].sort()).toEqual([...kinds].sort());
  });

  it('덱 종류 × 프로필 × 표 90조합의 제목 유형·프로필·표 = deckkit rules.resolve()', () => {
    for (const [key, want] of Object.entries<Record<string, string>>(FX.resolve)) {
      const [kind, profile, table] = key.split('|');
      const t = getDeckTheme(kind as DeckKind, { profile: (profile || undefined) as never, table: (table ? TABLE_NAME[table] : undefined) });
      expect([t.titleStyle, t.profile, t.table.style], key).toEqual([want.title_style, want.profile, TABLE_NAME[want.table_style]]);
    }
  });

  it('표 모양 칸 전부 = deckkit 원본 값(navy_striped 는 옛 생성 코드 값)', () => {
    for (const [dk, v] of Object.entries<Record<string, unknown>>(FX.tables)) {
      const { style, ...t } = getDeckTheme('report', { table: TABLE_NAME[dk] }).table;
      expect(style).toBe(TABLE_NAME[dk]);
      expect(t, dk).toEqual({
        bodyFill: v.body_fill, stripes: v.stripes, headFill: v.head_fill, headText: v.head_text,
        innerPt: v.inner_pt, headRulePt: v.head_rule_pt, bottomPt: v.bottom_pt, innerColor: v.inner_color,
        ruleColor: v.rule_color, innerVertical: v.inner_vertical, outerVertical: v.outer_vertical,
      });
    }
    // deckkit parts/data.py legacy 경로: 머리 primary·글 paper, 본문 paper/band 번갈아, 칸마다 line 0.5pt 테두리
    const navy: Record<string, unknown> = { ...getDeckTheme('report', { table: 'navy_striped' }).table };
    delete navy.style;
    expect(navy).toEqual({
      bodyFill: 'paper', stripes: true, stripeFill: 'band', headFill: 'primary', headText: 'paper',
      innerPt: 0.5, headRulePt: null, bottomPt: 0.5, innerColor: 'line', ruleColor: 'line',
      innerVertical: true, outerVertical: true,
    });
  });

  it('기본 테마 색·글꼴·크기 = deckkit theme.DEFAULT', () => {
    const t = getDeckTheme('report');
    expect(t.colors).toEqual({ ...FX.theme_py.colors, danger: 'C0392B' }); // danger = deckkit parts/legal.py 기본값
    const f = FX.theme_py.fonts;
    expect(t.fonts).toEqual({ latin: f.family, eastAsia: f.family, heavy: f.heavy, mono: f.mono, fallback: [] });
    const s = FX.theme_py.sizes;
    expect(t.typeScale).toEqual({
      kicker: s.kicker, title: s.title, subtitle: s.sub, h2: s.h2, h3: s.h3, body: s.body, small: s.small, caption: s.caption, footer: s.footer,
    });
  });

  it('하한·줄간격 = deckkit rules.json', () => {
    expect(getDeckTheme('report').minimums).toEqual(FX.profiles.reading);
    expect(getDeckTheme('lecture', { profile: 'presentation' }).minimums).toEqual(FX.profiles.presentation);
    const ls = getDeckTheme('report').lineSpacing;
    expect(ls.multiline).toEqual(FX.line_spacing.multiline_body);
    expect(ls.single).toEqual({ min: FX.line_spacing.single.min, max: FX.line_spacing.single.max });
  });

  it('용지 = deckkit layout.paper_spec(빈 값 = 기본, 대소문자 무시)', () => {
    for (const [p, want] of Object.entries<{ name: string; w_in: number; h_in: number }>(FX.papers)) {
      expect(getDeckTheme('report', { paper: p as never }).paper, p).toEqual({ name: want.name, wIn: want.w_in, hIn: want.h_in });
    }
    expect(getDeckTheme('report').paper.name).toBe('16:9');
  });

  it('판례 약식 정규식이 JS 에서 돌고 deckkit(파이썬)과 같은 조각을 낸다', () => {
    const m = new RegExp(DECK_RULES.citations.abbrev_re).exec(FX.abbrev_example.text);
    expect({ ...m?.groups }).toEqual(FX.abbrev_example.groups);
  });
});

describe('office/pptx/theme — 발표형 크기', () => {
  const t = getDeckTheme('lecture', { profile: 'presentation' });
  const s = t.typeScale;

  it('하한을 넘고 위계가 뒤집히지 않는다(전체를 같은 비율로 올림)', () => {
    expect(s.title).toBeGreaterThanOrEqual(28);
    expect(s.body).toBe(16);
    expect(s.title).toBeGreaterThan(s.h2);
    expect(s.h2).toBeGreaterThan(s.h3);
    expect(s.h3).toBeGreaterThanOrEqual(s.body);
    expect(s.subtitle).toBeGreaterThanOrEqual(s.body);
    expect(s.body).toBeGreaterThanOrEqual(s.small);
    expect(s.small).toBeGreaterThanOrEqual(s.caption);
    expect(s.caption).toBeGreaterThanOrEqual(s.footer);
    expect(s.footer).toBeGreaterThanOrEqual(t.minimums.note);
    for (const v of Object.values(s)) expect(v * 2).toBe(Math.round(v * 2)); // 0.5pt 단위
  });

  it('읽기형은 올리지 않는다', () => {
    expect(getDeckTheme('lecture').typeScale.body).toBe(FX.theme_py.sizes.body);
  });

  it('호출자가 준 크기는 그대로 쓴다', () => {
    expect(getDeckTheme('lecture', { profile: 'presentation', theme: { typeScale: { title: 32 } } }).typeScale.title).toBe(32);
  });
});

describe('office/pptx/theme — 호출자 테마', () => {
  it('준 칸만 덮는다', () => {
    const t = getDeckTheme('report', { theme: { colors: { primary: '103190', accent: 'abcdef' }, fonts: { latin: '맑은 고딕' }, name: 'acme' } });
    expect(t.colors.primary).toBe('103190');
    expect(t.colors.accent).toBe('ABCDEF');
    expect(t.colors.ink).toBe(FX.theme_py.colors.ink);
    expect(t.fonts.latin).toBe('맑은 고딕');
    expect(t.fonts.eastAsia).toBe('맑은 고딕'); // latin 만 주면 eastAsia 도 같은 값
    expect(t.fonts.mono).toBe(FX.theme_py.fonts.mono);
    expect(t.name).toBe('acme');
  });

  it('선택 글꼴 칸은 null 로 지운다, 값이 undefined 인 칸은 건너뛴다', () => {
    const t = getDeckTheme('report', { theme: { fonts: { heavy: null, title: '나눔고딕', fallback: [' 맑은 고딕 ', 'Arial'] }, colors: { primary: undefined } } });
    expect('heavy' in t.fonts).toBe(false);
    expect(t.fonts.title).toBe('나눔고딕');
    expect(t.fonts.fallback).toEqual(['맑은 고딕', 'Arial']);
    expect(t.colors.primary).toBe(FX.theme_py.colors.primary);
  });

  it('opts 를 비우거나 null 로 줘도 기본 테마', () => {
    expect(getDeckTheme('report', null as never)).toEqual(getDeckTheme('report'));
    expect(getDeckTheme('report', { profile: '' as never, table: '' as never, titleStyle: '' as never })).toEqual(getDeckTheme('report'));
  });
});

describe('office/pptx/theme — 잘못된 입력은 DeckThemeError(INVALID_ARGS)', () => {
  it('모르는 이름', () => {
    expectInvalid(bad({}, 'findings'));
    expectInvalid(bad({}, ['report']));
    expectInvalid(bad({}, ''));
    expectInvalid(bad({ table: 'brand' }));
    expectInvalid(bad({ profile: 'Presentation' }));
    expectInvalid(bad({ titleStyle: 'noun' }));
    expectInvalid(bad({ paper: '_note' }));
    expectInvalid(bad({ paper: 'toString' }));
    expectInvalid(bad({ profile: ['presentation'] }));
  });

  it('모르는 칸(철자·표기 차이 포함)', () => {
    expectInvalid(bad({ tableStyle: 'dark_head' }));
    expectInvalid(bad({ title_style: 'action' }));
    expectInvalid(bad({ theme: { type_scale: { body: 30 } } }));
    expectInvalid(bad({ theme: { colour: { primary: '000000' } } }));
    expectInvalid(bad({ theme: { colors: { primery: '000000' } } }));
    expectInvalid(bad({ theme: { fonts: { colour: 'x' } } }));
    expectInvalid(bad({ theme: { typeScale: { constructor: 12 } } }));
    expectInvalid(bad({ theme: { typeScale: { toString: 12 } } }));
    expectInvalid(bad(JSON.parse('{"theme":{"typeScale":{"__proto__":12}}}')));
    expectInvalid(bad(JSON.parse('{"theme":{"colors":{"__proto__":"000000"}}}')));
  });

  it('객체 아닌 묶음', () => {
    expectInvalid(bad('x'));
    expectInvalid(bad({ theme: 'x' }));
    expectInvalid(bad({ theme: { colors: 42 } }));
    expectInvalid(bad({ theme: { colors: [] } }));
    expectInvalid(bad({ theme: { fonts: [] } }));
    expectInvalid(bad({ theme: { typeScale: false } }));
    expectInvalid(bad({ theme: { colors: new Map([['primary', '000000']]) } }));
  });

  it('잘못된 값', () => {
    for (const v of ['#14213D', '12345', 123456, ['abcdef'], null]) expectInvalid(bad({ theme: { colors: { primary: v } } }));
    for (const v of [0, -1, 0.5, Infinity, NaN, 1e9, '12']) expectInvalid(bad({ theme: { typeScale: { title: v } } }));
    for (const v of ['', '   ', 123, null]) expectInvalid(bad({ theme: { fonts: { latin: v } } }));
    for (const v of ['Arial', ['Arial', 1], [' '], [, 'Arial']]) expectInvalid(bad({ theme: { fonts: { fallback: v } } }));
    for (const v of [123, '', '  ', {}]) expectInvalid(bad({ theme: { name: v } }));
  });
});

describe('office/pptx/theme — 데이터 무결성', () => {
  it('반환 객체를 고쳐도 다음 호출·DECK_RULES 는 그대로', () => {
    const fb = ['A'];
    const a = getDeckTheme('report', { theme: { fonts: { fallback: fb } } });
    fb.push('B');
    expect(a.fonts.fallback).toEqual(['A']);
    a.colors.primary = '000000';
    a.minimums.title = 1;
    a.typeScale.title = 1;
    a.table.innerPt = 9;
    a.lineSpacing.multiline.default = 9;
    a.paper.wIn = 1;
    a.fonts.fallback.push('X');
    const b = getDeckTheme('report');
    expect(b.colors.primary).toBe(FX.theme_py.colors.primary);
    expect(b.minimums.title).toBe(FX.profiles.reading.title);
    expect(b.typeScale.title).toBe(FX.theme_py.sizes.title);
    expect(b.table.innerPt).toBe(FX.tables.line.inner_pt);
    expect(b.lineSpacing.multiline.default).toBe(FX.line_spacing.multiline_body.default);
    expect(b.paper.wIn).toBe(FX.papers[''].w_in);
    expect(b.fonts.fallback).toEqual([]);
  });

  it('DECK_RULES 는 끝까지 얼어 있다', () => {
    const walk = (o: unknown, path: string) => {
      if (o && typeof o === 'object') {
        expect(Object.isFrozen(o), path).toBe(true);
        for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
      }
    };
    walk(DECK_RULES, 'DECK_RULES');
  });

  it('색 역할·표 색 역할·덱 종류가 서로 맞다', () => {
    expect(Object.keys(DECK_RULES.default_theme.colors).sort()).toEqual([...COLOR_ROLES].sort());
    for (const st of Object.values(DECK_RULES.tables.styles)) {
      const s = st as unknown as Record<string, unknown>;
      for (const k of ['body_fill', 'stripe_fill', 'head_fill', 'head_text', 'inner_color', 'rule_color']) {
        if (s[k] != null) expect(COLOR_ROLES).toContain(s[k]);
      }
    }
    expect(Object.keys(DECK_RULES.deck_kinds).sort()).toEqual([...DECK_KINDS].sort());
  });

  // 공개 저장소에 두면 안 되는 낱말 목록은 저장소 밖 파일로만 준다(KLABOR_FORBIDDEN_FILE). 없으면 건너뛴다
  const forbidden = process.env.KLABOR_FORBIDDEN_FILE;
  it.skipIf(!forbidden)('테마 데이터·기대값에 금지 낱말이 없다(목록 = 저장소 밖)', () => {
    const words = fs.readFileSync(forbidden!, 'utf8').split(/\r?\n/).map((w) => w.trim().toLowerCase()).filter(Boolean);
    for (const f of ['src/lib/office/pptx/theme/rules.json', 'src/lib/office/pptx/theme/index.ts', 'tests/fixtures/office/deck-theme-deckkit.json', 'scripts/office/gen_deck_theme.py']) {
      const txt = fs.readFileSync(f, 'utf8').toLowerCase();
      expect(words.filter((w) => txt.includes(w)).length, f).toBe(0);
    }
  });
});

describe('k-labor/office 입구에서 다시 내보낸다', () => {
  it('getDeckTheme·DECK_RULES·DeckThemeError', () => {
    expect(office.getDeckTheme('report').titleStyle).toBe('label_lead');
    expect(office.DECK_RULES.version).toBe(FX.deckkit_version);
    expect(office.DeckThemeError).toBe(DeckThemeError);
  });
});
