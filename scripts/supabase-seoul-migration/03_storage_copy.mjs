// 3단계: Storage 객체 복사(싱가포르 → 서울). DB 복원으로 버킷·객체 메타데이터는 이미 들어와 있으므로
// 실제 파일만 다시 올린다(upsert). 원본은 읽기만 한다.
// 사용: OLD_SUPABASE_URL=... OLD_SERVICE_ROLE_KEY=... NEW_SUPABASE_URL=... NEW_SERVICE_ROLE_KEY=... I_UNDERSTAND_THIS_WRITES=yes node scripts/supabase-seoul-migration/03_storage_copy.mjs
// 2026-12-12 기준 4버킷·11개·약 7.8MB(blog-covers, documents, ra-files, safeclaw-improvement-photos).
import { createClient } from '@supabase/supabase-js';
const env = (k) => { const v = process.env[k]; if (!v) { console.error(`${k} 가 비어 있습니다`); process.exit(2); } return v; };
if (process.env.I_UNDERSTAND_THIS_WRITES !== 'yes') { console.error('쓰기 단계입니다. I_UNDERSTAND_THIS_WRITES=yes 필요'); process.exit(3); }
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const src = createClient(env('OLD_SUPABASE_URL'), env('OLD_SERVICE_ROLE_KEY'), opts);
const dst = createClient(env('NEW_SUPABASE_URL'), env('NEW_SERVICE_ROLE_KEY'), opts);
async function listAll(bucket, prefix = '') {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await src.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const e of data) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id === null) out.push(...await listAll(bucket, path)); else out.push({ path, type: e.metadata?.mimetype });
    }
    if (data.length < 1000) return out;
  }
}
const { data: buckets, error } = await src.storage.listBuckets();
if (error) throw error;
let copied = 0, failed = 0;
for (const b of buckets) {
  const objs = await listAll(b.id);
  console.log(`${b.id}: ${objs.length}개`);
  for (const o of objs) {
    const { data: blob, error: e1 } = await src.storage.from(b.id).download(o.path);
    if (e1) { failed++; console.error('다운로드 실패', b.id, o.path, e1.message); continue; }
    const { error: e2 } = await dst.storage.from(b.id).upload(o.path, blob, { upsert: true, contentType: o.type });
    if (e2) { failed++; console.error('업로드 실패', b.id, o.path, e2.message); continue; }
    copied++;
  }
}
console.log(`복사 ${copied}개, 실패 ${failed}개`);
process.exit(failed ? 1 : 0);
