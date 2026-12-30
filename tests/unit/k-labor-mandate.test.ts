// MCP make_mandate_forms — 주민번호 앞부분은 파일로만, 응답에는 값이 없고, 하나라도 안 되면 아무것도 쓰지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerMandate } from '../../tools/k-labor/groups/mandate.mjs';
import { REMOTE_TOOLS } from '../../tools/k-labor/remote.mjs';

type Reply = { ok: boolean; reason?: string; problems?: string[]; needUserInput?: string; exists?: string[]; files?: string[]; stamped?: string[] };
type Handler = (args: Record<string, string>) => Promise<{ content: { text: string }[] }>;

let dir = '', raw = '';
let handler: Handler;
registerMandate({ registerTool: (_name: string, _config: unknown, fn: Handler) => { handler = fn; } });

const out = () => path.join(dir, 'out');
const written = () => (fs.existsSync(out()) ? fs.readdirSync(out()) : []);
const save = (name: string, value: unknown) => fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
async function run(): Promise<Reply> {
  raw = (await handler({ inputFile: path.join(dir, 'in.json'), birthFile: path.join(dir, 'birth.json'), outDir: out() })).content[0].text;
  return JSON.parse(raw);
}
function fixture() {
  return {
    forms: ['COMWEL_43_ENTRUST', 'NHIS_EDI_6_MANDATE', 'NPS_EDI_4_AGENCY'], insurances: { ei: true, ia: true }, accept: true, signDate: '2027-03-04',
    agency: { name: '가상달빛센터', addr: '가상시', owner: '가나솔', mgmtNo: '00081426730', bizNo: '0008142673' },
    client: { name: '별빛/상점', addr: '모의시', owner: '다라봄', mgmtNo: '00092345810', bizNo: '0009234581' },
  };
}
const owner = (name: string, person: string, bizNo: string, client = false) => ({ name, owner: person, bizNo, corpNo: '', mgmtNo: { ...(client ? { COMWEL_43_ENTRUST: bizNo + '0' } : {}), NHIS_EDI_6_MANDATE: bizNo + '0', NPS_EDI_4_AGENCY: bizNo + '0' } });
const births = { for: { agency: owner('가상달빛센터', '가나솔', '0008142673'), client: owner('별빛/상점', '다라봄', '0009234581', true) }, agency: '920814-5', client: '031126-4' };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kl-mandate-'));
  vi.stubEnv('LLG_ROOT', process.cwd());
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('원격판에는 없다', () => {
  expect(REMOTE_TOOLS).not.toContain('make_mandate_forms');
});

it('빈 파일을 만들어 사용자에게 맡기고, 채운 뒤에는 도장까지 찍은 PDF 세 개를 만든다', async () => {
  const seal = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#eeeeee' } })
    .composite([{ input: { create: { width: 500, height: 500, channels: 3, background: '#c01020' } } }]).png().toBuffer();
  fs.writeFileSync(path.join(dir, 'seal.png'), seal);
  save('in.json', { ...fixture(), stamps: { client: 'seal.png', agency: 'seal.png' } });

  const ask = await run();
  expect(ask).toMatchObject({ ok: false });
  expect(ask.needUserInput).toBeTruthy();
  expect(JSON.parse(fs.readFileSync(path.join(dir, 'birth.json'), 'utf8'))).toEqual({ ...births, agency: '', client: '' });
  expect(await run()).toMatchObject({ ok: false, needUserInput: ask.needUserInput });
  expect(written()).toEqual([]);

  save('birth.json', births);
  const done = await run();
  expect(done.ok, raw).toBe(true);
  expect(done.stamped).toEqual(['agency', 'client']);
  expect(done.files).toHaveLength(3);
  expect(written()).toHaveLength(3);
  for (const name of written()) expect(fs.readFileSync(path.join(out(), name)).length).toBeLessThan(1_000_000);
  expect(raw).not.toMatch(/920814|031126/);
  expect((await run()).exists).toHaveLength(3);
}, 60000);

it('사무위탁서만이면 주민번호 파일을 만들지 않는다', async () => {
  save('in.json', { ...fixture(), forms: ['COMWEL_43_ENTRUST'] });
  expect((await run()).files).toHaveLength(1);
  expect(fs.existsSync(path.join(dir, 'birth.json'))).toBe(false);
}, 30000);

it('다른 사업장의 번호 파일은 쓰지 않는다', async () => {
  save('birth.json', births);
  const data = { ...fixture(), forms: ['NHIS_EDI_6_MANDATE'] };
  for (const other of [{ name: '다른상점', owner: '마바람' }, { mgmtNo: '00092345811' }, { mgmtNoBy: { NHIS_EDI_6_MANDATE: '00092345812' } }, { bizNo: '0008142673' }]) {
    save('in.json', { ...data, client: { ...data.client, ...other } });
    expect((await run()).reason).toContain('다른 사업장');
  }
  save('in.json', { ...data, forms: ['NPS_EDI_4_AGENCY'], client: { ...data.client, corpNo: '0000000333344' } });
  expect((await run()).reason).toContain('다른 사업장');
  save('in.json', { ...data, forms: ['COMWEL_43_ENTRUST', 'NHIS_EDI_6_MANDATE'], client: { ...data.client, mgmtNoBy: { COMWEL_43_ENTRUST: '00092345812' } } });
  expect((await run()).reason).toContain('다른 사업장');
  expect(written()).toEqual([]);
  const base = { outDir: out() };
  for (const name of ['A.json', 'B.json']) {
    save(name, data);
    await handler({ inputFile: path.join(dir, name), ...base });
  }
  expect(fs.readdirSync(dir)).toEqual(expect.arrayContaining(['A_대표자번호.json', 'B_대표자번호.json']));
}, 60000);

it('신청하지 않은 공단의 번호나 한글 조합 방식이 달라도 같은 사업장이면 그대로 만든다', async () => {
  const data = { ...fixture(), forms: ['NHIS_EDI_6_MANDATE'] };
  save('birth.json', births);
  save('in.json', { ...data, client: { ...data.client, owner: data.client.owner.normalize('NFD'), mgmtNoBy: { NPS_EDI_4_AGENCY: '00092345812' } } });
  expect((await run()).ok, raw).toBe(true);
}, 30000);

it('꼴이 틀린 칸을 이름으로 짚고, 모르는 칸의 글은 되풀이하지 않는다', async () => {
  const data = fixture();
  save('in.json', { ...data, insurances: undefined, workers: 5, mgmtNoBy: {} });
  expect((await run()).problems).toHaveLength(3);
  expect(raw).toMatch(/insurances[\s\S]*workers[\s\S]*mgmtNoBy/);
  save('in.json', { ...data, workers: 3, stamps: { agency: false, '031126-4': 'x' }, client: { ...data.client, mgmtNoBy: { NHIS_EDI_6_MANDATE: 123 } } });
  expect((await run()).problems).toHaveLength(4);
  expect(raw).toMatch(/stamps\.agency[\s\S]*client\.mgmtNoBy\.NHIS_EDI_6_MANDATE/);
  expect(raw).not.toContain('031126');
  save('in.json', { ...data, workers: 3, insurances: { ei: true, ia: true, health: true }, client: { ...data.client, '031126-4': 'x' } });
  expect((await run()).problems).toHaveLength(3);
  expect(raw).not.toContain('031126');
  save('in.json', { ...data, '031126-4': 1 });
  expect((await run()).problems).toHaveLength(1);
  expect(raw).not.toContain('031126');
});

it('번호 파일을 쓰다 실패하면 지우고, PDF 자리에는 만들지 않는다', async () => {
  save('in.json', fixture());
  const real = fs.writeFileSync;
  const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation((target, bytes, options) => {
    if (typeof target !== 'number') return real(target, bytes, options);
    real(target, '{');
    throw Object.assign(new Error('full'), { code: 'ENOSPC' });
  });
  const failed = await run();
  spy.mockRestore();
  expect(failed.reason).toContain('ENOSPC');
  expect(fs.existsSync(path.join(dir, 'birth.json'))).toBe(false);

  const same = path.join(out(), '건강보험 EDI 업무대행 위임장_별빛_상점.pdf');
  raw = (await handler({ inputFile: path.join(dir, 'in.json'), birthFile: same, outDir: out() })).content[0].text;
  expect(raw).toContain('같은 경로');
  expect(written()).toEqual([]);
}, 30000);

it('날짜 모양 폴더에서도 안내가 가려지지 않는다', async () => {
  const sub = path.join(dir, '261230-1');
  fs.mkdirSync(sub);
  save('261230-1/in.json', fixture());
  raw = (await handler({ inputFile: path.join(sub, 'in.json'), outDir: out() })).content[0].text;
  expect(raw).toContain('_대표자번호.json');
  expect(fs.existsSync(path.join(sub, 'in_대표자번호.json'))).toBe(true);
  expect(raw).not.toContain('***');
});

it('번호를 적기 전에 빠진 칸부터 알린다', async () => {
  const data = fixture();
  for (const wrong of [{ bizNo: undefined }, { name: '가'.repeat(60) }]) {
    save('in.json', { ...data, client: { ...data.client, ...wrong } });
    expect((await run()).problems?.length).toBeGreaterThan(0);
  }
  expect(fs.existsSync(path.join(dir, 'birth.json'))).toBe(false);
});

it('상호에 숫자가 섞여도 응답에 싣지 않고, 정상 상호는 만든다', async () => {
  const data = fixture();
  for (const [i, name] of ['상점 0311264', '상점 031126.4', '카페 031126 2호점'].entries()) {
    save('in.json', { ...data, forms: ['COMWEL_43_ENTRUST'], client: { ...data.client, name } });
    expect((await run()).ok, raw).toBe(true);
    expect(raw).not.toContain('031126');
    expect((await run()).exists).toEqual(['COMWEL_43_ENTRUST']);
    expect(raw).not.toContain('031126');
    expect(written()).toHaveLength(i + 1);
  }
}, 30000);

it('저장이 중간에 실패하면 쓰던 파일까지 지운다', async () => {
  save('in.json', fixture());
  save('birth.json', births);
  const real = fs.writeFileSync;
  let n = 0;
  const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation((target, bytes, options) => {
    if (typeof target === 'number' && ++n === 2) {
      real(target, 'half');
      throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    }
    return real(target, bytes, options);
  });
  const reply = await run();
  spy.mockRestore();
  expect(reply.ok).toBe(false);
  expect(reply.reason).toContain('ENOSPC');
  expect(written()).toEqual([]);
}, 30000);

it('도장 칸이 비어 있으면 번호를 받기 전에 알린다', async () => {
  save('in.json', { ...fixture(), forms: ['NHIS_EDI_6_MANDATE'], stamps: { agency: ' ' } });
  expect((await run()).reason).toContain('stamps.agency');
  expect(fs.existsSync(path.join(dir, 'birth.json'))).toBe(false);
});

it('거절할 때 값을 되풀이하지 않고 아무것도 쓰지 않는다', async () => {
  save('birth.json', births);
  const data = fixture();
  const cases: [unknown, unknown][] = [
    [{ ...data, client: { ...data.client, birth7: '031126-4' } }, births],
    [{ ...data, client: { ...data.client, addr: '모의시 031126-4000000' } }, births],
    [data, { ...births, client: '03.11.26' }],
    [{ ...data, stamps: { client: '' } }, births],
    [{ ...data, client: { ...data.client, name: '가'.repeat(60) } }, births],
    [{ ...data, stamps: { client: '없는그림.png' } }, births],
    [data, { ...births, client: '031126-4000000' }],
    ['{"client": "031126-4" 깨진 글', births],
    [data, '{"client": "031126-4" 깨진 글'],
  ];
  for (const [input, birth] of cases) {
    save('in.json', input);
    save('birth.json', birth);
    expect((await run()).ok).toBe(false);
    expect(raw).not.toMatch(/031126|03\.11\.26|920814|\*{3}/);
    expect(written()).toEqual([]);
  }
}, 60000);

it('법인등록번호가 개인 식별번호와 구별되지 않으면 번호 파일 생성 및 PDF 출력 전에 거절한다', async () => {
  const data = fixture();
  const synthetic = '900101-1234568';
  for (const role of ['agency', 'client'] as const) {
    save('in.json', { ...data, [role]: { ...data[role], corpNo: synthetic } });
    const reply = await run();
    expect(reply.ok).toBe(false);
    expect(reply.problems?.join(' ')).toContain('주민등록번호로 보이는 번호');
    expect(raw).not.toMatch(/900101|1234568/);
    expect(fs.existsSync(path.join(dir, 'birth.json'))).toBe(false);
    expect(written()).toEqual([]);
  }
});

it('신청하지 않은 공단의 칸에 잘못 적은 번호는 번호 파일에 옮기지 않는다', async () => {
  const data = fixture();
  for (const wrong of ['900101-1234568', '① 900101–1234568', '900101–1234568 (１)']) {
    const mgmtNoBy = { COMWEL_43_ENTRUST: wrong, NPS_EDI_4_AGENCY: wrong };
    save('in.json', { ...data, forms: ['NHIS_EDI_6_MANDATE'],
      agency: { ...data.agency, bizNo: wrong, corpNo: wrong, mgmtNoBy }, client: { ...data.client, corpNo: wrong, mgmtNoBy } });
    expect((await run()).needUserInput).toBeTruthy();
    const file = path.join(dir, 'birth.json');
    expect(fs.readFileSync(file, 'utf8')).not.toMatch(/900101|1234568/);
    fs.rmSync(file);
  }
}, 30000);

it('비모호한 법인번호 또는 빈 법인번호는 정상 PDF 생성으로 이어진다', async () => {
  const data = fixture();
  save('in.json', { ...data, forms: ['NPS_EDI_4_AGENCY'], agency: { ...data.agency, corpNo: '0000000111122' } });
  const ask = await run();
  expect(ask.ok).toBe(false);
  expect(ask.needUserInput).toBeTruthy();
  const created = JSON.parse(fs.readFileSync(path.join(dir, 'birth.json'), 'utf8'));
  expect(created.for.agency.corpNo).toBe('0000000111122');
  expect(created.for.client.corpNo).toBe('');
  save('birth.json', { ...created, agency: births.agency, client: births.client });
  expect((await run()).ok, raw).toBe(true);
  expect(written()).toHaveLength(1);
  expect(fs.readFileSync(path.join(out(), written()[0])).subarray(0, 5).toString()).toBe('%PDF-');
  expect(raw).not.toContain('0000000111122');
}, 30000);
