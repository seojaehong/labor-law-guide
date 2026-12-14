import { describe, expect, it, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import { RETENTION } from '@/lib/privacy-retention';
import { retentionPlan } from '@/lib/retention';
import { GET } from '@/app/api/cron/retention/route';

const NOW = new Date('2026-11-05T00:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe('처리방침 보유기간 = 삭제 작업', () => {
  const plan = retentionPlan(NOW);

  it('표에 테이블이 적힌 항목은 전부 삭제 계획에 같은 일수로 있다', () => {
    for (const r of RETENTION) {
      if (!r.table) continue;
      for (const table of r.table.split('·')) {
        const steps = plan.filter((p) => p.table === table);
        expect(steps.length, table).toBeGreaterThan(0);
        for (const s of steps) expect(s.before, table).toBe(daysAgo(r.days));
      }
    }
  });

  it('운영 통계 외의 테이블은 방침에 모두 있다', () => {
    const listed = RETENTION.flatMap((r) => (r.table ? r.table.split('·') : []));
    for (const p of plan.filter((p) => p.table !== 'tool_usage_events')) expect(listed, p.table).toContain(p.table);
  });

  it('도구 운영 통계는 180일이 지난 시각부터 삭제한다', () => {
    expect(plan.filter((p) => p.table === 'tool_usage_events')).toEqual([
      { table: 'tool_usage_events', column: 'created_at', before: daysAgo(180) },
    ]);
  });

  it('구독은 해지자와 인증 안 한 신청만 지운다(구독 중인 사람은 남는다)', () => {
    const subs = plan.filter((p) => p.table === 'subscribers');
    expect(subs.map((s) => [s.column, s.status])).toEqual([['unsubscribed_at', 'unsubscribed'], ['created_at', 'pending']]);
  });

  it('vercel.json 에 매일 크론이 있다', () => {
    const v = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
    expect(v.crons).toContainEqual({ path: '/api/cron/retention', schedule: expect.stringMatching(/^\d+ \d+ \* \* \*$/) });
  });
});

describe('삭제 크론 인증', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('CRON_SECRET 이 없으면 503', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('CRON_SECRET', undefined);
    const res = await GET(new Request('https://yellowenvelope.kr/api/cron/retention'));
    expect(res.status).toBe(503);
    expect(log).toHaveBeenCalledWith('[retention] missing CRON_SECRET');
  });

  it('reports a missing service role only after authentication', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('CRON_SECRET', 'synthetic');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:1');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'synthetic-anon');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', undefined);
    const res = await GET(new Request('http://localhost/api/cron/retention', { headers: { authorization: 'Bearer synthetic' } }));
    expect(res.status).toBe(503);
    expect(log).toHaveBeenCalledWith('[retention] missing SUPABASE_SERVICE_ROLE_KEY');
    expect(await res.json()).toEqual({ error: 'retention disabled' });
  });

  it('틀린 토큰이면 401', async () => {
    vi.stubEnv('CRON_SECRET', 'right');
    const res = await GET(new Request('https://yellowenvelope.kr/api/cron/retention', { headers: { authorization: 'Bearer wrong' } }));
    expect(res.status).toBe(401);
  });
});

describe('비슷한 질문 묶음 보유기간', () => {
  const plan = retentionPlan(NOW);
  it('같은 사람 두 번 세지 않기 기록은 90일, 묶음은 마지막 질문 후 1년', () => {
    expect(plan.filter((p) => p.table === 'question_cluster_hits')).toEqual([
      { table: 'question_cluster_hits', column: 'created_at', before: daysAgo(90) },
    ]);
    expect(plan.filter((p) => p.table === 'question_clusters')).toEqual([
      { table: 'question_clusters', column: 'last_asked_at', before: daysAgo(365) },
    ]);
  });
  it('처리방침 표에 두 기록이 적혀 있다', () => {
    const tables = RETENTION.flatMap((r) => (r.table ? r.table.split('·') : []));
    expect(tables).toEqual(expect.arrayContaining(['question_clusters', 'question_cluster_hits']));
  });
});
