// 공공데이터포털 「고용노동부_노동포털 질의회시_AI친화 학습데이터」(15167750) CSV 를 admin_interpretations 에 더한다.
//
//   node --env-file=.env.local --experimental-strip-types scripts/import-moel-qna-15167750.mjs --csv <내려받은.csv>            # 미리보기(쓰기·유료 호출 없음)
//   node --env-file=.env.local --experimental-strip-types scripts/import-moel-qna-15167750.mjs --csv <내려받은.csv> --apply    # 임베딩 만들고 넣기
//
// - 이용허락범위 제한 없음(2026-12-14 데이터셋 페이지 확인). 행마다 source_path·original_url 로 출처를 남긴다.
// - 사이트 두 표(admin_interpretations·molab_interpretations)에 같은 문서번호가 있으면 넣지 않는다.
// - --apply 는 새 행만 OpenAI text-embedding-3-small 로 임베딩한다(9천여 건 전부여도 수백 원 수준). 운영 DB 에 쓴다.
// - 같은 id(dg15167750-연번)가 이미 있으면 건너뛴다. 다시 돌려도 안전하다.
// Node 22.6 이상(타입 제거 실행). Node 23.6 이상은 --experimental-strip-types 없이도 된다.
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { decodeCsvBytes, parseCsv, planImport, docNumberNorm, MOEL_QNA_DATASET } from '../src/lib/same-question/moel-qna-dataset.ts';

const help = 'Usage: node --env-file=.env.local --experimental-strip-types scripts/import-moel-qna-15167750.mjs --csv <file> [--apply] [--limit N]';

async function readAll(db, table, column) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(column).range(from, from + 999);
    if (error) throw new Error(`${table} 읽기 실패: ${error.message}`);
    out.push(...data.map((r) => r[column]).filter(Boolean));
    if (data.length < 1000) return out;
  }
}

async function embed(texts, key) {
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: texts, model: 'text-embedding-3-small' }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`임베딩 실패: HTTP ${res.status}`);
  const j = await res.json();
  return j.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

async function main() {
  const { values } = parseArgs({ options: {
    csv: { type: 'string' }, apply: { type: 'boolean' }, limit: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help || !values.csv) { console.log(help); return; }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL 과 SUPABASE_SERVICE_ROLE_KEY 를 설정하세요.');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const rows = parseCsv(decodeCsvBytes(new Uint8Array(await readFile(values.csv))));
  console.log(`CSV ${rows.length}행 (데이터셋 안내 9,460건)`);

  // 한 칸에 번호가 여럿 적힌 행이 있다(예: 「…-2287,, …-2739」). 쉼표로 나눠 각각 겹침 판정에 쓴다.
  const norms = new Set();
  for (const v of [
    ...(await readAll(db, 'admin_interpretations', 'doc_number')),
    ...(await readAll(db, 'molab_interpretations', 'case_number')),
  ]) for (const part of String(v).split(',')) { const n = docNumberNorm(part); if (n) norms.add(n); }
  const existingIds = new Set((await readAll(db, 'admin_interpretations', 'id')).filter((id) => id.startsWith(`dg${MOEL_QNA_DATASET.id}-`)));

  const plan = planImport(rows, norms);
  const todo = plan.insert.filter((r) => !existingIds.has(r.id));
  const limit = values.limit ? Number(values.limit) : todo.length;
  console.log('겹침으로 뺀 행', plan.skipped, `· 이미 넣은 행 ${plan.insert.length - todo.length} · 새로 넣을 행 ${todo.length}`);
  console.table(todo.slice(0, 5).map((r) => ({ id: r.id, doc: r.doc_number, date: r.decision_date, title: r.title.slice(0, 40) })));
  if (!values.apply) { console.log('미리보기만 했습니다. 넣으려면 --apply'); return; }

  const openai = process.env.OPENAI_API_KEY;
  if (!openai) throw new Error('OPENAI_API_KEY 를 설정하세요.');
  let done = 0;
  for (let i = 0; i < Math.min(limit, todo.length); i += 100) {
    const batch = todo.slice(i, Math.min(i + 100, limit));
    const vectors = await embed(batch.map((r) => `${r.title}\n${r.summary}\n${r.holding_points}`.slice(0, 6000)), openai);
    const { error } = await db.from('admin_interpretations')
      .upsert(batch.map((r, k) => ({ ...r, embedding: vectors[k] })), { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(`넣기 실패(${done}건 넣은 뒤): ${error.message}`);
    done += batch.length;
    console.log(`${done}/${Math.min(limit, todo.length)}`);
  }
  console.log(`끝: ${done}건`);
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : '가져오기 실패');
  process.exitCode = 1;
});
