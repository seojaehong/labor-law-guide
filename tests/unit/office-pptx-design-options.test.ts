// 덱 디자인 선택지 — 프리셋 목록 구분(기본/숨김) · 고를 수 있는 선택지를 기계가 읽는 JSON 스키마(draft-07)로 · 값 검사기.
// 기존 5종(quiet·field·app·report·story)은 숨김(legacy) — 이름으로 부르면 그대로 작동하고 선택지 스키마에는 싣지 않는다.
// 보이는 기본 프리셋 = editorial·consulting(P2 에서 그려 등록). 남은 새 기본 이름(safety·dashboard·friendly)은 그리기 전이라 엔진에 두지 않는다(이 시험에만) — 부를 수도 고를 수도 없다.
// 디자인 기능 축(variant·palette·density·icons·schedule)은 정의와 값 검사만 있고 아직 덱에 적용하지 않는다(applied 목록 밖). 입구 함수는 던지지 않는다.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as designModule from '../../src/lib/office/pptx/design';
import { DESIGN_IDS, DESIGN_VISIBILITY, designsFor, getDeckDesign, isDesignId, visibleDesignIds } from '../../src/lib/office/pptx/design';
import { deckDesignOptionErrors, describeDeckDesignOptions } from '../../src/lib/office/pptx/design/options';
import * as office from '@/lib/office';
import { registerOffice } from '../../tools/k-labor/groups/office.mjs';
import { finalSnapshotForDesign } from './office-pptx-design.fixture';

const AXES = ['variant', 'palette', 'density', 'icons', 'schedule'];
/** 그려 등록한 기본 프리셋(에디토리얼 · 컨설팅 보고서) */
const DRAWN_DEFAULT_IDS = ['editorial', 'consulting'] as const;
/** 남은 새 기본 프리셋 이름(안전 표지 · 대시보드 · 친근한 카드) — 그리기 전이라 엔진에는 없다 */
const NEXT_DEFAULT_DESIGN_IDS = ['safety', 'dashboard', 'friendly'] as const;

// Ajv 8 — 루트 ajv 는 6 판(모르는 키워드를 그냥 지나간다)이라 MCP SDK 아래 8 판을 쓴다(의존성 추가 없음)
const sdkRequire = createRequire(createRequire(import.meta.url).resolve('@modelcontextprotocol/sdk/package.json'));
const AJV_VERSION = (sdkRequire('ajv/package.json') as { version: string }).version;
type AjvValidate = ((v: unknown) => boolean) & { errors?: unknown };
const AjvMod = sdkRequire('ajv') as { default?: unknown };
const Ajv = (AjvMod.default ?? AjvMod) as new (o?: Record<string, unknown>) => { compile(s: object): AjvValidate };

describe('프리셋 목록 구분', () => {
  it('기존 5종은 숨김(legacy) — DESIGN_IDS·이름 호출은 그대로, 이름을 안 주면 보이는 것만', () => {
    expect([...DESIGN_IDS]).toEqual(['quiet', 'field', 'app', 'report', 'story', 'editorial', 'consulting']);
    expect({ ...DESIGN_VISIBILITY }).toEqual({ quiet: 'legacy', field: 'legacy', app: 'legacy', report: 'legacy', story: 'legacy', editorial: 'default', consulting: 'default' });
    expect(Object.isFrozen(DESIGN_VISIBILITY)).toBe(true);
    for (const id of DESIGN_IDS) expect(getDeckDesign(id).id).toBe(id);
    expect(designsFor(finalSnapshotForDesign()).map((f) => f.id)).toEqual([...DRAWN_DEFAULT_IDS]);
    expect(designsFor(finalSnapshotForDesign(), ['quiet', 'story']).map((f) => f.id)).toEqual(['quiet', 'story']);
  });

  it('보이는 프리셋 = editorial·consulting', () => {
    expect(visibleDesignIds()).toEqual([...DRAWN_DEFAULT_IDS]);
  });

  it('그리기 전 프리셋 이름·등록 절차는 엔진(배포 타입·묶음)에 두지 않는다', () => {
    expect(Object.hasOwn(designModule, 'NEXT_DEFAULT_DESIGN_IDS')).toBe(false);
    const dir = path.join(process.cwd(), 'src/lib/office');
    const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.(ts|json)$/.test(f));
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      const src = fs.readFileSync(path.join(dir, f), 'utf8');
      for (const id of NEXT_DEFAULT_DESIGN_IDS) expect(src.includes(`'${id}'`) || src.includes(`"${id}"`), `${f}: ${id}`).toBe(false);
    }
  });

  it('남은 새 기본 이름은 그리기 전이라 부를 수도 고를 수도 없다 · 그린 둘은 MCP 에서 고를 수 있고 설명에 숨김 이름이 없다', () => {
    const schema = JSON.stringify(describeDeckDesignOptions());
    let designEnum: { safeParse(v: unknown): { success: boolean } } | undefined;
    registerOffice({
      registerTool(name: string, cfg: { inputSchema?: Record<string, unknown> }) {
        if (name === 'make_tbm_pptx') designEnum = cfg.inputSchema?.design as typeof designEnum;
      },
    });
    let designDesc = '';
    registerOffice({
      registerTool(name: string, cfg: { inputSchema?: Record<string, unknown> }) {
        if (name === 'make_tbm_pptx') designDesc = (cfg.inputSchema?.design as { description?: string }).description ?? '';
      },
    });
    for (const id of DRAWN_DEFAULT_IDS) {
      expect(designEnum!.safeParse(id).success, id).toBe(true);
      expect(designDesc, id).toContain(id);
    }
    // 숨김 이름은 받되(호환) 설명에 싣지 않는다
    for (const id of DESIGN_IDS.filter((x) => DESIGN_VISIBILITY[x] === 'legacy')) {
      expect(designEnum!.safeParse(id).success, id).toBe(true);
      expect(designDesc, id).not.toContain(id);
    }
    for (const id of NEXT_DEFAULT_DESIGN_IDS) {
      expect(isDesignId(id), id).toBe(false);
      expect((DESIGN_IDS as readonly string[]).includes(id), id).toBe(false);
      expect(Object.hasOwn(DESIGN_VISIBILITY, id), id).toBe(false);
      expect(schema.includes(`"${id}"`), id).toBe(false);
      expect(() => getDeckDesign(id as never), id).toThrow();
      expect(designsFor(finalSnapshotForDesign(), [id as never])[0], id).toMatchObject({ ok: false });
      // 스키마는 보이는 둘 밖의 값을 바꾸지 않고 엔진에 넘긴다(기본값으로 바꿔 치우지 않음) — 없는 이름은 엔진이 입력 오류로(아래 「design 선택값」 시험)
      expect(designEnum!.safeParse(id), id).toEqual({ success: true, data: id });
    }
  });
});

describe('describeDeckDesignOptions — 선택지 JSON 스키마', () => {
  it('draft-07 객체 스키마 · 모르는 칸 금지 · 축마다 제목·설명 · 적용 여부는 스키마 밖 applied 목록', () => {
    const d = describeDeckDesignOptions();
    expect(Object.keys(d)).toEqual(['schema', 'applied']);
    // 지금 덱 만들기에 적용되는 축은 design 뿐(기능 축은 값 검사만)
    expect(d.applied).toEqual(['design']);
    const s = d.schema;
    expect(s.$schema).toBe('http://json-schema.org/draft-07/schema#');
    expect(s.type).toBe('object');
    expect(s.additionalProperties).toBe(false);
    // design 축 enum 은 보이는 프리셋만(빈 enum 이면 축을 싣지 않는다 — 스키마 검사기가 거절한다)
    expect(Object.keys(s.properties)).toEqual(['design', ...AXES]);
    expect(s.properties.design.enum).toEqual([...DRAWN_DEFAULT_IDS]);
    for (const [k, p] of Object.entries(s.properties)) {
      expect(typeof p.title, k).toBe('string');
      expect(p.description.length, k).toBeGreaterThan(10);
    }
    // 표준 밖 키워드(x-…)를 싣지 않는다 — Ajv 8 기본(strict)이 거절한다
    expect(JSON.stringify(s)).not.toMatch(/"x-/);
    expect(s.properties.density.enum).toEqual(['compact', 'normal', 'airy']);
    expect(s.properties.schedule.enum).toEqual(['table', 'timeline', 'steps']);
    expect(s.properties.icons.type).toBe('boolean');
    expect(s.properties.variant).toMatchObject({ type: 'integer', minimum: 1, maximum: 3 });
    expect(s.properties.palette).toMatchObject({ type: 'array', minItems: 1, maxItems: 5, items: { type: 'string', pattern: '^[0-9A-Fa-f]{6}$' } });
  });

  it('순수 JSON 이고 부를 때마다 새 사본(고쳐도 다음 결과에 번지지 않는다)', () => {
    const a = describeDeckDesignOptions();
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    (a.schema.properties.density.enum as string[]).push('x');
    a.schema.title = '바뀜';
    a.applied.push('density');
    const b = describeDeckDesignOptions();
    expect(b.schema.properties.density.enum).toEqual(['compact', 'normal', 'airy']);
    expect(b.schema.title).not.toBe('바뀜');
    expect(b.applied).toEqual(['design']);
  });

  it(`Ajv 8 기본 설정(strict)으로 compile 되고, 판정이 값 검사기와 같다(숨김 프리셋 이름만 예외) — Ajv ${AJV_VERSION}`, () => {
    expect(AJV_VERSION).toMatch(/^8\./);
    const validate = new Ajv().compile(describeDeckDesignOptions().schema);
    const values: unknown[] = [
      {},
      { variant: 2, palette: ['14213D', 'c0392b'], density: 'airy', icons: true, schedule: 'steps' },
      { variant: 0 },
      { variant: 1.5 },
      { palette: [] },
      { palette: ['#FFFFFF'] },
      { palette: new Array(1) },
      { palette: [, 'FFFFFF'] },
      { palette: ['FFFFFF', 'FFFFFF', 'FFFFFF', 'FFFFFF', 'FFFFFF', 'FFFFFF'] },
      { density: 'tight' },
      { icons: 'yes' },
      { schedule: 'gantt' },
      { colour: 'red' },
      { design: 'safety' },
      { design: 'editorial' },
      { design: 'consulting', density: 'airy' },
    ];
    for (const v of values) expect(deckDesignOptionErrors(v).length === 0, JSON.stringify(v)).toBe(validate(v));
    // 숨김 프리셋 이름 — 스키마(고르는 목록)에는 없고 검사기(이름 호출 호환)는 받는다. 일부러 갈린다
    for (const id of DESIGN_IDS.filter((x) => DESIGN_VISIBILITY[x] === 'legacy')) {
      expect(validate({ design: id }), id).toBe(false);
      expect(deckDesignOptionErrors({ design: id }), id).toEqual([]);
    }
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
    const s = describeDeckDesignOptions().schema;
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
      // 구멍 난 배열 — 빈 칸도 하나씩 본다(every 는 빈 칸을 건너뛴다)
      [{ palette: new Array(3) }, /^palette:/],
      [{ palette: [, 'FFFFFF'] }, /^palette:/],
      [{ palette: ['FFFFFF', , 'FFFFFF'] }, /^palette:/],
      [{ density: 'tight' }, /^density:/],
      [{ icons: 'yes' }, /^icons:/],
      [{ schedule: 'gantt' }, /^schedule:/],
      [{ design: 'safety' }, /^design: 디자인 프리셋/],
      [{ design: 3 }, /^design: 디자인 프리셋/],
      [{ design: 'constructor' }, /^design: 디자인 프리셋/],
      [{ colour: 'red' }, /^colour: 모르는 선택지 — design·variant·/],
    ];
    for (const [v, re] of cases) {
      const e = deckDesignOptionErrors(v);
      expect(e.length, JSON.stringify(v)).toBe(1);
      expect(e[0], JSON.stringify(v)).toMatch(re);
    }
  });

  it('숨김(legacy) 프리셋 이름도 받는다 — 이름으로 부르면 덱 함수에서 작동하므로(스키마 enum 에는 보이는 것만)', () => {
    for (const id of DESIGN_IDS) {
      expect(deckDesignOptionErrors({ design: id }), id).toEqual([]);
      expect(deckDesignOptionErrors({ design: id, density: 'compact', palette: ['14213D'] }), id).toEqual([]);
    }
  });

  it('객체가 아니거나 이상한 입력에도 던지지 않는다 — 평범한 객체(JSON 객체)만 선택지로 본다', () => {
    const weird: unknown[] = [null, undefined, 3, 'x', [], [1], true, () => 1, JSON.parse('{"__proto__":{"variant":9}}'), Object.create(null), Object.create({ variant: 0 }), new Date(0), new Map()];
    for (const [i, v] of weird.entries()) {
      let e: string[] = [];
      expect(() => (e = deckDesignOptionErrors(v)), `weird[${i}]`).not.toThrow();
      expect(Array.isArray(e)).toBe(true);
    }
    expect(deckDesignOptionErrors(null)).toEqual(['선택지는 객체여야 한다']);
    expect(deckDesignOptionErrors([])).toEqual(['선택지는 객체여야 한다']);
    expect(deckDesignOptionErrors(JSON.parse('{"__proto__":{"variant":9}}')).join()).toMatch(/^__proto__: 모르는 선택지/);
    expect(deckDesignOptionErrors(Object.create(null))).toEqual([]);
    // Map·Date·다른 프로토타입을 단 객체는 선택지로 보지 않는다(Map 안 값·상속 속성을 빈 선택지로 통과시키지 않는다)
    for (const v of [new Map([['design', 'x']]), new Date(0), Object.create({ variant: 0 }), new (class Opt {})()]) expect(deckDesignOptionErrors(v), String(v)).toEqual(['선택지는 객체여야 한다']);
  });
});

// 등록 스키마는 보이는 둘만 · 숨김 이름은 계속 받는다(엔진 검사) · 잘못된 값의 오류 글은 보이는 둘만 안내하고 문자열이 아닌 값도 입력 오류로
describe('design 선택값 — 등록 스키마 직렬화 · 오류 글 · 문자열 아닌 값', () => {
  const HIDDEN = DESIGN_IDS.filter((x) => DESIGN_VISIBILITY[x] === 'legacy');
  const DESIGN_TOOLS = ['make_meeting_pptx', 'make_tbm_pptx', 'make_broadcast_pptx', 'make_education_pptx', 'make_meeting_pptx_bytes', 'make_tbm_pptx_bytes', 'make_broadcast_pptx_bytes', 'make_education_pptx_bytes'];
  /** SDK 묶음 안 파일 — from 패키지에서 찾은 SDK(설치본 k-labor 쪽이 없으면 루트로 올라간다) */
  const sdkAt = (from: string) => {
    const found = createRequire(path.join(process.cwd(), from)).resolve('@modelcontextprotocol/sdk/server/mcp.js');
    const root = found.slice(0, found.lastIndexOf(`${path.sep}dist${path.sep}`));
    return (p: string) => import(/* @vite-ignore */ path.join(root, 'dist/esm', p));
  };
  /** 실제 MCP 서버(k-labor 설치본이 쓰는 SDK)에 office 도구를 걸고 클라이언트로 붙는다 */
  const connect = async () => {
    const sdk = sdkAt('tools/k-labor/package.json');
    const [{ McpServer }, { Client }, { InMemoryTransport }] = await Promise.all([sdk('server/mcp.js'), sdk('client/index.js'), sdk('inMemory.js')]);
    const server = new McpServer({ name: 'design-schema-test', version: '0.0.0' });
    registerOffice(server);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'design-schema-test', version: '0.0.0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    return client as { listTools(): Promise<{ tools: { name: string; inputSchema: { properties?: Record<string, unknown> } }[] }>; callTool(x: { name: string; arguments: Record<string, unknown> }): Promise<{ isError?: boolean; content: { text: string }[] }>; close(): Promise<void> };
  };
  const TBM = { site: '합성', workDate: '2026-12-02', basisDate: '2026-12-01', tasks: [{ id: 'T-1', process: '합성 작업', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['대책'] }] }] };

  it('전파·회의 덱 도구의 의견(opinions) 설명에 「낸 사람은 역할만 적고 실명은 적지 않는다」', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    for (const name of ['make_broadcast_pptx', 'make_broadcast_pptx_bytes', 'make_meeting_pptx', 'make_meeting_pptx_bytes']) {
      const snap = tools.find((t) => t.name === name)!.inputSchema.properties!.snapshot as { properties: Record<string, { description?: string }> };
      expect(snap.properties.opinions.description, name).toContain('from(낸 사람)은 역할만 적고 실명은 적지 않는다');
    }
  });

  it('listTools 의 design enum 은 덱 도구 8개 모두 editorial·consulting 둘뿐이고 숨김 이름이 스키마 글에 없다', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    await client.close();
    const withDesign = tools.filter((t) => t.inputSchema.properties?.design);
    expect(withDesign.map((t) => t.name).sort()).toEqual([...DESIGN_TOOLS].sort());
    for (const t of withDesign) {
      const d = t.inputSchema.properties!.design as { enum?: string[] };
      expect(d.enum, t.name).toEqual([...DRAWN_DEFAULT_IDS]);
      const json = JSON.stringify(d);
      for (const id of HIDDEN) expect(json.includes(`"${id}"`), `${t.name} ${id}`).toBe(false);
    }
  });

  // 운영(웹 /api/mcp)은 설치본 의존성을 깔지 않아 office.mjs 가 루트 zod(4)·루트 SDK 로 돈다 — zod 4 는 JSON 스키마를 만들 때 catch 함수를 ctx 없이 불러 본다
  it('루트 zod 4·루트 SDK 에서도 tools/list 가 되고 enum 은 보이는 둘 — catch 함수는 ctx 없이 불려도 던지지 않는다', async () => {
    let design: unknown;
    registerOffice({
      registerTool(name: string, cfg: { inputSchema?: Record<string, unknown> }) {
        if (name === 'make_tbm_pptx_bytes') design = cfg.inputSchema?.design;
      },
    });
    const catchValue = (design as { _def: { innerType: { _def: { catchValue: (ctx?: unknown) => unknown } } } })._def.innerType._def.catchValue;
    expect(() => catchValue(undefined)).not.toThrow();
    expect(catchValue({ input: 'quiet', error: null })).toBe('quiet');
    const { z } = await import('zod');
    expect(typeof z.toJSONSchema, '루트 zod 는 4 판').toBe('function');
    const sdk = sdkAt('package.json');
    const [{ McpServer }, { Client }, { InMemoryTransport }] = await Promise.all([sdk('server/mcp.js'), sdk('client/index.js'), sdk('inMemory.js')]);
    const server = new McpServer({ name: 'zod4', version: '0.0.0' });
    // 의견 칸 설명 — office.mjs 와 같은 모양(z.array(z.record).max().optional().describe())이 zod 4 에서도 JSON 스키마 설명으로 나온다
    const OPINION_NOTE = 'from(낸 사람)은 역할만 적고 실명은 적지 않는다';
    const opinions = z.array(z.record(z.string().max(100), z.any())).max(1000).optional().describe(`근로자 의견 — ${OPINION_NOTE}`);
    server.registerTool('t', { description: 't', inputSchema: { design: z.enum([...DRAWN_DEFAULT_IDS]).catch(catchValue as never).optional(), opinions } }, async (a: { design?: unknown }) => ({ content: [{ type: 'text', text: JSON.stringify(a.design) }] }));
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'zod4', version: '0.0.0' });
    await Promise.all([server.connect(a), client.connect(b)]);
    const { tools } = await client.listTools();
    expect((tools[0].inputSchema.properties.design as { enum?: string[] }).enum).toEqual([...DRAWN_DEFAULT_IDS]);
    expect((tools[0].inputSchema.properties.opinions as { description?: string }).description).toContain(OPINION_NOTE);
    const r = await client.callTool({ name: 't', arguments: { design: 'quiet' } });
    expect(r.content[0].text).toBe('"quiet"');
    await client.close();
  });

  it('실제 서버로 부르면 숨김 이름은 그대로 만들고 · 없는 이름·문자열 아닌 값은 입력 오류(보이는 둘만 안내)', async () => {
    const client = await connect();
    const call = async (design: unknown) => {
      const r = await client.callTool({ name: 'make_tbm_pptx_bytes', arguments: { snapshot: TBM, design } });
      return { isError: r.isError, body: r.content[0].text };
    };
    for (const id of [...HIDDEN, ...DRAWN_DEFAULT_IDS]) {
      const r = await call(id);
      expect(JSON.parse(r.body).ok, `${id} ${r.body.slice(0, 200)}`).toBe(true);
    }
    for (const bad of ['neon', 'safety', { toString: 0 }, 7, ['quiet']]) {
      const r = await call(bad);
      const label = JSON.stringify(bad);
      expect(r.body, label).not.toMatch(/INTERNAL|엔진 내부 오류|Invalid enum|Invalid input/);
      const o = JSON.parse(r.body);
      expect(o.ok, label).toBe(false);
      expect(o.code, label).toBe('INVALID_ARGS');
      expect(o.error ?? o.message, label).toContain('editorial·consulting');
      for (const id of HIDDEN) expect(r.body.includes(id), `${label} ${id}`).toBe(false);
    }
    await client.close();
  });

  it('엔진 입구 — 덱 4종·getDeckDesign·designsFor 오류 글은 보이는 둘만, 문자열 아닌 값도 INVALID_ARGS(던지지 않음)', async () => {
    const { meetingPre, meetingFinal, tbm, education } = await import('./office-pptx-decks.fixture');
    const L = office.DEFAULT_LIMITS;
    const calls: [string, (design: unknown) => Promise<{ ok: boolean; code?: string; message?: string }>][] = [
      ['meeting', (design) => office.makeMeetingPptx(meetingPre(), { kind: 'pre', design, limits: L } as never) as never],
      ['final', (design) => office.makeMeetingPptx(meetingFinal(), { kind: 'final', design, limits: L } as never) as never],
      ['broadcast', (design) => office.makeBroadcastPptx(meetingFinal(), { design, limits: L } as never) as never],
      ['tbm', (design) => office.makeTbmPptx(tbm(), { design, limits: L } as never) as never],
      ['education', (design) => office.makeEducationPptx(education(), { design, limits: L } as never) as never],
    ];
    for (const [deck, run] of calls)
      for (const bad of ['neon', { toString: 0 }, Object.create(null), Symbol('x')]) {
        const r = await run(bad);
        const label = `${deck} ${typeof bad}`;
        expect(r.ok, label).toBe(false);
        expect(r.code, `${label} ${r.message}`).toBe('INVALID_ARGS');
        expect(r.message, label).toContain('design 은 editorial·consulting 중 하나');
        for (const id of HIDDEN) expect(r.message!.includes(id), `${label} ${id}`).toBe(false);
      }
    for (const bad of ['neon', { toString: 0 }]) {
      expect(() => getDeckDesign(bad as never)).toThrow(/editorial·consulting 중 하나/);
      let msg = '';
      try {
        getDeckDesign(bad as never);
      } catch (e) {
        msg = (e as Error).message;
      }
      for (const id of HIDDEN) expect(msg.includes(id), id).toBe(false);
      const fit = designsFor(finalSnapshotForDesign(), [bad as never])[0];
      expect(fit.ok).toBe(false);
      expect(fit.reason).toContain('editorial·consulting');
      for (const id of HIDDEN) expect(fit.reason.includes(id), id).toBe(false);
    }
  });
});
