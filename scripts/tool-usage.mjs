import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';

const help = 'Usage: node scripts/tool-usage.mjs [--days 1..180] [--daily]';
async function main() {
  const { values } = parseArgs({ options: {
    days: { type: 'string', default: '7' },
    daily: { type: 'boolean' },
    help: { type: 'boolean' },
  } });
  if (values.help) { console.log(help); return; }
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1 || days > 180) throw new Error(help);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const rpc = values.daily ? 'tool_usage_daily_report' : 'tool_usage_summary';
  const query = db.rpc(rpc, { days }, { get: Boolean(values.daily) });
  if (!values.daily) query.order('tool_id');
  const { data, error } = await query.abortSignal(AbortSignal.timeout(20_000));
  if (error) throw new Error('Usage query failed. Check credentials, migration and connectivity.');
  console.table(data);
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Tool usage query failed.');
  process.exitCode = 1;
});
