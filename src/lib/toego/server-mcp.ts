// 원격 MCP(/api/mcp) 의 퇴고 서버 점검 도구 — 서버 팩이 켜졌을 때만 등록한다(src/lib/toego/server-pack.ts).
// 웹 버튼과 같은 함수(runServerCheck)로 돌고, 같은 brief 응답(줄·칸·등급·짧은 사유)만 준다. IP 당 하루 한도는 웹과 따로 센다.
import { z } from 'zod';
import { text } from '../../../tools/k-labor/lib/common.mjs';
import { MCP_DAILY_LIMIT, runServerCheck, SERVER_GENRES, serverPackSet, type ServerPackConfig } from './server-pack';

export const SERVER_TOEGO_TOOL = 'check_toego_ai';
// 원격 MCP 요청 전체가 64KB(request-boundary) — 한글 3바이트·JSON 여유를 빼면 2만 자
export const MCP_TEXT_MAX = 20_000;

type Registry = { registerTool: (name: string, config: unknown, handler: (a: { text: string; genre?: string }) => Promise<unknown>) => unknown };

export function registerServerToego(server: Registry, { cfg, ip }: { cfg: ServerPackConfig; ip: string }) {
  server.registerTool(
    SERVER_TOEGO_TOOL,
    {
      title: '퇴고: AI 문체·의미범주·AI 수사 점검(서버)',
      description:
        '업무 문서 글을 받아 일의 무늬 서버에 있는 비공개 규칙 팩과 공개 규칙으로 AI 문체 상투어·의미범주·AI 수사를 점검한다(같은 줄에서 겹치면 한 번만 센다). ' +
        '결과는 줄·칸·등급(A 고칠 표현, B 문맥을 보고 판단)과 짧은 사유만이고, 걸린 글자·고칠 말·규칙 이름은 주지 않는다. ' +
        '띄어쓰기·문장 부호는 점검하지 않는다. 글은 서버로 보내지지만 기록하거나 저장하지 않는다. 주민등록번호는 보내기 전에 가린다 — 서버가 글을 받은 뒤 그 모양을 찾으면 점검하지 않고 줄 번호만 알린다. ' +
        `IP 당 하루 ${MCP_DAILY_LIMIT}번까지. 원격 요청 한도(64KB) 때문에 글은 2만 자까지 — 긴 글은 나눠 보낸다.`,
      inputSchema: {
        text: z.string().min(1).max(MCP_TEXT_MAX).describe('문서 글(2만 자까지)'),
        genre: z.enum(SERVER_GENRES).optional().describe('legal(기본) / consulting / lecture / general / official'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) => {
      if (ip === 'unknown') return text({ ok: false, error: 'BLOCKED' }, 'blocked');
      // 원격 MCP 의 다른 도구가 Supabase 를 띄우지 않게 이 도구를 부를 때만 들인다
      const limiter = await import('@/lib/rate-limit').catch(() => null);
      if (!limiter) return text({ ok: false, error: 'TEMPORARILY_UNAVAILABLE' }, 'internal_error');
      const { hashIp, incrRateLimit } = limiter;
      const limit = await incrRateLimit('ip', `toego-mcp:${hashIp(ip)}`, MCP_DAILY_LIMIT);
      if (limit.failed) return text({ ok: false, error: 'TEMPORARILY_UNAVAILABLE' }, 'internal_error');
      if (!limit.allowed) return text({ ok: false, error: 'RATE_LIMITED', max: MCP_DAILY_LIMIT }, 'rate_limited');
      const set = await serverPackSet(cfg.source);
      if (!set) return text({ ok: false, error: 'PACK_UNAVAILABLE' }, 'not_configured');
      const result = runServerCheck({ text: a.text, genre: a.genre }, set);
      return text({ ...result, remaining: limit.remaining }, 'error' in result && result.error !== 'CHECK_TIMEOUT' ? 'invalid_request' : 'internal_error');
    },
  );
}
