// 덱 테마 계약 — 색 역할·글꼴·크기 위계·하한·줄간격·표 모양·제목 유형·용지를 한 객체로.
// ★ 엔진 안에서 규칙 값은 같은 폴더 rules.json 하나만 읽는다. 그 파일은 로컬 PPT 생성기(deckkit)의 규칙에서
//   scripts/office/gen_deck_theme.py 로 뽑는다(방향 = deckkit → 엔진).
// ★ 고객 테마(회사 색·글꼴)는 엔진에 두지 않는다. 부르는 쪽이 getDeckTheme(kind, { theme }) 로 주입한다.
// ★ office 입구의 다른 함수와 달리 getDeckTheme 은 순수 함수라 Result 를 돌려주지 않고, 잘못된 입력에
//   DeckThemeError(code = 'INVALID_ARGS') 를 던진다. 그 밖의 예외는 내지 않는다.
// ★ fs·네트워크 없음. json 은 번들에 들어간다.
import RULES_JSON from './rules.json';

export type DeckKind = 'proposal' | 'report' | 'analysis' | 'briefing' | 'diagnosis' | 'lecture';
export type TitleStyle = 'label' | 'label_lead' | 'action';
export type TypeProfile = 'reading' | 'presentation';
export type TableStyleName = 'line' | 'report' | 'dark_head' | 'navy_striped';
export type PaperName = '16:9' | 'A4';
/** 색 역할 이름. 값은 # 없는 6자리 hex(대문자) */
export type ColorRole =
  | 'primary' | 'accent' | 'accent2' | 'deep' | 'light' | 'on_dark' | 'ink' | 'body'
  | 'muted' | 'muted2' | 'subtle' | 'line' | 'band' | 'band2' | 'band3' | 'faint' | 'paper' | 'danger';

export const DECK_KINDS: readonly DeckKind[] = Object.freeze(['proposal', 'report', 'analysis', 'briefing', 'diagnosis', 'lecture']);
export const COLOR_ROLES: readonly ColorRole[] = Object.freeze([
  'primary', 'accent', 'accent2', 'deep', 'light', 'on_dark', 'ink', 'body',
  'muted', 'muted2', 'subtle', 'line', 'band', 'band2', 'band3', 'faint', 'paper', 'danger',
]);

export interface TableStyle {
  bodyFill: ColorRole | null;
  stripes: boolean;
  headFill: ColorRole;
  headText: ColorRole;
  /** 안쪽 선 pt */
  innerPt: number;
  /** 머리행 아래 선 pt. null = 진한 머리행이 경계라 선 없음 */
  headRulePt: number | null;
  /** 맨 아래 선 pt */
  bottomPt: number;
  innerColor: ColorRole;
  ruleColor: ColorRole;
  innerVertical: boolean;
  outerVertical: boolean;
  /** stripes 일 때 짝수 행 바탕 */
  stripeFill?: ColorRole;
}

export interface DeckFonts {
  latin: string;
  eastAsia: string;
  title?: string;
  bold?: string;
  heavy?: string;
  mono: string;
  /** 글꼴이 설치돼 있지 않을 때 차례로 쓸 이름 */
  fallback: string[];
}

/** pt */
export interface DeckTypeScale {
  kicker: number; title: number; subtitle: number; h2: number; h3: number;
  body: number; small: number; caption: number; footer: number;
}

export interface DeckTheme {
  name: string;
  colors: Record<ColorRole, string>;
  fonts: DeckFonts;
  /** 목표 크기(pt) */
  typeScale: DeckTypeScale;
  /** 프로필 하한(pt). 검사(L12p)는 이 값을 본다. chart null = 하한 없음 */
  minimums: { title: number; body: number; chart: number | null; table: number; note: number };
  lineSpacing: { multiline: { default: number; min: number; max: number }; single: { min: number; max: number } };
  table: TableStyle & { style: TableStyleName };
  titleStyle: TitleStyle;
  profile: TypeProfile;
  paper: { name: PaperName; wIn: number; hIn: number };
}

export interface DeckThemeOverride {
  colors?: Partial<Record<ColorRole, string>>;
  /** title·bold·heavy 에 null 을 주면 기본 테마 값을 지운다. latin 만 주면 eastAsia 도 같은 값이 된다 */
  fonts?: Partial<Omit<DeckFonts, 'title' | 'bold' | 'heavy'>> & { title?: string | null; bold?: string | null; heavy?: string | null };
  /** 호출자가 준 크기는 그대로 쓴다(프로필 하한 검사는 받지 않는다 — 덱 검사가 본다) */
  typeScale?: Partial<DeckTypeScale>;
  name?: string;
}

export interface DeckThemeOptions {
  profile?: TypeProfile;
  table?: TableStyleName;
  paper?: PaperName;
  titleStyle?: TitleStyle;
  theme?: DeckThemeOverride;
}

type RawTable = {
  body_fill: string | null; stripes: boolean; stripe_fill?: string; head_fill: string; head_text: string;
  inner_pt: number; head_rule_pt: number | null; bottom_pt: number; inner_color: string; rule_color: string;
  inner_vertical: boolean; outer_vertical: boolean;
};

/** rules.json 모양. ★ typeof json 으로 두면 d.ts 가 './rules.json' 을 참조해 받는 쪽 타입이 깨진다 — 손으로 적는다 */
export interface DeckRulesData {
  version: string;
  note: string;
  lint_rules: { default: boolean };
  papers: Record<PaperName, { w_in: number; h_in: number; label: string; default?: boolean }> & { _note?: string };
  deck_kinds: Record<DeckKind, { label: string; title_style: TitleStyle }>;
  default_profile: TypeProfile;
  profiles: Record<TypeProfile, {
    label: string;
    min: { title: number; body: number; chart: number | null; table: number; note: number };
    target: { title: number; body: number | number[] };
    how: string;
  }>;
  small_roles: { roles: string[]; label: string };
  title_styles: Record<TitleStyle, { label: string; check: string | null } & Record<string, unknown>>;
  line_spacing: {
    auto: boolean;
    multiline_body: { default: number; min: number; max: number };
    single: { min: number; max: number; applies_to: string };
    lint_est_lines: number;
    lint_how: string;
  };
  tables: {
    default_style: TableStyleName;
    styles: Record<TableStyleName, RawTable & { label: string; legacy?: boolean }>;
    lint: Record<string, unknown>;
  };
  citations: { formal: string; normalize: boolean; example: string; court_alias: Partial<Record<string, string>>; decision_infixes: string[]; /** JS 정규식(이름 그룹 court·case·y·m·d) */ abbrev_re: string };
  grades: Record<'L12p' | 'L13' | 'L14' | 'L15' | 'L16', string>;
  default_theme: { name: string; colors: Record<ColorRole, string>; fonts: DeckFonts; type_scale: DeckTypeScale };
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

export type DeepReadonly<T> = T extends (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

/** rules.json 그대로(깊이 얼려 있다) */
export const DECK_RULES: DeepReadonly<DeckRulesData> = deepFreeze(RULES_JSON as unknown as DeckRulesData);

/** getDeckTheme 이 던지는 유일한 오류 */
export class DeckThemeError extends Error {
  readonly code = 'INVALID_ARGS' as const;
  constructor(message: string) {
    super(message);
    this.name = 'DeckThemeError';
  }
}

const HEX = /^[0-9A-F]{6}$/;
const OPT_KEYS = Object.freeze(['profile', 'table', 'paper', 'titleStyle', 'theme']);
const THEME_KEYS = Object.freeze(['colors', 'fonts', 'typeScale', 'name']);
/** fallback 을 뺀 글꼴 이름 칸 / 지울 수 있는(선택) 칸 */
const FONT_KEYS = Object.freeze(['latin', 'eastAsia', 'title', 'bold', 'heavy', 'mono']);
const OPTIONAL_FONT_KEYS = Object.freeze(['title', 'bold', 'heavy']);
const TYPE_KEYS = Object.freeze(['kicker', 'title', 'subtitle', 'h2', 'h3', 'body', 'small', 'caption', 'footer']);
/** OOXML 글자 크기 범위(ST_TextFontSize 100~400000 = 1~4000pt) */
const PT_MIN = 1;
const PT_MAX = 4000;

const fail = (msg: string): never => {
  throw new DeckThemeError(msg);
};

function plainObject(what: string, v: unknown): Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) {
    fail(`${what} 은 객체여야 합니다: ${String(v)}`);
  }
  return v as Record<string, unknown>;
}

function onlyKeys(what: string, o: Record<string, unknown>, allowed: readonly string[]) {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) fail(`${what} 에 모르는 칸: ${k} (쓸 수 있는 칸 = ${allowed.join(', ')})`);
}

/** 이름 고르기. undefined·빈 문자열 = 기본값. 접두 _ 칸(_note)은 고를 수 없다. caseless = 대소문자 무시 */
function pick<K extends string>(what: string, name: unknown, table: object, dflt: K, caseless = false): K {
  if (name !== undefined && typeof name !== 'string') fail(`${what} 은 문자열이어야 합니다: ${String(name)}`);
  const want = (name as string | undefined) || dflt;
  const names = Object.keys(table).filter((x) => !x.startsWith('_'));
  const hit = names.find((x) => (caseless ? x.toLowerCase() === want.toLowerCase() : x === want));
  if (hit === undefined) fail(`${what} 은 ${names.join(', ')} 중 하나: ${String(name)}`);
  return hit as K;
}

function tableOf(raw: RawTable): TableStyle {
  const t: TableStyle = {
    bodyFill: raw.body_fill as ColorRole | null,
    stripes: raw.stripes,
    headFill: raw.head_fill as ColorRole,
    headText: raw.head_text as ColorRole,
    innerPt: raw.inner_pt,
    headRulePt: raw.head_rule_pt,
    bottomPt: raw.bottom_pt,
    innerColor: raw.inner_color as ColorRole,
    ruleColor: raw.rule_color as ColorRole,
    innerVertical: raw.inner_vertical,
    outerVertical: raw.outer_vertical,
  };
  if (raw.stripe_fill) t.stripeFill = raw.stripe_fill as ColorRole;
  return t;
}

const half = (v: number) => Math.round(v * 2) / 2;

/**
 * 덱 종류 하나의 테마. 비운 칸은 rules.json 기본값(덱 종류 → 제목 유형, 기본 프로필·표·용지)으로 채운다.
 * - 프로필 하한보다 기본 크기가 작으면(발표형) 크기 전체를 같은 비율로 올려 위계를 지킨다(0.5pt 단위).
 * - 모르는 칸·이름, 잘못된 값은 DeckThemeError 를 던진다(조용히 기본값으로 넘기지 않는다).
 */
export function getDeckTheme(kind: DeckKind, opts?: DeckThemeOptions): DeckTheme {
  const R = DECK_RULES;
  const o = opts === undefined || opts === null ? {} : plainObject('opts', opts);
  onlyKeys('opts', o, OPT_KEYS);
  if (typeof kind !== 'string' || (kind as string) === '') fail(`deck_kind 는 문자열이어야 합니다: ${String(kind)}`);
  const k = pick<DeckKind>('deck_kind', kind, R.deck_kinds, kind);
  const profile = pick<TypeProfile>('profile', o.profile, R.profiles, R.default_profile);
  const titleStyle = pick<TitleStyle>('title_style', o.titleStyle, R.title_styles, R.deck_kinds[k].title_style);
  const tableName = pick<TableStyleName>('table', o.table, R.tables.styles, R.tables.default_style);
  const defaultPaper = (Object.keys(R.papers) as PaperName[]).find((p) => !p.startsWith('_') && R.papers[p].default) as PaperName;
  const paperName = pick<PaperName>('paper', o.paper, R.papers, defaultPaper, true);
  const paper = R.papers[paperName];

  const over = o.theme === undefined ? {} : plainObject('theme', o.theme);
  onlyKeys('theme', over, THEME_KEYS);
  const base = R.default_theme;

  const colors = { ...base.colors } as Record<ColorRole, string>;
  if (over.colors !== undefined) {
    const c = plainObject('theme.colors', over.colors);
    onlyKeys('theme.colors', c, COLOR_ROLES);
    for (const [role, v] of Object.entries(c)) {
      if (v === undefined) continue;
      if (typeof v !== 'string' || !HEX.test(v.toUpperCase())) fail(`색 값은 # 없는 6자리 hex 문자열: ${role}=${String(v)}`);
      colors[role as ColorRole] = (v as string).toUpperCase();
    }
  }

  const fonts: DeckFonts = { ...base.fonts, fallback: [...base.fonts.fallback] };
  if (over.fonts !== undefined) {
    const f = plainObject('theme.fonts', over.fonts);
    onlyKeys('theme.fonts', f, [...FONT_KEYS, 'fallback']);
    const fontName = (key: string, v: unknown) =>
      typeof v === 'string' && v.trim().length > 0 ? v.trim() : fail(`글꼴 이름은 빈 칸 아닌 문자열: ${key}=${String(v)}`);
    for (const [key, v] of Object.entries(f)) {
      if (v === undefined) continue;
      if (key === 'fallback') {
        if (!Array.isArray(v)) fail(`글꼴 fallback 은 글꼴 이름 배열: ${String(v)}`);
        const list: string[] = [];
        for (let i = 0; i < (v as unknown[]).length; i++) list.push(fontName(`fallback[${i}]`, (v as unknown[])[i]));
        fonts.fallback = list;
      } else if (v === null && OPTIONAL_FONT_KEYS.includes(key)) {
        delete (fonts as unknown as Record<string, unknown>)[key];
      } else {
        (fonts as unknown as Record<string, string>)[key] = fontName(key, v);
      }
    }
    if (f.latin !== undefined && f.eastAsia === undefined) fonts.eastAsia = fonts.latin;
  }

  const prof = R.profiles[profile];
  const typeScale = { ...base.type_scale } as DeckTypeScale;
  const scale = Math.max(1, prof.min.title / typeScale.title, prof.min.body / typeScale.body);
  if (scale > 1) for (const key of TYPE_KEYS) (typeScale as unknown as Record<string, number>)[key] = half(typeScale[key as keyof DeckTypeScale] * scale);
  if (over.typeScale !== undefined) {
    const t = plainObject('theme.typeScale', over.typeScale);
    onlyKeys('theme.typeScale', t, TYPE_KEYS);
    for (const [key, v] of Object.entries(t)) {
      if (v === undefined) continue;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < PT_MIN || v > PT_MAX) fail(`크기는 ${PT_MIN}~${PT_MAX}pt 숫자: ${key}=${String(v)}`);
      (typeScale as unknown as Record<string, number>)[key] = v as number;
    }
  }

  let name = base.name;
  if (over.name !== undefined) {
    if (typeof over.name !== 'string' || over.name.trim() === '') fail(`theme.name 은 빈 칸 아닌 문자열: ${String(over.name)}`);
    name = (over.name as string).trim();
  }

  const ls = R.line_spacing;
  return {
    name,
    colors,
    fonts,
    typeScale,
    minimums: { ...prof.min },
    lineSpacing: {
      multiline: { default: ls.multiline_body.default, min: ls.multiline_body.min, max: ls.multiline_body.max },
      single: { min: ls.single.min, max: ls.single.max },
    },
    table: { style: tableName, ...tableOf(R.tables.styles[tableName] as RawTable) },
    titleStyle,
    profile,
    paper: { name: paperName, wIn: paper.w_in, hIn: paper.h_in },
  };
}
