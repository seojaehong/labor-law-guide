// 급여관리 시험용 합성 자료 — 실제 급여파일·개인정보는 쓰지 않는다. 이름은 「직원1」 같은 가짜 값.
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { standardKey } from '@/lib/payroll/decrypt';

const utf16 = (s: string) => Buffer.from(s, 'utf16le');
const le32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const sha = (alg: string, ...parts: Uint8Array[]) => { const h = createHash(alg); for (const p of parts) h.update(p); return h.digest(); };
const fit = (b: Buffer, n: number, pad: number) => (b.length >= n ? b.subarray(0, n) : Buffer.concat([b, Buffer.alloc(n - b.length, pad)]));
const padTo16 = (b: Buffer) => (b.length % 16 ? Buffer.concat([b, Buffer.alloc(16 - (b.length % 16))]) : b);
const aesEnc = (mode: 'ecb' | 'cbc', key: Buffer, data: Buffer, iv?: Buffer) => {
  const c = createCipheriv(`aes-${key.length * 8}-${mode}`, key, mode === 'ecb' ? null : iv!);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(padTo16(data)), c.final()]);
};

function cfb(info: Buffer, pkg: Buffer): Uint8Array {
  const c = XLSX.CFB.utils.cfb_new();
  XLSX.CFB.utils.cfb_add(c, '/EncryptionInfo', info);
  XLSX.CFB.utils.cfb_add(c, '/EncryptedPackage', pkg);
  return new Uint8Array(XLSX.CFB.write(c, { type: 'buffer' }) as Buffer);
}

const sizePrefix = (n: number) => { const b = Buffer.alloc(8); b.writeUInt32LE(n); return b; };

/** Agile(엑셀 2010+ 기본) 암호화 — AES-256-CBC · SHA-512 */
export function encryptAgile(xlsx: Uint8Array, password: string, spinCount = 1000): Uint8Array {
  const kdSalt = randomBytes(16), pwSalt = randomBytes(16), secret = randomBytes(32), verIn = randomBytes(16);
  let h = sha('sha512', pwSalt, utf16(password));
  for (let i = 0; i < spinCount; i++) h = sha('sha512', le32(i), h);
  const derive = (block: number[]) => fit(sha('sha512', h, Buffer.from(block)), 32, 0x36);
  const iv = fit(pwSalt, 16, 0x36);
  const encVerIn = aesEnc('cbc', derive([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]), verIn, iv);
  const encVerVal = aesEnc('cbc', derive([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]), sha('sha512', verIn), iv);
  const encKey = aesEnc('cbc', derive([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]), secret, iv);
  const plain = Buffer.from(xlsx);
  const segs: Buffer[] = [];
  for (let i = 0, off = 0; off < plain.length; i++, off += 4096) {
    segs.push(aesEnc('cbc', secret, plain.subarray(off, off + 4096), fit(sha('sha512', kdSalt, le32(i)), 16, 0x36)));
  }
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password">' +
    `<keyData saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${kdSalt.toString('base64')}"/>` +
    '<keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">' +
    `<p:encryptedKey spinCount="${spinCount}" saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${pwSalt.toString('base64')}" encryptedVerifierHashInput="${encVerIn.toString('base64')}" encryptedVerifierHashValue="${encVerVal.toString('base64')}" encryptedKeyValue="${encKey.toString('base64')}"/>` +
    '</keyEncryptor></keyEncryptors></encryption>';
  const info = Buffer.concat([Buffer.from([4, 0, 4, 0, 0x40, 0, 0, 0]), Buffer.from(xml, 'utf8')]);
  return cfb(info, Buffer.concat([sizePrefix(plain.length), ...segs]));
}

/** Standard(엑셀 2007) 암호화 — AES-128-ECB · SHA-1 */
export function encryptStandard(xlsx: Uint8Array, password: string): Uint8Array {
  const salt = randomBytes(16);
  const key = Buffer.from(standardKey(password, salt, 16));
  const verifier = randomBytes(16);
  const csp = utf16('Microsoft Enhanced RSA and AES Cryptographic Provider\0');
  const header = Buffer.concat([le32(0x24), le32(0), le32(0x660e), le32(0x8004), le32(128), le32(0x18), le32(0), le32(0), csp]);
  const ver = Buffer.concat([le32(16), salt, aesEnc('ecb', key, verifier), le32(20), aesEnc('ecb', key, sha('sha1', verifier))]);
  const info = Buffer.concat([Buffer.from([3, 0, 2, 0]), le32(0x24), le32(header.length), header, ver]);
  const plain = Buffer.from(xlsx);
  return cfb(info, Buffer.concat([sizePrefix(plain.length), aesEnc('ecb', key, plain)]));
}

export async function toBytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

/** 원본 월 급여자료(합성) — 정규직·아르바이트(1인 2행)·일용직 */
export async function sourceWorkbook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const reg = wb.addWorksheet('정규직');
  reg.addRow(['번호', '이름', '파트', '입사일', '퇴사일', '급여', '비고', ...Array.from({ length: 30 }, (_, i) => i + 1), '근무일수', '휴무일수', '연락처']);
  const days = (mark: (d: number) => string | null) => Array.from({ length: 30 }, (_, i) => mark(i + 1));
  reg.addRow([1, '직원1', '주방', new Date(Date.UTC(2024, 0, 2)), null, 3105000, '', ...days((d) => (d === 3 ? '공휴' : '출근')), 26, 4, '010-0000-0001']);
  reg.addRow([2, '직원2', '홀', new Date(Date.UTC(2025, 4, 1)), new Date(Date.UTC(2026, 10, 15)), 2496000, '', ...days((d) => (d <= 15 ? (d === 7 ? '반차' : '출근') : null)), 13, 2, '900101-1234568']);
  reg.addRow(['합계', null, null, null, null, 5601000]);
  const pt = wb.addWorksheet('아르바이트');
  pt.addRow(['이름', '시급', '근무시간', '지급액', ...Array.from({ length: 30 }, (_, i) => i + 1)]);
  const ptDays = (hours: number, every: number) => Array.from({ length: 30 }, (_, i) => ((i + 1) % every === 0 ? hours : null));
  pt.addRow(['알바1', 12000, 40, 480000, ...ptDays(8, 6)]);
  pt.addRow([null, 10320, 30, 309600, ...ptDays(6, 5)]);
  pt.addRow(['알바2', 11000, 16, 176000, ...ptDays(4, 7)]);
  pt.addRow(['알바2', 10320, 10, 103200, ...ptDays(5, 15)]);
  pt.addRow(['합계', null, 96, 1068800]);
  const daily = wb.addWorksheet('일용직');
  daily.addRow(['이름', '일당', '지급액', ...Array.from({ length: 30 }, (_, i) => i + 1)]);
  daily.addRow(['일용1', 150000, 450000, ...Array.from({ length: 30 }, (_, i) => ([3, 10, 21].includes(i + 1) ? 1 : null))]);
  daily.addRow(['합계', null, 450000]);
  return toBytes(wb);
}

/** 대상 워크북(합성) — 지난달 자료가 남아 있다 */
export async function targetWorkbook(): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const emp = wb.addWorksheet('직원');
  emp.getRow(1).values = ['번호', '이름'];
  for (let r = 2; r <= 5; r++) { emp.getCell(`B${r}`).value = `지난달${r}`; emp.getCell(`F${r}`).value = 1000000; }
  const pt = wb.addWorksheet('파트타임신고');
  pt.getRow(1).values = ['이름', '총시간', '근무일수', '지급액', '소득세', '지방세', '실지급'];
  pt.getCell('A2').value = '지난달알바';
  pt.getCell('A10').value = '합계';
  pt.getCell('D10').value = { formula: 'SUM(D2:D9)' };
  const d = wb.addWorksheet('일용직');
  d.getRow(1).values = ['이름', '일당', '근무일수', '마지막근무일', '지급액'];
  return toBytes(wb);
}
