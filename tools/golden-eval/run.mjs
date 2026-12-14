#!/usr/bin/env node
// 정답 세트(held-out) 채점기 — 사용법은 README.md.
//   node tools/golden-eval/run.mjs --cases <저장소 밖 사례 폴더> [--server tools/k-labor/dist/server.mjs]
//        [--out 성적표.json] [--reveal] [--only-approved] [--tool 도구이름] [--fail-under 0.9]
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectStdio, evaluate, insideRepo, loadCases } from './lib.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

function parseArgs(argv) {
  const a = { reveal: false, onlyApproved: false, allowInRepo: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === '--cases') a.cases = v();
    else if (k === '--server') a.server = v();
    else if (k === '--out') a.out = v();
    else if (k === '--tool') a.tool = v();
    else if (k === '--timeout') a.timeout = Number(v());
    else if (k === '--fail-under') a.failUnder = Number(v());
    else if (k === '--reveal') a.reveal = true;
    else if (k === '--only-approved') a.onlyApproved = true;
    else if (k === '--allow-in-repo') a.allowInRepo = true;
    else if (k === '-h' || k === '--help') a.help = true;
    else throw new Error(`모르는 인자: ${k}`);
  }
  a.cases ??= process.env.GOLDEN_CASES;
  a.server ??= process.env.GOLDEN_SERVER ?? resolve(repoRoot, 'tools/k-labor/dist/server.mjs');
  return a;
}

const LABEL = { pass: '통과', fail: '틀림', 'needs-human': '사람 개입 필요', 'tool-missing': '도구 없음', error: '오류' };
const pct = (x) => (x === null ? '-' : `${Math.round(x * 1000) / 10}%`);

async function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help || !a.cases) {
    console.log('사용법: node tools/golden-eval/run.mjs --cases <저장소 밖 사례 폴더> [--server 경로] [--out 파일] [--reveal] [--only-approved] [--tool 이름] [--fail-under 0~1]');
    process.exit(a.help ? 0 : 2);
  }
  if (insideRepo(a.cases, repoRoot) && !a.allowInRepo) {
    console.error('정답 세트가 이 저장소 안에 있습니다. 코딩 에이전트가 보고 고칠 수 있으니 저장소 밖에 두세요(형식 예시만 돌리려면 --allow-in-repo).');
    process.exit(2);
  }
  const set = loadCases(a.cases);
  const client = await connectStdio(resolve(a.server), { cwd: resolve(a.server, '../..'), timeoutMs: a.timeout || 60_000 });
  let card;
  try {
    card = await evaluate({ set, client, reveal: a.reveal, onlyApproved: a.onlyApproved, tool: a.tool });
  } finally {
    client.close();
  }
  card.server = a.server;
  const t = card.totals;
  console.log(`정답 세트 ${card.caseSet.cases}건(파일 ${card.caseSet.files}개) · 지문 ${card.caseSet.sha256.slice(0, 12)} · 채점 ${card.caseSet.scored}건`);
  console.log(`완료율 ${pct(t.completionRate)} (도구 없는 사례 빼면 ${pct(t.completionRateExcludingMissing)}) · 통과 ${t.pass} · 틀림 ${t.fail} · 사람 개입 필요 ${t.needsHuman} · 도구 없음 ${t.toolMissing} · 오류 ${t.error}`);
  console.log(`사람 개입 ${t.humanInterventions}건 · 노무사 검토 끝난 사례 ${t.approved}건 / 검토 전 ${t.needsReview}건 · 검토 끝난 사례 완료율 ${pct(card.approvedOnly.completionRate)}`);
  console.log(`비용 — 건당 호출 1회 · 평균 ${card.cost.avgLatencyMs ?? '-'}ms · 도구 ${card.cost.toolCount}개 명세 합계 ${card.cost.allToolsSpecChars.toLocaleString('ko-KR')}자 · 모델 토큰 비용은 아직 못 잼`);
  for (const [tool, s] of Object.entries(card.byTool)) {
    console.log(`  ${tool}: ${s.pass}/${s.cases} 통과 · 명세 ${s.specChars ?? '-'}자 · 평균 ${s.avgLatencyMs ?? '-'}ms`);
  }
  for (const r of card.cases.filter((x) => x.status !== 'pass')) {
    const why = r.error ?? (r.failed ?? []).map((f) => `${f.check}${f.actual !== null && f.actual !== undefined ? ` (나온 값 ${JSON.stringify(f.actual)})` : ''}${a.reveal && f.expected ? ` ← 기대 ${JSON.stringify(f.expected)}` : ''}`).join('; ');
    console.log(`  ✗ ${r.id} [${LABEL[r.status]}] ${why}`);
  }
  if (!a.reveal) console.log('(기대값은 숨겼습니다. 노무사가 직접 볼 때만 --reveal)');
  if (a.out) writeFileSync(a.out, `${JSON.stringify(card, null, 2)}\n`);
  if (Number.isFinite(a.failUnder) && (t.completionRate ?? 0) < a.failUnder) process.exit(1);
}

main().catch((e) => { console.error(e.message); process.exit(2); });
