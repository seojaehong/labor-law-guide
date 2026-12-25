import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('server-only', () => ({}));
const anon = vi.hoisted(() => ({ kind: 'anon' }));
const created = vi.hoisted(() => [] as Array<{ url: string; key: string }>);
vi.mock('@/lib/supabase', () => ({ supabase: anon }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: (url: string, key: string) => { created.push({ url, key }); return { kind: 'service' }; },
}));

const env = { ...process.env };
beforeEach(() => { vi.resetModules(); created.length = 0; });
afterEach(() => { process.env = { ...env }; });

it('reads with the anon client when there is no service key (preview, local, tests)', async () => {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
  const { sourceDocumentsDb } = await import('@/lib/source-documents-db');
  expect(sourceDocumentsDb()).toBe(anon);
  expect(created).toHaveLength(0);
});

it('reads with one service-key client when the key is set', async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
  const { sourceDocumentsDb } = await import('@/lib/source-documents-db');
  const first = sourceDocumentsDb();
  expect(first).toEqual({ kind: 'service' });
  expect(sourceDocumentsDb()).toBe(first);
  expect(created).toEqual([{ url: 'https://example.supabase.co', key: 'test-service-key' }]);
});

it('keeps the service-key module out of client components', () => {
  const src = readFileSync(join(process.cwd(), 'src/lib/source-documents-db.ts'), 'utf8');
  expect(src.startsWith("import 'server-only';")).toBe(true);
  expect(src).not.toMatch(/NEXT_PUBLIC_SUPABASE_SERVICE/);
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { walk(path); continue; }
      if (!/\.(tsx?|jsx?)$/.test(name)) continue;
      const text = readFileSync(path, 'utf8');
      if (/^\s*['"]use client['"]/.test(text) && text.includes('source-documents-db')) offenders.push(path);
    }
  };
  walk(join(process.cwd(), 'src'));
  expect(offenders).toEqual([]);
});
