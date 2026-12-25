import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

// 판례 원문 표(decision_source_documents)는 서버 키(SUPABASE_SERVICE_ROLE_KEY)로만 읽는다.
// 2026-12-25: 이 표가 anon 에 전면 공개(RLS public read)라 수집 본문이 공개 API 로 그대로 나가고 있었다.
// 화면을 서버 키로 옮겨 두면 표의 anon 읽기 권한을 닫아도 판례 상세가 깨지지 않는다.
// - 'server-only' 로 브라우저 번들에 들어오지 못하게 막는다. 키 이름도 NEXT_PUBLIC_ 이 아니라 클라이언트로 인라인되지 않는다.
// - 서버 키가 없는 환경(미리보기·로컬·시험)에서는 지금처럼 anon 클라이언트로 읽는다. anon 권한을 닫는 것은 운영에 키가 있는지 본 뒤다.
// - @/lib/supabase-server 는 import 만 해도 env 없이 터지므로(tests/AGENTS.md) 쓰지 않고, 키가 있을 때만 여기서 만든다.
let serviceClient: SupabaseClient | null = null;

export function sourceDocumentsDb(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return supabase;
  serviceClient ??= createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return serviceClient;
}
