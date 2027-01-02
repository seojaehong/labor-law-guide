// engine.bundle.mjs(scripts/build-toego-browser.mjs 가 만드는 브라우저 묶음, 저장소에 올리지 않음)의 타입.
// 원본은 src/lib/toego/entry.mjs — 응답 모양은 엔진 runToego(tools/k-labor/lib/prose/toego.mjs)와 같다.
import type { EngineHit } from './highlight';

export type ToegoGenre = 'legal' | 'consulting' | 'lecture' | 'general' | 'official';

export interface ProseResult {
  ok: boolean;
  error?: string;
  genre?: string;
  requestedGenre?: string;
  counts: { A: number; B: number };
  hits: EngineHit[];
  notes: { kind: string; text: string }[];
  packCount: number;
  packs?: string[];
  truncated?: boolean;
  incomplete?: boolean;
  skipped?: { code: string }[];
}

export interface NormsPart {
  counts: { A: number; B: number };
  hits: EngineHit[];
  truncated?: boolean;
}

export interface NormsResult {
  ok: boolean;
  error?: string;
  spacing: NormsPart;
  punct: NormsPart;
  comma: NormsPart;
}

interface PublicHitLocation {
  sourceRule: string;
  start: number;
  end: number;
}

export type NumberChange = {
  kind: 'removed' | 'added' | 'changed' | 'reordered';
  line: { before: number | null; after: number | null };
  value: { before?: string; after?: string };
  before?: string;
  after?: string;
  ambiguous?: boolean;
  candidates?: { side: 'before' | 'after'; line: number; value: string; excerpt: string }[];
};
export type NumberComparison = { skipped: true } | { skipped: false; changes: NumberChange[]; total: number };

export interface ToegoResult {
  ok: boolean;
  comparison?: NumberComparison;
  /** INVALID_ARGS · 주민등록번호 멈춤 문구 */
  error?: string;
  /** 빈 글 · 40만 자 초과 */
  reason?: string;
  rrnLines?: number[];
  /** 멈춤(빈 글·40만 자 초과·주민등록번호 모양)에는 없다 */
  prose?: ProseResult;
  norms?: NormsResult;
  semantic?: { ok: false; error?: string; code?: string } | {
    ok: true; genre: string; pack: string; count: number; truncated?: boolean;
    hits: (PublicHitLocation & { line: number; tag: string; frag: string })[];
  };
  rhetoric?: { ok: false; error?: string; code?: string } | {
    ok: true; track: string; pack: string; chars: number; truncated?: boolean;
    counts: { A: number; B: number };
    hits: (PublicHitLocation & { line: number; grade: 'A' | 'B'; frag: string; alt: string; family: string; rule: string })[];
  };
}

export const TOEGO_GENRES: ToegoGenre[];
export const GENERIC_INFO: { pack: string; version: string; ruleCount: number; grades: string[] };
export const LEGAL_AI_INFO: { pack: string; version: string; ruleCount: number };
export function runToegoBrowser(raw: { text: string; genre?: ToegoGenre }): ToegoResult;
export function reviewPrivacyStop(text: string): ToegoResult | undefined;
export function checkRewrite(before: string, after: string, options?: { genre?: ToegoGenre }): Pick<ToegoResult, 'ok' | 'error' | 'rrnLines' | 'comparison'>;

export type CitedCase = { court: string; caseNo: string; date: string | null };
export type CitationRow = {
  kind: 'block' | 'inline'; line: number; court: string; caseNo: string; date: string | null;
  verdict: string; ratio: number | null; piece: string; near: string; source: string | null; quoted: boolean;
};
export type CaseCheck = {
  line: number; court: string; caseNo: string; citedDate: string | null; foundCourt: string | null; foundDate: string | null;
  status: string; source: string | null; statusDetail?: string;
};
export type FoundBody = { court?: string | null; date?: string | null; text?: string | null; source?: string } | null;
export type CitationResult =
  | { ok: false; error?: string; rrnLines?: number[] }
  | { ok: true; rows: CitationRow[]; counts: Record<string, number>; caseChecks: CaseCheck[]; caseCounts: Record<string, number> };
export function citedCases(text: string): CitedCase[];
export function caseKey(court: string, caseNo: string, date?: string | null): string;
export function checkCitationsBrowser(text: string, found: Record<string, FoundBody>): Promise<CitationResult>;
