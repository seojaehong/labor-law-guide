// MCP make_mandate_forms — 주민번호 앞부분은 파일로만, 응답에는 값이 없고, 하나라도 안 되면 아무것도 쓰지 않는다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerMandate } from '../../tools/k-labor/groups/mandate.mjs';
import { REMOTE_TOOLS } from '../../tools/k-labor/remote.mjs';

type Reply = { ok: boolean; reason?: string; problems?: string[]; needUserInput?: string; exists?: string[]; files?: { path: string; bytes: number }[]; stamped?: string[] };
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
const births = { agency: '920814-5', client: '031126-4' };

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
  expect(ask).toMatchObject({ ok: false, needUserInput: path.join(dir, 'birth.json') });
  expect(JSON.parse(fs.readFileSync(ask.needUserInput!, 'utf8'))).toEqual({ agency: '', client: '' });
  expect(await run()).toMatchObject({ ok: false, needUserInput: ask.needUserInput });
  expect(written()).toEqual([]);

  save('birth.json', births);
  const done = await run();
  expect(done.ok, raw).toBe(true);
  expect(done.stamped).toEqual(['agency', 'client']);
  expect(done.files).toHaveLength(3);
  for (const file of done.files!) expect(fs.readFileSync(file.path).length).toBeLessThan(1_000_000);
  expect(raw).not.toMatch(/920814|031126/);
  expect((await run()).exists).toHaveLength(3);
}, 60000);

it('사무위탁서만이면 주민번호 파일을 만들지 않는다', async () => {
  save('in.json', { ...fixture(), forms: ['COMWEL_43_ENTRUST'] });
  expect((await run()).files).toHaveLength(1);
  expect(fs.existsSync(path.join(dir, 'birth.json'))).toBe(false);
}, 30000);

it('거절할 때 값을 되풀이하지 않고 아무것도 쓰지 않는다', async () => {
  save('birth.json', births);
  const data = fixture();
  const cases: [unknown, unknown][] = [
    [{ ...data, client: { ...data.client, birth7: '031126-4' } }, births],
    [{ ...data, client: { ...data.client, addr: '모의시 031126-4000000' } }, births],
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
    expect(raw).not.toMatch(/031126|920814/);
    expect(written()).toEqual([]);
  }
}, 60000);
