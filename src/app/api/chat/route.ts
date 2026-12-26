import { startToolUsage } from '@/lib/usage/server';
import { startServiceObservation, type Stage } from '@/lib/observations/service-completion';
import { NextRequest } from 'next/server';
import { SYSTEM_PROMPT } from '@/content/ai-knowledge';
import { supabase } from '@/lib/supabase';
import { supabaseAdmin } from '@/lib/supabase-server';
// 261112 — 세션별 개인 사정 추출(@/lib/user-situation)은 이 경로에서 뺐다. /ai 는 「근거 자료 찾기」라
// 개인 사정에 맞춘 답을 내지 않는다. 저장된 값을 읽는 /api/chat/situation 과 모듈 파일은 그대로 두었다.
import { verifyCitations } from '@/lib/legal-verify';
import { checkChatRateLimit, extractIp, hashIp } from '@/lib/rate-limit';
import { getChatKillSwitch } from '@/lib/kill-switch';
import { verifyTurnstile, isTurnstileEnabled } from '@/lib/turnstile';
import { executeTool } from '@/lib/chat/tools/execute';
import { severanceCalculatorLink } from '@/lib/chat/severance-link';
import { streamRound, type RoundInfo, type ToolCallAcc } from '@/lib/chat/stream-round';
import { withTimeout, withTimeoutTagged, RETRIEVAL_TIMEOUT_MS, FAQ_TIMEOUT_MS } from '@/lib/chat/context/with-timeout';
import { type Retrieval, EMPTY_RETRIEVAL } from '@/lib/chat/context/result';
import { isAnthropicConfigured } from '@/lib/chat/anthropic-fallback';
import { getVertexClient } from '@/lib/vertex/client';
import { buildFaqContext } from '@/lib/chat/context/faq';
import { buildNlrcCasesContext, buildCourtCasesContext } from '@/lib/chat/context/cases';
import { buildInterpretationsContext } from '@/lib/chat/context/interpretations';
import { buildLawsContext } from '@/lib/chat/context/laws';
import { hasVerifiedCitation, type EvidenceId } from '@/lib/chat/citations';
import { buildSearchQuery } from '@/lib/chat/search-query';
import { IncompleteGenerationError } from '@/lib/chat/completion';
import { activeConversation } from '@/lib/ai/conversation-query';
import { buildBlogSources } from '@/lib/chat/context/blog';
import { faqSourceItems, type SourceItem } from '@/lib/chat/sources';
import { recordSameQuestion, type SameQuestionResult } from '@/lib/same-question/record';

// Next.js segment config: literal value 필수 (import const 불가)
export const maxDuration = 60;

const db = supabaseAdmin || supabase;


async function getQueryEmbedding(text: string): Promise<number[] | null> {
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!openaiKey) return null;
  try {
    const embResp = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: { Authorization: `Bearer ${openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: text, model: 'text-embedding-3-small' }),
      signal: AbortSignal.timeout(5000),
    });
    if (embResp.ok) {
      const j = await embResp.json();
      return j.data?.[0]?.embedding ?? null;
    }
  } catch {
    // embedding 실패 시 hybrid only로 fallback
  }
  return null;
}

export async function POST(req: NextRequest) {
  const usage = startToolUsage('chat', 'web-api');
  const recorder = startServiceObservation('consultation');
  let stage: Stage = 'validation';
  let emittedChars = 0;
  const observation = { finish(value: Parameters<typeof recorder.finish>[0]) {
    req.signal.removeEventListener('abort', onAbort);
    recorder.finish(value);
    const code = value.error_code;
    if (value.outcome === 'success') usage.finish('ok');
    else if (code === 'rate_limited') usage.finish('limited', code);
    else if (code === 'cancelled' || code === 'invalid_request' || code === 'not_configured' || code === 'blocked' || code === 'internal_error') usage.finish('error', code);
    else usage.finish('error', 'upstream_failed');
  } };
  const onAbort = () => observation.finish({stage, outcome: emittedChars > 0 ? 'partial_failure' : 'failure',error_code:'cancelled',result_count:null});
  req.signal.addEventListener('abort', onAbort, {once:true});
  if (req.signal.aborted) onAbort();
  const respond = (body: BodyInit | null, init?: ResponseInit) => {
    const status = init?.status ?? 200;
    observation.finish({stage,outcome:'failure',error_code:status === 400 ? 'invalid_request' : status === 403 ? 'blocked' : status === 429 ? 'rate_limited' : status === 503 ? 'not_configured' : 'internal_error',result_count:null});
    return new Response(body, init);
  };
  try {
    // === Phase 0.1 비용 방어 게이트 ===
    // 1) 킬 스위치 (cost monitor가 임계 도달 시 자동 ON)
    const kill = await getChatKillSwitch();
    if (kill.disabled) {
      return respond(
        JSON.stringify({
          error:
            '현재 자료 찾기·요약 기능이 일시 중단되었습니다. 잠시 후 다시 시도해주세요. (일일 한도 도달)',
          reason: kill.reason || 'kill_switch',
        }),
        { status: 503, headers: { 'Retry-After': '3600' } }
      );
    }

    const body = await req.json();
    let messages = body?.messages;
    const rawSessionId: string | undefined =
      typeof body?.sessionId === 'string' ? body.sessionId : undefined;
    const sessionId =
      rawSessionId && /^[a-z0-9_-]{12,64}$/i.test(rawSessionId) ? rawSessionId : null;

    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 50 ||
      messages.some((m: unknown) => !m || typeof m !== 'object' ||
        !['user', 'assistant'].includes((m as { role: string }).role) ||
        typeof (m as { content: unknown }).content !== 'string')) {
      return respond(JSON.stringify({ error: '올바른 메시지 형식이 아닙니다.' }), {
        status: 400,
      });
    }
    const active = activeConversation(messages);
    messages = active.messages;

    const ip = extractIp(req);
    const ipHashed = hashIp(ip);

    // 2) Turnstile (env 미설정 시 자동 패스)
    if (isTurnstileEnabled()) {
      const tsToken: string | null =
        typeof body?.turnstileToken === 'string' ? body.turnstileToken : null;
      const tsResult = await verifyTurnstile(tsToken, ip);
      if (!tsResult.skipped && !tsResult.success) {
        return respond(
          JSON.stringify({
            error: '봇 검증에 실패했습니다. 페이지를 새로고침 후 다시 시도해주세요.',
            reason: tsResult.reason,
          }),
          { status: 403 }
        );
      }
    }

    // 3) 일일 rate limit (Global → IP → Session)
    const rl = await checkChatRateLimit({ ip: ipHashed, sessionId });
    if (!rl.allowed) {
      const msgByScope: Record<string, string> = {
        global:
          '오늘 전체 무료 사용 한도를 모두 사용했습니다. 내일 다시 이용해주세요.',
        ip: `오늘 IP 기준 무료 사용 한도(${rl.reason.max}건)를 모두 사용했습니다. 내일 다시 이용해주세요.`,
        session: `오늘 세션 기준 무료 사용 한도(${rl.reason.max}건)를 모두 사용했습니다. 내일 다시 이용해주세요.`,
      };
      return respond(
        JSON.stringify({
          error: msgByScope[rl.reason.scope] || '오늘 사용 한도를 초과했습니다.',
          scope: rl.reason.scope,
          count: rl.reason.count,
          max: rl.reason.max,
        }),
        { status: 429, headers: { 'Retry-After': '3600' } }
      );
    }
    // === 게이트 끝 ===

    // Vertex 자격증명 확인. 단, Vertex 가 죽어도 Anthropic 폴백이 있으면 계속 진행한다.
    // (2026-08-18: 이 게이트가 streamRound 앞에 있어서, 폴백을 붙여도 Vertex 설정 오류
    //  단계에서 503 으로 끊겨 폴백까지 도달하지 못하는 문제가 로컬 검증에서 드러남)
    // 261112 — 둘 다 없어도 503 으로 끊지 않는다. /ai 의 주 기능은 자료 목록이고 요약은 덧붙는
    // 참고용이라, 목록을 보낸 뒤 요약 자리에만 준비 안 됨을 알린다. 킬 스위치·봇 검증·사용 한도는
    // 위에서 이미 걸렀다(아래 임베딩 1회가 유료다).
    let summaryReady = true;
    try {
      getVertexClient();
    } catch (err) {
      if (!isAnthropicConfigured()) {
        summaryReady = false;
      } else {
        console.warn('[chat] Vertex 클라이언트 생성 실패 — Anthropic 폴백으로 진행', {
          msg: (err as Error)?.message?.slice(0, 200),
        });
      }
    }

    // 구간별 소요시간을 남긴다.
    // 2026-09-01: '첫 글자까지 29초' 장애를 진단할 때 서버에서 어느 구간이 느린지
    // 알 방법이 없어서, 밖에서 RPC 를 하나씩 때려보며 추정해야 했다. 같은 일을
    // 두 번 하지 않도록 계측을 코드에 박는다.
    stage = 'retrieval';
    const t0 = Date.now();
    const mark: Record<string, number> = {};

    const { searchQuery, lastUserMsg } = buildSearchQuery(messages);

    // 답변 첫 글자까지 걸리는 시간이 24~29초였다(2026-09-01 실측).
    // 원인은 두 가지였고 여기서 두 번째를 고친다 — 사전작업이 직렬이었다.
    //   임베딩 → FAQ → (검색3 병렬) → 상황조회 → 상황추출(LLM) → 상황저장 → 뉴스 → 생성
    // 상황추출과 뉴스는 임베딩 결과가 필요 없는데도 뒤에서 순서를 기다리고 있었다.
    // 임베딩을 기다리지 않아도 되는 것부터 먼저 띄워 전체를 max() 로 만든다.
    // 그리고 모든 검색에 상한을 건다 — 하나가 늦으면 그것만 버리고 답한다.

    let retrievalFailed = false;
    let faqContext = '';
    let caseContext = '';
    let topFaqIds: number[] = [];
    let evidence: EvidenceId[] = [];
    // 화면이 요약보다 먼저 보여 줄 자료 목록. 아래 검색이 프롬프트에 넣은 그 행으로만 만든다.
    let sources: SourceItem[] = [];

    // (1) 임베딩과 무관한 작업을 먼저 시작한다.
    // 261112 — 개인 사정 추출(LLM 1회)과 뉴스 컨텍스트를 뺐다. 뉴스는 화면 목록에 없는 자료라
    // 「보인 자료만 정리한다」는 요약 규칙과 맞지 않는다. 해설 글은 DB 조회 1회이고 목록에만 보인다.
    const blogPromise: Promise<SourceItem[]> = lastUserMsg
      ? withTimeout(buildBlogSources(supabase, lastUserMsg.content), RETRIEVAL_TIMEOUT_MS, '해설 글 검색', [])
      : Promise.resolve([]);

    // 「나랑 같은 질문을 한 사람들」 — 검색과 나란히 돌고, 실패·지연이면 숫자 없이 간다(record.ts).
    let sameQuestionPromise: Promise<SameQuestionResult | null> = Promise.resolve(null);

    // (2) 임베딩이 필요한 검색들
    if (lastUserMsg) {
      const queryEmbedding = await withTimeout(
        getQueryEmbedding(searchQuery), RETRIEVAL_TIMEOUT_MS, '임베딩', null
      );
      mark.emb = Date.now() - t0;
      // 같은 임베딩을 쓴다(유료 호출을 늘리지 않는다). 질문 원문은 저장하지 않고 지운 앞부분만 넘긴다.
      sameQuestionPromise = recordSameQuestion(db, {
        embedding: queryEmbedding, question: lastUserMsg.content, ipHash: ipHashed,
      });

      const emptyFaq = {
        context: '',
        topIds: [] as number[],
        selectedFaqs: [],
        matched: false,
        count: 0,
        categories: [] as string[],
        failed: false,
      };
      const noEmbed: Retrieval = { ...EMPTY_RETRIEVAL, status: 'noembed' };

      const [faqResult, nlrc, interp, court, laws] = await Promise.all([
        withTimeoutTagged(
          buildFaqContext(db, searchQuery, queryEmbedding),
          FAQ_TIMEOUT_MS,
          'FAQ 검색',
          emptyFaq
        ),
        queryEmbedding
          ? withTimeoutTagged(
              buildNlrcCasesContext(db, searchQuery, queryEmbedding),
              RETRIEVAL_TIMEOUT_MS,
              '판정례 검색',
              EMPTY_RETRIEVAL
            )
          : Promise.resolve({ value: noEmbed, timedOut: false, ms: 0, failed: false }),
        queryEmbedding
          ? withTimeoutTagged(
              buildInterpretationsContext(db, queryEmbedding),
              RETRIEVAL_TIMEOUT_MS,
              '행정해석 검색',
              EMPTY_RETRIEVAL
            )
          : Promise.resolve({ value: noEmbed, timedOut: false, ms: 0, failed: false }),
        queryEmbedding
          ? withTimeoutTagged(
              buildCourtCasesContext(db, queryEmbedding),
              RETRIEVAL_TIMEOUT_MS,
              '법원판례 검색',
              EMPTY_RETRIEVAL
            )
          : Promise.resolve({ value: noEmbed, timedOut: false, ms: 0, failed: false }),
        // 2026-10-05 신설 — 법령 조문. **임베딩이 필요 없다**(어휘 기반 + Jev 재선택)
        // 그래서 임베딩 생성이 실패한 요청에서도 1차 자료가 들어간다.
        withTimeoutTagged(
          buildLawsContext(db, lastUserMsg.content, queryEmbedding),
          RETRIEVAL_TIMEOUT_MS,
          '법령 조문 검색',
          EMPTY_RETRIEVAL
        ),
      ]);

      const faq = faqResult.value;
      retrievalFailed = faqResult.timedOut || !!faqResult.failed || !!faq.failed || [nlrc, interp, court, laws].some(r => r.timedOut || r.failed || r.value.status === 'error');
      mark.search = Date.now() - t0;
      faqContext = faq.context;
      topFaqIds = faq.topIds;
      evidence = [
        ...topFaqIds.map(id => ({ type: 'FAQ' as const, id: String(id) })),
        ...(nlrc.value.evidenceIds ?? []).map(id => ({ type: 'CASE' as const, id })),
        ...(court.value.evidenceIds ?? []).map(id => ({ type: 'COURT' as const, id })),
        ...(interp.value.evidenceIds ?? []).map(id => ({ type: 'INTERP' as const, id })),
      ];
      // 조문을 앞에 둔다 — 1차 자료이고, 뒤쪽은 길어서 잘릴 수 있다
      caseContext = laws.value.ctx + nlrc.value.ctx + interp.value.ctx + court.value.ctx;
      sources = [
        ...(laws.value.items ?? []),
        ...(faq.matched ? faqSourceItems(faq.selectedFaqs) : []),
        ...(nlrc.value.items ?? []),
        ...(court.value.items ?? []),
        ...(interp.value.items ?? []),
      ];

      // 왜 비었는지까지 남긴다.
      //
      // _nlrc_len 계열은 이름을 유지한다 — 8일치 과거 로그와 비교할 수 있어야 한다.
      // 거기에 상태를 덧붙인다: ok / 0rows / error / noembed / timeout.
      // 2026-09-01 행정해석이 요청마다 사라졌을 때, 잘린 것과 0건이 마커에 똑같이 0 으로
      // 찍혀 원인을 좁힐 수 없었다. 같은 실수를 두 번 하지 않는다.
      const statusOf = (r: { value: Retrieval; timedOut: boolean; ms: number }) =>
        r.timedOut ? 'timeout' : r.value.status;

      const debugMarkers = [
        `_nlrc_len=${nlrc.value.ctx.length}`,
        `_interp_len=${interp.value.ctx.length}`,
        `_court_len=${court.value.ctx.length}`,
        `_laws_len=${laws.value.ctx.length}`,
        `_emb=${queryEmbedding ? 1 : 0}`,
        `_nlrc=${statusOf(nlrc)}/${nlrc.value.via}/${nlrc.ms}ms`,
        `_interp=${statusOf(interp)}/${interp.ms}ms`,
        `_court=${statusOf(court)}/${court.ms}ms`,
        `_laws=${statusOf(laws)}/${laws.value.rows}rows/${laws.ms}ms`,
      ];

      console.log('[chat] retrieval', {
        nlrc: { status: statusOf(nlrc), via: nlrc.value.via, rows: nlrc.value.rows, ms: nlrc.ms },
        interp: { status: statusOf(interp), rows: interp.value.rows, ms: interp.ms },
        court: { status: statusOf(court), rows: court.value.rows, ms: court.ms },
        laws: { status: statusOf(laws), rows: laws.value.rows, ms: laws.ms },
      });

      db.from('chat_logs')
        .insert({
          question: lastUserMsg.content.slice(0, 500),
          faq_matched: faq.matched,
          faq_count: faq.count,
          faq_categories: [...faq.categories, ...debugMarkers],
          session_id: sessionId,
          ip_hash: ipHashed,
        })
        .then(null, () => {});
    }

    // (3) 병렬로 돌던 것을 회수한다. 해설 글은 목록 맨 뒤에 붙인다(요약 프롬프트에는 넣지 않는다).
    sources = [...sources, ...(await blogPromise)];
    const sameQuestion = await sameQuestionPromise;

    // /ai 화면은 질문마다 한 건만 보낸다. 여러 턴이 와도 지시어 해석에만 쓴다.
    const multiturnHint =
      messages.length > 2
        ? '\n\n═══ 이전 질문 안내 ═══\n직전 질문은 "그럼", "그건" 같은 지시어가 무엇을 가리키는지 해석하는 데만 참고한다. 이전 턴에 나온 개인 사정에 맞춰 결론을 내지 않는다.'
        : '';

    mark.ctxReady = Date.now() - t0;
    const systemPrompt = SYSTEM_PROMPT + faqContext + caseContext + multiturnHint;

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    // 261112 — 요약 라운드에는 계산 도구를 붙이지 않는다. 계산은 개별 사안의 금액을 내는 일이라
    // 「찾은 자료의 요약」 범위를 넘고, 도구를 부르면 유료 생성이 한 라운드 더 돈다.
    // 계산은 /tools 의 계산기가 맡는다. 아래 2라운드 처리 코드는 시험이 덮고 있어 그대로 둔다.
    const toolHint = false;

    stage = 'stream';
    const stream = new ReadableStream({
      async start(controller) {
        try {
        // 묶음 번호·대표 문구는 보내지 않는다. 「나 말고 몇 명」 숫자만 간다.
        const first = sameQuestion ? { evidence, sources, sameQuestion: { others: sameQuestion.others } } : { evidence, sources };
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(first)}\n\n`));
        if (!summaryReady) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: '자료 요약 기능이 준비되지 않았습니다.' })}\n\n`));
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
          observation.finish({ stage: 'generation', outcome: sources.length > 0 ? 'partial_failure' : 'failure', error_code: 'not_configured', result_count: 0 });
          return;
        }
        const lastRoundInfo: RoundInfo = { provider: 'unknown', vertexFailMs: 0 };
        let assembledAnswer = '';
        let streamFailed = false;
        // Count only model body frames, not fallback/footer/progress. Never persist chunks.
        const modelController: ReadableStreamDefaultController<Uint8Array> = {
          get desiredSize() { return controller.desiredSize; },
          enqueue(chunk) {
            try {
              for (const line of decoder.decode(chunk).split('\n')) {
                if (!line.startsWith('data: ')) continue;
                const frame = JSON.parse(line.slice(6));
                if (typeof frame.content === 'string') emittedChars += frame.content.trim().length;
              }
            } catch { /* non-content frames carry no body evidence */ }
            controller.enqueue(chunk);
          },
          close: () => controller.close(), error: error => controller.error(error),
        };
        let lastSeveranceArgs: Record<string, unknown> | null = null;
        const baseMsgs: unknown[] = [
          { role: 'system', content: systemPrompt },
          ...messages,
        ];

        let r1ContentLen = 0;
        let r1ToolCalls = 0;
        let r2ContentLen = 0;
        let r2ToolCalls = 0;
        let r2Ran = false;
        let finalBodyLength = 0;
        // 생성 구간을 라운드별로 쪼개 잰다.
        // 2026-09-02 실측: ctxReady 3.04초 / done 12.88초 → 생성만 9.85초였다.
        // provider=vertex, vertexFailMs=0 이므로 폴백 대기가 아니다. 그렇다면 남은
        // 후보는 (a) 모델 자체가 느림 (b) 도구호출로 2라운드를 도는 것 둘이다.
        // 둘은 대응이 완전히 달라서(모델·프롬프트 vs 도구 정책) 먼저 갈라야 한다.
        const genStart = Date.now();
        let r1Ms = 0;
        try {
          const r1 = await streamRound(modelController, baseMsgs, toolHint, encoder, decoder, lastRoundInfo);
          r1Ms = Date.now() - genStart;
          assembledAnswer += r1.content;
          r1ContentLen = r1.content.length;
          finalBodyLength = r1.content.trim().length;
          r1ToolCalls = r1.toolCalls.length;
          for (const tc of r1.toolCalls) {
            if (tc.name === 'calc_severance') {
              try {
                lastSeveranceArgs = JSON.parse(tc.arguments || '{}');
              } catch {}
            }
          }

          if (r1.toolCalls.length > 0) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ content: '\n\n노무 계산 중입니다.' })}\n\n`)
            );
            const round2Msgs: unknown[] = [...baseMsgs];
            round2Msgs.push({
              role: 'assistant',
              content: r1.content || null,
              tool_calls: r1.toolCalls.map((tc: ToolCallAcc) => ({
                id: tc.id,
                type: 'function',
                function: { name: tc.name, arguments: tc.arguments },
              })),
            });
            for (const tc of r1.toolCalls) {
              let parsedArgs: Record<string, unknown> = {};
              try {
                parsedArgs = JSON.parse(tc.arguments || '{}');
              } catch {}
              const result = await executeTool(tc.name, parsedArgs);
              round2Msgs.push({
                role: 'tool',
                tool_call_id: tc.id,
                content: JSON.stringify(result),
              });
            }
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ content: ' 완료\n\n' })}\n\n`)
            );
            const r2 = await streamRound(modelController, round2Msgs, false, encoder, decoder, lastRoundInfo);
            assembledAnswer += r2.content;
            r2ContentLen = r2.content.length;
            finalBodyLength = r2.content.trim().length;
            r2ToolCalls = r2.toolCalls.length;
            r2Ran = true;
          }
        } catch (e) {
          streamFailed = true;
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ error: e instanceof IncompleteGenerationError ? e.message : '스트리밍 중 오류가 발생했습니다.', ...(e instanceof IncompleteGenerationError ? { completion: e.kind } : {}) })}\n\n`
            )
          );
          console.warn('[chat] stream error', { msg: (e as Error)?.message });
        } finally {
          // 본문 검증: 빈 답변이면 footer 대신 fallback. 진단용 round-level 로깅도 함께.
          const trimmedLen = assembledAnswer.trim().length;
          const hasContent = trimmedLen >= 50;
          // A pre-tool explanation is not the final answer after tool execution.
          const finalAnswerComplete = !streamFailed && finalBodyLength >= 50 &&
            (r1ToolCalls === 0 || r2Ran && r2ToolCalls === 0);
          const hasCitation = hasVerifiedCitation(assembledAnswer, evidence);
          if (!finalAnswerComplete) {
            // 본문 비어있음 — empty completion / round 2 silent fail / round 2 tool_call 미처리
            console.warn('[chat] empty answer body', {
              r1: { len: r1ContentLen, tcs: r1ToolCalls },
              r2: { ran: r2Ran, len: r2ContentLen, tcs: r2ToolCalls },
              question: lastUserMsg?.content?.slice(0, 80),
              assembledLen: trimmedLen,
              topFaqCount: topFaqIds.length,
            });
            const fallback =
              '요약을 만들지 못했습니다. 위에 찾은 자료를 직접 확인하시거나 잠시 후 다시 시도해 주세요.';
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ content: fallback })}\n\n`)
            );
            // footer는 보내지 않음 — 본문 없는데 출처만 보이는 46자 버그 차단
          } else if (!hasCitation && topFaqIds.length > 0) {
            const footer = `\n\n---\n참고 FAQ: ${topFaqIds.map((id) => `[FAQ#${id}]`).join(', ')}`;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: footer })}\n\n`));
          }
          // round-level 로그 (정상 케이스도 기록 — 추후 패턴 분석용)
          // 어느 구간이 시간을 먹는지 한 줄로 남긴다. 단위는 ms, 요청 시작 기준 누적이다.
          //   emb      임베딩까지
          //   search   검색 4종(병렬)까지
          //   ctxReady 시스템 프롬프트 완성까지 = 답변 생성 직전
          //   done     응답 종료까지
          // ctxReady 와 done 의 차이가 곧 모델 생성 시간이다.
          // 계측을 응답 스트림에도 싣는다.
          // vercel logs 스트리밍이 두 번 다 잡히지 않아 서버 밖에서 구간을 볼 방법이 없었다.
          // 클라이언트는 parsed.content 만 읽으므로 이 프레임은 화면에 나타나지 않는다.
          try {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({
                  debug: {
                    ...mark,
                    done: Date.now() - t0,
                    provider: lastRoundInfo.provider,
                    vertexFailMs: lastRoundInfo.vertexFailMs,
                    r1Ms,
                    r2Ran,
                    toolCalls: r1ToolCalls,
                    promptChars: systemPrompt.length,
                    answerChars: trimmedLen,
                  },
                })}\n\n`
              )
            );
          } catch {
            // 스트림이 이미 닫혔으면 무시한다. 계측 때문에 답변이 깨지면 안 된다.
          }
          console.log('[chat] timing_ms', {
            ...mark,
            done: Date.now() - t0,
            promptChars: systemPrompt.length,
            answerChars: trimmedLen,
          });
          console.log('[chat] round_summary', {
            r1: { len: r1ContentLen, tcs: r1ToolCalls },
            r2: { ran: r2Ran, len: r2ContentLen, tcs: r2ToolCalls },
            assembled: trimmedLen,
            hasContent,
            hasCitation,
          });

          // 계산기 페이지 링크 자동 첨부
          // 계산기 입력은 퇴직일이라 하루를 더해 넘긴다 — 링크로 연 금액이 챗봇 답과 같은지는 calc-seams 시험이 본다
          const sevLink = lastSeveranceArgs ? severanceCalculatorLink(lastSeveranceArgs) : null;
          if (sevLink) {
            const link = `\n\n[퇴직금 계산기에서 직접 확인 (퇴직소득세 포함)](${sevLink})`;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: link })}\n\n`));
          }

          // 법조항 실시간 검증
          try {
            const { hallucinated } = await verifyCitations(assembledAnswer);
            if (hallucinated.length > 0) {
              const warning =
                '\n\n**검증 경고**: 답변에 인용된 일부 법조항이 현재 시점에서 확인되지 않았습니다 (' +
                hallucinated.map((h) => `${h.law} 제${h.article}조`).join(', ') +
                '). 정확한 조항은 법제처(law.go.kr)에서 재확인 권장합니다.';
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ content: warning })}\n\n`)
              );
            }
          } catch {
            // 검증 실패해도 답변 자체는 영향 없음
          }

          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
          observation.finish({stage: streamFailed ? 'stream' : !finalAnswerComplete ? 'generation' : retrievalFailed ? 'retrieval' : 'completed',
            outcome: streamFailed ? (hasContent || emittedChars > 0 ? 'partial_failure' : 'failure') : !finalAnswerComplete ? (r1ToolCalls > 0 && (hasContent || emittedChars > 0) ? 'partial_failure' : 'failure') : retrievalFailed ? 'partial_failure' : 'success',
            error_code: streamFailed ? 'stream_failed' : !finalAnswerComplete ? (r1ToolCalls > 0 ? 'incomplete_answer' : 'empty_answer') : retrievalFailed ? 'search_failed' : 'none',
            result_count: finalAnswerComplete ? 1 : streamFailed ? null : 0});
        }
        } catch (error) {
          observation.finish({stage:'stream',outcome:emittedChars > 0 ? 'partial_failure' : 'failure',error_code:'stream_failed',result_count:null});
          throw error;
        }
      },
      cancel() { onAbort(); },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    return respond(
      JSON.stringify({
        error: `오류: ${error instanceof Error ? error.message : '알 수 없는 오류'}`,
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
