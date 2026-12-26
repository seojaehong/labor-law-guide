// 암호 걸린 xlsx 풀기 — ECMA-376 문서 암호화(MS-OFFCRYPTO) Standard(AES-128/192/256, SHA-1)·Agile(AES-CBC, SHA-1/256/384/512).
// 바이트 입력 → 바이트 출력, fs·네트워크 없음. node:crypto 만 쓴다(새 패키지 없음).
// ★ 암호는 이 함수 밖으로 나가지 않는다 — 결과·오류 글에 싣지 않는다.
// ★ 데이터 무결성(HMAC) 검사는 하지 않는다. 풀린 결과가 zip(xlsx)이 아니면 실패로 돌린다.
import { createDecipheriv, createHash } from 'node:crypto';

export type DecryptFailCode = 'NOT_ENCRYPTED' | 'BAD_CONTAINER' | 'UNSUPPORTED_ENCRYPTION' | 'WRONG_PASSWORD' | 'TOO_LARGE';
export type DecryptResult = { ok: true; bytes: Uint8Array; method: 'standard' | 'agile' } | { ok: false; code: DecryptFailCode; message: string };

const CFB_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** 복합 문서(CFB) 머리인가 — 암호 걸린 xlsx·옛 xls 가 이 모양이다 */
export function isCompoundFile(bytes: Uint8Array): boolean {
  return bytes.length >= 512 && CFB_SIG.every((b, i) => bytes[i] === b);
}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) + b[o + 3] * 0x1000000;
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;

class CfbError extends Error {}

/** CFB 에서 이름으로 스트림 몇 개를 읽는다(최상위·하위 구분 없이 이름만 본다). 크기 상한 maxBytes */
export function readCfbStreams(bytes: Uint8Array, names: string[], maxBytes: number): Map<string, Uint8Array> {
  if (!isCompoundFile(bytes)) throw new CfbError('복합 문서 형식이 아닙니다.');
  const shift = u16(bytes, 0x1e);
  if (shift !== 9 && shift !== 12) throw new CfbError('복합 문서 섹터 크기가 올바르지 않습니다.');
  const secSize = 1 << shift;
  const miniShift = u16(bytes, 0x20);
  if (miniShift !== 6) throw new CfbError('복합 문서 작은 섹터 크기가 올바르지 않습니다.');
  const miniSize = 1 << miniShift;
  const nSectors = Math.floor((bytes.length - secSize) / secSize);
  const sectorAt = (n: number) => {
    if (n >= nSectors) throw new CfbError('복합 문서 섹터 번호가 파일 밖을 가리킵니다.');
    const off = (n + 1) * secSize;
    return bytes.subarray(off, off + secSize);
  };
  // DIFAT → FAT 섹터 목록
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = u32(bytes, 0x4c + i * 4);
    if (s !== FREESECT && s !== ENDOFCHAIN) fatSectors.push(s);
  }
  let difat = u32(bytes, 0x44);
  let guard = 0;
  while (difat !== ENDOFCHAIN && difat !== FREESECT) {
    if (++guard > nSectors) throw new CfbError('복합 문서 DIFAT 고리가 끝나지 않습니다.');
    const sec = sectorAt(difat);
    const per = secSize / 4 - 1;
    for (let i = 0; i < per; i++) {
      const s = u32(sec, i * 4);
      if (s !== FREESECT && s !== ENDOFCHAIN) fatSectors.push(s);
    }
    difat = u32(sec, per * 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    const sec = sectorAt(s);
    for (let i = 0; i < secSize / 4; i++) fat.push(u32(sec, i * 4));
  }
  const chain = (start: number, table: number[], limit: number) => {
    const out: number[] = [];
    let s = start;
    while (s !== ENDOFCHAIN && s !== FREESECT) {
      if (s >= table.length || out.length > limit) throw new CfbError('복합 문서 섹터 고리가 올바르지 않습니다.');
      out.push(s);
      s = table[s];
    }
    return out;
  };
  const readChain = (start: number, size: number) => {
    const secs = chain(start, fat, nSectors);
    const buf = new Uint8Array(secs.length * secSize);
    secs.forEach((s, i) => buf.set(sectorAt(s), i * secSize));
    return size >= 0 ? buf.subarray(0, Math.min(size, buf.length)) : buf;
  };
  // 디렉터리
  const dir = readChain(u32(bytes, 0x30), -1);
  type Entry = { name: string; type: number; start: number; size: number };
  const entries: Entry[] = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nameLen = u16(dir, o + 0x40);
    const type = dir[o + 0x42];
    if (type === 0 || nameLen < 2 || nameLen > 64) continue;
    const name = Buffer.from(dir.subarray(o, o + nameLen - 2)).toString('utf16le');
    entries.push({ name, type, start: u32(dir, o + 0x74), size: u32(dir, o + 0x78) });
  }
  const root = entries.find((e) => e.type === 5);
  if (!root) throw new CfbError('복합 문서에 뿌리 항목이 없습니다.');
  const cutoff = u32(bytes, 0x38) || 4096;
  let mini: { stream: Uint8Array; fat: number[] } | null = null;
  const miniData = () => {
    if (mini) return mini;
    const stream = readChain(root.start, root.size);
    const mfat: number[] = [];
    const mfStart = u32(bytes, 0x3c);
    if (mfStart !== ENDOFCHAIN) {
      const raw = readChain(mfStart, -1);
      for (let i = 0; i + 4 <= raw.length; i += 4) mfat.push(u32(raw, i));
    }
    mini = { stream, fat: mfat };
    return mini;
  };
  const out = new Map<string, Uint8Array>();
  for (const want of names) {
    const e = entries.find((x) => x.type === 2 && x.name === want);
    if (!e) continue;
    if (e.size > maxBytes) throw new CfbError(`스트림 ${want} 가 상한 ${maxBytes} 바이트를 넘습니다.`);
    if (e.size < cutoff) {
      const m = miniData();
      const secs = chain(e.start, m.fat, m.stream.length / miniSize + 1);
      const buf = new Uint8Array(secs.length * miniSize);
      secs.forEach((s, i) => {
        if ((s + 1) * miniSize > m.stream.length) throw new CfbError('복합 문서 작은 섹터가 스트림 밖을 가리킵니다.');
        buf.set(m.stream.subarray(s * miniSize, (s + 1) * miniSize), i * miniSize);
      });
      out.set(want, buf.subarray(0, e.size));
    } else {
      const buf = readChain(e.start, e.size);
      if (buf.length < e.size) throw new CfbError(`스트림 ${want} 가 잘렸습니다.`);
      out.set(want, buf);
    }
  }
  return out;
}

const hashOf = (alg: string, ...parts: Uint8Array[]) => {
  const h = createHash(alg);
  for (const p of parts) h.update(p);
  return new Uint8Array(h.digest());
};
const le32 = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
};
const utf16 = (s: string) => new Uint8Array(Buffer.from(s, 'utf16le'));
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

function aes(mode: 'ecb' | 'cbc', key: Uint8Array, data: Uint8Array, iv?: Uint8Array): Uint8Array {
  const bits = key.length * 8;
  if (![128, 192, 256].includes(bits)) throw new CfbError('지원하지 않는 AES 키 길이입니다.');
  const d = createDecipheriv(`aes-${bits}-${mode}`, key, mode === 'ecb' ? null : iv!);
  d.setAutoPadding(false);
  const usable = data.subarray(0, data.length - (data.length % 16));
  return new Uint8Array(Buffer.concat([d.update(usable), d.final()]));
}

/** Standard 암호화 — 키 = SHA-1 50,000회 + 0x36/0x5C 파생(MS-OFFCRYPTO 2.3.4.7) */
export function standardKey(password: string, salt: Uint8Array, keyBytes: number): Uint8Array {
  let h = hashOf('sha1', salt, utf16(password));
  for (let i = 0; i < 50000; i++) h = hashOf('sha1', le32(i), h);
  const hf = hashOf('sha1', h, le32(0));
  const buf1 = new Uint8Array(64).fill(0x36);
  const buf2 = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < hf.length; i++) {
    buf1[i] ^= hf[i];
    buf2[i] ^= hf[i];
  }
  const x = new Uint8Array([...hashOf('sha1', buf1), ...hashOf('sha1', buf2)]);
  return x.subarray(0, keyBytes);
}

function decryptStandard(info: Uint8Array, pkg: Uint8Array, password: string): DecryptResult {
  // 버전(4) · Flags(4) · HeaderSize(4) · EncryptionHeader · EncryptionVerifier
  const headerSize = u32(info, 8);
  const h = 12;
  const algId = u32(info, h + 8);
  const keyBits = u32(info, h + 16);
  if (![0x660e, 0x660f, 0x6610].includes(algId)) return { ok: false, code: 'UNSUPPORTED_ENCRYPTION', message: 'AES 가 아닌 Standard 암호화(RC4 등)는 풀지 않습니다.' };
  const keyBytes = (keyBits || 128) / 8;
  const v = h + headerSize;
  const saltSize = u32(info, v);
  const salt = info.subarray(v + 4, v + 4 + saltSize);
  const encVerifier = info.subarray(v + 4 + saltSize, v + 20 + saltSize);
  const hashSize = u32(info, v + 20 + saltSize);
  const encHash = info.subarray(v + 24 + saltSize, v + 24 + saltSize + 32);
  const key = standardKey(password, salt, keyBytes);
  const verifier = aes('ecb', key, encVerifier);
  const vhash = aes('ecb', key, encHash).subarray(0, hashSize);
  if (!sameBytes(hashOf('sha1', verifier), vhash)) return { ok: false, code: 'WRONG_PASSWORD', message: '암호가 맞지 않습니다.' };
  const size = u32(pkg, 0) + u32(pkg, 4) * 0x100000000;
  const plain = aes('ecb', key, pkg.subarray(8));
  if (size > plain.length) return { ok: false, code: 'BAD_CONTAINER', message: '암호화된 본문이 잘렸습니다.' };
  return { ok: true, bytes: plain.subarray(0, size), method: 'standard' };
}

const HASH_ALG: Record<string, string> = { SHA1: 'sha1', 'SHA-1': 'sha1', SHA256: 'sha256', 'SHA-256': 'sha256', SHA384: 'sha384', 'SHA-384': 'sha384', SHA512: 'sha512', 'SHA-512': 'sha512' };
const BLOCK_VERIFIER_INPUT = new Uint8Array([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]);
const BLOCK_VERIFIER_VALUE = new Uint8Array([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]);
const BLOCK_KEY = new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]);

/** 길이 맞추기 — 길면 자르고 짧으면 pad 로 채운다(MS-OFFCRYPTO 2.3.4.11·2.3.4.12) */
function fit(b: Uint8Array, n: number, pad: number): Uint8Array {
  if (b.length >= n) return b.subarray(0, n);
  const out = new Uint8Array(n).fill(pad);
  out.set(b);
  return out;
}

function attr(tag: string, name: string): string | null {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;
}

function decryptAgile(info: Uint8Array, pkg: Uint8Array, password: string): DecryptResult {
  const xml = Buffer.from(info.subarray(8)).toString('utf8');
  const keyData = /<(?:\w+:)?keyData\b[^>]*>/.exec(xml)?.[0];
  const enc = /<(?:\w+:)?encryptedKey\b[^>]*>/.exec(xml)?.[0];
  if (!keyData || !enc) return { ok: false, code: 'UNSUPPORTED_ENCRYPTION', message: '암호 정보(Agile)에 암호 키 항목이 없습니다.' };
  const kdHash = HASH_ALG[attr(keyData, 'hashAlgorithm') ?? ''];
  const pwHash = HASH_ALG[attr(enc, 'hashAlgorithm') ?? ''];
  const kdCipher = attr(keyData, 'cipherAlgorithm');
  const pwCipher = attr(enc, 'cipherAlgorithm');
  const chain = [attr(keyData, 'cipherChaining'), attr(enc, 'cipherChaining')];
  if (!kdHash || !pwHash || kdCipher !== 'AES' || pwCipher !== 'AES' || chain.some((c) => c !== 'ChainingModeCBC'))
    return { ok: false, code: 'UNSUPPORTED_ENCRYPTION', message: 'AES-CBC·SHA 계열이 아닌 Agile 암호화는 풀지 않습니다.' };
  const b64 = (s: string | null) => new Uint8Array(Buffer.from(s ?? '', 'base64'));
  const spin = Number(attr(enc, 'spinCount'));
  if (!Number.isInteger(spin) || spin < 0 || spin > 10_000_000) return { ok: false, code: 'UNSUPPORTED_ENCRYPTION', message: '암호 반복 횟수가 올바르지 않습니다.' };
  const pwSalt = b64(attr(enc, 'saltValue'));
  const pwKeyBytes = Number(attr(enc, 'keyBits')) / 8;
  const pwHashSize = Number(attr(enc, 'hashSize'));
  let hh = hashOf(pwHash, pwSalt, utf16(password));
  for (let i = 0; i < spin; i++) hh = hashOf(pwHash, le32(i), hh);
  const derive = (block: Uint8Array) => fit(hashOf(pwHash, hh, block), pwKeyBytes, 0x36);
  const iv = fit(pwSalt, 16, 0x36);
  const hashInput = aes('cbc', derive(BLOCK_VERIFIER_INPUT), b64(attr(enc, 'encryptedVerifierHashInput')), iv).subarray(0, pwSalt.length);
  const hashValue = aes('cbc', derive(BLOCK_VERIFIER_VALUE), b64(attr(enc, 'encryptedVerifierHashValue')), iv).subarray(0, pwHashSize);
  if (!sameBytes(hashOf(pwHash, hashInput), hashValue)) return { ok: false, code: 'WRONG_PASSWORD', message: '암호가 맞지 않습니다.' };
  const kdKeyBytes = Number(attr(keyData, 'keyBits')) / 8;
  const secretKey = aes('cbc', derive(BLOCK_KEY), b64(attr(enc, 'encryptedKeyValue')), iv).subarray(0, kdKeyBytes);
  const kdSalt = b64(attr(keyData, 'saltValue'));
  const blockSize = Number(attr(keyData, 'blockSize')) || 16;
  const size = u32(pkg, 0) + u32(pkg, 4) * 0x100000000;
  const body = pkg.subarray(8);
  const out = new Uint8Array(Math.ceil(body.length / 4096) * 4096);
  let written = 0;
  for (let i = 0, off = 0; off < body.length; i++, off += 4096) {
    const seg = body.subarray(off, Math.min(off + 4096, body.length));
    const segIv = fit(hashOf(kdHash, kdSalt, le32(i)), blockSize, 0x36);
    const plain = aes('cbc', secretKey, seg, segIv);
    out.set(plain, written);
    written += plain.length;
  }
  if (size > written) return { ok: false, code: 'BAD_CONTAINER', message: '암호화된 본문이 잘렸습니다.' };
  return { ok: true, bytes: out.subarray(0, size), method: 'agile' };
}

/**
 * 암호 걸린 xlsx(복합 문서 안 EncryptionInfo·EncryptedPackage)를 암호로 풀어 xlsx(zip) 바이트를 돌린다.
 * maxBytes = 풀 본문 상한(부르는 쪽 한도).
 */
export function decryptXlsx(bytes: Uint8Array, password: string, maxBytes: number): DecryptResult {
  if (!isCompoundFile(bytes)) return { ok: false, code: 'NOT_ENCRYPTED', message: '암호 걸린 문서(복합 문서) 형식이 아닙니다.' };
  let streams: Map<string, Uint8Array>;
  try {
    streams = readCfbStreams(bytes, ['EncryptionInfo', 'EncryptedPackage'], maxBytes);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, code: /상한/.test(msg) ? 'TOO_LARGE' : 'BAD_CONTAINER', message: msg };
  }
  const info = streams.get('EncryptionInfo');
  const pkg = streams.get('EncryptedPackage');
  if (!info || !pkg) return { ok: false, code: 'NOT_ENCRYPTED', message: '암호 걸린 xlsx 가 아닙니다(옛 .xls 형식일 수 있습니다). 엑셀에서 .xlsx 로 다시 저장해 주세요.' };
  if (info.length < 8 || pkg.length < 8) return { ok: false, code: 'BAD_CONTAINER', message: '암호 정보가 잘렸습니다.' };
  const major = u16(info, 0);
  const minor = u16(info, 2);
  try {
    let r: DecryptResult;
    if (major === 4 && minor === 4) r = decryptAgile(info, pkg, password);
    else if ([2, 3, 4].includes(major) && minor === 2) r = decryptStandard(info, pkg, password);
    else return { ok: false, code: 'UNSUPPORTED_ENCRYPTION', message: `이 암호화 방식(버전 ${major}.${minor})은 풀지 않습니다.` };
    if (r.ok && !(r.bytes[0] === 0x50 && r.bytes[1] === 0x4b)) return { ok: false, code: 'WRONG_PASSWORD', message: '풀린 결과가 xlsx 가 아닙니다(암호가 맞지 않을 수 있습니다).' };
    return r;
  } catch (e) {
    return { ok: false, code: 'BAD_CONTAINER', message: `암호 정보를 읽지 못했습니다: ${e instanceof Error ? e.message : String(e)}` };
  }
}
