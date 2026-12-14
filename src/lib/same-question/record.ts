/**
 * 「나랑 같은 질문을 한 사람들」 — /ai 질문을 비슷한 질문 묶음에 더하고 「나 말고 몇 명」을 센다.
 *
 * - 질문 원문은 저장하지 않는다. 이름·연락처 등을 지운 앞부분 120자만 묶음 대표로 남긴다(처음 한 번).
 * - 같은 사람을 두 번 세지 않으려고 방문자 키를 쓴다. 채팅 기록의 IP 해시와 이어 붙일 수 없게
 *   서버 비밀값을 섞어 한 번 더 해시한다. 이 기록은 90일 뒤 지운다(처리방침 2절).
 * - 묶음 판정은 임베딩 코사인 유사도. 챗 검색이 이미 만든 임베딩을 그대로 쓴다(유료 호출을 늘리지 않는다).
 * - 실패·지연은 답변을 막지 않는다. null 을 돌려주면 화면은 숫자 없이 자료만 보여 준다.
 */
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { redactQuestion } from './redact';

/**
 * 「같은 질문」으로 볼 코사인 유사도 하한. text-embedding-3-small 기준 잠정값.
 * 운영 질문으로 보정하기 전까지는 엄격하게 둔다 — 다른 질문을 같은 질문으로 세는 쪽이 더 나쁘다.
 */
export const SAME_QUESTION_MIN_SIMILARITY = 0.86;
const DEFAULT_TIMEOUT_MS = 800;

export type SameQuestionResult = { clusterId: number; askedCount: number; others: number };

export function visitorKey(ipHash: string): string {
  const salt = process.env.IP_HASH_SALT || 'yh-bok-default-salt';
  return crypto.createHash('sha256').update(`${salt}:same-question:${ipHash}`).digest('hex').slice(0, 32);
}

export async function recordSameQuestion(
  db: SupabaseClient,
  input: { embedding: number[] | null | undefined; question: string; ipHash: string },
  options: { timeoutMs?: number } = {},
): Promise<SameQuestionResult | null> {
  const label = redactQuestion(input.question);
  if (!input.embedding?.length || !input.ipHash || !label) return null;
  const call = (async () => {
    const { data, error } = await db.rpc('record_same_question', {
      query_embedding: input.embedding,
      question_label: label,
      visitor: visitorKey(input.ipHash),
      min_similarity: SAME_QUESTION_MIN_SIMILARITY,
    });
    if (error) {
      console.warn('[same-question] rpc error', String(error.message ?? '').slice(0, 120));
      return null;
    }
    const row = Array.isArray(data) ? data[0] : data;
    const askedCount = Number(row?.asked_count);
    const clusterId = Number(row?.cluster_id);
    if (!Number.isFinite(askedCount) || askedCount < 1 || !Number.isFinite(clusterId)) return null;
    return { clusterId, askedCount, others: askedCount - 1 };
  })().catch((err: unknown) => {
    console.warn('[same-question] failed', String((err as Error)?.message ?? '').slice(0, 120));
    return null;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  });
  try {
    return await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
