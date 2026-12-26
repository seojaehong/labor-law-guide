// 근로계약서 작성을 끝낸 기록 — 처음·다시 표시, 용도 답, 받는 주소, 화면 문구, 처리방침.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from '@/app/api/tools/contract-write/usage/route';
import { CARD_COPY } from '@/app/tools/contract-write/cardState';
import { FINISH_COPY } from '@/app/tools/contract-write/FinishQuestion';
import { FINISH_KEY, isFinishEvent, markFinish, recordFinish } from '@/lib/contract-write/finish';
import { bannedHits, RESULT_BANNED, SERVICE_BANNED } from '@/lib/tool-kit/banned';

const io = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), abortSignal: vi.fn() }));
vi.mock('@/lib/supabase-server', () => ({ supabaseAdmin: { from: io.from } }));

const src = (f: string) => readFileSync(resolve(__dirname, '../..', f), 'utf8');

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('처음·다시 표시', () => {
  const data = new Map<string, string>();
  const at = (iso: string) => vi.setSystemTime(new Date(iso));
  beforeEach(() => {
    data.clear();
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    });
  });

  it('한 브라우저에서 처음 한 번, 다른 날 다시 한 번만 센다', () => {
    at('2026-12-26T03:00:00Z');
    expect([markFinish(), markFinish(), markFinish()]).toEqual(['first', null, null]);
    at('2026-12-28T03:00:00Z');
    expect([markFinish(), markFinish()]).toEqual(['again', null]);
    at('2027-01-15T03:00:00Z');
    expect(markFinish()).toBeNull();
  });

  it('날짜는 한국 시각으로 가른다', () => {
    at('2026-12-26T14:59:00Z'); // 26일 23:59
    expect(markFinish()).toBe('first');
    at('2026-12-26T15:01:00Z'); // 27일 00:01
    expect(markFinish()).toBe('again');
  });

  it('브라우저에는 날짜나 다시 표시만 둔다', () => {
    at('2026-12-26T03:00:00Z');
    markFinish();
    expect([...data]).toEqual([[FINISH_KEY, '2026-12-26']]);
    at('2026-12-27T03:00:00Z');
    markFinish();
    expect([...data]).toEqual([[FINISH_KEY, 'again']]);
  });

  it.each([
    ['읽기가 막힘', { getItem: () => { throw new Error('blocked'); }, setItem: () => {} }],
    ['쓰기가 막힘', { getItem: () => null, setItem: () => { throw new Error('quota'); } }],
    ['써도 남지 않음', { getItem: () => null, setItem: () => {} }],
    ['저장소가 없음', undefined],
  ])('%s — 세지 않고 오류도 내지 않는다', (_name, storage) => {
    vi.stubGlobal('localStorage', storage);
    expect(markFinish()).toBeNull();
  });
});

it('이름 하나만 보내고 전송 실패는 새지 않는다', async () => {
  const fetch = vi.fn().mockRejectedValue(new Error('blocked'));
  vi.stubGlobal('fetch', fetch);
  expect(() => recordFinish('work')).not.toThrow();
  await Promise.resolve();
  expect(fetch.mock.calls[0][0]).toBe('/api/tools/contract-write/usage');
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ event: 'work' });
});

describe('POST /api/tools/contract-write/usage', () => {
  const post = (body: unknown, headers: Record<string, string> = {}) => POST(new Request('https://yellowenvelope.kr/api/tools/contract-write/usage', {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { host: 'yellowenvelope.kr', origin: 'https://yellowenvelope.kr', 'x-forwarded-for': '203.0.113.7', 'user-agent': 'fixture-agent', ...headers },
  }));
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    io.from.mockReset().mockReturnValue({ insert: io.insert });
    io.insert.mockReset().mockReturnValue({ abortSignal: io.abortSignal });
    io.abortSignal.mockReset().mockResolvedValue({ error: null });
  });

  it.each(['first', 'again', 'work', 'trial'])('%s 를 횟수로만 남긴다', async event => {
    expect((await post({ event, employeeName: '합성근로자', visitor: 'v-1' })).status).toBe(204);
    expect(io.from).toHaveBeenCalledWith('tool_usage_events');
    // 표에 가는 값 전체. 방문자·IP·입력값이 끼면 여기서 걸린다
    expect(io.insert.mock.calls).toEqual([[{
      tool_id: `contract-write-${event}`, path_kind: 'browser', result: 'ok', error_code: null,
      duration_ms: 0, created_at: expect.any(String),
    }]]);
    // 표의 tool_id 제약(20261205_tool_usage_events.sql)
    expect(io.insert.mock.calls[0][0].tool_id).toMatch(/^[a-z][a-z0-9_-]{0,79}$/);
  });

  it.each([[{ event: 'other' }], [{}], [{ event: ['first'] }], [null], ['{']])('모르는 요청 %# 은 남기지 않는다', async body => {
    expect((await post(body)).status).toBe(400);
    expect(io.insert).not.toHaveBeenCalled();
  });

  it.each(['https://example.com', 'null', ''])('다른 사이트(%s)에서 온 요청은 막는다', async origin => {
    expect((await post({ event: 'first' }, { origin })).status).toBe(403);
    expect(io.insert).not.toHaveBeenCalled();
  });

  it('미리보기에서는 받기만 하고 쓰지 않는다', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect((await post({ event: 'first' })).status).toBe(204);
    expect(io.insert).not.toHaveBeenCalled();
  });

  it('데이터베이스가 죽어도 오류로 번지지 않는다', async () => {
    io.abortSignal.mockRejectedValue(new Error('down'));
    expect((await post({ event: 'first' })).status).toBe(204);
  });

  it('정해진 이름만 받는다', () => {
    expect(['first', 'again', 'work', 'trial', 'constructor', 1, null].filter(isFinishEvent)).toEqual(['first', 'again', 'work', 'trial']);
  });
});

describe('화면과 처리방침', () => {
  const privacy = src('src/app/privacy/page.tsx').replace(/\s+/g, ' ');

  it('질문·공용 PC 문구에 금지어가 없고 글 입력칸이 없다', () => {
    const texts = [...Object.values(FINISH_COPY), CARD_COPY.sharedPc];
    expect(texts.flatMap((t) => bannedHits(t, [...SERVICE_BANNED, ...RESULT_BANNED]))).toEqual([]);
    expect(src('src/app/tools/contract-write/FinishQuestion.tsx')).not.toMatch(/<(input|textarea)/);
    expect(src('src/app/tools/contract-write/ContractWriteClient.tsx')).toContain('{CARD_COPY.sharedPc}');
  });

  it('처리방침이 끝낸 기록과 브라우저 표시를 적는다', () => {
    expect(privacy).toContain('근로계약서 작성 이용 기록');
    expect(privacy).toContain('파일을 처음 받은 날짜 또는 다른 날 다시 받았다는 표시');
    expect(privacy).toContain('Google로 보내지 않습니다');
  });

  it('처리방침의 퇴직금 근거 조회 항목이 실제로 보내는 칸과 맞다', () => {
    const html = src('public/tools/severance.html');
    const start = html.indexOf('const body = {', html.indexOf('async function loadContext'));
    const body = html.slice(start, html.indexOf('};', start)).replace(/\/\*[\s\S]*?\*\//g, '');
    const label: Record<string, string> = {
      startDate: '입사일', endDate: '퇴직일', serviceDays: '재직일수', avgWage: '1일 평균임금', ordinaryWage: '통상임금',
      weeklyHours: '1주 소정근로시간', severance: '퇴직금', paid: '미지급 여부', pensionType: '퇴직급여 제도',
    };
    // 칸이 늘거나 줄면 처리방침도 고치라고 알린다
    expect([...body.matchAll(/^\s+(\w+):/gm)].map((m) => m[1])).toEqual(Object.keys(label));
    const from = privacy.indexOf('퇴직금 계산기 근거 조회');
    const item = privacy.slice(from, privacy.indexOf('</li>', from));
    for (const word of Object.values(label)) expect(item).toContain(word);
  });
});
