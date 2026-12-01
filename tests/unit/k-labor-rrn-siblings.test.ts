// 주민번호 — 한글 편집·서식 채우기·되쓰기(docs 묶음 형제 3도구). #336 G4 후속(261201).
// 규칙: ① 입력 값은 글·숫자·키 하나하나를 textHasRrn(보이지 않는 글자·대시 모양·전각)으로 본다
//       ② 만든 문서에 원본에 없던 번호가 생기면(번호별 개수 비교) 쓰기 전에 멈춘다 — 원본에 이미 있던 번호는 막지 않는다
// 견본은 시험 때 mdToHwpx 로 만든다(도구는 번호 든 원고를 막으므로). 가상 번호만 쓴다.
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { mdToHwpx } from '@/lib/md-hwpx';
import { registerDocs } from '../../tools/k-labor/groups/docs.mjs';
import { loadKordoc } from '../../tools/k-labor/lib/hangul-kordoc.mjs';
import { newRrnNumbers, rrnNumbers, valuesHaveRrn } from '../../tools/k-labor/lib/common.mjs';

type Reg = { name: string; handler: (a: object) => Promise<{ content: { text: string }[] }> };
const tools: Reg[] = [];
registerDocs({ registerTool: (name: string, _cfg: unknown, handler: Reg['handler']) => tools.push({ name, handler }) });
const call = async (name: string, a: object) => JSON.parse((await tools.find((t) => t.name === name)!.handler(a)).content[0].text);

let HAS = true;
try {
  await loadKordoc();
} catch {
  HAS = false;
}

let dir = '';
const make = async (name: string, md: string) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, await mdToHwpx(md, { features: { table: { merge: true, vmerge: true } } }));
  return p;
};
const ls = () => fs.readdirSync(dir).filter((f) => f.startsWith('out'));
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rrn-sib-'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('공용 — 번호 목록·새 번호·값 검사', () => {
  it('rrnNumbers 는 textHasRrn 과 같은 규칙으로 13자리를 낸다(대시 모양·보이지 않는 글자·해시 면제)', () => {
    expect(rrnNumbers('가 900304ㅡ1234567, 나 900304‎-1234567')).toEqual(['9003041234567', '9003041234567']);
    expect(rrnNumbers('해시 b9001011234568e9 · 날짜 261201\n1250000')).toEqual([]);
  });
  it('newRrnNumbers 는 번호별 개수로 비교한다 — 같은 번호가 있던 만큼은 새 번호가 아니다', () => {
    expect(newRrnNumbers('번호 900304-1234567', '고친 글 900304-1234567')).toBe(false);
    expect(newRrnNumbers('번호 900304-1234567', '900304-1234567 · 900304-1234567')).toBe(true);
    expect(newRrnNumbers('번호 900304-1234567', '번호 900304-1234567 · 910101-2234567')).toBe(true);
  });
  it('valuesHaveRrn 은 글·숫자·키를 하나씩 본다(64자 해시는 뺀다)', () => {
    expect(valuesHaveRrn({ a: ['가', '900304ㅡ1234567'] })).toBe(true);
    expect(valuesHaveRrn({ a: 9003041234567 })).toBe(true);
    expect(valuesHaveRrn({ '900304-1234567': '가' })).toBe(true);
    expect(valuesHaveRrn({ a: '900304', b: '1234567' })).toBe(false);
    expect(valuesHaveRrn({ h: 'a'.repeat(10) + '9003041234567' + 'b'.repeat(41) })).toBe(false);
    expect(valuesHaveRrn({ h: '9003041234567' + 'a'.repeat(51) })).toBe(false);
  });
});

describe('edit_hwpx_text', () => {
  it('원본에 있던 번호는 막지 않는다 — 다른 낱말을 고치면 파일을 만든다', async () => {
    const src = await make('e1.hwpx', '# 견본\n\n등록 900304-1234567 확인.\n\n고칠 낱말 하나.');
    const r = await call('edit_hwpx_text', { file: src, edits: [{ old: '고칠 낱말', new: '고친 낱말' }], outFile: path.join(dir, 'out-e1.hwpx') });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
  it('두 편집으로 이어 붙인 새 번호는 쓰기 전에 멈춘다', async () => {
    const src = await make('e2.hwpx', '# 견본\n\n번호 AAA-BBB 끝.');
    const before = ls().length;
    const r = await call('edit_hwpx_text', { file: src, edits: [{ old: 'AAA', new: '900304' }, { old: 'BBB', new: '1234567' }], outFile: path.join(dir, 'out-e2.hwpx') });
    expect(r).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
    expect(ls().length).toBe(before);
  });
  it('대시 모양·보이지 않는 글자로 쓴 값은 입력에서 멈춘다(편집·표 칸)', async () => {
    const src = await make('e3.hwpx', '# 견본\n\n바꿀 칸.\n\n| 가 | 나 |\n|---|---|\n| 1 |  |');
    for (const a of [
      { edits: [{ old: '바꿀 칸', new: '900304ㅡ1234567' }] },
      { fills: [{ table: 0, row: 1, col: 1, text: '900304⁦-1234567' }] },
      { edits: [{ old: '없는 글자', new: '900304ㅡ1234567' }] },
    ]) {
      const r = await call('edit_hwpx_text', { file: src, ...a, outFile: path.join(dir, 'out-e3.hwpx') });
      expect(r, JSON.stringify(a)).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
    }
    expect(fs.existsSync(path.join(dir, 'out-e3.hwpx'))).toBe(false);
  });
});

describe.skipIf(!HAS)('fill_hwp_form', () => {
  const FORM = '# 합성 신청서\n\n| 구분 | 성명 |  |\n|---|---|---|\n| 신청인 | 주소 |  |\n\n등록 900304-1234567 확인.';
  it('원본에 있던 번호는 막지 않는다 — hwpx·hwp 출력 모두 파일을 만든다', async () => {
    const src = await make('f1.hwpx', FORM);
    for (const ext of ['hwpx', 'hwp']) {
      const r = await call('fill_hwp_form', { file: src, values: { 성명: '가상인' }, outFile: path.join(dir, `out-f1.${ext}`) });
      expect(r.ok, JSON.stringify(r)).toBe(true);
    }
  });
  it('원본 형식과 결과 형식이 달라도(hwp → hwpx), 미리보기 글에 번호가 있어도 원래 있던 번호는 막지 않는다', async () => {
    const k = await loadKordoc();
    const x = await make('f3.hwpx', FORM);
    const hwp = path.join(dir, 'f3.hwp');
    fs.writeFileSync(hwp, await k.hwpxToHwp(new Uint8Array(fs.readFileSync(x)), { warnings: [] }));
    for (const [src, ext] of [[hwp, 'hwpx'], [hwp, 'hwp']] as const) {
      const r = await call('fill_hwp_form', { file: src, values: { 성명: '가상인' }, outFile: path.join(dir, `out-f3-${path.extname(src).slice(1)}.${ext}`) });
      expect(r.ok, `${src} → ${ext} ${JSON.stringify(r)}`).toBe(true);
    }
    // 미리보기 글(Preview/PrvText.txt)에 본문과 같은 번호가 든 hwpx 원본
    const zip = await JSZip.loadAsync(fs.readFileSync(x));
    zip.file('Preview/PrvText.txt', '합성 신청서\r\n등록 900304-1234567 확인.');
    const xp = path.join(dir, 'f3p.hwpx');
    fs.writeFileSync(xp, await zip.generateAsync({ type: 'uint8array' }));
    for (const ext of ['hwpx', 'hwp']) {
      const r = await call('fill_hwp_form', { file: xp, values: { 성명: '가상인' }, outFile: path.join(dir, `out-f3p.${ext}`) });
      expect(r.ok, `미리보기 → ${ext} ${JSON.stringify(r)}`).toBe(true);
    }
    const e = await call('edit_hwpx_text', { file: xp, edits: [{ old: '확인', new: '확인함' }], outFile: path.join(dir, 'out-f3p-e.hwpx') });
    expect(e.ok, JSON.stringify(e)).toBe(true);
  });
  it('대시 모양으로 쓴 값은 입력에서 멈춘다', async () => {
    const src = await make('f2.hwpx', FORM);
    const r = await call('fill_hwp_form', { file: src, values: { 성명: '910101ㅡ2234567' }, outFile: path.join(dir, 'out-f2.hwpx') });
    expect(r).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
    const r2 = await call('fill_hwp_form', { file: src, values: { 없는칸: '910101ㅡ2234567' }, outFile: path.join(dir, 'out-f2.hwpx') });
    expect(r2).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
    expect(fs.existsSync(path.join(dir, 'out-f2.hwpx'))).toBe(false);
  });
});

describe.skipIf(!HAS)('patch_hwp_from_markdown', () => {
  const read = async (src: string, name: string) => {
    const md = path.join(dir, name);
    expect((await call('read_hwp_as_markdown', { file: src, outFile: md, layout: 'keep' })).ok).toBe(true);
    return md;
  };
  it('원본에 있던 번호는 막지 않는다 — 다른 줄을 고치면 되쓴다', async () => {
    const src = await make('p1.hwpx', '# 견본\n\n등록 900304-1234567 확인.\n\n고칠 낱말 하나.');
    const md = await read(src, 'p1.md');
    fs.writeFileSync(md, fs.readFileSync(md, 'utf8').replace('고칠 낱말', '고친 낱말'));
    const r = await call('patch_hwp_from_markdown', { file: src, markdownFile: md, outFile: path.join(dir, 'out-p1.hwpx') });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
  it('대시 모양·굵게로 나눈 새 번호는 되쓰지 않는다(파일 없음)', async () => {
    const src = await make('p2.hwpx', '# 견본\n\n바꿀 칸 하나.');
    const md = await read(src, 'p2.md');
    const orig = fs.readFileSync(md, 'utf8');
    for (const [i, nu] of ['910101ㅡ2234567', '910101-**2234567**'].entries()) {
      fs.writeFileSync(md, orig.replace('바꿀 칸', nu));
      const out = path.join(dir, `out-p2-${i}.hwpx`);
      const r = await call('patch_hwp_from_markdown', { file: src, markdownFile: md, outFile: out });
      expect(r, nu).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
      expect(fs.existsSync(out)).toBe(false);
    }
    // HWP 5.x 원본 — 결과를 kordoc 으로 다시 읽어 강조 표시를 지우고 본다
    const k = await loadKordoc();
    const hwp = path.join(dir, 'p2.hwp');
    fs.writeFileSync(hwp, await k.hwpxToHwp(new Uint8Array(fs.readFileSync(src)), { warnings: [] }));
    const mdh = await read(hwp, 'p2h.md');
    fs.writeFileSync(mdh, fs.readFileSync(mdh, 'utf8').replace('바꿀 칸', '910101-**2234567**'));
    const outh = path.join(dir, 'out-p2h.hwp');
    const rh = await call('patch_hwp_from_markdown', { file: hwp, markdownFile: mdh, outFile: outh });
    expect(rh, JSON.stringify(rh)).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
    expect(fs.existsSync(outh)).toBe(false);
  });
});
