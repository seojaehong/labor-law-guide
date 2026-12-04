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
import { loadKordoc, newSensitive } from '../../tools/k-labor/lib/hangul-kordoc.mjs';
import { createHash } from 'node:crypto';
import { newRrnNumbers, paragraphTexts, rrnNumbers, textHasRrn, valuesHaveRrn } from '../../tools/k-labor/lib/common.mjs';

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
    expect(newRrnNumbers('a 900304-1234567 b 900304-1234567', 'a 900304-1234567 c 900304-1234567')).toBe(false);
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

// ── #338 G4(아스트라·오푸스·페이블) 재현 입력 ──
const u = (cp: number) => String.fromCodePoint(cp);
describe('#338 G4 — 공용 규칙', () => {
  it('구분 기호·보이지 않는 글자·원문자·줄 구분자로 바꾼 번호를 잡는다', () => {
    for (const s of [
      '900304--1234567',
      '900304.1234567',
      '900304/1234567',
      '900304_1234567',
      '900304(-)1234567',
      u(0x2460) + '900304-1234567',
      '900304-1234567' + u(0xb9),
      '900304-\r1234567',
      '900304-' + u(0x2028) + '1234567',
      '900304-' + u(0x2029) + '1234567',
      '900304-' + u(0x2065) + '1234567',
      '900304-' + u(0xfff0) + '1234567',
      '900304-' + u(0x85) + '1234567',
      '900304-' + u(0x7f) + '1234567',
      '900304-' + u(0x2800) + '1234567',
      '900304-' + u(0xfffc) + '1234567',
      '900304-' + u(0xe000) + '1234567',
      '9003' + u(0x7f) + '04-1234567',
      '9003' + u(0x2065) + '04-1234567',
      '900304-12' + u(0xe000) + '34567',
      '9003' + u(0x2028) + '04-1234567',
    ]) expect(textHasRrn(s), JSON.stringify(s)).toBe(true);
  });
  it('긴 공백·기호 덩어리도 빨리 끝난다(종전 꼴 12만 칸 12초)', () => {
    const t0 = Date.now();
    expect(textHasRrn('900304' + ' '.repeat(120000) + 'x')).toBe(false);
    expect(textHasRrn('900304' + ' '.repeat(60000) + '-' + ' '.repeat(60000) + 'x')).toBe(false);
    // 되쓰기 원고 검사(RRN_ANY)·닫히지 않은 글 조각(깨진 hwpx)도
    newSensitive('a', '900304' + ' '.repeat(120000) + 'x');
    paragraphTexts('<hp:p><hp:run><hp:t>가나다 '.repeat(20000), 'hp:p', 'hp:t');
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it('번호 아닌 숫자는 그대로 통과한다(전화·사업자번호·다른 줄 날짜와 금액·실제 SHA-256)', () => {
    const sha = createHash('sha256').update('G4-fixture-106657').digest('hex');
    for (const s of [
      '010-1234-5678', '123-45-67890', '261201\n1250000', sha, `해시 ${sha} 끝`, '접수 20261201-0012345',
      // 반영분 리뷰 — 문장 부호로 이은 날짜·금액
      '작성 261201. 1250000원을 지급한다', '261201, 1250000원', '「261201」 1250000원', '261201 ' + u(0x2460) + ' 1250000', '2026가합261201, 1250000원',
    ])
      expect(textHasRrn(s), s).toBe(false);
    expect(valuesHaveRrn({ h: sha })).toBe(false);
  });
  it('문단 안 표를 사이에 둔 바깥 문단 글은 한 줄로 잇는다(안쪽 칸은 따로)', () => {
    const xml =
      '<hp:p id="1"><hp:run><hp:t>번호 900304-</hp:t><hp:tbl><hp:tc><hp:subList><hp:p id="2"><hp:run><hp:t>칸</hp:t></hp:run></hp:p></hp:subList></hp:tc></hp:tbl><hp:t>1234567 끝</hp:t></hp:run></hp:p>';
    const ps = paragraphTexts(xml, 'hp:p', 'hp:t');
    expect(ps).toContain('칸');
    expect(ps).toContain('번호 900304-1234567 끝');
  });
});

describe('#338 G4 — 도구', () => {
  it('edit_hwpx_text: 원래 번호를 찾을 글자로 주어 가리는 편집, 실제 SHA-256 을 넣는 편집은 막지 않는다', async () => {
    const src = await make('g1.hwpx', '# 견본\n\n등록 900304-1234567 확인.\n\n해시 자리.');
    const sha = createHash('sha256').update('G4-fixture-106657').digest('hex');
    const r = await call('edit_hwpx_text', { file: src, edits: [{ old: '900304-1234567', new: '[삭제]' }, { old: '해시 자리', new: `해시 ${sha}` }], outFile: path.join(dir, 'out-g1.hwpx') });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    // 찾을 글자로 준 원래 번호가 응답(편집 전후 문맥)으로 새지 않는다
    expect(JSON.stringify(r)).not.toMatch(/900304-?1234567/);
  });
  it('edit_hwpx_text: 구분 기호를 바꾼 새 번호는 입력에서 멈춘다', async () => {
    const src = await make('g2.hwpx', '# 견본\n\n바꿀 칸.');
    for (const nu of ['900304--1234567', u(0x2460) + '900304-1234567', '900304-' + u(0x2028) + '1234567']) {
      const r = await call('edit_hwpx_text', { file: src, edits: [{ old: '바꿀 칸', new: nu }], outFile: path.join(dir, 'out-g2.hwpx') });
      expect(r, JSON.stringify(nu)).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
    }
    expect(fs.existsSync(path.join(dir, 'out-g2.hwpx'))).toBe(false);
  });
  it('edit_hwpx_text: 결과 검사의 안내문은 입력 검사와 다르다', async () => {
    const src = await make('g3.hwpx', '# 견본\n\n번호 AAA-BBB 끝.');
    const r = await call('edit_hwpx_text', { file: src, edits: [{ old: 'AAA', new: '900304' }, { old: 'BBB', new: '1234567' }], outFile: path.join(dir, 'out-g3.hwpx') });
    expect(r).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
    expect(r.error).toMatch(/고친 문서/);
  });
});

describe.skipIf(!HAS)('#338 G4 — HWP 5.x', () => {
  const toHwp = async (x: string, name: string) => {
    const k = await loadKordoc();
    const h = path.join(dir, name);
    fs.writeFileSync(h, await k.hwpxToHwp(new Uint8Array(fs.readFileSync(x)), { warnings: [] }));
    return h;
  };
  it('fill_hwp_form: 기울임·굵은 기울임·일부 밑줄로 쓴 원래 번호, 미리보기에만 있는 번호가 든 hwp 를 hwpx·hwp 로 채워도 막지 않는다', async () => {
    const FORM2 = '# 합성 신청서\n\n| 구분 | 성명 |  |\n|---|---|---|\n| 신청인 | 주소 |  |\n\n가 900304-*1234567* 나 ***910101-2234567*** 다 920202-<u>2345678</u>.';
    const x = await make('g4.hwpx', FORM2);
    const zip = await JSZip.loadAsync(fs.readFileSync(x));
    zip.file('Preview/PrvText.txt', '합성 신청서\r\n미리보기 930303-1456789');
    const xp = path.join(dir, 'g4p.hwpx');
    fs.writeFileSync(xp, await zip.generateAsync({ type: 'uint8array' }));
    const h = await toHwp(xp, 'g4.hwp');
    for (const ext of ['hwpx', 'hwp']) {
      const r = await call('fill_hwp_form', { file: h, values: { 성명: '가상인' }, outFile: path.join(dir, `out-g4.${ext}`) });
      expect(r.ok, `${ext} ${JSON.stringify(r)}`).toBe(true);
    }
  });
  it('patch_hwp_from_markdown: hwp 원본에 기울임·밑줄·취소선·위첨자로 감싼 새 번호는 되쓰지 않는다', async () => {
    const x = await make('g5.hwpx', '# 견본\n\n바꿀 칸 하나.');
    const h = await toHwp(x, 'g5.hwp');
    const md = path.join(dir, 'g5.md');
    expect((await call('read_hwp_as_markdown', { file: h, outFile: md, layout: 'keep' })).ok).toBe(true);
    const orig = fs.readFileSync(md, 'utf8');
    for (const [i, nu] of ['900304-*1234567*', '900304-<u>1234567</u>', '900304-~~1234567~~', '900304-<sup>1234567</sup>', '900304-_1234567_'].entries()) {
      fs.writeFileSync(md, orig.replace('바꿀 칸', nu));
      const out = path.join(dir, `out-g5-${i}.hwp`);
      const r = await call('patch_hwp_from_markdown', { file: h, markdownFile: md, outFile: out });
      expect(r, nu).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
      expect(fs.existsSync(out)).toBe(false);
    }
  });
  it('patch_hwp_from_markdown: 다른 문단의 날짜 다음 금액을 고치는 것은 막지 않는다', async () => {
    const x = await make('g6.hwpx', '# 견본\n\n작성 261201\n\n금액칸');
    const md = path.join(dir, 'g6.md');
    expect((await call('read_hwp_as_markdown', { file: x, outFile: md, layout: 'keep' })).ok).toBe(true);
    fs.writeFileSync(md, fs.readFileSync(md, 'utf8').replace('금액칸', '1250000'));
    const r = await call('patch_hwp_from_markdown', { file: x, markdownFile: md, outFile: path.join(dir, 'out-g6.hwpx') });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
});

it('rejects split input and split output before writing HWPX', async () => {
  const src = await make('split.hwpx', '# 합성 양식\n\n| 앞 | 뒤 |\n|---|---|\n| AAA | BBB |');
  const outFile = path.join(dir, 'out-split.hwpx');
  const edit = (edits: { old: string; new: string }[]) => call('edit_hwpx_text', { file: src, edits, outFile });
  expect(await edit([{ old: 'AAA', new: '０００２３１－\r\n８００００００' }]))
    .toMatchObject({ ok: false, code: 'RRN_BLOCKED', error: expect.stringContaining('입력') });
  expect(await edit([{ old: 'AAA', new: '000231-' }, { old: 'BBB', new: '8000000' }]))
    .toMatchObject({ ok: false, code: 'RRN_BLOCKED', error: expect.stringContaining('고친 문서') });
  expect(fs.existsSync(outFile)).toBe(false);
  expect((await edit([{ old: 'AAA', new: '000231' }, { old: 'BBB', new: '8000000' }])).ok).toBe(true);
});
it('blocks edits that introduce an original document match even when the digits were split before', () => {
  expect(newRrnNumbers('000231-\n8000000', '000231-8000000')).toBe(true);
});
