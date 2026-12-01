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
const paraWith = (doc: string, t: string) => [...doc.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)].map((m) => m[0]).find((p) => p.includes(`>${t}<`)) ?? '';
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
    expect(styles).toContain('<w:sz w:val="24"/>');
    expect(styles).toMatch(/<w:lang [^>]*w:eastAsia="ko-KR"/);
    expect(styles).toContain('<w:spacing w:after="0" w:line="384" w:lineRule="exact"/>');
  });

  it('tribunal = 줄간격 200%(24pt 고정)', async () => {
    const { styles } = await make('본문', { preset: 'tribunal' });
    expect(styles).toContain('w:line="480" w:lineRule="exact"');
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
  it('A4 세로, 여백 20mm', async () => {
    const { doc } = await make('본문');
    expect(doc).toMatch(/<w:pgSz w:w="11906" w:h="16838"\/>/);
    expect(doc).toMatch(/<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/);
  });

  it('tribunal 여백 = 위 45mm·아래 30mm', async () => {
    const { doc } = await make('본문', { preset: 'tribunal' });
    expect(doc).toMatch(/<w:pgMar w:top="2552" w:right="1134" w:bottom="1701" w:left="1134"/);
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
    expect(a.doc).toMatch(/<w:footerReference w:type="default" r:id="rId\d+"\/>/);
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
    expect(tcW.every((m) => m[2] === 'dxa')).toBe(true);
    expect(doc).not.toMatch(/w:type="pct"/);
  });

  it('머리행 = 반복(tblHeader)·굵게·음영 clear, 모든 행 cantSplit', async () => {
    const { doc } = await make(md);
    const rows = [...doc.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map((m) => m[0]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('<w:tblHeader/>');
    expect(rows[1]).not.toContain('<w:tblHeader/>');
    expect(rows.every((r) => r.includes('<w:cantSplit/>'))).toBe(true);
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

  it('표 병합 표시(^ <)는 합치지 않고 경고', async () => {
    const r = await makeDocxFromMarkdown('| 가 | 나 |\n|---|---|\n| 1 | < |', L);
    expect(r.ok).toBe(true);
    expect(r.warnings.some((w) => w.message.includes('병합'))).toBe(true);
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
    const b = await makeDocxFromMarkdown('가'.repeat(100), { limits: { ...DEFAULT_LIMITS, maxInputBytes: 50 } });
    expect(b.ok ? 'ok' : b.code).toBe('INPUT_TOO_LARGE');
  });

  it('preset·orientation 이 모르는 값이면 INVALID_ARGS', async () => {
    for (const o of [{ preset: 'court' }, { orientation: 'wide' }]) {
      const r = await makeDocxFromMarkdown('본문', { ...L, ...(o as object) } as never);
      expect(r.ok ? 'ok' : r.code).toBe('INVALID_ARGS');
    }
  });
});
