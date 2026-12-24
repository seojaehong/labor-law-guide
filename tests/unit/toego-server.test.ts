// 퇴고 서버 점검 — 비공개 팩을 서버에서만 읽고, 응답에는 걸린 글자·고칠 말·규칙 이름이 실리지 않는다.
// 비공개 팩 대신 범용 팩을 복사해 이름을 바꾸고 private 표시를 지운 합성 팩을 쓴다(폴더 팩처럼 비공개로 봐야 한다).
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adoptPackSet, GENERIC_PACK, LEGAL_AI_PACK } from '../../tools/k-labor/lib/prose/check.mjs';
import {
  mergeSections, parsePackBundle, resetServerPackCache, runServerCheck, SERVER_TEXT_MAX, serverPackConfig, serverPackEnabled, serverPackSet,
} from '../../src/lib/toego/server-pack';

const SAMPLE = '잠재력을 잠금 해제한다. 이는 협업의 중요성을 강조한다.';

function syntheticPack() {
  const p = structuredClone(GENERIC_PACK) as Record<string, unknown>;
  p.pack = 'synthetic-private';
  delete p.private;
  delete p.yield;
  return p;
}
const bundleBytes = (packs: unknown) => new TextEncoder().encode(JSON.stringify(packs));
const sha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

type Hit = Record<string, unknown>;
const hitsOf = (part: unknown) => ((part as { hits?: Hit[] }).hits ?? []);

describe('adoptPackSet — 메모리 팩을 폴더 팩처럼 들인다', () => {
  it('private 표시가 없으면 비공개로 보고 범용 팩과 이름이 같으면 받지 않는다', () => {
    const set = adoptPackSet([syntheticPack(), structuredClone(GENERIC_PACK), structuredClone(LEGAL_AI_PACK)]);
    // 내장 팩 둘(범용·법률 글 AI)이 폴더 경로처럼 앞에 온다
    expect(set.packs.map((p: { pack: string }) => p.pack)).toEqual([GENERIC_PACK.pack, LEGAL_AI_PACK.pack, 'synthetic-private']);
    expect(set.skipped).toEqual([]);
    expect(Object.isFrozen(set.packs[2])).toBe(true);
  });

  it('범용 팩 이름을 쓴 다른 팩은 PACK_DUP, 객체가 아니면 PACK_UNREADABLE', () => {
    const fake = { ...syntheticPack(), pack: GENERIC_PACK.pack };
    const fakeLegal = { ...syntheticPack(), pack: LEGAL_AI_PACK.pack };
    expect(adoptPackSet([fakeLegal]).skipped.map((s) => s.code)).toEqual(['PACK_DUP']);
    expect(adoptPackSet([fake, 'x']).skipped.map((s) => s.code)).toEqual(['PACK_DUP', 'PACK_UNREADABLE']);
    expect(adoptPackSet([]).skipped.map((s) => s.code)).toEqual(['PACK_DIR_EMPTY']);
  });
});

describe('runServerCheck — brief 만 낸다', () => {
  const prev = process.env.PROSE_ALLOW_FULL;
  afterEach(() => {
    if (prev === undefined) delete process.env.PROSE_ALLOW_FULL;
    else process.env.PROSE_ALLOW_FULL = prev;
  });

  it('비공개 팩의 문체·의미범주·AI 수사가 돌고, 걸린 글자·고칠 말·규칙 이름은 없다(PROSE_ALLOW_FULL=1 이어도)', () => {
    process.env.PROSE_ALLOW_FULL = '1';
    const set = adoptPackSet([syntheticPack()]);
    const r = runServerCheck({ text: SAMPLE, genre: 'general' }, set) as Record<string, unknown>;
    expect(r.ok).toBe(true);
    const prose = hitsOf(r.prose);
    expect(prose.length).toBeGreaterThan(0);
    for (const h of [...prose, ...hitsOf(r.semantic), ...hitsOf(r.rhetoric)]) {
      for (const k of ['word', 'fix', 'rule', 'frag', 'tag', 'start', 'end']) expect(h, k).not.toHaveProperty(k);
      expect(typeof h.line).toBe('number');
    }
    expect(r.semantic).toMatchObject({ ok: true, count: 1 });
    expect(r.rhetoric).toMatchObject({ ok: true, counts: { A: 0, B: 1 } });
    expect(JSON.stringify(r)).not.toContain('synthetic-private');
    expect(r).not.toHaveProperty('norms');
  });

  it('비공개 팩이 없으면 의미범주·AI 수사는 incomplete 로 알린다', () => {
    const r = runServerCheck({ text: SAMPLE }, adoptPackSet([{ pack: 'empty-private', version: '1', rules: [] }])) as Record<string, unknown>;
    expect(r.semantic).toMatchObject({ ok: false, incomplete: true, code: 'NO_PRIVATE_PACK' });
  });

  it('빈 글·10만 자 초과·모르는 장르·주민번호 모양은 점검하지 않는다', () => {
    const set = adoptPackSet([syntheticPack()]);
    expect(runServerCheck({ text: '' }, set)).toMatchObject({ ok: false, reason: '빈 글' });
    expect(runServerCheck({ text: '가'.repeat(SERVER_TEXT_MAX + 1) }, set)).toMatchObject({ ok: false, reason: '10만 자 초과' });
    expect(runServerCheck({ text: SAMPLE, genre: 'deck' }, set)).toEqual({ ok: false, error: 'INVALID_ARGS' });
    const stop = runServerCheck({ text: '첫 줄\n번호 900101-1234567' }, set) as Record<string, unknown>;
    expect(stop).toMatchObject({ ok: false, rrnLines: [2] });
    expect(JSON.stringify(stop)).not.toContain('1234567');
  });
});

describe('실행 상한', () => {
  it('정규식이 느려지는 글은 상한에서 끊고 「걸린 곳 없음」으로 답하지 않는다', () => {
    const p = { pack: 'slow-private', rules: [{ id: 's', re: '(?:가+)+나', grade: 'B', reason: 'r' }] };
    const t0 = Date.now();
    expect(runServerCheck({ text: '가'.repeat(60) }, adoptPackSet([p]), 200)).toEqual({ ok: false, error: 'CHECK_TIMEOUT', reason: '시간 초과' });
    expect(Date.now() - t0).toBeLessThan(5_000);
  });
});

describe('팩 묶음 읽기 — 해시가 맞을 때만', () => {
  it('배열과 { packs } 두 모양을 받고, 해시가 다르면 쓰지 않는다', () => {
    const bytes = bundleBytes([syntheticPack()]);
    expect(parsePackBundle(bytes, sha(bytes))).toHaveProperty('set');
    const wrapped = bundleBytes({ packs: [syntheticPack()] });
    expect(parsePackBundle(wrapped, sha(wrapped))).toHaveProperty('set');
    expect(parsePackBundle(bytes, '0'.repeat(64))).toEqual({ error: 'PACK_HASH_MISMATCH' });
    const bad = new TextEncoder().encode('{');
    expect(parsePackBundle(bad, sha(bad))).toEqual({ error: 'PACK_UNREADABLE' });
    const empty = bundleBytes([]);
    expect(parsePackBundle(empty, sha(empty))).toEqual({ error: 'PACK_EMPTY' });
    // 공개 팩만 있거나, 공개 팩이 비공개 팩의 빠진 절을 가리는 묶음
    const noRules = syntheticPack(); delete noRules.rules;
    for (const list of [[structuredClone(GENERIC_PACK)], [structuredClone(GENERIC_PACK), noRules]]) {
      const b = bundleBytes(list);
      expect(parsePackBundle(b, sha(b))).toEqual({ error: 'PACK_INCOMPLETE' });
    }
    const broken = syntheticPack(); broken.rules = [{ id: 'x', re: '(', grade: 'B', reason: 'r' }];
    const bb = bundleBytes([broken]);
    expect(parsePackBundle(bb, sha(bb))).toEqual({ error: 'PACK_INVALID' });
    for (const k of ['rules', 'semantic', 'rhetoric']) {
      const p = syntheticPack(); delete p[k];
      const b = bundleBytes([p]);
      expect(parsePackBundle(b, sha(b)), k).toEqual({ error: 'PACK_INCOMPLETE' });
    }
  });

  beforeEach(() => resetServerPackCache());

  it('한 번 읽고 캐시한다 — 동시에 불러도 한 번, 읽기가 실패하면 null 이고 다음에 다시 읽는다', async () => {
    const bytes = bundleBytes([syntheticPack()]);
    const read = vi.fn(async () => bytes);
    const source = { sha256: sha(bytes), read };
    const [a, b] = await Promise.all([serverPackSet(source), serverPackSet(source)]);
    expect(a).not.toBeNull();
    expect(a).toBe(b);
    await serverPackSet(source);
    expect(read).toHaveBeenCalledTimes(1);

    resetServerPackCache();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = { sha256: source.sha256, read: vi.fn(async () => { throw new Error('PACK_FETCH_403'); }) };
    expect(await serverPackSet(failing)).toBeNull();
    expect(err.mock.calls.flat().join(' ')).not.toContain('synthetic');
    err.mockRestore();
  });
});

describe('설정 — 하나라도 없으면 꺼진다', () => {
  const full = {
    TOEGO_SERVER_PACK: '1', TOEGO_PACK_BUCKET: 'toego-pack-test', TOEGO_PACK_ROLE_ARN: 'arn:aws:iam::000000000000:role/test',
    TOEGO_PACK_SHA256: 'a'.repeat(64),
  };
  beforeEach(() => resetServerPackCache());

  it('스위치·버킷·역할·해시가 모두 있어야 켜진다', () => {
    expect(serverPackEnabled({})).toBe(false);
    expect(serverPackEnabled(full)).toBe(true);
    for (const k of Object.keys(full)) expect(serverPackEnabled({ ...full, [k]: undefined }), k).toBe(false);
    expect(serverPackEnabled({ ...full, TOEGO_SERVER_PACK: 'true' })).toBe(false);
    expect(serverPackEnabled({ ...full, TOEGO_PACK_SHA256: 'xyz' })).toBe(false);
    for (const bad of [{ TOEGO_PACK_BUCKET: 'Bad.Bucket' }, { TOEGO_PACK_REGION: 'seoul' }, { TOEGO_PACK_KEY: '../x.json' }, { TOEGO_PACK_KEY: 'x..json' }, { TOEGO_PACK_ROLE_ARN: 'role' }]) {
      expect(serverPackEnabled({ ...full, ...bad }), JSON.stringify(bad)).toBe(false);
    }
    expect(serverPackConfig({})).toBeNull();
    expect(serverPackConfig(full)).not.toBeNull();
  });
});

describe('공개 절과 비공개 팩 절 합치기', () => {
  const part = (hits: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({ ok: true, hits, notes: [], ...extra });

  it('비공개 팩이 놓친 줄은 공개 절 걸림을 더하고, 같은 줄은 한 번만 센다', () => {
    const priv = part([{ line: 1, grade: 'B' }], { counts: { A: 0, B: 1 } });
    const pub = part([{ line: 1, grade: 'B' }, { line: 3, grade: 'B' }], { counts: { A: 0, B: 2 } });
    const m = mergeSections(priv, pub);
    expect(m.hits.map((h) => h.line)).toEqual([1, 3]);
    expect(m.counts).toEqual({ A: 0, B: 2 });
  });

  it('한 줄에서 걸림이 많은 쪽, 같으면 A 가 많은 쪽을 쓴다 — 의미범주 count 도 다시 센다', () => {
    const m = mergeSections(part([{ line: 2, grade: 'B' }], { counts: { A: 0, B: 1 } }), part([{ line: 2, grade: 'A' }], { counts: { A: 1, B: 0 } }));
    expect(m.hits).toEqual([{ line: 2, grade: 'A' }]);
    expect(m.counts).toEqual({ A: 1, B: 0 });
    const s = mergeSections(part([{ line: 1 }], { count: 1 }), part([{ line: 1 }, { line: 1 }, { line: 4 }], { count: 3 }));
    expect(s.count).toBe(3);
  });

  it('비공개 팩 절이 실패하면 그 실패를 그대로 낸다(공개 절만으로 통과처럼 보이지 않게)', () => {
    const fail = { ok: false, hits: [], notes: [], incomplete: true, code: 'NO_PRIVATE_PACK' };
    expect(mergeSections(fail, part([{ line: 1 }]))).toBe(fail);
  });

  it('잘렸으면 두 결과 중 큰 수를 아래 한도로 둔다', () => {
    const m = mergeSections(part([{ line: 1, grade: 'A' }], { counts: { A: 700, B: 0 }, truncated: true }), part([], { counts: { A: 0, B: 0 } }));
    expect(m.truncated).toBe(true);
    expect(m.counts).toEqual({ A: 700, B: 0 });
  });

  it('비공개 팩 절이 공개 예문을 놓쳐도 서버 점검은 공개 절 걸림을 더해 낸다', () => {
    // 의미범주·AI 수사 식을 아무것도 잡지 않게 바꾼 비공개 팩 — 지금 운영 팩처럼 공개 예문을 놓친다
    const p = syntheticPack() as { semantic: { re: Record<string, string[]> }; rhetoric: { rules: { re: string }[] } };
    p.semantic.re.potential = ['(?!x)x', ''];
    p.rhetoric.rules = p.rhetoric.rules.map((r) => ({ ...r, re: '(?!x)x' }));
    const set = adoptPackSet([p]);
    const r = runServerCheck({ text: SAMPLE, genre: 'general' }, set) as Record<string, unknown>;
    expect(r.semantic).toMatchObject({ ok: true, count: 1 });
    expect(r.rhetoric).toMatchObject({ ok: true, counts: { A: 0, B: 1 } });
    expect(hitsOf(r.semantic)[0]).toMatchObject({ line: 1 });
  });

  it('공개 예문 「잠재력을 잠금 해제」「중요성을 강조」는 서버 점검에서도 잡히고, 같은 절을 가진 팩과 겹쳐도 한 번만 센다', () => {
    const r = runServerCheck({ text: SAMPLE, genre: 'general' }, adoptPackSet([syntheticPack()])) as Record<string, unknown>;
    expect(r.semantic).toMatchObject({ ok: true, count: 1 });
    expect(r.rhetoric).toMatchObject({ ok: true, counts: { A: 0, B: 1 } });
  });
});
