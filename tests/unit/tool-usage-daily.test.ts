import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

it('prints one daily snapshot when an earlier tool appears during paging', async () => {
  const rows = Array.from({ length: 501 }, (_, i) => ({ tool_id: 'demo' + String(i + 1).padStart(3, '0') }));
  let queries = 0;
  const server = createServer((req, res) => {
    queries++;
    const url = new URL(req.url!, 'http://localhost');
    const offset = Number(url.searchParams.get('offset') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? rows.length);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(rows.slice(offset, offset + limit)));
    if (queries === 1) rows.unshift({ tool_id: 'demo000' });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Expected a loopback port');
    const { stdout } = await promisify(execFile)(process.execPath, ['scripts/tool-usage.mjs', '--daily'], {
      env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:' + addr.port, SUPABASE_SERVICE_ROLE_KEY: 'test-only' },
    });
    const tools = stdout.match(/demo\d+/g) ?? [];
    expect(tools).toHaveLength(501);
    expect(new Set(tools).size).toBe(501);
    expect(queries).toBe(1);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }
});
