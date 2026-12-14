// 원격판 결과 링크 — 편집기 링크가 /hwp-editor 의 링크 읽기와 맞물리는지, 고객 파일 이름이 저장소 키에 안 들어가는지.
import { describe, expect, it } from 'vitest';
import {
  DOWNLOAD_TTL_SEC, EDITOR_TTL_SEC, EMBED_PATH, downloadName, editorLink, fileObjectKey, memoryStorage, newFileId, resultLinks, userScope,
} from '../../tools/k-labor/lib/doc-links.mjs';
import { parseOpenLink } from '@/lib/hwp/open-link';
import { MAX_EDIT_BYTES, MAX_EDIT_BYTES_SMALL } from '@/lib/hwp/limits';

const SITE = 'https://yellowenvelope.kr';
const MB = 1024 * 1024;

async function setup(_kind: string, now = 1_700_000_000_000) {
  const storage = memoryStorage('storage.test', () => now);
  const key = fileObjectKey(userScope('user-a'), newFileId());
  await storage.put(key, new Uint8Array(3));
  return { storage, key };
}

describe('원격판 결과 링크', () => {
  it('저장소 키는 사람 칸(해시)과 무작위 id 뿐이다', () => {
    const a = userScope('user-a');
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(userScope('user-b')).not.toBe(a);
    const key = fileObjectKey(a, newFileId());
    expect(key).toMatch(/^files\/[0-9a-f]{32}\/[0-9a-f-]{36}$/);
    expect(() => fileObjectKey(a, '../x')).toThrow();
    expect(() => fileObjectKey('user-a', newFileId())).toThrow();
    expect(downloadName('../(주)예시상사/결과보고서.hwpx', 'hwp')).toBe('결과보고서.hwp');
    expect(downloadName('', 'hwpx')).toBe('결과.hwpx');
    expect(downloadName('a"b\u0000.hwp', 'hwp')).toBe('ab.hwp');
  });

  it('편집기 링크는 서명 주소를 # 뒤에 넣고, 편집기가 그대로 읽는다', async () => {
    const { storage, key } = await setup('hwp');
    const r = await resultLinks({ storage, key, name: '결과보고서_수정.hwp', kind: 'hwp', bytes: 26 * MB, siteUrl: SITE });
    expect(r.editorUrl!.startsWith(`${SITE}/hwp-editor#open=`)).toBe(true);
    const u = new URL(r.editorUrl!);
    expect(u.search).toBe('');
    const parsed = parseOpenLink(u.hash, ['storage.test']);
    expect(parsed).toMatchObject({ ok: true, link: { name: '결과보고서_수정.hwp' } });
    if (parsed?.ok) {
      expect(parsed.link.url.pathname).toBe(`/${key}`);
      // 편집기용 서명에는 내려받기 이름(Content-Disposition)을 붙이지 않는다
      expect(parsed.link.url.searchParams.get('download')).toBeNull();
    }
    expect(new URL(r.downloadUrl).searchParams.get('download')).toBe('결과보고서_수정.hwp');
  });

  it('수명: 내려받기 10분, 편집기 15분', async () => {
    const now = 1_700_000_000_000;
    const { storage, key } = await setup('hwpx', now);
    const r = await resultLinks({ storage, key, name: 'a.hwpx', kind: 'hwpx', bytes: MB, siteUrl: SITE });
    expect(Date.parse(r.downloadExpiresAt) - now).toBe(DOWNLOAD_TTL_SEC * 1000);
    expect(Date.parse(r.editorExpiresAt!) - now).toBe(EDITOR_TTL_SEC * 1000);
    expect(DOWNLOAD_TTL_SEC).toBe(600);
    expect(EDITOR_TTL_SEC).toBe(900);
  });

  it('편집기 한도를 넘으면 편집기 링크를 주지 않고, 휴대폰 한도를 넘으면 알린다', async () => {
    const { storage, key } = await setup('hwpx');
    const huge = await resultLinks({ storage, key, name: 'a.hwpx', kind: 'hwpx', bytes: MAX_EDIT_BYTES + 1, siteUrl: SITE });
    expect(huge.editorUrl).toBeUndefined();
    expect(huge.editorNote).toContain('64MB');
    const mid = await resultLinks({ storage, key, name: 'a.hwpx', kind: 'hwpx', bytes: MAX_EDIT_BYTES_SMALL + 1, siteUrl: SITE });
    expect(mid.editorUrl).toBeDefined();
    expect(mid.editorNote).toContain('휴대폰');
  });

  it('한글이 아니면 내려받기 링크만', async () => {
    const { storage, key } = await setup('xlsx');
    const r = await resultLinks({ storage, key, name: 'a.xlsx', kind: 'xlsx', bytes: MB, siteUrl: SITE });
    expect(Object.keys(r).sort()).toEqual(['downloadExpiresAt', 'downloadUrl']);
  });

  it('보내기 자리가 있으면 표를 # 뒤에 싣고, 대화 안 편집 주소와 saveFileId 를 준다', async () => {
    const { storage, key } = await setup('hwp');
    const token = `${'a'.repeat(40)}.${'b'.repeat(43)}`;
    const save = { fileId: `${newFileId()}.hwpx`, token, expiresAt: new Date().toISOString() };
    const r = await resultLinks({ storage, key, name: '보고서.hwp', kind: 'hwp', bytes: MB, siteUrl: SITE, save });
    expect(r.saveFileId).toBe(save.fileId);
    expect(r.saveNote).toContain('대화로 보내기');
    expect(r.embedUrl!.startsWith(`${SITE}${EMBED_PATH}#open=`)).toBe(true);
    for (const url of [r.editorUrl!, r.embedUrl!]) {
      const parsed = parseOpenLink(new URL(url).hash, ['storage.test']);
      expect(parsed).toMatchObject({ ok: true, link: { name: '보고서.hwp', save: token } });
    }
    // 모양이 다른 표는 편집기가 버린다(서버가 어차피 거절하지만 화면에 버튼을 띄우지 않게)
    const bad = parseOpenLink(new URL(editorLink(SITE, 'https://storage.test/x', 'a.hwp', { save: 'nope' })).hash, ['storage.test']);
    expect(bad).toMatchObject({ ok: true });
    expect(bad?.ok && bad.link.save).toBeFalsy();
    // 한글이 아니거나 편집기 한도를 넘으면 자리도 주지 않는다
    const xlsx = await resultLinks({ storage, key, name: 'a.xlsx', kind: 'xlsx', bytes: MB, siteUrl: SITE, save });
    expect(xlsx.saveFileId).toBeUndefined();
    const huge = await resultLinks({ storage, key, name: 'a.hwpx', kind: 'hwpx', bytes: MAX_EDIT_BYTES + 1, siteUrl: SITE, save });
    expect(huge.saveFileId).toBeUndefined();
    expect(() => editorLink(SITE, 'https://storage.test/x', 'a.hwp', { path: '/admin' })).toThrow();
  });

  it('사이트·서명 주소는 https 만', () => {
    expect(() => editorLink('http://yellowenvelope.kr', 'https://s.test/x', 'a.hwp')).toThrow();
    expect(() => editorLink(SITE, 'http://s.test/x', 'a.hwp')).toThrow();
    expect(editorLink('http://localhost:3000', 'https://s.test/x', 'a.hwp')).toMatch(/^http:\/\/localhost:3000\/hwp-editor#/);
  });

  it('보관 1시간이 지나면 지운다', async () => {
    let now = 0;
    const storage = memoryStorage('storage.test', () => now);
    await storage.put('results/x.hwp', new Uint8Array(1));
    now = 59 * 60 * 1000; await storage.sweep();
    expect(storage.objects.size).toBe(1);
    now = 61 * 60 * 1000; await storage.sweep();
    expect(storage.objects.size).toBe(0);
  });
});
