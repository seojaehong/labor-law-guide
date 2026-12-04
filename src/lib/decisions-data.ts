import { maskRrn } from '../../tools/k-labor/lib/rrn.mjs';
import { supabase } from "@/lib/supabase";
import { decisionDate } from '@/lib/decision-date';
import type { ReasonCategory } from "@/lib/types";
import { PAGE_SIZE, type Sort } from "@/lib/decisions-query";
import { stripMarkdownFormatting } from "@/lib/format-holding";
import { resolveDecisionSourceContract } from "@/lib/search/source-contracts";
import { realCaseNumber, headline, reasonLabel, type Row, type Kind } from "@/app/decisions/SearchResults";

export type DecisionResult = { ok: true; rows: Row[]; hasMore: boolean } | { ok: false };

// ── 허브(질의가 없을 때) ────────────────────────────────────────────
type Recent = {
  id: string;
  title: string | null;
  case_number: string | null;
  case_number_real: string | null;
  case_number_qualified: string | null;
  key_issue: string | null;
  decision_date: string | null;
  decision_result: string | null;
  reason_category: string[] | null;
  issue_type_primary?: string | null;
};

/** 검색·유형·최근 목록 모두 상세 화면과 같은 ID 기반 출처 계약을 따른다. */
export function decisionRow(r: Record<string, unknown>, max = 120): Row {
  const id = String(r.id ?? "");
  const kind = resolveDecisionSourceContract({ id }).provider === "nlrc" ? "nlrc" : "court";
  return {
    kind,
    href: `/decisions/${encodeURIComponent(id)}`,
    title: headline((r.key_issue as string) ?? null, (r.title as string) ?? null, kind === "court" ? "판례" : "판정례", max),
    caseNumber: realCaseNumber(r.case_number_qualified as string, r.case_number_real as string, r.case_number as string),
    date: decisionDate(r.decision_date),
    tag: reasonLabel((r.reason_category as string[]) ?? null, (r.issue_type_primary as string) ?? null),
    // 법원 자료에 저장된 값은 노동위 구제 결과로 해석할 수 없다.
    result: kind === "nlrc" ? (r.decision_result as string) || null : null,
  };
}

export async function countByReason(reason: ReasonCategory): Promise<number> {
  const { count, error } = await supabase
    .from("nlrc_decisions")
    .select("id", { count: "exact", head: true })
    .contains("reason_category", [reason])
    .not("is_non_labor", "is", true);
  if (error || count === null) throw new Error("Category count failed");
  return count;
}

/**
 * 출처별 실제 사건 수 (2026-10-14). 유형별 건수를 더하면 한 사건이 여러 유형에 걸쳐 중복 계산돼
 * 여러 유형에 속한 사건을 중복 합산하지 않는다. 같은 저장 표의 출처별 건수다.
 * 출처 구분은 상세 화면과 같은 ID 접두어 계약(bc_·prec_ = 법원)을 따른다.
 */
export async function countBySource(): Promise<{ nlrc: number; court: number }> {
  const base = () =>
    supabase.from("nlrc_decisions").select("id", { count: "exact", head: true }).not("is_non_labor", "is", true);
  const [all, bc, prec] = await Promise.all([
    base(),
    base().like("id", "bc\\_%"),
    base().like("id", "prec\\_%"),
  ]);
  if ([all,bc,prec].some(r=>r.error||!Number.isSafeInteger(r.count)||r.count===null||r.count<0)) throw new Error("Source count failed");
  const court = bc.count! + prec.count!;
  if(!Number.isSafeInteger(court)||court>all.count!)throw new Error("Inconsistent source counts");
  return { nlrc: all.count! - court, court };
}

/** 허브 「최근 판정례·법원 판례」 한 쪽의 건수 */
export const RECENT_PAGE_SIZE = 30;

/**
 * 허브 최근 목록 — 2026-11-12 부터 쪽을 넘긴다(종전엔 최근 30건만 보이고 ?page=2 도 같은 30건).
 * 같은 날짜가 많아 id 로 순서를 고정한다(쪽 경계에서 겹치거나 빠지지 않게). 한 건 더 받아 다음 쪽 유무를 안다.
 */
export async function getRecent(page = 1): Promise<{ rows: Recent[]; hasMore: boolean }> {
  const offset = (page - 1) * RECENT_PAGE_SIZE;
  // 쪽 번호 검사(decisions-query)는 20건 기준이라 30건 쪽에서는 정수 상한을 넘을 수 있다 — 그런 쪽은 비어 있다
  if (offset + RECENT_PAGE_SIZE > 2147483647) return { rows: [], hasMore: false };
  const { data, error } = await supabase
    .from("nlrc_decisions")
    // 2026-09-02 복구로 실제 번호가 들어왔다. 마스킹된 case_number 만 보면 72%가 빈칸이 된다.
    .select("id, title, case_number, case_number_real, case_number_qualified, key_issue, decision_date, decision_result, reason_category, issue_type_primary")
    .not("is_non_labor", "is", true)
    .gte("confidence_level", 0.8)
    .not("decision_date", "is", null)
    .order("decision_date", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + RECENT_PAGE_SIZE);
  if (error) throw new Error("Recent decisions failed");
  const raw = (data as Recent[]) || [];
  return { rows: raw.slice(0, RECENT_PAGE_SIZE), hasMore: raw.length > RECENT_PAGE_SIZE };
}

// ── 검색 ────────────────────────────────────────────────────────────
/** 결과 0건 검색어를 서버 로그(Vercel)에 남길 한 줄. DB 에 쓰지 않는다. 주민번호·전화번호 모양은 가린다. */
export function zeroHitLogLine(q: string, type: Kind): string {
  const masked = maskRrn(q, 'log', '[가림]')
    .replace(/01\d\s*-?\s*\d{3,4}\s*-?\s*\d{4}/g, "[가림]")
    .slice(0, 80);
  return `[zero-hit] type=${type} q=${masked}`;
}

/** 세 표의 전문검색 RPC. 브라우저에서 부르던 것을 서버로 옮겼다. */
/** 「최신순」이 날짜로 다시 세우는 관련 상위 건수. 그 밖은 관련도순으로만 본다. */
export const DATE_SORT_POOL = 100;

/** 검색 결과 발췌 — 검색어(2글자 이상 낱말)가 처음 나오는 칸·자리 둘레 max 자. 없으면 첫 칸 앞부분. */
export function searchExcerpt(texts: (string | null | undefined)[], q: string, max = 120): string | null {
  // 요약 칸은 줄바꿈 없이 「# 제목 ## 결과 요약」처럼 제목 기호가 줄 중간에 붙어 오기도 한다
  const clean = texts
    .map((t) => stripMarkdownFormatting(t || "").replace(/(^|\s)#{1,6}(?=\s)/g, "$1").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (!clean.length) return null;
  const words = q.split(/\s+/).filter((w) => w.length >= 2);
  for (const text of clean) {
    const at = Math.min(...words.map((w) => text.indexOf(w)).filter((i) => i >= 0));
    if (!Number.isFinite(at)) continue;
    const start = Math.max(0, at - 40);
    const body = text.slice(start, start + max);
    return (start > 0 ? "…" : "") + body + (start + max < text.length ? "…" : "");
  }
  return clean[0].length > max ? clean[0].slice(0, max) + "…" : clean[0];
}

export async function runSearch(q: string, type: Kind, page: number, sort: Sort = "relevance"): Promise<DecisionResult> {
  const offset = (page - 1) * PAGE_SIZE;
  // RPC 에 넣기 전에 구문 문자를 턴다. 없애도 전문검색 결과는 달라지지 않는다.
  const safe = q.replace(/[%_\\'"();]/g, " ").trim();
  if (safe.length < 2) return { ok: true, rows: [], hasMore: false };
  const byDate = sort === "date";
  if (byDate && offset >= DATE_SORT_POOL) return { ok: true, rows: [], hasMore: false };

  const fn = type === "court" ? "search_cases" : type === "admin" ? "search_admin" : "search_nlrc";
  try {
    // 최신순은 관련 상위 100건을 한 번 받아 날짜로 다시 세운다 — RPC 는 그대로(DB 변경 없음)
    const { data, error } = await supabase.rpc(fn, {
      query: safe,
      result_limit: byDate ? DATE_SORT_POOL : PAGE_SIZE + 1,
      page_offset: byDate ? 0 : offset,
    });
    if (error) return { ok: false };

    let raw = (data || []) as Record<string, unknown>[];
    if (byDate) {
      raw = [...raw]
        .sort((a, b) => String(b.decision_date ?? "").localeCompare(String(a.decision_date ?? "")))
        .slice(offset, offset + PAGE_SIZE + 1);
    }
    const hasMore = raw.length > PAGE_SIZE;
    const visible=raw.slice(0,PAGE_SIZE).map(r=>({...r}));
    // Existing search_nlrc RPC omits primary type. Enrich only displayed rows,
    // in one read query, without a migration or one request per result.
    if(type==='nlrc'){
      const ids=[...new Set(visible.filter(r=>r.issue_type_primary===undefined).map(r=>String(r.id??'')))];
      if(ids.length){
        if(ids.some(id=>!id))return {ok:false};
        const lookup=await supabase.from('nlrc_decisions').select('id,issue_type_primary').in('id',ids);
        if(lookup.error)return {ok:false};
        const primary=new Map((lookup.data??[]).map(r=>[String(r.id),r.issue_type_primary??null]));
        if(ids.some(id=>!primary.has(id)))return {ok:false};
        for(const r of visible)if(r.issue_type_primary===undefined)r.issue_type_primary=primary.get(String(r.id));
      }
    }
    const rows: Row[] = visible.map((r) => {
      // 발췌 칸 — RPC 가 이미 돌려주는 요지·판단(노동위 key_issue 는 제목 자리에 쓰므로 뺀다). 없으면 칸을 붙이지 않는다
      const excerpt = searchExcerpt([r.holding_summary, r.summary, r.summary_short, r.holding_points] as (string | null)[], safe);
      return excerpt ? { ...toRow(r), excerpt } : toRow(r);
    });
    // 1쪽이 비면 정답 세트 재료로 남긴다(뒷페이지가 빈 것은 결과 끝, 오류는 위에서 이미 돌아감)
    // console.* 는 운영 빌드에서 removeConsole 로 지워진다(next.config) → 표준출력에 직접 쓴다(Vercel 런타임 로그로 간다)
    if (page === 1 && rows.length === 0) process.stdout.write(zeroHitLogLine(safe, type) + "\n");
    return { ok: true, rows, hasMore };
  } catch {
    return { ok: false };
  }

  function toRow(r: Record<string, unknown>): Row {
      const id = String(r.id ?? "");
      if (type === "admin") {
        return {
          kind: "admin" as const,
          href: `/interpretations/${encodeURIComponent(id)}`,
          title: headline(null, (r.title as string) ?? null, "행정해석"),
          caseNumber: (r.doc_number as string) || null,
          date: decisionDate(r.decision_date),
          tag: null,
          result: null,
        };
      }
      if (type === "court") {
        return {
          kind: "court" as const,
          href: `/cases/${encodeURIComponent(id)}`,
          title: headline(null, (r.title as string) ?? null, "판례"),
          caseNumber: (r.case_number as string) || null,
          date: decisionDate(r.decision_date),
          tag: (r.court as string) || null,
          result: null,
        };
      }
      return decisionRow(r);
  }
}


export async function getCategory(reason: ReasonCategory, page: number): Promise<DecisionResult> {
  try {
    const offset = (page - 1) * PAGE_SIZE;
    const { data, error } = await supabase
      .from("nlrc_decisions")
      .select("id,title,case_number,case_number_real,case_number_qualified,key_issue,decision_date,decision_result,reason_category,issue_type_primary")
      .contains("reason_category", [reason])
      .not("is_non_labor", "is", true)
      .order("decision_date", { ascending: false, nullsFirst: false })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE);
    if (error) return { ok: false };
    const raw = (data || []) as Recent[];
    return {
      ok: true,
      hasMore: raw.length > PAGE_SIZE,
      rows: raw.slice(0, PAGE_SIZE).map((r) => decisionRow(r)),
    };
  } catch {
    return { ok: false };
  }
}
