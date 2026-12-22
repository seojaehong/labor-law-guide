#!/usr/bin/env node
/**
 * 사이트맵의 주소를 IndexNow 로 한 번에 제출한다 (최초 1회, 또는 대량 정정 뒤).
 *
 * 왜 따로 두나. 운영 라우트는 **글 하나**를 발행·정정할 때 쏜다. 처음 붙일 때는
 * 이미 나가 있는 1,200여 쪽을 한 번 밀어 넣어야 하는데, 그건 사람이 보고 돌리는 일이다.
 *
 * 🔴 기본은 **안 보낸다**(마른 실행). 실제로 보내려면 --go 를 붙인다.
 *   사용: node scripts/seo/indexnow_submit.mjs [--go] [--limit 500]
 */
const KEY = process.env.INDEXNOW_KEY || '54aab883f46bef44f70655213505fd9b';
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://yellowenvelope.kr').replace(/\/+$/, '');
const ENDPOINT = 'https://api.indexnow.org/IndexNow';
const BATCH = 10_000;

const args = process.argv.slice(2);
const go = args.includes('--go');
const limitArg = args.indexOf('--limit');
const limit = limitArg >= 0 ? Number(args[limitArg + 1]) : Infinity;

const host = new URL(SITE).host;
const res = await fetch(`${SITE}/sitemap.xml`);
if (!res.ok) {
  console.error(`사이트맵을 못 받았다: HTTP ${res.status}`);
  process.exit(1);
}
const xml = await res.text();
const all = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
const urls = [...new Set(all.filter(u => { try { return new URL(u).host === host; } catch { return false; } }))].slice(0, limit);

console.log(`사이트맵 ${all.length}개 중 ${host} 주소 ${urls.length}개`);
// 사람이 눈으로 확인하는 자리 — 어떤 묶음인지 먼저 보여 준다
const byPrefix = {};
for (const u of urls) {
  const seg = new URL(u).pathname.split('/')[1] || '(루트)';
  byPrefix[seg] = (byPrefix[seg] || 0) + 1;
}
for (const [k, v] of Object.entries(byPrefix).sort((a, b) => b[1] - a[1])) console.log(`  /${k} : ${v}`);

if (!go) {
  console.log('\n마른 실행이다. 실제로 보내려면 --go 를 붙여라.');
  process.exit(0);
}
if (!urls.length) {
  console.error('보낼 주소가 없다.');
  process.exit(1);
}

let sent = 0;
for (let i = 0; i < urls.length; i += BATCH) {
  const urlList = urls.slice(i, i + BATCH);
  const body = { host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList };
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
  console.log(`  묶음 ${i / BATCH + 1}: ${urlList.length}개 → HTTP ${r.status}`);
  if (!r.ok) {
    console.error('  실패 — 멈춘다. 본문:', (await r.text()).slice(0, 300));
    process.exit(1);
  }
  sent += urlList.length;
}
console.log(`보냈다: ${sent}개`);
