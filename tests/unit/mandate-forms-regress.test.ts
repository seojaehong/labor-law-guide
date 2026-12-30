import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';
import { expect, it, vi } from 'vitest';
import { buildForm, MandateError, validate, valuesFor, type MandateInput } from '@/lib/mandate-forms/build';
import { COMWEL, NHIS, NPS, newClientFields, pdfFileName, usesAgencyStamp } from '@/lib/mandate-forms/fields';
import { readRemembered, saveRemembered, toRemember } from '@/lib/mandate-forms/remember';
import entrustMap from '@/lib/mandate-forms/maps/COMWEL_43_ENTRUST.json';
import { checkPngHeader, hasVisibleInk, removePaper, STAMP_EDGE } from '@/lib/seal/seal';

function fixture(): MandateInput {
  return {
    forms: [COMWEL, NHIS, NPS], signDate: '2027-03-04', startDate: '2028-02-29',
    insurances: { ei: true, ia: false }, accept: true,
    agency: { name: '가상달빛센터', addr: '가상시', owner: '가나솔', birth7: '920814-5',
      mgmtNo: '00081426730', bizNo: '0008142673' },
    client: { name: '별빛/상점', addr: '모의시', owner: '다라봄', birth7: '0311264',
      mgmtNo: '00092345810', mgmtNoBy: { [NPS]: '00-000 000203' }, bizNo: '0009-234581', corpNo: '000-0000333344' },
    workers: '37', bizType: '제조업', nhisBranch: '가온빛', npsBranch: '마루별',
  };
}

function assets(form: string = NPS) {
  return {
    formPdf: readFileSync(`public/forms/mandate/${form}.pdf`),
    font: readFileSync('public/fonts/llg-forms/LLGFormsSans-Regular.ttf'),
  };
}

it('rejects a readable but changed original before filling it', async () => {
  const a = assets();
  a.formPdf = Buffer.concat([a.formPdf, Buffer.from('\n% changed\n')]);
  await expect(buildForm(a, NPS, fixture()).then(() => 'filled')).rejects.toThrow(MandateError);
});

it('runs outside the repo, validates JSON privately and replaces a set only with --force', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'mandate-'));
  const run = (value: unknown, ...args: string[]) => {
    writeFileSync(join(cwd, 'in.json'), JSON.stringify(value));
    return spawnSync(process.execPath, [
      resolve('node_modules/jiti/lib/jiti-cli.mjs'), resolve('scripts/mandate-forms/make.ts'),
      'in.json', 'out', ...args,
    ], { cwd, encoding: 'utf8', timeout: 20000 });
  };
  try {
    const data = fixture();
    data.forms = [NHIS, NPS];
    const png = await sharp({ create: { width: 960, height: 600, channels: 3, background: 'red' } }).png().toBuffer();
    writeFileSync(join(cwd, 'stamp.png'), png);
    const input = { ...data, stamps: { client: 'stamp.png' } };
    const first = run(input);
    expect(first.status, first.stderr).toBe(0);
    const out = join(cwd, 'out');
    const health = join(out, '건강보험 EDI 업무대행 위임장_별빛_상점.pdf');
    const pension = join(out, '국민연금 웹 EDI 업무대행 신청서_별빛_상점.pdf');
    expect(readFileSync(health).length).toBeLessThan(1_000_000);
    expect(readFileSync(health).toString('latin1')).toMatch(/\/Width 240\b/);
    rmSync(health);
    writeFileSync(pension, 'keep');
    expect(run(input).status).toBe(1);
    expect(readFileSync(pension, 'utf8')).toBe('keep');
    expect(readdirSync(out)).toHaveLength(1);
    expect(run(input, '--force').status).toBe(0);
    expect(readFileSync(pension).subarray(0, 4).toString()).toBe('%PDF');
    // Fail the second form after the first has been staged.
    const before = readFileSync(health);
    expect(run({ ...input, nhisBranch: '다른곳', npsBranch: '🛑' }, '--force').status).toBe(1);
    expect(readFileSync(health).equals(before)).toBe(true);
    expect(readdirSync(out)).toHaveLength(2);
    for (const bad of [
      { workers: 1 }, { nhisBranch: null }, { stamps: [] }, { stamps: { agency: false } },
      { client: { ...data.client, tel: [] } }, { agency: { ...data.agency, mgmtNoBy: { [NPS]: 123 } } },
      { privateKey: 'privateValue' }, { stamps: { privateKey: 'privateValue' } },
    ]) {
      const result = run({ ...input, ...bad }, '--force');
      expect(result.status).toBe(1);
      expect(result.stderr + result.stdout).not.toMatch(/privateKey|privateValue|별빛/);
    }
    expect(readdirSync(out)).toHaveLength(2);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 90000);

it('rejects full identifiers in free text and unused overrides, with calendar and digit boundaries', () => {
  const data = fixture();
  for (const value of ['앞 000229-3000000 뒤', '920814 5000000', '가9901019000000', '010203-0000000']) {
    for (const patch of [
      { agency: { ...data.agency, addr: value } }, { client: { ...data.client, tel: value } },
      { agency: { ...data.agency, mgmtNoBy: { [NHIS]: value } } },
      { npsBranch: value }, { bizType: value },
    ]) {
      const errors = validate({ ...data, ...patch });
      expect(errors.length).toBeGreaterThan(0);
      expect(errors.join('').includes(value)).toBe(false);
    }
  }
  data.client.corpNo = '920814-5000000';
  data.client.addr = '000229-1000000 19208145000000 92081450000001';
  expect(validate(data)).toEqual([expect.stringContaining('주민등록번호로 보이는 번호')]);
  delete data.client.corpNo;
  expect(validate(data)).toEqual([]);
});

it('omits unsafe saved fields and safely rejects malformed parties', () => {
  expect(toRemember({ name: '센터', owner: '이름 920814-5000000', mgmtNo: '000000000000',
    mgmtNoBy: { [NHIS]: '000-00-00000-1', [NPS]: '00-0000000000' }, bizNo: '00000000000' }))
    .toEqual({ name: '센터', mgmtNoBy: { [NHIS]: '000-00-00000-1' } });
  for (const bad of [null, 1, [], 'abc', { name: 3 }, { mgmtNoBy: [] }]) expect(toRemember(bad)).toEqual({});
});

it('removes enclosed paper, preserves soft edges and enforces both ink thresholds', () => {
  const ink = [230, 0, 18, 255];
  const data = new Uint8Array([...ink, 250, 249, 248, 255, ...ink, 255, 160, 160, 255]);
  const clean = removePaper(data);
  expect(clean[7]).toBe(0);
  expect(clean[15]).toBeGreaterThan(0);
  expect(clean[15]).toBeLessThan(255);
  expect(data[7]).toBe(255);
  const pixels = new Uint8Array(100 * 100 * 4);
  for (let i = 0; i < 10; i++) {
    pixels.set(ink, i * 4);
    expect(hasVisibleInk(pixels.subarray(0, 40), 10, 1)).toBe(i >= 3);
    expect(hasVisibleInk(pixels, 100, 100)).toBe(i >= 9);
  }
});

it('drops shaded paper, keeps transparent artwork and clears hidden noise', () => {
  const scan = new Uint8Array(100 * 100 * 4);
  for (let i = 0; i < scan.length; i += 4) scan.set([232 + i / 4 % 15, 232 + i / 4 % 15, 230 + i / 4 % 15, 255], i);
  expect(hasVisibleInk(removePaper(scan), 100, 100)).toBe(false);
  for (let i = 0; i < 400; i++) scan.set([200, 20, 30, 255], i * 4);
  const clean = removePaper(scan);
  expect(hasVisibleInk(clean, 100, 100)).toBe(true);
  expect([...clean.subarray(1600)].every(v => v === 0)).toBe(true);

  const art = new Uint8Array([55, 55, 55, 255, 90, 80, 70, 0]);
  expect([...removePaper(art)]).toEqual([55, 55, 55, 255, 0, 0, 0, 0]);
  const cutout = new Uint8Array([200, 20, 30, 255, 255, 255, 255, 255, 0, 0, 0, 0]);
  expect(removePaper(cutout)[7]).toBe(0);
});

it('keeps every form under 1 MB with two incompressible stamps', async () => {
  const pixels = new Uint8Array(STAMP_EDGE * STAMP_EDGE * 4);
  let seed = 7;
  for (let i = 0; i < pixels.length; i++) pixels[i] = (seed = seed * 48271 % 2147483647) & 255;
  const stamp = await sharp(pixels, { raw: { width: STAMP_EDGE, height: STAMP_EDGE, channels: 4 } }).png().toBuffer();
  const input = { ...fixture(), stamps: { client: stamp, agency: Uint8Array.from(stamp) } };
  for (const form of input.forms) {
    const { bytes } = await buildForm(assets(form), form, input);
    expect(bytes.length).toBeLessThan(1_000_000);
  }
}, 30000);

it('ignores leftovers in fields that the selected forms do not show', () => {
  const input = fixture();
  input.npsBranch = '920814-5000000';
  input.agency.tel = '920814-5000000';
  expect(validate(input)).toHaveLength(2);
  expect(validate({ ...input, forms: [COMWEL] })).toEqual([]);
});

it('puts a long workplace name on two lines instead of refusing the form', async () => {
  const input = fixture();
  input.client.name = '모의별빛상점 주식회사 인천남동구청점';
  input.agency.name = '가상달빛노무법인 인천남동지사';
  const { report } = await buildForm(assets(COMWEL), COMWEL, input);
  expect(report.written).toEqual(expect.arrayContaining(['accept_to', 'to_agency']));
  expect(report.shrunk.join()).not.toContain('넘침');
  input.client.name = '가'.repeat(40);
  await expect(buildForm(assets(COMWEL), COMWEL, input)).rejects.toBeInstanceOf(MandateError);
});

it('keeps both stamps on the entrustment form below the address line', () => {
  for (const [address, role] of [['sign_addr', 'client'], ['accept_addr', 'agency']] as const) {
    const slot = entrustMap.slots[address], spot = entrustMap.stamps[role];
    expect(spot.y - spot.size / 2).toBeGreaterThan(slot.y + 1);
  }
});

it('checks PNG limits using only the header and file size', () => {
  const header = Buffer.from('89504e470d0a1a0a0000000d494844520000000000000000', 'hex');
  for (const [w, h, bytes] of [[6001, 1, 24], [1, 6001, 24], [6000, 4001, 24], [1, 1, 5242881]]) {
    header.writeUInt32BE(w, 16);
    header.writeUInt32BE(h, 20);
    expect(() => checkPngHeader(header, bytes)).toThrow('seal_size');
  }
});

it('clears broken preferences and cannot silently restore consent after another tab removes it', () => {
  const storage = { getItem: vi.fn<Storage['getItem']>(), setItem: vi.fn(), removeItem: vi.fn() };
  for (const raw of ['{', 'null', '[]', '{"name":3}', '{"mgmtNoBy":{"x":"2"}}', '{"birth7":"123"}']) {
    storage.getItem.mockReturnValue(raw);
    expect(readRemembered(storage)).toBeNull();
    expect(storage.removeItem).toHaveBeenCalledWith('mandate-forms.agency');
    storage.removeItem.mockClear();
  }
  storage.getItem.mockReturnValue(null);
  expect(saveRemembered(storage, fixture().agency, false)).toBe(false);
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(saveRemembered(storage, fixture().agency, true)).toBe(true);
});

it('clears workplace fields, acceptance and dates while preserving agency details', () => {
  const data = fixture();
  expect({ ...data, ...newClientFields('2026-12-30') }).toEqual({
    ...data, client: { name: '', mgmtNo: '', addr: '', owner: '', birth7: '' },
    workers: '', bizType: '', nhisBranch: '', npsBranch: '',
    accept: false, signDate: '2026-12-30', startDate: '2026-12-30',
  });
});

it('new workplace PDF without a fresh acceptance has no acceptance values or agency stamp', async () => {
  const previous = fixture();
  expect(valuesFor(COMWEL, previous).accept_yes).toBe(true);
  const next = { ...previous, ...newClientFields('2026-12-30'), forms: [COMWEL],
    client: { ...fixture().client, name: '가상새사업장' } };
  expect(valuesFor(COMWEL, next)).not.toHaveProperty('accept_yes');
  expect(usesAgencyStamp(next)).toBe(false);
  const { report } = await buildForm(assets(COMWEL), COMWEL, next);
  expect(report.written.some(key => key.startsWith('accept_'))).toBe(false);
});

it('rejects a personal number in the corporate field, accepts registry-prefixed corporate numbers, and scrubs a stored personal number', () => {
  const data = fixture();
  for (const role of ['agency', 'client'] as const) {
    data[role].corpNo = '920814-5000000'; // synthetic, same as existing fixture
    expect(validate(data)).toEqual([expect.stringContaining('주민등록번호로 보이는 번호')]);
    expect(toRemember(data[role])).not.toHaveProperty('corpNo');
    delete data[role].corpNo;
    expect(validate(data)).toEqual([]);
  }
  // 등기소 번호로 시작하면 날짜로 읽혀도 법인번호다(서울·수원·부산 주식회사, 서울 사단법인)
  for (const corpNo of ['110111-0000000', '1101119000000', '130111-0000000', '180111-0000000', '110121-0000000']) {
    data.agency.corpNo = corpNo;
    expect(validate(data)).toEqual([]);
    expect(toRemember(data.agency).corpNo).toBe(corpNo);
  }
  for (const corpNo of ['920814–5000000', '920814 - 5000000', '９２０８１４5000000', '110111-0000000 920814-5000000', '①920814-5000000', '920814.5000000', '920814-5']) {
    expect(toRemember({ corpNo })).toEqual({});
  }
  const storage = { getItem: vi.fn<Storage['getItem']>(), setItem: vi.fn(), removeItem: vi.fn() };
  for (const corpNo of ['920814-5000000', '110111', '123']) {
    storage.getItem.mockReturnValue(JSON.stringify({ name: '가상센터', mgmtNo: '00081426730', corpNo }));
    expect(readRemembered(storage)).toEqual({ name: '가상센터', mgmtNo: '00081426730' });
    expect(storage.setItem).toHaveBeenLastCalledWith('mandate-forms.agency', JSON.stringify({ mgmtNo: '00081426730', name: '가상센터' }));
  }
  expect(storage.setItem).toHaveBeenCalledTimes(3);
  expect(storage.removeItem).not.toHaveBeenCalled();
});

it('only invalidates for an agency stamp on pension or accepted entrustment and snapshots the filename', () => {
  const data = fixture();
  expect(usesAgencyStamp({ ...data, forms: [NHIS] })).toBe(false);
  expect(usesAgencyStamp({ ...data, forms: [COMWEL], accept: false })).toBe(false);
  expect(usesAgencyStamp({ ...data, forms: [COMWEL] })).toBe(true);
  expect(usesAgencyStamp({ ...data, forms: [NPS] })).toBe(true);
  const name = pdfFileName(NHIS, data.client.name);
  data.client.name = '다른사업장';
  expect(name).toBe('건강보험 EDI 업무대행 위임장_별빛_상점.pdf');
});

it('prints canonical management, business and corporate numbers in the PDF', async () => {
  const { bytes } = await buildForm(assets(), NPS, fixture());
  const task = getDocument({ data: bytes, disableFontFace: true });
  try {
    const page = await (await task.promise).getPage(1);
    const text = (await page.getTextContent()).items.map(item => 'str' in item ? item.str : '').join('');
    for (const number of ['000-81-42673-0', '000-00-00020-3', '000-92-34581', '000000-0333344']) {
      expect(text.includes(number), number).toBe(true);
    }
  } finally {
    await task.destroy();
  }
});
