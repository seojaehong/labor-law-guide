// 퇴고 법률 글 AI 팩(lib/prose/legal-ai-pack.json) — 관용구 묶음·줄표 올리기(escalate), 구조 알림(checks.structure).
// 예문은 모두 지어낸 합성 글이다(tests/fixtures/prose/legal-ai). 실제 사건 글·비공개 팩 규칙 없음.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, checkProse, compilePack, GENERIC_PACK, LEGAL_AI_PACK, validatePack } from '../../tools/k-labor/lib/prose/check.mjs';

const AI = fs.readFileSync('tests/fixtures/prose/legal-ai/ai-answer.txt', 'utf8');
const HUMAN = fs.readFileSync('tests/fixtures/prose/legal-ai/human-answer.txt', 'utf8');
type Hit = { rule?: string; grade: string; word?: string; pack?: string };
const run = (text: string, genre = 'legal', packs: object[] = [...BUILTIN_PACKS]) =>
  checkProse(text, { packs, genre, allowFull: true, detail: 'full' }) as { counts: { A: number; B: number }; hits: Hit[]; notes: { kind: string; text: string }[]; incomplete?: boolean };
const kinds = (r: { notes: { kind: string }[] }) => r.notes.map((n) => n.kind).sort();
const mine = (r: { hits: Hit[] }) => r.hits.filter((h) => h.pack === 'legal-ai');

describe('법률 글 AI 팩 모양', () => {
  it('검증·컴파일 오류 0, 물러서는 공개 팩, 묶어 둔 팩은 범용·법률 글 AI 순서', () => {
    expect(validatePack(LEGAL_AI_PACK)).toEqual([]);
    expect(compilePack(LEGAL_AI_PACK).errors).toBeUndefined();
    expect(LEGAL_AI_PACK).toMatchObject({ pack: 'legal-ai', private: false, yield: true });
    expect(BUILTIN_PACKS).toEqual([GENERIC_PACK, LEGAL_AI_PACK]);
  });

  it('관용구·줄표 규칙은 전부 B 이고 묶음이 있다 — A 는 문턱을 넘을 때만', () => {
    const own = LEGAL_AI_PACK.rules.filter((r: { id: string }) => r.id.startsWith('kl-AI-'));
    expect(own.length).toBe(11);
    for (const r of own) {
      expect(r.grade, r.id).toBe('B');
      expect(['idiom', 'dash'], r.id).toContain(r.group);
    }
  });

  // 공개 팩에는 공개 저장소·공개 말뭉치에서 나온 규칙만 싣는다. 업무 문서에서 나온 규칙은 비공개 팩(PROSE_PACK_DIR) 몫이다.
  it('공개 팩 규칙은 모두 공개 출처다 — 범용은 im-not-ai(gen-), 법률 글 AI 는 공개 말뭉치(kl-AI-)', () => {
    for (const r of GENERIC_PACK.rules) expect(r.id).toMatch(/^gen-(?:AST|L|X|INJ|SM|ISS|WEB)-\d+/);
    expect(GENERIC_PACK.license).toContain('im-not-ai');
    for (const r of LEGAL_AI_PACK.rules) {
      expect(r.id).toMatch(/^kl-AI-\d{2}$/);
      expect(r.src, r.id).toBe('public-corpus');
    }
  });

  it('깨진 묶음 올리기·구조 알림은 고정 코드로 막는다', () => {
    const p = (o: object) => validatePack({ pack: 'x', rules: [], ...o }).map((e) => e.code);
    expect(p({ escalate: [{ group: 'g', min: 1, brief: 'b' }] })).toEqual(['ESCALATE']);
    expect(p({ escalate: [{ group: 'g', min: 3 }] })).toEqual(['ESCALATE']);
    expect(p({ checks: { structure: { rhythm: { minSents: 3 } } } })).toEqual(['CHECK_STRUCTURE']);
    expect(p({ checks: { structure: { openers: { minParas: 3, minChars: 3, ratio: 0.5, brief: 'b' } } } })).toEqual(['CHECK_STRUCTURE']);
    expect(validatePack({ pack: 'x', rules: [{ id: 'a', re: 'a', grade: 'B', reason: 'r', group: '' }] }).map((e) => e.code)).toEqual(['RULE_GROUP']);
  });
});

describe('합성 답변서 — AI 티를 낸 글은 걸리고 사람이 쓴 꼴은 걸리지 않는다', () => {
  it('AI 꼴(legal) — 관용구 8·줄표 4가 A 로 오르고 구조 알림 셋과 나열 밀도 알림이 붙는다', () => {
    const r = run(AI);
    expect(r.incomplete).toBeUndefined();
    expect(r.counts).toEqual({ A: 12, B: 0 });
    expect(mine(r).filter((h) => h.rule === 'kl-AI-20')).toHaveLength(4);
    expect(kinds(r)).toEqual(['density', 'escalate', 'escalate', 'structure.openers', 'structure.paras', 'structure.rhythm']);
  });

  it('같은 글이라도 법률이 아닌 장르는 B 로 두고 올리지 않는다(줄표는 밀도 알림)', () => {
    const r = run(AI, 'general');
    expect(r.counts).toEqual({ A: 0, B: 12 });
    expect(kinds(r)).not.toContain('escalate');
    expect(kinds(r).filter((k) => k === 'density')).toHaveLength(2);
  });

  it('AI 꼴이 덜 드러난 글 — 줄표 2(B, 문턱 3 아래)와 나열 밀도 알림만 잡는다(관용구 규칙의 한계)', () => {
    const r = run(fs.readFileSync('tests/fixtures/prose/legal-ai/ai-answer-subtle.txt', 'utf8'));
    expect(r.counts).toEqual({ A: 0, B: 2 });
    expect(mine(r).map((h) => h.rule)).toEqual(['kl-AI-20', 'kl-AI-20']);
    expect(kinds(r)).toEqual(['density']);
  });

  it('사람 꼴(legal) — 걸림도 알림도 없다', () => {
    const r = run(HUMAN);
    expect(r.counts).toEqual({ A: 0, B: 0 });
    expect(r.notes).toEqual([]);
  });

  it('판결·회신에 흔한 말은 걸지 않는다(사람 글 빈도로 뺀 후보)', () => {
    const text = [
      '위 인정사실을 종합적으로 고려하여 판단하면, 이 사건 해고는 정당하다 할 것이다.',
      '따라서 원고의 청구는 이유 없다고 볼 수 있다.',
      '이는 근로기준법 제23조에서 말하는 정당한 이유라고 할 수 있다.',
      '근로자가 아니라 사업주가 부담한다.',
    ].join('\n');
    expect(mine(run(text))).toEqual([]);
  });

  it('줄표 — 표 칸·목차 쪽 번호·글자 깨짐은 세지 않는다', () => {
    const text = ['| 항목 | 금액 |', '| 상여 | — |', '- 제1조(목적) [필수] — 7', 'L— O L—', '요건을 갖추었습니다 — 다만 기간이 짧습니다.'].join('\n');
    const r = mine(run(text));
    expect(r.map((h) => h.rule)).toEqual(['kl-AI-20']);
  });
});

describe('묶음 올리기(escalate)', () => {
  const pack = (min = 3) => ({
    pack: 'g', escalate: [{ group: 'x', min, genres: ['legal'], brief: '몰림', msg: '%d회' }],
    rules: [{ id: 'g-1', re: '모래', grade: 'B', reason: 'r', group: 'x' }, { id: 'g-2', re: '바람', grade: 'B', reason: 'r' }],
  });
  it('문턱 아래면 B, 문턱이면 묶음 걸림만 A(묶음 밖 걸림은 B 그대로) — 세는 수와 알림이 맞다', () => {
    expect(run('모래 모래 바람', 'legal', [pack()]).counts).toEqual({ A: 0, B: 3 });
    const r = run('모래 모래 모래 바람', 'legal', [pack()]);
    expect(r.counts).toEqual({ A: 3, B: 1 });
    expect(r.hits.map((h) => h.grade)).toEqual(['A', 'A', 'A', 'B']);
    expect(r.notes).toEqual([{ kind: 'escalate', text: '3회' }]);
  });

  it('상한으로 잘려도 세는 수는 모두 옮긴다', () => {
    const r = checkProse('모래 '.repeat(30), { packs: [pack()], genre: 'legal', cap: 5 });
    expect(r.counts).toEqual({ A: 30, B: 0 });
    expect(r.hits).toHaveLength(5);
    expect(r.truncated).toBe(true);
  });

  it('brief 면 알림도 짧은 글만', () => {
    const r = checkProse('모래 모래 모래', { packs: [pack()], genre: 'legal', detail: 'brief' });
    expect(r.notes).toEqual([{ kind: 'escalate', text: '몰림 3회' }]);
    expect(JSON.stringify(r)).not.toContain('모래');
  });

  it('비공개 팩이 같은 자리를 잡으면 법률 글 AI 걸림은 싣지도 세지도 않는다(물러서기)', () => {
    const priv = { pack: 'p', private: true, rules: [{ id: 'p-1', re: '핵심은', grade: 'A', reason: 'r' }] };
    const r = checkProse('이 사건의 핵심은 해고의 정당성입니다.', { packs: [...BUILTIN_PACKS, priv], genre: 'legal', allowFull: true });
    expect(r.counts).toEqual({ A: 1, B: 0 });
    expect(r.hits[0]).toMatchObject({ pack: 'p' });
  });
});

describe('묶음 올리기와 상한(261221 검수)', () => {
  it('앞줄의 B 걸림 때문에 A 로 올라갈 걸림이 먼저 잘리지 않는다', () => {
    const text = ['갑 — 을이다.', '병 — 정이다.', ...Array.from({ length: 998 }, (_, i) => `${i}번 쟁점의 핵심은 정당성입니다.`)].join('\n');
    const r = checkProse(text, { packs: [LEGAL_AI_PACK], genre: 'legal', allowFull: true });
    expect(r.counts.A).toBe(998);
    expect(r.hits).toHaveLength(500);
    expect(r.hits.every((h: { grade: string }) => h.grade === 'A')).toBe(true);
  });
});
