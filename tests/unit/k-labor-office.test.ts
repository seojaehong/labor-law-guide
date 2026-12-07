// k-labor office 묶음(stdio) — XLSX 도구 4개를 가짜 서버에 걸고 부른다. 값은 모두 합성.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import { encodeRemoteOutput, officeLocalOnly, officeRemoteSafe, officeTools, registerOffice } from '../../tools/k-labor/groups/office.mjs';
import { REMOTE_OFFICE_LIMITS, REMOTE_OFFICE_MAX_INPUT_BYTES as MAX_REMOTE_INPUT_BYTES, REMOTE_OFFICE_MAX_OUTPUT_BYTES as MAX_REMOTE_OUTPUT_BYTES } from '@/lib/mcp/request-boundary';
const MAX_REMOTE_UNZIPPED_BYTES = REMOTE_OFFICE_LIMITS.maxUnzippedBytes;

type Handler = (a: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
type Cfg = { title?: string; annotations?: Record<string, boolean> };
const tools = new Map<string, Handler>();
const cfgs = new Map<string, Cfg>();
registerOffice({
  registerTool(name: string, cfg: Cfg, handler: Handler) {
    tools.set(name, handler);
    cfgs.set(name, cfg);
  },
});
const call = async (n: string, a: Record<string, unknown>) => JSON.parse((await tools.get(n)!(a)).content[0].text);

const SPEC = {
  sheets: [
    {
      name: '평가표',
      title: '가상 평가표',
      columns: [
        { key: 'id', header: '번호', width: 8 },
        { key: 'hazard', header: '위험요인', width: 30 },
        { key: 'grade', header: '등급', width: 12 },
      ],
      validations: [{ range: 'C3:C20', list: ['낮음', '보통', '높음'] }],
      freeze: 'A3',
      print: { orientation: 'landscape', paper: 'A4', fitToWidth: 1, printTitlesRows: '2:2' },
    },
  ],
};

const withDir = async (fn: (dir: string) => Promise<void>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'k-labor-office-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

describe('office 묶음 — 등록', () => {
  it('도구 전부가 officeTools 와 같고 title·annotations 를 단다', () => {
    expect([...tools.keys()].sort()).toEqual([...officeTools].sort());
    expect(officeTools).toEqual(expect.arrayContaining(['inspect_xlsx', 'extract_xlsx_rows', 'fill_xlsx_template', 'make_xlsx_from_spec']));
    for (const n of officeTools) {
      const c = cfgs.get(n)!;
      expect(c.title).toBeTruthy();
      for (const k of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) expect(typeof c.annotations?.[k]).toBe('boolean');
    }
    expect(cfgs.get('inspect_xlsx')!.annotations!.readOnlyHint).toBe(true);
    expect(cfgs.get('make_xlsx_from_spec')!.annotations!.readOnlyHint).toBe(false);
  });
});

describe('office 묶음 — make → inspect → fill → extract', () => {
  it('사양으로 만든 파일을 검사·채우기·추출한다', () =>
    withDir(async (dir) => {
      const out = path.join(dir, '서식.xlsx');
      const mk = await call('make_xlsx_from_spec', { spec: SPEC, outFile: out });
      expect(mk.ok).toBe(true);
      expect(mk.file.path).toBe(out);
      expect(fs.readFileSync(out).subarray(0, 2).toString('latin1')).toBe('PK');

      const ins = await call('inspect_xlsx', { file: out });
      expect(ins.ok).toBe(true);
      expect(ins.sheets[0].name).toBe('평가표');
      expect(ins.sheets[0].orientation).toBe('landscape');

      const filled = path.join(dir, '채움.xlsx');
      const fl = await call('fill_xlsx_template', {
        file: out,
        outFile: filled,
        rows: { sheet: '평가표', startRow: 3, columns: { A: 'id', B: 'hazard', C: 'grade' }, data: [{ id: 'H1', hazard: '바닥 물기', grade: '높음 (6)' }] },
      });
      expect(fl.ok).toBe(true);
      expect(fl.preserved.allSame).toBe(true);
      // 조각 6(좁힌 C, §2-6)에서 「수식이 있고 캐시를 지웠을 때만 true」 단언으로 되살린다
      expect(fl.bytes).toBeUndefined();
      expect(fs.existsSync(filled)).toBe(true);

      const ex = await call('extract_xlsx_rows', { file: filled, sheet: '평가표', headerRow: 2 });
      expect(ex.ok).toBe(true);
      expect(ex.rows[0].cells['등급'].raw).toBe('높음 (6)');
    }));
});

describe('office 묶음 — writeNew 거부', () => {
  it('이미 있는 파일에는 make 가 쓰지 않는다', () =>
    withDir(async (dir) => {
      const out = path.join(dir, '있음.xlsx');
      fs.writeFileSync(out, 'old');
      const r = await call('make_xlsx_from_spec', { spec: SPEC, outFile: out });
      expect(r.ok).toBe(false);
      expect(fs.readFileSync(out, 'utf8')).toBe('old');
    }));
  it('fill 은 원본 경로와 이미 있는 파일에 쓰지 않는다', () =>
    withDir(async (dir) => {
      const src = path.join(dir, '원본.xlsx');
      await call('make_xlsx_from_spec', { spec: SPEC, outFile: src });
      const before = fs.readFileSync(src);
      const same = await call('fill_xlsx_template', { file: src, outFile: src, cells: [{ sheet: '평가표', cell: 'B3', value: 'x' }] });
      expect(same.ok).toBe(false);
      const taken = path.join(dir, '있음.xlsx');
      fs.writeFileSync(taken, 'old');
      const ex = await call('fill_xlsx_template', { file: src, outFile: taken, cells: [{ sheet: '평가표', cell: 'B3', value: 'x' }] });
      expect(ex.ok).toBe(false);
      expect(fs.readFileSync(taken, 'utf8')).toBe('old');
      expect(fs.readFileSync(src).equals(before)).toBe(true);
    }));
});

describe('office 묶음 — 주민번호 모양 거부', () => {
  it('make 사양 rows 에 있으면 파일을 만들지 않는다', () =>
    withDir(async (dir) => {
      const out = path.join(dir, 'rrn.xlsx');
      const spec = { sheets: [{ ...SPEC.sheets[0], rows: [{ id: '1', hazard: '900304-1234567', grade: '낮음' }] }] };
      const r = await call('make_xlsx_from_spec', { spec, outFile: out });
      expect(r.ok).toBe(false);
      expect(fs.existsSync(out)).toBe(false);
    }));
  it('fill cells 에 있으면 파일을 만들지 않는다', () =>
    withDir(async (dir) => {
      const src = path.join(dir, '원본.xlsx');
      await call('make_xlsx_from_spec', { spec: SPEC, outFile: src });
      const out = path.join(dir, 'rrn.xlsx');
      const r = await call('fill_xlsx_template', { file: src, outFile: out, cells: [{ sheet: '평가표', cell: 'B3', value: '9003041234567' }] });
      expect(r.ok).toBe(false);
      expect(fs.existsSync(out)).toBe(false);
    }));
});

describe('office 묶음 — 입력 오류', () => {
  it('없는 파일·.xls 바이트는 예외 없이 구조화 결과', () =>
    withDir(async (dir) => {
      const miss = await call('inspect_xlsx', { file: path.join(dir, '없음.xlsx') });
      expect(miss.ok).toBe(false);
      const xls = path.join(dir, '옛.xls');
      fs.writeFileSync(xls, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]));
      const r = await call('inspect_xlsx', { file: xls });
      expect(r.ok).toBe(false);
      expect(r.needsReview).toBe(true);
    }));
  it('잘못된 사양은 errors 를 돌리고 파일을 만들지 않는다', () =>
    withDir(async (dir) => {
      const out = path.join(dir, 'bad.xlsx');
      const r = await call('make_xlsx_from_spec', { spec: { sheets: [{ name: '', columns: [] }] }, outFile: out });
      expect(r.ok).toBe(false);
      expect(r.errors.length).toBeGreaterThan(0);
      expect(fs.existsSync(out)).toBe(false);
    }));
});

// ── 원격(base64) 판 — fs 를 쓰지 않는 …_bytes 도구 ──
describe('office 원격판 — base64 입출력', () => {
  const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

  it('officeRemoteSafe 11개가 등록되고 title·readOnlyHint true', () => {
    expect([...officeRemoteSafe].sort()).toEqual(['extract_docx_bytes', 'extract_pptx_bytes', 'extract_xlsx_rows_bytes', 'fill_xlsx_template_bytes', 'inspect_xlsx_bytes', 'make_broadcast_pptx_bytes', 'make_docx_from_markdown_bytes', 'make_education_pptx_bytes', 'make_meeting_pptx_bytes', 'make_tbm_pptx_bytes', 'make_xlsx_from_spec_bytes']);
    for (const n of officeRemoteSafe) {
      expect(tools.has(n), n).toBe(true);
      expect(cfgs.get(n)!.title, n).toBeTruthy();
      expect(cfgs.get(n)!.annotations!.readOnlyHint, n).toBe(true);
      expect(cfgs.get(n)!.annotations!.destructiveHint, n).toBe(false);
    }
    for (const n of officeLocalOnly) expect(officeRemoteSafe).not.toContain(n);
  });

  it('make → inspect → fill → extract 를 base64 로 돈다(파일 없이)', async () => {
    const mk = await call('make_xlsx_from_spec_bytes', { spec: SPEC });
    expect(mk.ok).toBe(true);
    expect(Buffer.from(mk.base64, 'base64').subarray(0, 2).toString('latin1')).toBe('PK');
    const ins = await call('inspect_xlsx_bytes', { base64: mk.base64 });
    expect(ins.ok).toBe(true);
    expect(ins.sheets[0].orientation).toBe('landscape');
    const fl = await call('fill_xlsx_template_bytes', {
      base64: mk.base64,
      rows: { sheet: '평가표', startRow: 3, columns: { A: 'id', B: 'hazard', C: 'grade' }, data: [{ id: 'H1', hazard: '바닥 물기', grade: '높음 (6)' }] },
    });
    expect(fl.ok).toBe(true);
    expect(fl.bytes).toBeUndefined();
    expect(fl.preserved.allSame).toBe(true);
    const ex = await call('extract_xlsx_rows_bytes', { base64: fl.base64, sheet: '평가표', headerRow: 2 });
    expect(ex.rows[0].cells['등급'].raw).toBe('높음 (6)');
  });

  it('B2 masks document keys and names without losing colliding columns or workbook metadata', async () => {
    const wb = new ExcelJS.Workbook();
    const secrets = ['900101-' + '1234567', '900101-' + '1234568'];
    const sheet = wb.addWorksheet('표');
    sheet.addRow([...secrets, '등급', '******-*******', '__proto__', '123456-1']);
    sheet.addRow(['left', 'right', 'normal', 'literal', 'special', 'partial']);
    wb.addWorksheet('123456-1');
    wb.definedNames.add('표!$A$2', 'N_' + secrets[0].replace('-', ''));
    const base64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');
    const extract = await call('extract_xlsx_rows_bytes', { base64 });
    expect(extract.ok).toBe(true);
    const cells = extract.rows[0].cells;
    for (const secret of secrets) expect(JSON.stringify(extract)).not.toContain(secret);
    expect(Object.values(cells)).toEqual(expect.arrayContaining([
      expect.objectContaining({ cell: 'A2', raw: 'left' }), expect.objectContaining({ cell: 'B2', raw: 'right' }),
    ]));
    expect(extract.headers.map((key: string) => cells[key].raw)).toEqual(['left', 'right', 'normal', 'literal', 'special', 'partial']);
    expect(JSON.stringify(extract)).not.toContain('123456-1');
    expect(cells['등급'].raw).toBe('normal');
    const inspect = await call('inspect_xlsx_bytes', { base64 });
    expect(inspect.definedNames).toHaveLength(1);
    expect(inspect.definedNames[0].name).not.toContain(secrets[0].replace('-', ''));
    const filled = await call('fill_xlsx_template_bytes', { base64, cells: [{ sheet: '표', cell: 'C2', value: 3 }] });
    for (const side of ['before', 'after']) {
      expect(filled.preserved.merges[side]).toEqual([
        expect.objectContaining({ sheet: '표' }), expect.objectContaining({ sheet: '******-*******' }),
      ]);
    }
    expect(JSON.stringify(filled.preserved)).not.toContain(secrets[0].replace('-', ''));
  });

  it('masks numeric sheet names in remote preservation metadata and preserves both workbook sheets', async () => {
    const names = ['900101-' + '1234567', '900101-' + '1234568'];
    const mk = await call('make_xlsx_from_spec_bytes', { spec: { sheets: ['표1', '표2', '평가표'].map(name => ({ ...SPEC.sheets[0], name })) } });
    const zip = await JSZip.loadAsync(Buffer.from(mk.base64, 'base64'));
    const workbook = 'xl/workbook.xml';
    zip.file(workbook, (await zip.file(workbook)!.async('string')).replaceAll('표1', names[0]).replaceAll('표2', names[1]));
    const filled = await call('fill_xlsx_template_bytes', {
      base64: await zip.generateAsync({ type: 'base64' }), cells: [{ sheet: '평가표', cell: 'A3', value: 1 }],
    });
    expect(filled.ok).toBe(true);
    const { base64, ...metadata } = filled;
    for (const name of names) expect(JSON.stringify(metadata).includes(name)).toBe(false);
    for (const side of ['before', 'after']) {
      const entries = metadata.preserved.merges[side] as { sheet: string; value: string[] }[];
      expect(entries).toHaveLength(3);
      expect(entries.map(entry => entry.sheet)).toEqual(['******-*******', '******-*******', '평가표']);
    }
    const output = await JSZip.loadAsync(Buffer.from(base64, 'base64'));
    const xml = await output.file(workbook)!.async('string');
    for (const name of names) expect(xml).toContain(name);
  });

  it('디코드 5MB 초과 입력은 구조화 오류', async () => {
    const r = await call('inspect_xlsx_bytes', { base64: b64(new Uint8Array(MAX_REMOTE_INPUT_BYTES + 1)) });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('INPUT_TOO_LARGE');
  });

  it('base64 가 아닌 글자는 구조화 오류', async () => {
    const r = await call('inspect_xlsx_bytes', { base64: '이건 base64 가 아님!' });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('BAD_BASE64');
  });

  it('zip 폭탄(풀면 50MB 초과)은 열지 않고 구조화 오류', async () => {
    const zip = new JSZip();
    zip.file('xl/workbook.xml', '<workbook/>');
    zip.file('xl/bomb.bin', new Uint8Array(MAX_REMOTE_UNZIPPED_BYTES + 1024));
    const bomb = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    expect(bomb.length).toBeLessThan(MAX_REMOTE_INPUT_BYTES);
    for (const [n, extra] of [['inspect_xlsx_bytes', {}], ['extract_xlsx_rows_bytes', {}], ['fill_xlsx_template_bytes', { cells: [{ sheet: 'a', cell: 'A1', value: 1 }] }]] as const) {
      const r = await call(n, { base64: b64(bomb), ...extra });
      expect(r.ok, n).toBe(false);
      expect(r.code, n).toBe('ZIP_TOO_LARGE');
    }
  }, 60_000);

  it('출력이 5MB 를 넘으면 base64 를 돌리지 않는다', () => {
    expect(encodeRemoteOutput(new Uint8Array(10))).toEqual({ ok: true, base64: b64(new Uint8Array(10)) });
    const over = encodeRemoteOutput(new Uint8Array(MAX_REMOTE_OUTPUT_BYTES + 1));
    expect(over.ok).toBe(false);
    expect(over.code).toBe('OUTPUT_TOO_LARGE');
  });

  it('원격 fill·make 도 주민번호 모양을 거부한다', async () => {
    const spec = { sheets: [{ ...SPEC.sheets[0], rows: [{ id: '1', hazard: '900304-1234567', grade: '낮음' }] }] };
    const r = await call('make_xlsx_from_spec_bytes', { spec });
    expect(r.ok).toBe(false);
    expect(r.base64).toBeUndefined();
  });

  it('원격 등록 함수 소스에 fs 호출이 없다', () => {
    const src = fs.readFileSync('tools/k-labor/groups/office.mjs', 'utf8');
    const start = src.indexOf('function registerOfficeRemote');
    expect(start).toBeGreaterThan(0);
    const body = src.slice(start);
    expect(body).not.toMatch(/\bfs\.|readInput|checkOut|save\(|writeNew/);
  });
});

// ── 회의 PPTX — stdio(경로)·원격(base64) ──
const MEETING = {
  kind: 'pre',
  site: '합성 사업장',
  cycle: '2026년 1회차',
  basisDate: '2026-11-20',
  status: { label: '초안' },
  scaleId: 'scale-v1',
  scaleName: '빈도×강도 3×3',
  prior: [{ id: 'R-01', hazard: '합성 위험요인', status: '완료', scaleId: 'scale-v1', frequency: 1, severity: 2, anchors: ['A-1'] }],
  hazards: [{ id: 'R-01', situation: '상황', cause: '원인', consequence: '결과', frequency: 1, severity: 1, anchors: ['A-1'] }],
  photos: [],
  opinions: [],
  questions: [],
  anchors: [{ id: 'A-1', source: '합성 평가표', location: '시트1!B5' }],
};

describe('office 묶음 — 회의 PPTX', () => {
  it('PPTX 도구 4개가 등록되고 원격판 둘은 readOnlyHint true', () => {
    for (const n of ['make_meeting_pptx', 'extract_pptx']) {
      expect(officeLocalOnly, n).toContain(n);
      expect(tools.has(n), n).toBe(true);
    }
    for (const n of ['make_meeting_pptx_bytes', 'extract_pptx_bytes']) {
      expect(officeRemoteSafe, n).toContain(n);
      expect(cfgs.get(n)!.title, n).toBeTruthy();
      expect(cfgs.get(n)!.annotations!.readOnlyHint, n).toBe(true);
    }
    expect(cfgs.get('extract_pptx')!.annotations!.readOnlyHint).toBe(true);
    expect(cfgs.get('make_meeting_pptx')!.annotations!.readOnlyHint).toBe(false);
  });

  it('stdio make_meeting_pptx → extract_pptx, 같은 이름은 덮어쓰지 않는다', () =>
    withDir(async (dir) => {
      const out = path.join(dir, '회의.pptx');
      const mk = await call('make_meeting_pptx', { snapshot: MEETING, outFile: out });
      expect(mk.ok).toBe(true);
      expect(mk.bytes).toBeUndefined();
      expect(mk.file.path).toBe(out);
      expect(mk.slides[0].code).toBe('P1');
      expect(fs.readFileSync(out).subarray(0, 2).toString('latin1')).toBe('PK');
      const ex = await call('extract_pptx', { file: out });
      expect(ex.ok).toBe(true);
      expect(ex.slides[0].shapes.find((s: { name: string }) => s.name === 'badge').text).toBe('초안');
      const again = await call('make_meeting_pptx', { snapshot: MEETING, outFile: out });
      expect(again.ok).toBe(false);
      const xlsx = await call('make_meeting_pptx', { snapshot: MEETING, outFile: path.join(dir, 'x.xlsx') });
      expect(xlsx.ok).toBe(false);
    }));

  it('주민번호 모양이 있으면 덱을 만들지 않는다', () =>
    withDir(async (dir) => {
      const out = path.join(dir, 'rrn.pptx');
      const r = await call('make_meeting_pptx', { snapshot: { ...MEETING, site: '900304-1234567' }, outFile: out });
      expect(r.ok).toBe(false);
      expect(fs.existsSync(out)).toBe(false);
      const rb = await call('make_meeting_pptx_bytes', { snapshot: { ...MEETING, site: '900304-1234567' } });
      expect(rb.ok).toBe(false);
      expect(rb.base64).toBeUndefined();
    }));

  it('원격 make_tbm_pptx_bytes — 작업별 카드, 실은 것·뺀 것(picks), 주민번호 모양은 멈춘다', async () => {
    const TBM = {
      site: '합성 사업장', workDate: '2026-12-02', basisDate: '2026-12-01',
      tasks: [{ id: 'T-1', process: '합성 작업', hazards: [
        { id: 'H-1', situation: '합성 위험 1', measures: ['대책 1'], acceptability: 'acceptable' },
        { id: 'H-2', situation: '합성 위험 2', measures: ['대책 2'], acceptability: 'unacceptable' },
      ] }],
    };
    const mk = await call('make_tbm_pptx_bytes', { snapshot: TBM, maxHazards: 1 });
    expect(mk.ok).toBe(true);
    expect(Buffer.from(mk.base64, 'base64').subarray(0, 2).toString('latin1')).toBe('PK');
    expect(mk.picks).toEqual([{ taskId: 'T-1', shown: ['H-2'], omitted: ['H-1'] }]);
    const rr = await call('make_tbm_pptx_bytes', { snapshot: { ...TBM, site: '900304-1234567' } });
    expect(rr.ok).toBe(false);
    expect(officeLocalOnly).toContain('make_tbm_pptx');
    expect(cfgs.get('make_tbm_pptx')!.annotations!.readOnlyHint).toBe(false);
  });

  it('원격 make_broadcast_pptx_bytes — 확정 스냅숏만, 7장', async () => {
    const FIN = { ...MEETING, kind: 'final', status: { label: '확정', version: 1 } };
    const mk = await call('make_broadcast_pptx_bytes', { snapshot: FIN });
    expect(mk.ok).toBe(true);
    expect(mk.slides.map((s: { code: string }) => s.code)).toEqual(['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7']);
    const draft = await call('make_broadcast_pptx_bytes', { snapshot: { ...MEETING, status: { label: '초안' } } });
    expect(draft.ok).toBe(false);
    expect(cfgs.get('make_broadcast_pptx')!.annotations!.readOnlyHint).toBe(false);
    const designed = await call('make_broadcast_pptx_bytes', { snapshot: FIN, design: 'report' });
    expect(designed.ok).toBe(true);
    const zip = await JSZip.loadAsync(Buffer.from(designed.base64, 'base64'));
    expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('name="part:summary-table"');
  });

  it('원격 회의·TBM·교안 bytes 도구 — design 을 넘기면 프리셋 머리(field 왼쪽 띠)·16:9, 없는 이름은 입력 오류', async () => {
    const TBM = { site: '합성', workDate: '2026-12-02', basisDate: '2026-12-01', tasks: [{ id: 'T-1', process: '합성 작업', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['대책'] }] }] };
    const ED = { site: '합성', basisDate: '2026-11-20', educationDate: '2026-12-01', course: 'regular', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['합성 대책'] }] };
    const FIN = { ...MEETING, kind: 'final', status: { label: '확정', version: 1 } };
    for (const [tool, snapshot, extra] of [
      ['make_meeting_pptx_bytes', MEETING, { kind: 'pre' }],
      ['make_meeting_pptx_bytes', FIN, { kind: 'final' }],
      ['make_tbm_pptx_bytes', TBM, {}],
      ['make_education_pptx_bytes', ED, {}],
    ] as const) {
      const r = await call(tool, { snapshot, ...extra, design: 'field' });
      expect(r.ok, `${tool} ${JSON.stringify(r).slice(0, 300)}`).toBe(true);
      const zip = await JSZip.loadAsync(Buffer.from(r.base64, 'base64'));
      expect(await zip.file('ppt/presentation.xml')!.async('string'), tool).toMatch(/<p:sldSz cx="12192000" cy="6858000"/);
      expect(await zip.file('ppt/slides/slide1.xml')!.async('string'), tool).toContain('name="head:left-band"');
      const bad = await call(tool, { snapshot, ...extra, design: 'neon' });
      expect(bad.ok, tool).toBe(false);
    }
  });

  it('회의·TBM·교안 도구 설명도 design 을 주면 16:9 임을 말한다', () => {
    for (const n of ['make_meeting_pptx', 'make_meeting_pptx_bytes', 'make_tbm_pptx', 'make_tbm_pptx_bytes', 'make_education_pptx', 'make_education_pptx_bytes']) {
      const d = (cfgs.get(n) as { description: string }).description;
      expect(d, n).toMatch(/design[^.]*16:9/);
    }
  });

  it('전파본 도구 설명은 design 을 주면 16:9 임을 말한다(「기본 A4 가로」만 말하지 않음)', () => {
    for (const n of ['make_broadcast_pptx', 'make_broadcast_pptx_bytes']) {
      const d = (cfgs.get(n) as { description: string }).description;
      expect(d, n).toMatch(/design[^.]*16:9/);
    }
  });

  it('원격 make_education_pptx_bytes — 정기교육 교안, 입력 오류는 ok false', async () => {
    const ED = { site: '합성', basisDate: '2026-11-20', educationDate: '2026-12-01', course: 'regular', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['합성 대책'] }], quiz: [{ question: '합성 질문' }] };
    const mk = await call('make_education_pptx_bytes', { snapshot: ED });
    expect(mk.ok).toBe(true);
    expect(mk.slides.map((s: { code: string }) => s.code)).toEqual(['E1', 'E2', 'E3', 'E5', 'E6']);
    const bad = await call('make_education_pptx_bytes', { snapshot: { ...ED, hazards: [] } });
    expect(bad.ok).toBe(false);
    expect(cfgs.get('make_education_pptx')!.annotations!.readOnlyHint).toBe(false);
  });

  it('원격 make_meeting_pptx_bytes → extract_pptx_bytes', async () => {
    const mk = await call('make_meeting_pptx_bytes', { snapshot: MEETING });
    expect(mk.ok).toBe(true);
    expect(mk.bytes).toBeUndefined();
    expect(Buffer.from(mk.base64, 'base64').subarray(0, 2).toString('latin1')).toBe('PK');
    // 원격 공개 입구는 고객 파일 처리 대상이 아니다 — 만든 덱(수십 KB 이상)은 원격 입력 상한을 넘어 정직하게 거절된다(G4 Act on 1)
    expect(mk.outputBytes).toBeGreaterThan(MAX_REMOTE_INPUT_BYTES);
    const ex = await call('extract_pptx_bytes', { base64: mk.base64 });
    expect(ex.ok).toBe(false);
    expect(ex.code).toBe('INPUT_TOO_LARGE');
    expect(ex.error).toContain('고객 파일 처리용이 아니다');
  });

  it('원격 도구 설명은 정책 상수(request-boundary)에서 계산한 상한과 「고객 파일 처리용 아님」 을 말한다', () => {
    for (const n of ['inspect_xlsx_bytes', 'extract_xlsx_rows_bytes', 'fill_xlsx_template_bytes', 'extract_pptx_bytes']) {
      const d = (cfgs.get(n) as { description: string }).description;
      expect(d, n).toContain('고객 파일 처리용이 아니다');
      expect(d, n).toContain(String(MAX_REMOTE_INPUT_BYTES));
      expect(d, n).not.toMatch(/5MB, 압축을 푼 합계 50MB/);
    }
  });

  it('원격 extract_pptx_bytes 는 5MB 초과·zip 폭탄을 구조화 오류로', async () => {
    const big = await call('extract_pptx_bytes', { base64: Buffer.from(new Uint8Array(MAX_REMOTE_INPUT_BYTES + 1)).toString('base64') });
    expect(big.code).toBe('INPUT_TOO_LARGE');
    const zip = new JSZip();
    zip.file('ppt/bomb.bin', new Uint8Array(MAX_REMOTE_UNZIPPED_BYTES + 1024));
    const bomb = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    const r = await call('extract_pptx_bytes', { base64: Buffer.from(bomb).toString('base64') });
    expect(r.ok).toBe(false);
    expect(r.code).toBe('ZIP_TOO_LARGE');
  }, 60_000);

  it('잘못된 스냅숏은 errors 를 돌리고 파일을 만들지 않는다', () =>
    withDir(async (dir) => {
      const out = path.join(dir, 'bad.pptx');
      const r = await call('make_meeting_pptx', { snapshot: { ...MEETING, site: '' }, outFile: out });
      expect(r.ok).toBe(false);
      expect(fs.existsSync(out)).toBe(false);
    }));

  it('design 선택값은 네 덱 도구가 같은 스키마를 쓰고, 변환 작업자 README 의 pptx op 넷도 design? 를 적는다(G4 16)', () => {
    type WithSchema = { inputSchema: Record<string, unknown> };
    const d = (n: string) => (cfgs.get(n) as unknown as WithSchema).inputSchema.design;
    for (const n of ['make_tbm_pptx', 'make_broadcast_pptx', 'make_education_pptx', 'make_broadcast_pptx_bytes']) expect(d(n), n).toBe(d('make_meeting_pptx'));
    const readme = fs.readFileSync(path.join(process.cwd(), 'tools/convert-worker/README.md'), 'utf8');
    for (const op of ['pptx.meeting', 'pptx.tbm', 'pptx.broadcast', 'pptx.education']) {
      const row = readme.split(/\r?\n/).find((l) => l.startsWith(`| \`${op}\``));
      expect(row, op).toBeTruthy();
      expect(row, op).toContain('design?');
    }
  });

  // G4 1 — 입력 검사(JSON 한 줄·ASCII 대시)를 지나도 만든 덱의 장·발표자 메모 글에 주민번호 모양이 생기면 막는다(합성 값)
  describe('결과 덱 글의 주민번호 모양 — pptx 도구 8개', () => {
    const DASH = '900101–1234567'; // 엔대시 — 입력 검사는 지나고 그려진 글에서 잡힌다
    const WIDE = '９００１０１-１２３４５６７'; // 전각 숫자
    const ANCHOR = { id: 'A-1', source: '900101', location: '1234567' }; // 두 칸이 메모 한 줄에 이어진다
    const FIN = { ...MEETING, kind: 'final', status: { label: '확정', version: 1 } };
    const TBM = { site: '합성 사업장', workDate: '2026-12-02', basisDate: '2026-12-01', tasks: [{ id: 'T-1', process: '합성 작업', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['합성 대책'], anchors: ['A-1'] }] }] };
    const ED = { site: '합성 사업장', basisDate: '2026-11-20', educationDate: '2026-12-01', course: 'regular', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['합성 대책'] }], quiz: [{ question: '합성 질문', answer: '합성 답' }] };
    const cases: [string, Record<string, unknown>, string][] = [
      ['make_meeting_pptx', { snapshot: { ...MEETING, site: DASH } }, '장 — 엔대시'],
      ['make_meeting_pptx', { snapshot: { ...MEETING, site: WIDE } }, '장 — 전각'],
      ['make_meeting_pptx', { snapshot: { ...MEETING, anchors: [ANCHOR] } }, '메모 — 근거 출처+위치'],
      ['make_meeting_pptx', { snapshot: { ...FIN, anchors: [ANCHOR] }, kind: 'final' }, '확정본 메모 — 근거 출처+위치'],
      ['make_tbm_pptx', { snapshot: { ...TBM, site: DASH } }, '장 — 엔대시'],
      ['make_tbm_pptx', { snapshot: { ...TBM, anchors: [ANCHOR] } }, '메모 — 근거 출처+위치'],
      ['make_tbm_pptx', { snapshot: { ...TBM, anchors: [ANCHOR] }, design: 'quiet' }, '프리셋 메모 — 근거 출처+위치'],
      ['make_broadcast_pptx', { snapshot: { ...FIN, site: DASH } }, '장 — 엔대시'],
      ['make_broadcast_pptx', { snapshot: { ...FIN, site: DASH }, design: 'report' }, '프리셋 장 — 엔대시'],
      ['make_education_pptx', { snapshot: { ...ED, site: DASH } }, '장 — 엔대시'],
      ['make_education_pptx', { snapshot: { ...ED, quiz: [{ question: '합성 질문', answer: DASH }] } }, '메모 — 확인 문제 답'],
      ['make_education_pptx', { snapshot: { ...ED, quiz: [{ question: '합성 질문', answer: DASH }] }, design: 'field' }, '프리셋 메모 — 확인 문제 답'],
    ];
    for (const [tool, args, what] of cases)
      it(`${tool} · ${tool}_bytes — ${what}`, () =>
        withDir(async (dir) => {
          const out = path.join(dir, 'rrn.pptx');
          const r = await call(tool, { ...args, outFile: out });
          expect(r.ok, JSON.stringify(r).slice(0, 200)).toBe(false);
          expect(r.code).toBe('RRN_BLOCKED');
          expect(r.slides).toBeUndefined();
          expect(fs.existsSync(out)).toBe(false);
          const rb = await call(`${tool}_bytes`, args);
          expect(rb.ok, JSON.stringify(rb).slice(0, 200)).toBe(false);
          expect(rb.code).toBe('RRN_BLOCKED');
          expect(rb.base64).toBeUndefined();
          expect(rb.slides).toBeUndefined();
        }));

    it('fontFace 에 주민번호 모양이 있으면 입력에서 멈춘다(글꼴 이름은 장 글이 아니라 결과 검사에 안 잡힌다)', () =>
      withDir(async (dir) => {
        for (const [tool, snapshot] of [['make_meeting_pptx', MEETING], ['make_tbm_pptx', TBM], ['make_broadcast_pptx', FIN], ['make_education_pptx', ED]] as const) {
          const out = path.join(dir, `${tool}.pptx`);
          const r = await call(tool, { snapshot, fontFace: DASH, outFile: out });
          expect(r.ok, tool).toBe(false);
          expect(r.code, tool).toBe('RRN_BLOCKED');
          expect(fs.existsSync(out), tool).toBe(false);
          const rb = await call(`${tool}_bytes`, { snapshot, fontFace: DASH });
          expect(rb.ok, tool).toBe(false);
          expect(rb.code, tool).toBe('RRN_BLOCKED');
          expect(rb.base64, tool).toBeUndefined();
        }
      }));

    it('같은 입력에 주민번호 모양이 없으면 그대로 만든다(오탐 없음)', async () => {
      for (const [tool, args] of [
        ['make_meeting_pptx_bytes', { snapshot: MEETING }],
        ['make_tbm_pptx_bytes', { snapshot: { ...TBM, anchors: [{ id: 'A-1', source: '합성 평가표', location: '시트1!B5' }] } }],
        ['make_broadcast_pptx_bytes', { snapshot: FIN }],
        ['make_education_pptx_bytes', { snapshot: ED }],
      ] as const) {
        const r = await call(tool, args);
        expect(r.ok, tool).toBe(true);
        expect(r.base64, tool).toBeTruthy();
      }
    });
  });
});

describe('office 묶음 — 워드(docx) 만들기', () => {
  const MD = ['# 합성 검토 의견', '', '## Ⅰ. 개요', '', '본문 **굵게** 문장입니다.', '', '| 가 | 나 |', '|---|---|', '| 1 | 2 |'].join('\n');
  const docText = async (u: Uint8Array) => (await (await JSZip.loadAsync(u)).file('word/document.xml')!.async('string'));

  it('로컬·원격 둘이 등록되고 원격판은 readOnlyHint true', () => {
    expect(officeLocalOnly).toContain('make_docx_from_markdown');
    expect(officeRemoteSafe).toContain('make_docx_from_markdown_bytes');
    expect(cfgs.get('make_docx_from_markdown')!.annotations!.readOnlyHint).toBe(false);
    expect(cfgs.get('make_docx_from_markdown_bytes')!.annotations!.readOnlyHint).toBe(true);
  });

  it('stdio — markdown 글로 새 docx, 같은 이름은 덮어쓰지 않고 .docx 가 아니면 거절', () =>
    withDir(async (dir) => {
      const out = path.join(dir, '의견.docx');
      const r = await call('make_docx_from_markdown', { markdown: MD, preset: 'tribunal', outFile: out });
      expect(r.ok).toBe(true);
      expect(r).toMatchObject({ headings: 2, tables: 1 });
      expect(r.file.path).toBe(out);
      expect(r.engine).toBeTruthy();
      const xml = await docText(new Uint8Array(fs.readFileSync(out)));
      expect(xml).toContain('합성 검토 의견');
      expect((await call('make_docx_from_markdown', { markdown: MD, outFile: out })).ok).toBe(false);
      expect((await call('make_docx_from_markdown', { markdown: MD, outFile: path.join(dir, 'x.hwpx') })).ok).toBe(false);
    }));

  it('stdio — markdownFile(BOM 포함)로도 만들고, 둘 다 없으면 거절', () =>
    withDir(async (dir) => {
      const src = path.join(dir, '원고.md');
      fs.writeFileSync(src, '﻿' + MD, 'utf8');
      const r = await call('make_docx_from_markdown', { markdownFile: src, outFile: path.join(dir, 'a.docx') });
      expect(r.ok).toBe(true);
      expect(r.headings).toBe(2);
      const none = await call('make_docx_from_markdown', { outFile: path.join(dir, 'b.docx') });
      expect(none.ok).toBe(false);
      expect(fs.existsSync(path.join(dir, 'b.docx'))).toBe(false);
      const missing = await call('make_docx_from_markdown', { markdownFile: path.join(dir, '없음.md'), outFile: path.join(dir, 'c.docx') });
      expect(missing.ok).toBe(false);
    }));

  it('주민번호 — 원고가 아니라 만든 문서 글에서 막는다(굵게·엔티티·전각·16진 꼬리로 나눠도)', () =>
    withDir(async (dir) => {
      const cases = [
        '근로자 900304-1234567',
        '근로자 **900304**-1234567',
        '<table><tr><td>900304&#45;1234567</td></tr></table>',
        '근로자 ９００３０４-１２３４５６７',
        '번호 900304-1234567abcde 참고',
        'A9003041234567',
      ];
      for (const [i, md] of cases.entries()) {
        const out = path.join(dir, `rrn${i}.docx`);
        const r = await call('make_docx_from_markdown', { markdown: md, outFile: out });
        expect(r, md).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
        expect(fs.existsSync(out), md).toBe(false);
        const rb = await call('make_docx_from_markdown_bytes', { markdown: md });
        expect(rb, md).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
        expect(rb.base64, md).toBeUndefined();
      }
      for (const md of [
        '근로자 900304–1234567', '근로자 900304\u200b-1234567', '근로자 900304\u200e-1234567', '근로자 900304ㅡ1234567', '번호 9003041234567abc',
        '| 가 |\n|---|\n| 900304-**1234567**<br>010-1234-5678 |', '![그림](900304-1234567.png)',
      ]) {
        const rb = await call('make_docx_from_markdown_bytes', { markdown: md });
        expect(rb, md).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
        expect(rb.base64, md).toBeUndefined();
      }
      // 오탐 없이 — 다른 문단·칸 안 줄바꿈의 날짜와 금액
      for (const md of ['# 집계\n\n261201\n\n1250000', '<table><tr><td>261201<br>1250000</td></tr></table>']) {
        expect((await call('make_docx_from_markdown_bytes', { markdown: md })).ok, md).toBe(true);
      }
      // 원격 한도 크기의 긴 16진 낱말도 빨리 끝난다(#336 G4 — 종전 18~26초)
      const t0 = Date.now();
      await call('make_docx_from_markdown_bytes', { markdown: 'a9003041234567'.repeat(3290) });
      expect(Date.now() - t0).toBeLessThan(5000);
      // 통과 — 옆 칸 숫자를 잇지 않고, 줄인 해시(261119)는 한글 변환과 같게 면제
      for (const md of ['| 가 | 나 |\n|---|---|\n| 900304 | 1234567 |', '해시 b9001011234568e9 · xlsx']) {
        expect((await call('make_docx_from_markdown_bytes', { markdown: md })).ok, md).toBe(true);
      }
    }));

  it('옵션이 엔진까지 간다 — tribunal 여백·pageBreak false', () =>
    withDir(async (dir) => {
      const out = path.join(dir, 't.docx');
      const r = await call('make_docx_from_markdown', { markdown: '# 가\n\n## Ⅰ. 나\n\n본문', preset: 'tribunal', pageBreak: false, outFile: out });
      expect(r.ok).toBe(true);
      const xml = await docText(new Uint8Array(fs.readFileSync(out)));
      expect(xml).toContain('w:top="3402"');
      expect(xml).not.toContain('pageBreakBefore');
    }));

  it('입력 — 둘 다 주면 거절, UTF-8 아닌 파일 거절, 결과 경로에 주민번호 모양 거절, 실패해도 기존 파일 그대로', () =>
    withDir(async (dir) => {
      const src = path.join(dir, '원고.md');
      fs.writeFileSync(src, MD, 'utf8');
      const both = await call('make_docx_from_markdown', { markdown: MD, markdownFile: src, outFile: path.join(dir, 'b.docx') });
      expect(both).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
      const cp = path.join(dir, 'cp949.md');
      fs.writeFileSync(cp, Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x0a])); // 「한글」 CP949
      const bad = await call('make_docx_from_markdown', { markdownFile: cp, outFile: path.join(dir, 'c.docx') });
      expect(bad).toMatchObject({ ok: false, code: 'UNSUPPORTED_INPUT' });
      const rrnPath = await call('make_docx_from_markdown', { markdown: MD, outFile: path.join(dir, '900304-1234567.docx') });
      expect(rrnPath).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
      const out = path.join(dir, 'keep.docx');
      fs.writeFileSync(out, 'KEEP');
      const again = await call('make_docx_from_markdown', { markdown: '# 다른 원고', outFile: out });
      expect(again).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
      expect(fs.readFileSync(out, 'utf8')).toBe('KEEP');
    }));

  it('HTML 표 폭증 원고는 격자를 만들지 않고 글자로 둔다 — 열 상한·칸 예산 각각', async () => {
    const wide = `<table><tr>${'<td colspan=64>x</td>'.repeat(400)}</tr></table>`; // 25,600열
    const tall = `<table><tr>${'<td rowspan=4000 colspan=64>x</td>'.repeat(4)}</tr>${'<tr></tr>'.repeat(3999)}</table>`; // 256열 × 4,000행
    for (const md of [wide, tall]) {
      expect(Buffer.byteLength(md)).toBeLessThan(MAX_REMOTE_INPUT_BYTES);
      const t = Date.now();
      const r = await call('make_docx_from_markdown_bytes', { markdown: md });
      expect(Date.now() - t).toBeLessThan(3000);
      expect(r.ok, JSON.stringify(r).slice(0, 200)).toBe(true);
      expect(r.tables).toBe(0);
      expect(r.warnings.some((w: { message: string }) => w.message.includes('<table'))).toBe(true);
    }
  });

  it('원격 — 원고 상한은 UTF-8 바이트, 넘으면 로컬 판 안내', async () => {
    const big = await call('make_docx_from_markdown_bytes', { markdown: '가'.repeat(Math.floor(MAX_REMOTE_INPUT_BYTES / 3) + 1) });
    expect(big).toMatchObject({ ok: false, code: 'INPUT_TOO_LARGE' });
    expect(big.hint).toContain('make_docx_from_markdown');
    const d = (cfgs.get('make_docx_from_markdown_bytes') as { description: string }).description;
    expect(d).toContain(String(MAX_REMOTE_INPUT_BYTES));
    expect(d).toContain('고객 문서 처리용이 아니다');
  });

  it('원격 — base64 docx 를 돌려주고 엔진 오류는 code 그대로', async () => {
    const r = await call('make_docx_from_markdown_bytes', { markdown: MD, orientation: 'landscape', footer: false });
    expect(r.ok).toBe(true);
    const u = new Uint8Array(Buffer.from(r.base64, 'base64'));
    expect(r.outputBytes).toBe(u.length);
    const xml = await docText(u);
    expect(xml).toContain('w:orient="landscape"');
    expect(xml).not.toContain('footerReference');
    const bad = await call('make_docx_from_markdown_bytes', { markdown: '---' });
    expect(bad).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
    const wide = await call('make_docx_from_markdown_bytes', { markdown: `|${'a|'.repeat(64)}\n|${'---|'.repeat(64)}` });
    expect(wide.code).toBe('UNSUPPORTED_INPUT');
  });
});

// docx 읽기(D7)·양식 바탕(D6) MCP 연결 — 합성 문서만
const WNS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
async function synthDocx(body: string, header?: string, footer?: string): Promise<Uint8Array> {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const refs = (header ? '<w:headerReference w:type="default" r:id="rIdH"/>' : '') + (footer ? '<w:footerReference w:type="default" r:id="rIdF"/>' : '');
  const sect = header || footer ? `<w:sectPr>${refs}<w:pgSz w:w="11906" w:h="16838"/></w:sectPr>` : '<w:sectPr/>';
  z.file('word/document.xml', `<?xml version="1.0"?><w:document ${WNS}><w:body>${body}${sect}</w:body></w:document>`);
  if (header || footer) {
    const rels = (header ? `<Relationship Id="rIdH" Type="${R}/header" Target="header1.xml"/>` : '') + (footer ? `<Relationship Id="rIdF" Type="${R}/footer" Target="footer1.xml"/>` : '');
    z.file('word/_rels/document.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`);
  }
  if (header) z.file('word/header1.xml', `<?xml version="1.0"?><w:hdr ${WNS}><w:p><w:r><w:t>${header}</w:t></w:r></w:p></w:hdr>`);
  if (footer) z.file('word/footer1.xml', `<?xml version="1.0"?><w:ftr ${WNS}><w:p><w:r><w:t>${footer}</w:t></w:r></w:p></w:ftr>`);
  return z.generateAsync({ type: 'uint8array' });
}
const para = (t: string, rpr = '') => `<w:p><w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

describe('office 묶음 — 워드(docx) 읽기', () => {
  it('로컬 extract_docx·원격 extract_docx_bytes 가 등록되고 둘 다 읽기 전용', () => {
    expect(officeLocalOnly).toContain('extract_docx');
    expect(officeRemoteSafe).toContain('extract_docx_bytes');
    for (const n of ['extract_docx', 'extract_docx_bytes']) {
      expect(cfgs.get(n)!.title, n).toBeTruthy();
      expect(cfgs.get(n)!.annotations!.readOnlyHint, n).toBe(true);
    }
  });

  it('stdio — 문단·표 글자와 표시 경고(취소선), 우리가 만든 docx 도 다시 읽는다', () =>
    withDir(async (dir) => {
      const f = path.join(dir, '합성.docx');
      fs.writeFileSync(f, await synthDocx(para('남는 조항') + para('지운 조항', '<w:strike/>')));
      const r = await call('extract_docx', { file: f });
      expect(r.ok).toBe(true);
      expect(r.file).toBe(f);
      expect(r.blocks.map((b: { text: string }) => b.text)).toEqual(['남는 조항', '지운 조항']);
      expect(r.marks.strike).toBe(1);
      expect(r.warnings.map((w: { message: string }) => w.message).join('\n')).toMatch(/취소선 1곳/);
      const out = path.join(dir, 'made.docx');
      expect((await call('make_docx_from_markdown', { markdown: '# 합성 제목\n\n본문', outFile: out })).ok).toBe(true);
      const again = await call('extract_docx', { file: out });
      expect(again.blocks.map((b: { text: string }) => b.text)).toContain('합성 제목');
    }));

  it('결과 글의 주민번호 모양은 가린다(로컬·원격), 깨진 문서는 needsReview 를 그대로 싣는다', () =>
    withDir(async (dir) => {
      const bytes = await synthDocx(para('근로자 900304-1234567 확인'));
      const f = path.join(dir, 'r.docx');
      fs.writeFileSync(f, bytes);
      for (const r of [await call('extract_docx', { file: f }), await call('extract_docx_bytes', { base64: b64(bytes) })]) {
        expect(r.ok).toBe(true);
        expect(JSON.stringify(r)).not.toContain('1234567');
        expect(r.blocks[0].text).toContain('******-*******');
      }
      const z = new JSZip();
      z.file('word/document.xml', `<?xml version="1.0"?><w:document ${WNS}><w:body><w:p><w:r><w:t>잘린`);
      const broken = await call('extract_docx_bytes', { base64: b64(await z.generateAsync({ type: 'uint8array' })) });
      expect(broken).toMatchObject({ ok: true, needsReview: true });
    }));

  it('원격 — zip 아님은 needsReview, 5MB 초과는 구조화 오류', async () => {
    expect(await call('extract_docx_bytes', { base64: b64(new TextEncoder().encode('not a zip')) })).toMatchObject({ ok: false, needsReview: true });
    expect(await call('extract_docx_bytes', { base64: b64(new Uint8Array(MAX_REMOTE_INPUT_BYTES + 1)) })).toMatchObject({ ok: false, code: 'INPUT_TOO_LARGE' });
  });
});

describe('office 묶음 — 워드(docx) 양식 바탕', () => {
  const MD = '# 합성 의견\n\n본문 문단';
  const hdrs = async (u: Uint8Array) => {
    const z = await JSZip.loadAsync(u);
    return Promise.all(Object.keys(z.files).filter((n) => /^word\/tplheader\d+\.xml$/.test(n)).map((n) => z.file(n)!.async('string')));
  };

  it('로컬 templateFile·원격 templateBase64 로 양식 머리말을 옮긴다', () =>
    withDir(async (dir) => {
      const tpl = await synthDocx(para('양식 예시 본문'), '합성 기관 머리말');
      const tf = path.join(dir, '양식.docx');
      fs.writeFileSync(tf, tpl);
      const out = path.join(dir, 'o.docx');
      const r = await call('make_docx_from_markdown', { markdown: MD, templateFile: tf, outFile: out });
      expect(r.ok, JSON.stringify(r).slice(0, 300)).toBe(true);
      const local = new Uint8Array(fs.readFileSync(out));
      expect((await hdrs(local)).join('')).toContain('합성 기관 머리말');
      const xml = await (await JSZip.loadAsync(local)).file('word/document.xml')!.async('string');
      expect(xml).not.toContain('양식 예시 본문');
      const rb = await call('make_docx_from_markdown_bytes', { markdown: MD, templateBase64: b64(tpl) });
      expect(rb.ok).toBe(true);
      expect((await hdrs(new Uint8Array(Buffer.from(rb.base64, 'base64')))).join('')).toContain('합성 기관 머리말');
    }));

  it('양식 머리말 글에 주민번호 모양이 있으면 결과를 만들지 않는다(결과 검사가 양식 머리말까지 본다)', () =>
    withDir(async (dir) => {
      const tpl = await synthDocx(para('예시'), '담당 900304-1234567');
      const tf = path.join(dir, '양식.docx');
      fs.writeFileSync(tf, tpl);
      const out = path.join(dir, 'o.docx');
      expect(await call('make_docx_from_markdown', { markdown: MD, templateFile: tf, outFile: out })).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
      expect(fs.existsSync(out)).toBe(false);
      const rb = await call('make_docx_from_markdown_bytes', { markdown: MD, templateBase64: b64(tpl) });
      expect(rb).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
      expect(rb.base64).toBeUndefined();
    }));

  it('양식 꼬리말 글에 주민번호 모양이 있어도 막고, 머리말·꼬리말이 깨끗하면 둘 다 옮긴다', () =>
    withDir(async (dir) => {
      const bad = await synthDocx(para('예시'), '합성 머리말', '담당 900304-1234567');
      const tf = path.join(dir, '양식.docx');
      fs.writeFileSync(tf, bad);
      const out = path.join(dir, 'o.docx');
      expect(await call('make_docx_from_markdown', { markdown: MD, templateFile: tf, outFile: out })).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
      expect(fs.existsSync(out)).toBe(false);
      const rb = await call('make_docx_from_markdown_bytes', { markdown: MD, templateBase64: b64(bad) });
      expect(rb).toMatchObject({ ok: false, code: 'RRN_BLOCKED' });
      expect(rb.base64).toBeUndefined();
      const good = await call('make_docx_from_markdown_bytes', { markdown: MD, templateBase64: b64(await synthDocx(para('예시'), '합성 머리말', '합성 꼬리말')) });
      expect(good.ok).toBe(true);
      const z = await JSZip.loadAsync(Buffer.from(good.base64, 'base64'));
      const names = Object.keys(z.files);
      expect(names.some((n) => /^word\/tplheader\d+\.xml$/.test(n))).toBe(true);
      const ftr = names.find((n) => /^word\/tplfooter\d+\.xml$/.test(n));
      expect(ftr).toBeTruthy();
      expect(await z.file(ftr!)!.async('string')).toContain('합성 꼬리말');
    }));

  it('양식 입력 오류 — 없는 파일·zip 아님·base64 아님', () =>
    withDir(async (dir) => {
      expect(await call('make_docx_from_markdown', { markdown: MD, templateFile: path.join(dir, '없음.docx'), outFile: path.join(dir, 'a.docx') })).toMatchObject({ ok: false });
      const bad = path.join(dir, 'bad.docx');
      fs.writeFileSync(bad, 'not a zip');
      expect(await call('make_docx_from_markdown', { markdown: MD, templateFile: bad, outFile: path.join(dir, 'b.docx') })).toMatchObject({ ok: false, code: 'UNSUPPORTED_INPUT' });
      expect(fs.existsSync(path.join(dir, 'b.docx'))).toBe(false);
      expect(await call('make_docx_from_markdown_bytes', { markdown: MD, templateBase64: '***' })).toMatchObject({ ok: false, code: 'BAD_BASE64' });
    }));
});

// ── 덱 사진(사진 조각) — 회의·TBM·교안 사진 스키마(zod)·로컬 file 읽기·원격 file 거절·깨진 사진 INVALID_ARGS ──
describe('office 묶음 — 덱 사진', () => {
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const TBM = { site: '합성', workDate: '2026-12-02', basisDate: '2026-12-01', tasks: [{ id: 'T-1', process: '합성 작업', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['대책'] }] }] };
  const ED = { site: '합성', basisDate: '2026-11-20', educationDate: '2026-12-01', course: 'regular', hazards: [{ id: 'H-1', situation: '합성 위험', measures: ['합성 대책'] }] };
  const PRE = { ...MEETING, hazards: [{ ...MEETING.hazards[0], kind: 'new' }] };
  type Schema = { safeParse: (x: unknown) => { success: boolean } };
  const snap = (n: string) => (cfgs.get(n) as unknown as { inputSchema: { snapshot: Schema } }).inputSchema.snapshot;
  const site = (more: Record<string, unknown> = {}) => ({ itemId: 'H-1', side: 'site', data: PNG, ...more });
  /** 결과 덱의 그림 대체 텍스트 */
  const altsOf = async (bytes: Buffer) => {
    const zip = await JSZip.loadAsync(bytes);
    const out: string[] = [];
    for (const n of Object.keys(zip.files).filter((x) => /^ppt\/slides\/slide\d+\.xml$/.test(x)))
      for (const m of (await zip.file(n)!.async('string')).matchAll(/<p:pic>[\s\S]*?<p:cNvPr [^>]*descr="([^"]*)"/g)) out.push(m[1]);
    return out.sort();
  };

  it('스키마 — side site·caption 200자, TBM·교안은 site 만. 상한 data 8,000,000자·200장은 그대로', () => {
    for (const n of ['make_tbm_pptx', 'make_tbm_pptx_bytes']) {
      expect(snap(n).safeParse({ ...TBM, photos: [site({ caption: '합성 설명' })] }).success, n).toBe(true);
      expect(snap(n).safeParse({ ...TBM, photos: [site({ side: 'before' })] }).success, n).toBe(false);
      expect(snap(n).safeParse({ ...TBM, photos: [site({ caption: '가'.repeat(201) })] }).success, n).toBe(false);
      expect(snap(n).safeParse({ ...TBM, photos: Array.from({ length: 201 }, () => site()) }).success, n).toBe(false);
      expect(snap(n).safeParse({ ...TBM, photos: [site({ data: 'A'.repeat(8_000_001) })] }).success, n).toBe(false);
      // G4 2 — TBM 사진의 taskId(실을 작업 id)는 스키마를 지나도 남는다
      const parsed = (snap(n) as unknown as { parse: (x: unknown) => { photos: { taskId?: string }[] } }).parse({ ...TBM, photos: [site({ taskId: 'T-1' })] });
      expect(parsed.photos[0].taskId, n).toBe('T-1');
      expect(snap(n).safeParse({ ...TBM, photos: [site({ taskId: 'T'.repeat(101) })] }).success, n).toBe(false);
    }
    for (const n of ['make_education_pptx', 'make_education_pptx_bytes']) {
      expect(snap(n).safeParse({ ...ED, photos: [site()] }).success, n).toBe(true);
      expect(snap(n).safeParse({ ...ED, photos: [site({ side: 'after' })] }).success, n).toBe(false);
    }
    for (const n of ['make_meeting_pptx', 'make_meeting_pptx_bytes', 'make_broadcast_pptx', 'make_broadcast_pptx_bytes']) {
      expect(snap(n).safeParse({ ...PRE, photos: [site({ caption: '합성' }), { itemId: 'R-01', side: 'before', data: PNG }] }).success, n).toBe(true);
      expect(snap(n).safeParse({ ...PRE, photos: [site({ side: 'other' })] }).success, n).toBe(false);
      expect(snap(n).safeParse({ ...PRE, photos: Array.from({ length: 201 }, () => site()) }).success, n).toBe(false);
      expect(snap(n).safeParse({ ...PRE, photos: [site({ data: 'A'.repeat(8_000_000) })] }).success, n).toBe(true);
    }
  });

  it('로컬 — 사진 file 을 읽어 싣는다(caption 유지, mime 은 바이트로), 회의·TBM·교안', () =>
    withDir(async (dir) => {
      // 확장자는 jpg 지만 내용은 PNG — 확장자로 mime 을 정하지 않는다
      const f = path.join(dir, '합성사진.jpg');
      fs.writeFileSync(f, Buffer.from(PNG, 'base64'));
      const ph = { itemId: 'H-1', side: 'site', file: f, caption: '합성 설명' };
      const t = await call('make_tbm_pptx', { snapshot: { ...TBM, photos: [ph] }, outFile: path.join(dir, 't.pptx') });
      expect(t.ok, JSON.stringify(t)).toBe(true);
      expect(await altsOf(fs.readFileSync(path.join(dir, 't.pptx')))).toEqual(['합성 설명']);
      const e = await call('make_education_pptx', { snapshot: { ...ED, photos: [ph] }, outFile: path.join(dir, 'e.pptx') });
      expect(e.ok, JSON.stringify(e)).toBe(true);
      expect(await altsOf(fs.readFileSync(path.join(dir, 'e.pptx')))).toEqual(['합성 설명']);
      const m = await call('make_meeting_pptx', { snapshot: { ...PRE, photos: [{ ...ph, itemId: 'R-01' }, { itemId: 'R-01', side: 'before', file: f, caption: '합성 전' }] }, outFile: path.join(dir, 'm.pptx') });
      expect(m.ok, JSON.stringify(m)).toBe(true);
      expect(await altsOf(fs.readFileSync(path.join(dir, 'm.pptx')))).toEqual(['합성 설명', '합성 전']);
      // 없는 파일은 멈춘다(사진 위치)
      const miss = await call('make_tbm_pptx', { snapshot: { ...TBM, photos: [{ ...ph, file: path.join(dir, '없음.png') }] }, outFile: path.join(dir, 'x.pptx') });
      expect(miss.ok).toBe(false);
      expect(miss.error).toMatch(/H-1/);
    }));

  it('원격 — 사진 file 은 거절(TBM·교안·회의), data 는 싣는다', async () => {
    const file = { itemId: 'H-1', side: 'site', file: '합성/사진.png' };
    for (const [n, s] of [['make_tbm_pptx_bytes', TBM], ['make_education_pptx_bytes', ED], ['make_meeting_pptx_bytes', PRE]] as const) {
      const r = await call(n, { snapshot: { ...s, photos: [file] } });
      expect(r.ok, n).toBe(false);
      expect(r.error, n).toMatch(/원격판은 사진 경로\(file\)를 받지 않습니다/);
    }
    const ok = await call('make_tbm_pptx_bytes', { snapshot: { ...TBM, photos: [site()] } });
    expect(ok.ok).toBe(true);
    expect(await altsOf(Buffer.from(ok.base64, 'base64'))).toEqual(['현장 사진 — 합성 위험']);
  });

  // ── G4 13·15·20·21·3 ──
  const FIN = { ...PRE, kind: 'final', status: { label: '확정', version: 1 } };
  const PHOTO_TOOLS = [
    ['make_tbm_pptx', TBM],
    ['make_tbm_pptx_bytes', TBM],
    ['make_education_pptx', ED],
    ['make_education_pptx_bytes', ED],
    ['make_meeting_pptx', PRE],
    ['make_meeting_pptx_bytes', PRE],
    ['make_broadcast_pptx', FIN],
    ['make_broadcast_pptx_bytes', FIN],
  ] as const;

  it('스키마 오류 글은 한국어 — 칸 이름 + 상한(G4 13)', () => {
    type Issues = { success: boolean; error?: { issues: { message: string }[] } };
    const msg = (n: string, x: unknown) => {
      const r = (snap(n) as unknown as { safeParse: (x: unknown) => Issues }).safeParse(x);
      return r.success ? '' : r.error!.issues.map((i) => i.message).join(' / ');
    };
    for (const [n, s] of PHOTO_TOOLS) {
      const siteOnly = n.startsWith('make_tbm') || n.startsWith('make_education');
      const cases: [string, unknown, RegExp][] = [
        ['side', [site({ side: siteOnly ? 'before' : 'other' })], siteOnly ? /side 는 site 만/ : /side 는 before·after·site 중 하나/],
        ['caption', [site({ caption: '가'.repeat(201) })], /caption 은 200자까지/],
        ['data', [site({ data: 'A'.repeat(8_000_001) })], /data 는 8,000,000자까지/],
        ['itemId 길이', [site({ itemId: 'I'.repeat(101) })], /itemId 는 100자까지/],
        ['itemId 글자 아님', [site({ itemId: 3 })], /itemId 는 글자여야 한다/],
        ['itemId 없음', [{ side: 'site', data: PNG }], /itemId 필수/],
        ['mime', [site({ mime: 'm'.repeat(41) })], /mime 은 40자까지/],
        ['file', [site({ file: 'f'.repeat(401) })], /file 은 400자까지/],
        ['201장', Array.from({ length: 201 }, () => site()), /photos 는 200장까지/],
        ['배열 아님', { itemId: 'H-1' }, /photos 는 배열이어야 한다/],
        ['항목이 객체 아님', ['합성'], /photos 의 항목은 객체여야 한다/],
      ];
      if (n.startsWith('make_tbm')) cases.push(['taskId', [site({ taskId: 'T'.repeat(101) })], /taskId 는 100자까지/]);
      for (const [why, photos, re] of cases) {
        const m = msg(n, { ...s, photos });
        expect(m, `${n} ${why}`).toMatch(re);
        // 영어 기본 문구(Expected·String must·Invalid …)가 남지 않는다
        expect(m, `${n} ${why}`).not.toMatch(/Expected|must|Invalid|Required/);
      }
    }
  });

  it('원격 — 사진에 file 칸이 있기만 해도 거절(data 와 함께여도), 전파본 포함(G4 15·20)', async () => {
    for (const [n, s] of PHOTO_TOOLS.filter(([x]) => x.endsWith('_bytes'))) {
      const itemId = n.startsWith('make_tbm') || n.startsWith('make_education') ? 'H-1' : 'R-01';
      for (const ph of [{ itemId, side: 'site', file: '합성/사진.png' }, { itemId, side: 'site', file: '합성/사진.png', data: PNG }]) {
        const r = await call(n, { snapshot: { ...s, photos: [ph] } });
        expect(r.ok, `${n} ${JSON.stringify(Object.keys(ph))}`).toBe(false);
        expect(r.error, n).toMatch(/원격판은 사진 경로\(file\)를 받지 않습니다/);
      }
    }
  });

  it('전파본 — 로컬은 사진 file 을 읽어 싣고(현장·조치 전), 원격은 data 를 싣는다(G4 20)', () =>
    withDir(async (dir) => {
      const f = path.join(dir, '합성사진.png');
      fs.writeFileSync(f, Buffer.from(PNG, 'base64'));
      const photos = [
        { itemId: 'R-01', side: 'site', file: f, caption: '합성 현장' },
        { itemId: 'R-01', side: 'before', file: f, caption: '합성 전' },
      ];
      const b = await call('make_broadcast_pptx', { snapshot: { ...FIN, photos }, outFile: path.join(dir, 'b.pptx') });
      expect(b.ok, JSON.stringify(b)).toBe(true);
      expect(await altsOf(fs.readFileSync(path.join(dir, 'b.pptx')))).toEqual(['합성 전', '합성 현장']);
      const rb = await call('make_broadcast_pptx_bytes', { snapshot: { ...FIN, photos: [site({ itemId: 'R-01', caption: '합성 현장' })] } });
      expect(rb.ok, JSON.stringify(rb)).toBe(true);
      expect(await altsOf(Buffer.from(rb.base64, 'base64'))).toEqual(['합성 현장']);
    }));

  it('도구 설명 — 받는 형식 PNG·JPEG, HEIC 는 부르는 쪽에서 JPEG 로, 머리·구조까지 읽는다(G4 21·3)', () => {
    for (const [n] of PHOTO_TOOLS) {
      const d = String((cfgs.get(n) as unknown as { description: string }).description);
      expect(d, n).toContain('받는 형식 = PNG·JPEG, HEIC 는 부르는 쪽에서 JPEG 로');
      expect(d, n).toContain('머리·구조까지 읽어(픽셀은 풀지 않는다)');
      expect(d, n).not.toMatch(/사진\(photos\)은 쓰지 않는다|확정본은 싣지 않고/);
    }
  });

  it('깨진 사진 — code INVALID_ARGS(로컬·원격)', () =>
    withDir(async (dir) => {
      const gif = Buffer.from('GIF89a', 'latin1').toString('base64');
      for (const [n, s] of [['make_tbm_pptx_bytes', TBM], ['make_education_pptx_bytes', ED], ['make_meeting_pptx_bytes', PRE], ['make_broadcast_pptx_bytes', FIN]] as const) {
        const r = await call(n, { snapshot: { ...s, photos: [site({ data: gif, itemId: n.startsWith('make_meeting') || n.startsWith('make_broadcast') ? 'R-01' : 'H-1' })] } });
        expect(r, n).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
        expect(r.error, n).toMatch(/photos\[0\]/);
      }
      const f = path.join(dir, '깨짐.png');
      fs.writeFileSync(f, Buffer.from('not a png', 'latin1'));
      const r = await call('make_tbm_pptx', { snapshot: { ...TBM, photos: [{ itemId: 'H-1', side: 'site', file: f }] }, outFile: path.join(dir, 'b.pptx') });
      expect(r).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
      expect(fs.existsSync(path.join(dir, 'b.pptx'))).toBe(false);
    }));
});
