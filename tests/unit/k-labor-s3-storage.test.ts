import { describe, expect, it } from 'vitest';
import {
  presignUrl, signHeaders, contentDisposition, s3Storage, staticCredentials, webIdentityCredentials, awsEncode,
} from '../../tools/k-labor/lib/s3-storage.mjs';

// AWS 문서(Signature Version 4, S3) 예제 값
const creds = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
const at = Date.parse('2013-05-24T00:00:00Z');
const host = 'examplebucket.s3.amazonaws.com';
const sigOf = (auth: string) => auth.split('Signature=')[1];

describe('S3 서명(SigV4) — AWS 문서 예제와 같은 값', () => {
  it('서명 주소 GET', () => {
    const u = presignUrl({ method: 'GET', host, path: '/test.txt', creds, region: 'us-east-1', expiresSec: 86400, now: at });
    expect(u.split('X-Amz-Signature=')[1]).toBe('aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
  });
  it('머리줄 서명 GET(Range)', () => {
    const h = signHeaders({ method: 'GET', host, path: '/test.txt', creds, region: 'us-east-1', now: at, headers: { range: 'bytes=0-9' } });
    expect(sigOf(h.authorization)).toBe('f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });
  it('머리줄 서명 목록(max-keys, prefix)', () => {
    const h = signHeaders({ method: 'GET', host, path: '/', creds, region: 'us-east-1', now: at, query: { 'max-keys': '2', prefix: 'J' } });
    expect(sigOf(h.authorization)).toBe('34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
  });
  it('수명은 1초~7일', () => {
    expect(() => presignUrl({ method: 'GET', host, path: '/a', creds, region: 'us-east-1', expiresSec: 0, now: at })).toThrow();
    expect(() => presignUrl({ method: 'GET', host, path: '/a', creds, region: 'us-east-1', expiresSec: 604801, now: at })).toThrow();
  });
  it('AWS 인코딩', () => {
    expect(awsEncode("a b!'()*/c")).toBe('a%20b%21%27%28%29%2A%2Fc');
    expect(awsEncode('a/b', true)).toBe('a/b');
  });
});

const now = () => Date.parse('2026-12-12T05:00:00Z');
const tmp = { accessKeyId: 'ASIAEXAMPLE', secretAccessKey: 'secret', sessionToken: 'tok+/=' };

describe('s3Storage', () => {
  it('서울 리전 주소, 올림 주소에 크기·임시 토큰이 서명된다', async () => {
    const s = s3Storage({ bucket: 'k-labor-doc-files', region: 'ap-northeast-2', credentials: staticCredentials(tmp.accessKeyId, tmp.secretAccessKey, tmp.sessionToken), now });
    expect(s.host).toBe('k-labor-doc-files.s3.ap-northeast-2.amazonaws.com');
    const put = await s.signPut('files/abc/x', { ttlSec: 900, bytes: 1234 });
    const u = new URL(put.url);
    expect(u.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;host');
    expect(u.searchParams.get('X-Amz-Security-Token')).toBe('tok+/=');
    expect(u.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(u.searchParams.get('X-Amz-Credential')).toContain('/20261212/ap-northeast-2/s3/aws4_request');
    expect(put.headers['content-length']).toBe('1234');
    expect(put.expiresAt).toBe('2026-12-12T05:15:00.000Z');
    await expect(s.signPut('files/abc/x', { ttlSec: 900, bytes: 0 })).rejects.toThrow();
  });
  it('내려받기 주소에 한글 이름(RFC 5987)', async () => {
    const s = s3Storage({ bucket: 'b-test', region: 'ap-northeast-2', credentials: staticCredentials('A', 'S'), now });
    const g = await s.signGet('files/abc/x', { ttlSec: 600, downloadName: '근로계약서 "최종".hwpx' });
    const cd = new URL(g.url).searchParams.get('response-content-disposition');
    expect(cd).toBe(contentDisposition('근로계약서 "최종".hwpx'));
    expect(cd).toContain("filename*=UTF-8''%EA%B7%BC");
    expect(cd).not.toMatch(/"[^"]*"[^;]*"/);
  });
  it('이상한 키·버킷·리전은 거절', async () => {
    const s = s3Storage({ bucket: 'b-test', region: 'ap-northeast-2', credentials: staticCredentials('A', 'S'), now });
    for (const k of ['../x', 'files//x', '/files/x', 'files/../x', '']) await expect(s.signGet(k, { ttlSec: 60 })).rejects.toThrow();
    expect(() => s3Storage({ bucket: 'a.b.c', region: 'ap-northeast-2', credentials: staticCredentials('A', 'S') })).toThrow();
    expect(() => s3Storage({ bucket: 'ok-b', region: 'seoul', credentials: staticCredentials('A', 'S') })).toThrow();
  });
  it('목록(여러 쪽)·오래된 것만 지우기·없는 파일 지우기는 괜찮음', async () => {
    const calls: { method: string; url: string; auth: string }[] = [];
    const pages = [
      `<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>t&amp;2</NextContinuationToken>
        <Contents><Key>files/a/old</Key><LastModified>2026-12-12T03:00:00.000Z</LastModified></Contents></ListBucketResult>`,
      `<ListBucketResult><IsTruncated>false</IsTruncated>
        <Contents><Key>files/a/new</Key><LastModified>2026-12-12T04:50:00.000Z</LastModified></Contents></ListBucketResult>`,
    ];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const h = init.headers as Record<string, string>;
      calls.push({ method: init.method!, url, auth: h.authorization });
      if (init.method === 'GET') return new Response(pages[calls.filter((c) => c.method === 'GET').length - 1], { status: 200 });
      return new Response(null, { status: url.endsWith('/gone') ? 404 : 204 });
    }) as unknown as typeof fetch;
    const s = s3Storage({ bucket: 'b-test', region: 'ap-northeast-2', credentials: staticCredentials('A', 'S'), fetchImpl, now });
    expect(await s.sweep('files/', 3600)).toBe(1);
    expect(calls[1].url).toContain('continuation-token=t%262');
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.url)).toEqual(['https://b-test.s3.ap-northeast-2.amazonaws.com/files/a/old']);
    expect(calls.every((c) => c.auth.startsWith('AWS4-HMAC-SHA256 Credential=A/20261212/ap-northeast-2/s3/'))).toBe(true);
    await s.deleteObject('files/a/gone');
  });
  it('작업자용 PUT 은 크기를 서명하지 않고, head 는 크기·없음을 돌려준다', async () => {
    const fetchImpl = (async (url: string, init: RequestInit) => {
      expect(init.method).toBe('HEAD');
      return url.endsWith('/none') ? new Response(null, { status: 404 }) : new Response(null, { status: 200, headers: { 'content-length': '77' } });
    }) as unknown as typeof fetch;
    const s = s3Storage({ bucket: 'b-test', region: 'ap-northeast-2', credentials: staticCredentials('A', 'S'), fetchImpl, now });
    const w = await s.signPutForWorker('files/a/x', { ttlSec: 300 });
    expect(new URL(w.url).searchParams.get('X-Amz-SignedHeaders')).toBe('host');
    expect(await s.head('files/a/x')).toEqual({ bytes: 77 });
    expect(await s.head('files/a/none')).toBeNull();
  });
  it('OIDC 로 역할 맡기 — 한 번 받아 끝나기 20분 전까지 다시 쓴다(링크 15분이 자격 증명보다 먼저 끝나게)', async () => {
    let t = Date.parse('2026-12-12T05:00:00Z');
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response(`<AssumeRoleWithWebIdentityResponse><AssumeRoleWithWebIdentityResult><Credentials>
        <AccessKeyId>ASIA${urls.length}</AccessKeyId><SecretAccessKey>s</SecretAccessKey><SessionToken>tok</SessionToken>
        <Expiration>2026-12-12T06:00:00Z</Expiration></Credentials></AssumeRoleWithWebIdentityResult></AssumeRoleWithWebIdentityResponse>`);
    }) as unknown as typeof fetch;
    const get = webIdentityCredentials({ roleArn: 'arn:aws:iam::123456789012:role/r', region: 'ap-northeast-2', getToken: async () => 'oidc.jwt', fetchImpl, now: () => t });
    expect((await get()).accessKeyId).toBe('ASIA1');
    t += 39 * 60_000;
    expect((await get()).accessKeyId).toBe('ASIA1');
    t += 2 * 60_000;
    expect((await get()).accessKeyId).toBe('ASIA2');
    const u = new URL(urls[0]);
    expect(u.host).toBe('sts.ap-northeast-2.amazonaws.com');
    expect(u.searchParams.get('Action')).toBe('AssumeRoleWithWebIdentity');
    expect(u.searchParams.get('WebIdentityToken')).toBe('oidc.jwt');
  });
  it('OIDC 토큰이 없거나 STS 가 거절하면 멈춘다', async () => {
    const noTok = webIdentityCredentials({ roleArn: 'r', region: 'ap-northeast-2', getToken: async () => '', fetchImpl: fetch });
    await expect(noTok()).rejects.toThrow('OIDC');
    const denied = webIdentityCredentials({
      roleArn: 'r', region: 'ap-northeast-2', getToken: async () => 'x',
      fetchImpl: (async () => new Response('<Error/>', { status: 403 })) as unknown as typeof fetch,
    });
    await expect(denied()).rejects.toThrow('403');
  });
});
