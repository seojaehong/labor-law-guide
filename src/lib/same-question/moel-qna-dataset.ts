/**
 * 공공데이터포털 「고용노동부_노동포털 질의회시_AI친화 학습데이터」(15167750).
 *
 * 2026-12-14 데이터셋 페이지에서 확인: 이용허락범위 제한 없음, 제공 고용노동부(근로감독기획과), CSV 9,460건,
 * 칼럼 연번·회시일·질의제목·질의·회시·문서번호, 수정일 2026-09-23. 비식별 처리돼 원문과 다를 수 있다고 적혀 있다.
 *
 * 사이트에는 이미 노동부 회신이 admin_interpretations(약 1.8만)·molab_interpretations(약 0.96만)에 있다.
 * 이 데이터는 문서번호가 겹치지 않는 행만 admin_interpretations 에 더한다. 새 표를 만들지 않으므로
 * 챗 검색(search_interpretation_semantic_v2)과 상세 페이지가 그대로 읽는다.
 *
 * 같은 기관의 「고객상담센터 질의답변」(15166164)은 공공누리 3유형(변경금지)이라 가공하지 않는다 — 여기서 다루지 않는다.
 */
export const MOEL_QNA_DATASET = {
  id: '15167750',
  name: '고용노동부_노동포털 질의회시_AI친화 학습데이터',
  license: '이용허락범위 제한 없음',
  pageUrl: 'https://www.data.go.kr/data/15167750/fileData.do',
  sourcePrefix: 'data.go.kr/15167750',
} as const;

const COLUMNS = ['연번', '회시일', '질의제목', '질의', '회시', '문서번호'] as const;
export type MoelQnaCsvRow = Record<(typeof COLUMNS)[number], string>;

export type InterpretationInsert = {
  id: string;
  title: string;
  doc_number: string | null;
  decision_date: string | null;
  summary: string;
  holding_points: string;
  agency: string;
  original_url: string;
  source_path: string;
};

/** UTF-8(BOM 포함)이 아니면 EUC-KR 로 읽는다. 공공데이터 CSV 는 둘 다 나온다. */
export function decodeCsvBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('euc-kr').decode(bytes).replace(/^﻿/, '');
  }
}

/** RFC 4180 CSV. 따옴표 안의 쉼표·줄바꿈·두 겹 따옴표를 읽는다. */
export function parseCsv(text: string): MoelQnaCsvRow[] {
  const records: string[][] = [];
  let field = '';
  let row: string[] = [];
  let quoted = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      records.push(row); row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); records.push(row); }
  const nonEmpty = records.filter((r) => r.some((v) => v.trim() !== ''));
  const header = (nonEmpty.shift() ?? []).map((h) => h.trim());
  if (header.length !== COLUMNS.length || COLUMNS.some((c, i) => header[i] !== c)) {
    throw new Error(`머리글이 다릅니다: ${header.join(',')} (기대: ${COLUMNS.join(',')})`);
  }
  return nonEmpty.map((r) => Object.fromEntries(COLUMNS.map((c, i) => [c, r[i] ?? ''])) as MoelQnaCsvRow);
}

/** DB 의 admin_interp_doc_norm 과 같게: 전각·긴 대시 → '-', 공백 제거. */
export function docNumberNorm(v: string | null | undefined): string {
  return String(v ?? '').replace(/[－—–]/g, '-').replace(/\s+/g, '');
}

function isoDate(v: string): string | null {
  const m = String(v ?? '').trim().match(/^(\d{4})\s*[.\-/년]?\s*(\d{1,2})\s*[.\-/월]?\s*(\d{1,2})/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${m[1]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function toInterpretationRow(r: MoelQnaCsvRow): InterpretationInsert | null {
  const title = r.질의제목.trim();
  const summary = r.질의.trim();
  const holding = r.회시.trim();
  const serial = r.연번.trim();
  if (!title || !summary || !holding || !serial) return null;
  return {
    id: `dg${MOEL_QNA_DATASET.id}-${serial}`,
    title,
    doc_number: r.문서번호.trim() || null,
    decision_date: isoDate(r.회시일),
    summary,
    holding_points: holding,
    agency: '고용노동부',
    original_url: MOEL_QNA_DATASET.pageUrl,
    source_path: `${MOEL_QNA_DATASET.sourcePrefix}#${serial}`,
  };
}

/**
 * 넣을 행을 고른다. existingNorms 는 사이트 두 표(admin·molab)의 정규화 문서번호.
 * 문서번호가 없는 행은 겹침을 판정할 수 없으니 넣는다(제목으로 겹침을 짐작하지 않는다).
 */
export function planImport(rows: MoelQnaCsvRow[], existingNorms: ReadonlySet<string>) {
  const insert: InterpretationInsert[] = [];
  const skipped = { existing: 0, duplicateInFile: 0, empty: 0 };
  const seen = new Set<string>();
  for (const r of rows) {
    const row = toInterpretationRow(r);
    if (!row) { skipped.empty++; continue; }
    const norm = docNumberNorm(row.doc_number);
    if (norm && existingNorms.has(norm)) { skipped.existing++; continue; }
    if (norm && seen.has(norm)) { skipped.duplicateInFile++; continue; }
    if (norm) seen.add(norm);
    insert.push(row);
  }
  return { insert, skipped };
}

/** 이 데이터에서 온 행이면 화면에 적을 출처·이용조건. 아니면 null. */
export function datasetAttribution(sourceOrUrl: string | null | undefined): string | null {
  const v = String(sourceOrUrl ?? '');
  if (!v.startsWith(MOEL_QNA_DATASET.sourcePrefix) && v !== MOEL_QNA_DATASET.pageUrl) return null;
  return `공공데이터포털 「${MOEL_QNA_DATASET.name}」(${MOEL_QNA_DATASET.license})`;
}
