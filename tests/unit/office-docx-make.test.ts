import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { DEFAULT_LIMITS, DOCX_MIME, makeDocxFromMarkdown, type MakeDocxOptions } from '@/lib/office';
import { readDocText } from '@/lib/laws/doc-io';

const L = { limits: DEFAULT_LIMITS };

async function make(md: string, opts: Partial<MakeDocxOptions> = {}) {
  const r = await makeDocxFromMarkdown(md, { ...L, ...opts });
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  const zip = await JSZip.loadAsync(r.files![0].bytes);
  const part = async (n: string) => (await zip.file(n)?.async('string')) ?? null;
  return { r, zip, doc: (await part('word/document.xml'))!, styles: (await part('word/styles.xml'))!, part };
}

/** document.xml 에서 글자 `t` 를 담은 문단 하나 */
const paraWith = (doc: string, t: string) => {
  const p = [...doc.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((m) => m[0]).find((x) => x.includes(`>${t}<`));
  if (!p) throw new Error(`문단을 찾지 못함: ${t}`); // 못 찾았을 때 not.toContain 이 거짓으로 통과하지 않게
  return p;
};
/** styles.xml 의 docDefaults(본문 기본값) */
const defaults = (styles: string) => /<w:docDefaults>[\s\S]*?<\/w:docDefaults>/.exec(styles)?.[0] ?? '';
/** 문단 안 글자(w:t)를 이어 붙인 것 */
const textOf = (p: string) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

describe('office/docx — 최소 문서(D1)', () => {
  it('제목·본문 md → docx, 폴더 항목 없음, 필요한 부품만', async () => {
    const { r, zip, doc } = await make('# 검토 의견\n\n본문 한 줄입니다.');
    expect(r.files![0].mime).toBe(DOCX_MIME);
    expect(r.files![0].name).toBe('document.docx');
    const names = Object.keys(zip.files);
    expect(names.filter((n) => n.endsWith('/'))).toEqual([]);
    for (const n of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels']) expect(names).toContain(n);
    for (const n of names) expect(n).not.toMatch(/docProps\/custom|comments|thumbnail|customXml/);
    expect(paraWith(doc, '검토 의견')).toContain('<w:pStyle w:val="Heading1"/>');
    expect(textOf(paraWith(doc, '본문 한 줄입니다.'))).toBe('본문 한 줄입니다.');
    expect(r.data).toMatchObject({ headings: 1, tables: 0 });
  });

  it('기존 docx 읽기(readDocText)로 다시 읽힌다', async () => {
    const r = await makeDocxFromMarkdown('# 제목\n\n첫 문단\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |', L);
    expect(r.ok).toBe(true);
    const text = await readDocText(r.ok ? r.files![0].bytes : new Uint8Array(), 'docx');
    for (const t of ['제목', '첫 문단', '가', '나', '1', '2']) expect(text).toContain(t);
  });
});

describe('office/docx — 글꼴·줄간격(한글 프리셋과 같게)', () => {
  it('기본(internal) = 휴먼명조 12pt, 본문 줄간격 고정 19.2pt, 한국어', async () => {
    const { styles } = await make('본문');
    expect(styles).toMatch(/<w:rFonts w:ascii="휴먼명조" w:hAnsi="휴먼명조" w:eastAsia="휴먼명조" w:cs="휴먼명조"\/>/);
    expect(defaults(styles)).toContain('<w:sz w:val="24"/>');
    expect(styles).toMatch(/<w:lang [^>]*w:eastAsia="ko-KR"/);
    expect(defaults(styles)).toContain('<w:spacing w:after="0" w:line="384" w:lineRule="exact"/>');
  });

  it('tribunal = 줄간격 200%(24pt 고정)', async () => {
    const { styles } = await make('본문', { preset: 'tribunal' });
    expect(defaults(styles)).toContain('<w:spacing w:after="0" w:line="480" w:lineRule="exact"/>');
  });

  it('제목 1~4 = 크기 16·14·12·12pt, 굵게, 다음 문단과 붙임(keepNext), 줄간격은 제 크기 기준', async () => {
    const { styles } = await make('본문');
    const style = (id: string) => [...styles.matchAll(/<w:style [^>]*w:styleId="(\w+)"[\s\S]*?<\/w:style>/g)].find((m) => m[1] === id)?.[0] ?? '';
    for (const [id, half, line] of [['Heading1', 32, 512], ['Heading2', 28, 448], ['Heading3', 24, 384], ['Heading4', 24, 384]] as const) {
      const s = style(id);
      expect(s, id).toContain('<w:keepNext/>');
      expect(s, id).toContain('<w:b/>');
      expect(s, id).toContain(`<w:sz w:val="${half}"/>`);
      expect(s, id).toContain(`w:line="${line}" w:lineRule="exact"`);
      expect(s, id).toContain(`<w:jc w:val="${id === 'Heading1' ? 'center' : 'left'}"/>`); // 한글 문단 모양 21 가운데·22~24 왼쪽
    }
  });
});

describe('office/docx — 용지·쪽(D2)', () => {
  // 한글은 본문이 「여백 + 머리말·꼬리말 띠 15mm」 안쪽이다 → 워드 본문 여백 = 여백 + 15mm, 머리말·꼬리말 거리 = 여백
  it('A4 세로, 여백 20mm(+머리말·꼬리말 띠 15mm)', async () => {
    const { doc } = await make('본문');
    expect(doc).toMatch(/<w:pgSz w:w="11906" w:h="16838"\/>/);
    expect(doc).toContain('<w:pgMar w:top="1984" w:right="1134" w:bottom="1984" w:left="1134" w:header="1134" w:footer="1134" w:gutter="0"/>');
  });

  it('tribunal 여백 = 위 45mm·아래 30mm', async () => {
    const { doc } = await make('본문', { preset: 'tribunal' });
    expect(doc).toContain('<w:pgMar w:top="3402" w:right="1134" w:bottom="2551" w:left="1134" w:header="2552" w:footer="1701" w:gutter="0"/>');
  });

  it('가로 = 너비·높이 교체 + orient landscape', async () => {
    const { doc } = await make('본문', { orientation: 'landscape' });
    expect(doc).toContain('<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>');
  });

  it('쪽번호 「- N -」 = 꼬리말 PAGE 필드, footer:false 면 꼬리말 없음', async () => {
    const a = await make('본문');
    const foot = (await a.part('word/footer1.xml'))!;
    expect(foot).toContain('PAGE');
    expect(textOf(foot)).toMatch(/^- .*-$/);
    // 관계를 실제로 따라간다 — r:id → rels(유형·대상) → 콘텐츠 형식
    const rid = /<w:footerReference w:type="default" r:id="(rId\d+)"\/>/.exec(a.doc)?.[1];
    const rels = (await a.part('word/_rels/document.xml.rels'))!;
    expect(rels).toMatch(new RegExp(`<Relationship Id="${rid}" Type="[^"]+/footer" Target="footer1.xml"/>`));
    expect(await a.part('[Content_Types].xml')).toContain('PartName="/word/footer1.xml"');
    expect(foot).toMatch(/fldCharType="begin"[\s\S]*instrText[^>]*> PAGE <[\s\S]*fldCharType="separate"[\s\S]*fldCharType="end"/);
    const b = await make('본문', { footer: false });
    expect(await b.part('word/footer1.xml')).toBeNull();
    expect(b.doc).not.toContain('footerReference');
  });

  it('로마숫자 ## 앞에서 쪽을 나눈다(pageBreak:false 면 안 나눔)', async () => {
    const md = '## Ⅰ. 개요\n\n본문\n\n## Ⅱ. 판단\n\n본문';
    expect(paraWith((await make(md)).doc, 'Ⅱ. 판단')).toContain('<w:pageBreakBefore/>');
    expect(paraWith((await make(md)).doc, 'Ⅰ. 개요')).not.toContain('<w:pageBreakBefore/>'); // 첫 장은 나누지 않는다
    expect((await make(md, { pageBreak: false })).doc).not.toContain('pageBreakBefore');
  });
});

describe('office/docx — 표(D3)', () => {
  const md = '| 구분 | 내용 | 비고 |\n|---|---|---|\n| 1 | 첫째 줄<br>둘째 줄 | **굵게** |\n| 2 | 짧음 | - |';

  it('표 폭 dxa 이중 지정: tblW = gridCol 합 = 본문 폭, 칸 tcW 도 dxa', async () => {
    const { doc } = await make(md);
    const tblW = Number(/<w:tblW w:w="(\d+)" w:type="dxa"\/>/.exec(doc)?.[1]);
    const grid = [...doc.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) => Number(m[1]));
    expect(grid).toHaveLength(3);
    expect(grid.reduce((s, x) => s + x, 0)).toBe(tblW);
    expect(tblW).toBe(11906 - 1134 * 2);
    const tcW = [...doc.matchAll(/<w:tcW w:w="(\d+)" w:type="(\w+)"\/>/g)];
    expect(tcW).toHaveLength(9);
    tcW.forEach((m, k) => expect(Number(m[1]), `칸 ${k}`).toBe(grid[k % 3])); // 칸 폭 = 같은 열 gridCol
    expect(tcW.every((m) => m[2] === 'dxa')).toBe(true);
    expect(doc).not.toMatch(/w:type="pct"/);
  });

  it('머리행 = 반복(tblHeader)·굵게·음영 clear, 행 나누기는 막지 않는다(긴 행이 잘리지 않게)', async () => {
    const { doc } = await make(md);
    const rows = [...doc.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((m) => m[0]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('<w:tblHeader/>');
    expect(rows[1]).not.toContain('<w:tblHeader/>');
    expect(rows.some((r) => r.includes('cantSplit'))).toBe(false);
    expect(rows[0]).toMatch(/<w:shd w:val="clear" w:color="auto" w:fill="[0-9A-F]{6}"\/>/);
    expect(rows[0]).toContain('<w:b/>');
    expect(doc).not.toContain('w:val="solid"');
  });

  it('칸 안 <br> 은 w:br, **굵게** 는 w:b', async () => {
    const { doc } = await make(md);
    expect(doc).toMatch(/첫째 줄<\/w:t><\/w:r><w:r>(<w:rPr>[\s\S]*?<\/w:rPr>)?<w:br\/><\/w:r><w:r>(<w:rPr>[\s\S]*?<\/w:rPr>)?<w:t[^>]*>둘째 줄/);
    expect(doc).not.toContain('&lt;br');
    expect(doc).not.toContain('**');
  });
});

describe('office/docx — 목록·굵게·글자(D4)', () => {
  it('「-」 목록 = 번호 매기기(numPr), 기호 글자 없음', async () => {
    const { doc, part } = await make('- 첫째 항목\n- 둘째 항목');
    const p = paraWith(doc, '첫째 항목');
    expect(p).toMatch(/<w:numPr><w:ilvl w:val="0"\/><w:numId w:val="\d+"\/><\/w:numPr>/);
    expect(textOf(p)).toBe('첫째 항목');
    expect(doc).not.toMatch(/>[•·\-] ?첫째/);
    expect(await part('word/numbering.xml')).toContain('w:numFmt w:val="bullet"');
  });

  it('번호 목록(1. / 가.)은 글자 그대로 둔다', async () => {
    const { doc } = await make('1. 사실관계\n- 가. 하위');
    expect(textOf(paraWith(doc, '1. 사실관계'))).toBe('1. 사실관계');
    expect(textOf(paraWith(doc, '가. 하위'))).toBe('가. 하위');
  });

  it('**굵게** 와 판례 번호는 굵은 런, 별표는 남지 않는다', async () => {
    const { doc } = await make('앞 **강조** 뒤, 대법원 2017. 12. 22. 선고 2016다202947 판결 참조');
    expect(doc).toMatch(/<w:r><w:rPr><w:b\/><\/w:rPr><w:t[^>]*>강조<\/w:t><\/w:r>/);
    expect(doc).toMatch(/<w:b\/><\/w:rPr><w:t[^>]*>대법원 2017\. 12\. 22\. 선고 2016다202947 판결<\/w:t>/);
    expect(doc).not.toContain('**');
  });

  it('본문 앞 들여쓰기 공백은 글자가 아니라 문단 들여쓰기', async () => {
    const { doc } = await make('본문 문장');
    const p = paraWith(doc, '본문 문장');
    expect(textOf(p)).toBe('본문 문장');
    expect(p).toMatch(/<w:ind w:firstLine="\d+"\/>/);
  });

  it('XML 특수문자·제어문자·줄바꿈을 안전하게', async () => {
    const { doc } = await make('a < b & c > d "인용"\u0007 끝');
    expect(doc).toContain('a &lt; b &amp; c &gt; d');
    expect(doc).not.toContain('\u0007');
    for (const m of doc.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)) expect(m[1]).not.toMatch(/[\r\n]/);
  });

  it('서명부(끝 날짜 줄부터)는 오른쪽 정렬', async () => {
    const { doc } = await make('본문\n\n2026. 12. 1.\n\n노무법인 ○○');
    expect(paraWith(doc, '2026. 12. 1.')).toContain('<w:jc w:val="right"/>');
  });
});

describe('office/docx — 못 옮긴 것은 알린다', () => {
  it('그림 줄은 캡션 글자로 남기고 경고', async () => {
    const r = await makeDocxFromMarkdown('![현장 사진](a.png)', L);
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.message.includes('그림'))).toBe(true);
  });

  it('HTML 표 병합(rowspan)은 빈 칸 + 경고, 원고 글자 「<」 는 그대로·경고 없음', async () => {
    const h = await makeDocxFromMarkdown('<table><tr><th>가</th><th>나</th></tr><tr><td rowspan="2">1</td><td>2</td></tr><tr><td>3</td></tr></table>', L);
    expect(h.ok && h.warnings.some((w) => w.message.includes('병합'))).toBe(true);
    const p = await make('| 가 | 나 |\n|---|---|\n| 1 | < |');
    expect(p.r.warnings).toEqual([]);
    expect(p.doc).toContain('>&lt;</w:t>');
    // HTML 칸의 원고 「<」(파서가 보이지 않는 표지를 붙인 것)는 표지를 떼고 글자로
    const lit = await make('<table><tr><th>기호</th></tr><tr><td>&lt;</td></tr></table>');
    expect(lit.doc).toContain('>&lt;</w:t>');
    expect(lit.doc).not.toContain('\u2060');
  });
});

describe('office/docx — 잘못된 입력', () => {
  it('markdown 이 문자열이 아니면·비었으면 INVALID_ARGS', async () => {
    for (const md of [undefined, 42, null, '', '   ']) {
      const r = await makeDocxFromMarkdown(md as never, L);
      expect(r.ok ? 'ok' : r.code, String(md)).toBe('INVALID_ARGS');
    }
  });

  it('한도를 안 주면 INVALID_ARGS, 입력이 크면 INPUT_TOO_LARGE', async () => {
    const a = await makeDocxFromMarkdown('본문', {} as never);
    expect(a.ok ? 'ok' : a.code).toBe('INVALID_ARGS');
    const b = await makeDocxFromMarkdown('가'.repeat(20), { limits: { ...DEFAULT_LIMITS, maxInputBytes: 50 } }); // 20자 = 60바이트: 바이트로 센다
    expect(b.ok ? 'ok' : b.code).toBe('INPUT_TOO_LARGE');
  });

  it('preset·orientation 이 모르는 값이면 INVALID_ARGS', async () => {
    for (const o of [{ preset: 'court' }, { orientation: 'wide' }]) {
      const r = await makeDocxFromMarkdown('본문', { ...L, ...(o as object) } as never);
      expect(r.ok ? 'ok' : r.code).toBe('INVALID_ARGS');
    }
  });
});

describe('office/docx — G4 반례', () => {
  it('빈 줄로 나뉜 표 두 개 사이에 문단이 있다(워드가 한 표로 합치지 않게)', async () => {
    const { doc, r } = await make('| a |\n|---|\n| 1 |\n\n| b |\n|---|\n| 2 |');
    expect(r.data.tables).toBe(2);
    expect(doc).not.toContain('</w:tbl><w:tbl>');
  });

  it('굵게가 <br> 을 넘어도 별표가 남지 않는다', async () => {
    const { doc, r } = await make('| 가 |\n|---|\n| **첫째<br>둘째** |');
    expect(doc).not.toContain('**');
    expect(doc).toMatch(/<w:b\/><\/w:rPr><w:t[^>]*>첫째<\/w:t><\/w:r><w:r><w:rPr><w:b\/><\/w:rPr><w:br\/><\/w:r><w:r><w:rPr><w:b\/><\/w:rPr><w:t[^>]*>둘째/);
    expect(r.warnings).toEqual([]);
  });

  it('64열 표는 UNSUPPORTED_INPUT, 63열은 된다', async () => {
    const row = (n: number) => `|${Array.from({ length: n }, (_, k) => `c${k}`).join('|')}|`;
    const sep = (n: number) => `|${'---|'.repeat(n)}`;
    const bad = await makeDocxFromMarkdown(`${row(64)}\n${sep(64)}\n${row(64)}`, L);
    expect(bad.ok ? 'ok' : bad.code).toBe('UNSUPPORTED_INPUT');
    expect((await makeDocxFromMarkdown(`${row(63)}\n${sep(63)}\n${row(63)}`, L)).ok).toBe(true);
  });

  it('칸 수가 maxCells 를 넘으면 WORKLOAD_TOO_LARGE(열 수가 다른 행으로 불어나는 것도 센다)', async () => {
    const md = '| a | b | c |\n|---|---|---|\n| 1 |\n| 2 |';
    const r = await makeDocxFromMarkdown(md, { limits: { ...DEFAULT_LIMITS, maxCells: 8 } });
    expect(r.ok ? 'ok' : r.code).toBe('WORKLOAD_TOO_LARGE');
    expect((await makeDocxFromMarkdown(md, { limits: { ...DEFAULT_LIMITS, maxCells: 9 } })).ok).toBe(true);
  });

  it('7열 이상 표는 8pt 칸 스타일', async () => {
    const { doc, styles } = await make(`|${'h|'.repeat(7)}\n|${'---|'.repeat(7)}\n|${'v|'.repeat(7)}`);
    expect(doc).toContain('<w:pStyle w:val="TableTextSmall"/>');
    expect(styles).toMatch(/w:styleId="TableTextSmall"[\s\S]*?<w:sz w:val="16"\/>/);
  });

  it('문서 첫 제목·새 쪽 제목은 앞 간격 0', async () => {
    const { doc } = await make('# 제목\n\n## Ⅰ. 개요\n\n본문\n\n## Ⅱ. 판단\n\n### 소제목');
    expect(paraWith(doc, '제목')).toContain('<w:spacing w:before="0"/>');
    expect(paraWith(doc, 'Ⅱ. 판단')).toContain('<w:spacing w:before="0"/>');
    expect(paraWith(doc, '소제목')).not.toContain('w:before="0"');
  });

  it('settings.xml(호환 모드 아님)·fontTable(대체 글꼴 바탕)', async () => {
    const { part } = await make('본문');
    expect(await part('word/settings.xml')).toContain('w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"');
    expect(await part('word/fontTable.xml')).toContain('<w:altName w:val="바탕"/>');
  });

  it('BOM 으로 시작해도 첫 줄 제목이 제목이다', async () => {
    const { doc } = await make('\uFEFF# 제목\n\n본문');
    expect(paraWith(doc, '제목')).toContain('Heading1');
  });

  it('옮기지 못한 HTML 표(중첩)·인라인 그림 문법은 경고', async () => {
    const a = await makeDocxFromMarkdown('<table><tr><td><table><tr><td>x</td></tr></table></td></tr></table>', L);
    expect(a.ok && a.warnings.some((w) => w.message.includes('<table'))).toBe(true);
    const b = await makeDocxFromMarkdown('본문 중간 ![도표](a.png) 이어서', L);
    expect(b.ok && b.warnings.some((w) => w.message.includes(']('))).toBe(true);
  });

  it('XML 에 못 넣는 글자(U+FFFE·짝 없는 서로게이트)를 지운다', async () => {
    const { doc } = await make('가\uFFFE나\uD800다\uDC00라 😀');
    expect(textOf(paraWith(doc, '가나다라 😀'))).toBe('가나다라 😀');
  });

  it('data.paragraphs = 본문·목록만(한글 요약과 같은 기준)', async () => {
    const { r } = await make('# 제목\n\n본문\n\n- 항목\n\n2026. 12. 1.\n\n서명');
    expect(r.data).toMatchObject({ headings: 1, paragraphs: 2, listItems: 1 });
  });

  it('옮길 내용이 없으면 INVALID_ARGS', async () => {
    for (const md of ['---', '\n\n---\n']) {
      const r = await makeDocxFromMarkdown(md, L);
      expect(r.ok ? 'ok' : r.code, JSON.stringify(md)).toBe('INVALID_ARGS');
    }
  });

  it('footer·pageBreak 는 불리언, outName 은 문자열만', async () => {
    for (const o of [{ footer: 'false' }, { pageBreak: 0 }, { outName: 12 }, { outName: '' }]) {
      const r = await makeDocxFromMarkdown('본문', { ...L, ...(o as object) } as never);
      expect(r.ok ? 'ok' : r.code, JSON.stringify(o)).toBe('INVALID_ARGS');
    }
  });

  it('limits 를 읽다 예외가 나도 던지지 않고 INVALID_ARGS', async () => {
    const opts = Object.defineProperty({}, 'limits', { get: () => { throw new Error('boom'); } });
    const r = await makeDocxFromMarkdown('본문', opts as never);
    expect(r.ok ? 'ok' : r.code).toBe('INVALID_ARGS');
  });
});

describe('office/md/parse — 시간 상한(지수·제곱 경로)', () => {
  const within = async (md: string, ms: number) => {
    const t = Date.now();
    const r = await makeDocxFromMarkdown(md, L);
    const took = Date.now() - t;
    expect(took, `${took}ms`).toBeLessThan(ms);
    return r;
  };
  it('공백 섞인 <br> 이 이어진 HTML 칸(종전 지수 역추적)', async () => {
    await within(`<table><tr><td>${'<br> '.repeat(40)}x</td></tr></table>`, 2000);
    await within(`<table><tr><td>\n${'<br>\n'.repeat(200)}</td></tr></table>`, 2000);
  });
  it('띄어쓰기 없는 긴 한글(판례 법원명 정규식)', async () => {
    await within('가'.repeat(200_000), 3000);
  });
  it('</table> 없는 <table 줄·닫히지 않은 <tr·<!-- 이 많은 입력', async () => {
    await within('<table>\n'.repeat(20_000), 3000);
    await within(`<table>${'<tr>'.repeat(50_000)}</table>`, 3000);
    await within(`<table>${'<!--'.repeat(50_000)}<tr><td>x</td></tr></table>`, 3000);
  });
  it('칸 하나에 낱말이 아주 많아도 RangeError 없이', async () => {
    const r = await within(`| a |\n|---|\n| ${'낱말 '.repeat(200_000)}|`, 5000);
    expect(r.ok ? 'ok' : r.code).toBe('ok');
  });
});
