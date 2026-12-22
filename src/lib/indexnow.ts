/**
 * IndexNow — 새 글·고친 글 주소를 검색엔진에 바로 알린다.
 *
 * 왜 (2026-12-22 실측).
 *   Claude 의 웹검색은 Brave 색인을, ChatGPT 는 빙 색인을 쓴다. 우리가 붙어 있던 콘솔은
 *   구글·네이버뿐이라 그 둘에는 **발행 사실을 알릴 창구가 없었다.** 실제로 「주휴수당」 질의에
 *   우리 글 9건 중 한 건도 안 떴고, 우리 글 제목을 그대로 검색해도 안 나왔다 — 색인에 없다.
 *   IndexNow 참여처는 bing · naver · yandex · seznam · yep 다. 한 번 쏘면 같이 받는다.
 *   🔴 **Brave 는 IndexNow 에 참여하지 않는다.** Brave 쪽은 이것으로 해결되지 않는다.
 *
 * 규칙.
 *   · 키가 없으면 아무것도 하지 않는다. 설정 안 된 환경에서 조용히 성공한 척하지 않고 skipped 를 돌려준다.
 *   · 던지지 않는다. 발행·재검증을 IndexNow 실패로 막지 않는다.
 *   · 한 번에 10,000개까지. 그 이상은 잘라 보내고 몇 개를 잘랐는지 돌려준다.
 */
import { SITE_URL } from '@/lib/constants';

export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/IndexNow';
/**
 * 소유 증명용 공개 토큰이다 — **비밀값이 아니다.** 규격상 `https://<호스트>/<키>.txt` 로
 * 누구나 읽을 수 있어야 하고, 그 파일이 `public/` 에 같은 이름으로 들어 있다.
 *
 * 🔴 **새로 만들지 않고 2026-08-26 부터 쓰던 키를 그대로 쓴다.** 처음에 새 키를 냈다가
 * 듀엣이 잡아 줬다 — 키가 둘이면 같은 사이트를 두 주인이 주장하는 꼴이고, 옛 키로 쌓인
 * 제출 이력(빙 누적 915건)과도 끊긴다.
 * 소스와 파일이 어긋나면 조용히 아무 일도 안 일어나므로 **한 군데서 읽고, 시험이 파일을 본다.**
 */
export const INDEXNOW_PUBLIC_KEY = '54aab883f46bef44f70655213505fd9b';
/** IndexNow 규격 상한 */
export const INDEXNOW_MAX_URLS = 10_000;
/** 응답을 기다리는 상한 */
export const INDEXNOW_TIMEOUT_MS = 5_000;

export type IndexNowResult =
  | { ok: true; submitted: number; dropped: number; status: number }
  | { ok: false; reason: 'disabled' | 'not-production' | 'no-urls' | 'bad-host' | 'request-failed'; detail?: string };

export type IndexNowPayload = {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
};

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/**
 * 보낼 몸통을 만든다. 네트워크를 타지 않으므로 시험은 이 함수만 본다.
 * 사이트 밖 주소와 겹친 주소는 뺀다 — 규격상 host 가 다른 주소를 함께 보내면 전부 거절된다.
 */
export function buildIndexNowPayload(urls: string[], key: string, siteUrl = SITE_URL): IndexNowPayload | null {
  const host = hostOf(siteUrl);
  if (!host || !key) return null;
  const seen = new Set<string>();
  for (const raw of urls) {
    const u = (raw || '').trim();
    if (!u || hostOf(u) !== host) continue;
    seen.add(u);
    if (seen.size >= INDEXNOW_MAX_URLS) break;
  }
  if (!seen.size) return null;
  return { host, key, keyLocation: `${siteUrl}/${key}.txt`, urlList: [...seen] };
}

/** 같은 호스트인 주소만 센다 — buildIndexNowPayload 가 몇 개를 버렸는지 알려 주려고 따로 둔다 */
function sameHostCount(urls: string[], siteUrl: string): number {
  const host = hostOf(siteUrl);
  if (!host) return 0;
  return new Set(urls.filter(u => hostOf((u || '').trim()) === host)).size;
}

/**
 * 🔴 미리보기 배포에서 쏘면 안 된다 — PR 마다 주소를 제출하게 되고, 미리보기 호스트는
 * 키 파일이 같은 자리에 있어도 우리가 알리려는 주소가 아니다. 운영에서만 쏜다.
 * `INDEXNOW_OFF=1` 로 운영에서도 끌 수 있다(사고 때 한 칸으로 멈추는 손잡이).
 */
function sendingAllowed(): { ok: true } | { ok: false; reason: 'disabled' | 'not-production' } {
  if (process.env.INDEXNOW_OFF === '1') return { ok: false, reason: 'disabled' };
  const env = process.env.VERCEL_ENV;
  // 로컬 개발(VERCEL_ENV 없음)에서는 쏘지 않는다. 운영 배포에서만 쏜다.
  if (env !== 'production') return { ok: false, reason: 'not-production' };
  return { ok: true };
}

export async function submitToIndexNow(urls: string[], siteUrl = SITE_URL): Promise<IndexNowResult> {
  const gate = sendingAllowed();
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const key = process.env.INDEXNOW_KEY || INDEXNOW_PUBLIC_KEY;
  if (!hostOf(siteUrl)) return { ok: false, reason: 'bad-host' };
  const payload = buildIndexNowPayload(urls, key, siteUrl);
  if (!payload) return { ok: false, reason: 'no-urls' };
  const dropped = Math.max(0, sameHostCount(urls, siteUrl) - payload.urlList.length);
  try {
    const res = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
      // 🔴 상한이 없으면 저쪽이 응답을 안 줄 때 재검증 라우트가 함수 시간 상한까지 붙잡힌다.
      //    캐시는 이미 비운 뒤라 글은 멀쩡하지만, 이 라우트를 부르는 크론이 기다린다(듀엣 지적).
      signal: AbortSignal.timeout(INDEXNOW_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, reason: 'request-failed', detail: `HTTP ${res.status}` };
    return { ok: true, submitted: payload.urlList.length, dropped, status: res.status };
  } catch (error) {
    return { ok: false, reason: 'request-failed', detail: error instanceof Error ? error.message : 'unknown' };
  }
}
