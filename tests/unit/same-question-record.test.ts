// 「나랑 같은 질문을 한 사람들」 — 질문을 묶음에 더하고 「나 말고 몇 명」을 돌려준다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordSameQuestion, SAME_QUESTION_MIN_SIMILARITY, visitorKey } from '@/lib/same-question/record';

const emb = Array.from({ length: 1536 }, (_, i) => (i % 7) / 7);
const fakeDb = (impl: (fn: string, args: Record<string, unknown>) => unknown) => {
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => impl(fn, args));
  return { db: { rpc } as never, rpc };
};

afterEach(() => vi.useRealTimers());

describe('recordSameQuestion', () => {
  it('지운 앞부분·방문자 키·기준 유사도로 RPC 를 한 번 부르고 나 말고 몇 명인지 돌려준다', async () => {
    const { db, rpc } = fakeDb(() => ({ data: [{ cluster_id: 7, asked_count: 5, is_new: false }], error: null }));
    const out = await recordSameQuestion(db, { embedding: emb, question: '김철수 과장이 010-1234-5678 연차 거부', ipHash: 'a'.repeat(32) });
    expect(out).toEqual({ clusterId: 7, askedCount: 5, others: 4 });
    expect(rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = rpc.mock.calls[0];
    expect(fn).toBe('record_same_question');
    expect(args.question_label).toBe('OOO 과장이 [연락처] 연차 거부');
    expect(args.min_similarity).toBe(SAME_QUESTION_MIN_SIMILARITY);
    expect(args.query_embedding).toBe(emb);
    // 채팅 기록의 IP 해시와 이어 붙일 수 없게 한 번 더 감싼다
    expect(args.visitor).toBe(visitorKey('a'.repeat(32)));
    expect(args.visitor).not.toBe('a'.repeat(32));
  });

  it('처음 나온 질문이면 나 말고 0명', async () => {
    const { db } = fakeDb(() => ({ data: [{ cluster_id: 1, asked_count: 1, is_new: true }], error: null }));
    expect(await recordSameQuestion(db, { embedding: emb, question: '연차', ipHash: 'b'.repeat(32) }))
      .toEqual({ clusterId: 1, askedCount: 1, others: 0 });
  });

  it('임베딩·IP 해시·질문이 없으면 저장하지 않는다', async () => {
    const { db, rpc } = fakeDb(() => ({ data: [], error: null }));
    expect(await recordSameQuestion(db, { embedding: null, question: '연차', ipHash: 'c'.repeat(32) })).toBeNull();
    expect(await recordSameQuestion(db, { embedding: emb, question: '연차', ipHash: '' })).toBeNull();
    expect(await recordSameQuestion(db, { embedding: emb, question: '   ', ipHash: 'c'.repeat(32) })).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('오류·빈 결과면 null 이고 던지지 않는다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await recordSameQuestion(fakeDb(() => ({ data: null, error: { message: 'x' } })).db, { embedding: emb, question: '연차', ipHash: 'd'.repeat(32) })).toBeNull();
    expect(await recordSameQuestion(fakeDb(() => ({ data: [], error: null })).db, { embedding: emb, question: '연차', ipHash: 'd'.repeat(32) })).toBeNull();
    expect(await recordSameQuestion(fakeDb(() => { throw new Error('boom'); }).db, { embedding: emb, question: '연차', ipHash: 'd'.repeat(32) })).toBeNull();
    warn.mockRestore();
  });

  it('늦으면 기다리지 않고 null', async () => {
    vi.useFakeTimers();
    const { db } = fakeDb(() => new Promise(() => {}));
    const p = recordSameQuestion(db, { embedding: emb, question: '연차', ipHash: 'e'.repeat(32) }, { timeoutMs: 50 });
    await vi.advanceTimersByTimeAsync(60);
    expect(await p).toBeNull();
  });
});
