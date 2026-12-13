// 원격 파일 도구의 보관 시간(1시간)이 지난 파일을 지운다. Vercel 크론이 하루 한 번 부른다(vercel.json — Hobby 요금제는 하루 한 번까지).
// 버킷 수명 규칙(모든 객체 1일 만료)이 상한이라, 크론이 멈춰도 늦어도 하루 안에는 지워진다. Pro 요금제면 매시("0 * * * *")로 바꿔 1시간에 가깝게 지울 수 있다.
import { NextResponse } from 'next/server';
import { docFilesConfig, noteOidcToken } from '@/lib/mcp/doc-files';
import { RESULT_RETENTION_SEC } from '../../../../../tools/k-labor/lib/doc-links.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'sweep disabled' }, { status: 503 });
  if (req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const cfg = docFilesConfig();
  if (!cfg) return NextResponse.json({ ok: true, skipped: 'doc files not configured' });
  noteOidcToken(req);
  try {
    const removed = await cfg.storage.sweep('files/', RESULT_RETENTION_SEC);
    return NextResponse.json({ ok: true, removed });
  } catch (e) {
    console.error('[doc-files-sweep]', e instanceof Error ? e.message : 'error');
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
