// S3 서울 저장소 — 원격 파일 도구의 StorageAdapter(설계 §8-1 (가), 사용자 결정 261212).
//
// AWS SDK 를 들이지 않고 서명(SigV4)을 직접 만든다. 쓰는 것:
//   signPut(key, {ttlSec, bytes})  — 올림용 서명 PUT 주소. content-length 를 서명에 넣어 선언한 크기만 올라간다.
//   signGet(key, {ttlSec, downloadName?}) — 내려받기용 서명 GET 주소. downloadName 이 있으면 Content-Disposition 을 붙인다.
//   signPutForWorker(key, {ttlSec}) — 작업자가 결과를 쓸 서명 PUT(크기 미정). head(key) — 있는지·크기.
//   deleteObject(key) · list(prefix) · sweep(prefix, olderThanSec) — 보관 시간이 지난 파일 지우기.
//
// 자격 증명은 두 가지 중 하나(credentials() 가 돌려준다):
//   (권장) Vercel OIDC → IAM 역할(AssumeRoleWithWebIdentity). 오래 가는 키가 없다. 임시 자격 증명으로 만든
//          서명 주소는 그 자격 증명이 끝나면 같이 끝난다(수명 1시간, 20분 남으면 새로 받는다 — 링크 수명 15분보다 길게).
//   (대안) 고정 접근 키 — 이 버킷만 쓰는 IAM 사용자.
// 버킷·역할 만들기는 infra/doc-files/ 의 CloudFormation 과 안내서를 본다. 여기서는 AWS 에 닿지 않는다(시험은 가짜 fetch).
import crypto from 'node:crypto';

const ALGO = 'AWS4-HMAC-SHA256';
const UNSIGNED = 'UNSIGNED-PAYLOAD';
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();

/** RFC 3986 엄격 인코딩(AWS 규칙) — 경로에서는 '/' 를 남긴다 */
export function awsEncode(s, keepSlash = false) {
  return encodeURIComponent(s)
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(keepSlash ? /%2F/g : /$^/, '/');
}

function amzDates(now) {
  const iso = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return { amzDate: iso, day: iso.slice(0, 8) };
}

function signingKey(secret, day, region, service) {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), service), 'aws4_request');
}

function canonicalQuery(params) {
  return Object.entries(params)
    .map(([k, v]) => [awsEncode(k), awsEncode(String(v))])
    .sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

function canonicalHeaders(headers) {
  const entries = Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')]);
  entries.sort(([a], [b]) => (a < b ? -1 : 1));
  return {
    text: entries.map(([k, v]) => `${k}:${v}\n`).join(''),
    signed: entries.map(([k]) => k).join(';'),
  };
}

/** 서명 주소(쿼리 서명). AWS 문서의 예제 값으로 시험한다 */
export function presignUrl({ method, host, path, creds, region, service = 's3', expiresSec, now = Date.now(), query = {}, headers = {} }) {
  if (!(expiresSec >= 1 && expiresSec <= 604800)) throw new Error('서명 수명은 1초~7일');
  const { amzDate, day } = amzDates(now);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const h = canonicalHeaders({ host, ...headers });
  const params = {
    ...query,
    'X-Amz-Algorithm': ALGO,
    'X-Amz-Credential': `${creds.accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresSec),
    'X-Amz-SignedHeaders': h.signed,
    ...(creds.sessionToken ? { 'X-Amz-Security-Token': creds.sessionToken } : {}),
  };
  const uri = awsEncode(path, true);
  const cq = canonicalQuery(params);
  const canonical = [method, uri, cq, h.text, h.signed, UNSIGNED].join('\n');
  const toSign = [ALGO, amzDate, scope, sha256hex(canonical)].join('\n');
  const sig = crypto.createHmac('sha256', signingKey(creds.secretAccessKey, day, region, service)).update(toSign).digest('hex');
  return `https://${host}${uri}?${cq}&X-Amz-Signature=${sig}`;
}

/** 머리줄 서명(지우기·목록용). 돌려준 머리줄을 그대로 붙여 보낸다 */
export function signHeaders({ method, host, path, creds, region, service = 's3', now = Date.now(), query = {}, headers = {}, payloadHash = EMPTY_SHA256 }) {
  const { amzDate, day } = amzDates(now);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const all = {
    host,
    ...headers,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...(creds.sessionToken ? { 'x-amz-security-token': creds.sessionToken } : {}),
  };
  const h = canonicalHeaders(all);
  const canonical = [method, awsEncode(path, true), canonicalQuery(query), h.text, h.signed, payloadHash].join('\n');
  const toSign = [ALGO, amzDate, scope, sha256hex(canonical)].join('\n');
  const sig = crypto.createHmac('sha256', signingKey(creds.secretAccessKey, day, region, service)).update(toSign).digest('hex');
  const send = { ...all }; delete send.host;
  return { ...send, authorization: `${ALGO} Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${h.signed}, Signature=${sig}` };
}

const xmlText = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const xmlUnescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/**
 * Vercel OIDC 토큰으로 IAM 역할을 맡는다(서명 없는 STS 호출). 끝나기 20분 전까지 같은 자격 증명을 쓴다 —
 * 임시 자격 증명으로 만든 서명 주소는 그 자격 증명과 함께 끝나므로, 가장 긴 링크(15분)보다 넉넉히 남았을 때만 다시 쓴다.
 * getToken() = 요청의 x-vercel-oidc-token 또는 VERCEL_OIDC_TOKEN.
 */
export function webIdentityCredentials({ roleArn, region, getToken, fetchImpl = fetch, sessionName = 'k-labor-doc-files', now = () => Date.now() }) {
  let cached = null;
  return async () => {
    if (cached && cached.expiresAt - now() > 20 * 60_000) return cached;
    const token = await getToken();
    if (!token) throw new Error('OIDC 토큰이 없습니다');
    const q = new URLSearchParams({
      Action: 'AssumeRoleWithWebIdentity', Version: '2011-06-15', RoleArn: roleArn,
      RoleSessionName: sessionName, WebIdentityToken: token, DurationSeconds: '3600',
    });
    const res = await fetchImpl(`https://sts.${region}.amazonaws.com/?${q}`, { method: 'GET', headers: { accept: 'application/xml' } });
    const xml = await res.text();
    if (!res.ok) throw new Error(`역할을 맡지 못했습니다(STS ${res.status})`);
    const [accessKeyId] = xmlText(xml, 'AccessKeyId');
    const [secretAccessKey] = xmlText(xml, 'SecretAccessKey');
    const [sessionToken] = xmlText(xml, 'SessionToken');
    const [expiration] = xmlText(xml, 'Expiration');
    if (!accessKeyId || !secretAccessKey || !sessionToken) throw new Error('STS 응답에 자격 증명이 없습니다');
    cached = { accessKeyId, secretAccessKey, sessionToken, expiresAt: Date.parse(expiration) || now() + 3600_000 };
    return cached;
  };
}

/** 고정 키(대안) */
export const staticCredentials = (accessKeyId, secretAccessKey, sessionToken) => async () => ({ accessKeyId, secretAccessKey, sessionToken });

/** 키가 이 저장소가 쓰는 모양인지 — 버킷 밖·위로 올라가는 경로를 막는다 */
function checkKey(key) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9/._-]{0,500}$/.test(key) || key.includes('..') || key.includes('//')) {
    throw new Error('저장소 키가 이상합니다');
  }
}

/** Content-Disposition — 한글 이름은 RFC 5987(filename*) 로, 따옴표 이름은 ASCII 대체 */
export function contentDisposition(name) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${awsEncode(name)}`;
}

/**
 * @param {{ bucket: string, region: string, credentials: () => Promise<{accessKeyId:string, secretAccessKey:string, sessionToken?:string}>, fetchImpl?: typeof fetch, now?: () => number }} cfg
 */
export function s3Storage({ bucket, region, credentials, fetchImpl = fetch, now = () => Date.now() }) {
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes('.')) throw new Error('버킷 이름이 이상합니다(점 없는 소문자)');
  if (!/^[a-z]{2}-[a-z]+-\d$/.test(region)) throw new Error('리전이 이상합니다');
  const host = `${bucket}.s3.${region}.amazonaws.com`;
  return {
    host,
    async signPut(key, { ttlSec, bytes }) {
      checkKey(key);
      if (!Number.isInteger(bytes) || bytes < 1) throw new Error('올릴 크기를 정수로 주세요');
      const creds = await credentials();
      const url = presignUrl({ method: 'PUT', host, path: `/${key}`, creds, region, expiresSec: ttlSec, now: now(), headers: { 'content-length': String(bytes) } });
      return { url, expiresAt: new Date(now() + ttlSec * 1000).toISOString(), headers: { 'content-length': String(bytes) } };
    },
    /** 작업자(결과 쓰기)용 서명 PUT — 결과 크기를 미리 모르므로 크기는 서명하지 않는다(작업자 출력 상한이 막는다) */
    async signPutForWorker(key, { ttlSec }) {
      checkKey(key);
      const creds = await credentials();
      const url = presignUrl({ method: 'PUT', host, path: `/${key}`, creds, region, expiresSec: ttlSec, now: now() });
      return { url, expiresAt: new Date(now() + ttlSec * 1000).toISOString() };
    },
    /** 있으면 {bytes}, 없으면 null */
    async head(key) {
      checkKey(key);
      const creds = await credentials();
      const headers = signHeaders({ method: 'HEAD', host, path: `/${key}`, creds, region, now: now() });
      const res = await fetchImpl(`https://${host}/${awsEncode(key, true)}`, { method: 'HEAD', headers });
      if (res.status === 404 || res.status === 403) return null;
      if (!res.ok) throw new Error(`파일 정보를 읽지 못했습니다(S3 ${res.status})`);
      return { bytes: Number(res.headers.get('content-length') ?? 0) };
    },
    async signGet(key, { ttlSec, downloadName } = {}) {
      checkKey(key);
      const creds = await credentials();
      const query = downloadName ? { 'response-content-disposition': contentDisposition(downloadName) } : {};
      const url = presignUrl({ method: 'GET', host, path: `/${key}`, creds, region, expiresSec: ttlSec, now: now(), query });
      return { url, expiresAt: new Date(now() + ttlSec * 1000).toISOString() };
    },
    async deleteObject(key) {
      checkKey(key);
      const creds = await credentials();
      const headers = signHeaders({ method: 'DELETE', host, path: `/${key}`, creds, region, now: now() });
      const res = await fetchImpl(`https://${host}/${awsEncode(key, true)}`, { method: 'DELETE', headers });
      if (!res.ok && res.status !== 404) throw new Error(`지우지 못했습니다(S3 ${res.status})`);
    },
    async list(prefix) {
      checkKey(prefix);
      const creds = await credentials();
      const out = [];
      let token = '';
      for (let page = 0; page < 100; page++) {
        const query = { 'list-type': '2', prefix, ...(token ? { 'continuation-token': token } : {}) };
        const headers = signHeaders({ method: 'GET', host, path: '/', creds, region, now: now(), query });
        const res = await fetchImpl(`https://${host}/?${canonicalQuery(query)}`, { method: 'GET', headers });
        const xml = await res.text();
        if (!res.ok) throw new Error(`목록을 읽지 못했습니다(S3 ${res.status})`);
        for (const block of xmlText(xml, 'Contents')) {
          const [k] = xmlText(block, 'Key');
          const [lm] = xmlText(block, 'LastModified');
          if (k) out.push({ key: xmlUnescape(k), lastModified: Date.parse(lm) });
        }
        const [truncated] = xmlText(xml, 'IsTruncated');
        [token] = xmlText(xml, 'NextContinuationToken');
        if (truncated !== 'true' || !token) break;
        token = xmlUnescape(token);
      }
      return out;
    },
    /** 보관 시간이 지난 파일을 지운다. 지운 수를 돌려준다 */
    async sweep(prefix, olderThanSec) {
      let n = 0;
      for (const o of await this.list(prefix)) {
        if (now() - o.lastModified > olderThanSec * 1000) { await this.deleteObject(o.key); n++; }
      }
      return n;
    },
  };
}
