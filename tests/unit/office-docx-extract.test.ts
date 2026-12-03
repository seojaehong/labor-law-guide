// docx 읽기(D7) — 문단·표 글자와 「글자로는 잃는 표시」(변경 추적·취소선·글자색·형광펜·메모·각주) 경고.
// 고정물은 전부 이 파일 안에서 JSZip 으로 합성한다(실제 양식·작성자 메타 없음).
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { DEFAULT_LIMITS, OFFICE_OPS, extractDocx, makeDocxFromMarkdown } from '@/lib/office';

const L = { limits: DEFAULT_LIMITS };
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';

async function docx(body: string, extra: Record<string, string> = {}): Promise<Uint8Array> {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  z.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`);
  for (const [k, v] of Object.entries(extra)) z.file(k, v);
  return z.generateAsync({ type: 'uint8array' });
}
const p = (inner: string, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const r = (t: string, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
const STYLES = (inner: string) => `<?xml version="1.0"?><w:styles ${W}>${inner}</w:styles>`;

async function ok(bytes: Uint8Array) {
  const res = await extractDocx(bytes, L);
  if (!res.ok) throw new Error(`${res.code}: ${res.message}`);
  return res;
}
const texts = (res: Awaited<ReturnType<typeof ok>>) => res.data.blocks.filter((b) => b.kind === 'p').map((b) => (b as { text: string }).text);
const warn = (res: Awaited<ReturnType<typeof ok>>) => res.warnings.map((w) => w.message).join('\n');

describe('office/docx 읽기(D7)', () => {
  it('연산 목록에 docx.extract', () => {
    expect(OFFICE_OPS).toContain('docx.extract');
  });

  it('문단 글자·문단 스타일 이름·표를 문서 순서대로, 표시가 없으면 경고 없음', async () => {
    const styles = STYLES('<w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/></w:style>');
    const tbl = '<w:tbl><w:tr><w:tc>' + p(r('칸1')) + '</w:tc><w:tc>' + p(r('칸2')) + p(r('둘째 줄')) + '</w:tc></w:tr></w:tbl>';
    const res = await ok(await docx(p(r('제목'), '<w:pStyle w:val="1"/>') + tbl + p(r('앞') + r('뒤')), { 'word/styles.xml': styles }));
    expect(res.data.blocks).toEqual([
      { kind: 'p', style: 'heading 1', text: '제목' },
      { kind: 'table', rows: [['칸1', '칸2\n둘째 줄']] },
      { kind: 'p', text: '앞뒤' },
    ]);
    expect(res.warnings).toEqual([]);
    expect(res.data.marks).toEqual({ insertions: 0, deletions: 0, moves: 0, strike: 0, colored: 0, highlighted: 0, comments: 0, footnotes: 0 });
  });

  it('탭·줄바꿈 런은 \\t·\\n, 문단 모양의 탭 위치(w:tabs)는 글자가 아니다, 엔티티 풀기', async () => {
    const res = await ok(await docx(p('<w:r><w:t>가</w:t><w:tab/><w:t>나</w:t><w:br/><w:t>A&amp;B &lt;1&gt;</w:t></w:r>', '<w:tabs><w:tab w:val="left" w:pos="800"/></w:tabs>')));
    expect(texts(res)).toEqual(['가\t나\nA&B <1>']);
  });

  it('변경 추적 — 삽입·이동 뒤 글은 넣고 삭제·이동 앞 글은 빼며, 그 사실을 경고에 적는다', async () => {
    const body = p(r('남음') + `<w:ins w:id="1" w:author="x">${r('넣음')}</w:ins>` + `<w:del w:id="2" w:author="x"><w:r><w:delText>지움</w:delText></w:r></w:del>`) +
      p(`<w:moveFrom w:id="3">${r('옮기기전')}</w:moveFrom>`) + p(`<w:moveTo w:id="4">${r('옮긴뒤')}</w:moveTo>`);
    const res = await ok(await docx(body));
    expect(texts(res)).toEqual(['남음넣음', '', '옮긴뒤']);
    expect(res.data.marks).toMatchObject({ insertions: 1, deletions: 1, moves: 1 });
    expect(warn(res)).toMatch(/변경 추적/);
    expect(warn(res)).toMatch(/삭제된 글.*뺀/);
  });

  it('취소선 — 직접 서식·스타일(런·문단, basedOn 상속)은 세고, val=false·rPrChange 속 옛 서식은 세지 않는다', async () => {
    const styles = STYLES(
      '<w:style w:type="character" w:styleId="Del"><w:name w:val="del"/><w:rPr><w:strike/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Old"><w:name w:val="old"/><w:rPr><w:dstrike/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="OldChild"><w:name w:val="old child"/><w:basedOn w:val="Old"/></w:style>',
    );
    const body =
      p(r('직접', '<w:strike/>')) +
      p(r('스타일런', '<w:rStyle w:val="Del"/>')) +
      p(r('문단'), '<w:pStyle w:val="OldChild"/>') +
      p(r('끔', '<w:strike w:val="false"/>')) +
      p(r('옛서식', '<w:rPrChange w:id="9"><w:rPr><w:strike/></w:rPr></w:rPrChange>')) +
      p(r('스타일인데끔', '<w:rStyle w:val="Del"/><w:strike w:val="0"/>'));
    const res = await ok(await docx(body, { 'word/styles.xml': styles }));
    expect(res.data.marks.strike).toBe(3);
    expect(warn(res)).toMatch(/취소선 3곳/);
  });

  it('취소선 — pStyle 없는 문단은 기본 문단 스타일, 그다음 문서 기본값(docDefaults)을 본다', async () => {
    // 기본 문단 스타일에 취소선 — pStyle 을 안 적은 문단도 삭제 표시된 글이다(PR #350 리뷰 지적)
    const byDefault = STYLES('<w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/><w:rPr><w:strike/></w:rPr></w:style>');
    const a = await ok(await docx(p(r('지운 조항')) + p(r('살린 조항'), '') , { 'word/styles.xml': byDefault }));
    expect(a.data.marks.strike).toBe(2);
    expect(warn(a)).toMatch(/취소선 2곳/);
    // 런에서 val=false 로 끄면 세지 않는다
    const off = await ok(await docx(p(r('살림', '<w:strike w:val="false"/>')), { 'word/styles.xml': byDefault }));
    expect(off.data.marks.strike).toBe(0);
    // docDefaults 의 rPrDefault 취소선 — 스타일 사슬 어디에도 값이 없을 때
    const dd = STYLES('<w:docDefaults><w:rPrDefault><w:rPr><w:strike/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="b"><w:name w:val="Plain"/><w:rPr><w:strike w:val="0"/></w:rPr></w:style>');
    const d = await ok(await docx(p(r('기본값 취소선')) + p(r('스타일이 끔'), '<w:pStyle w:val="b"/>'), { 'word/styles.xml': dd }));
    expect(d.data.marks.strike).toBe(1);
  });

  it('구조가 깨진 문서 — 읽은 만큼 내되 data.needsReview 와 경고를 붙인다, 온전한 문서는 붙이지 않는다', async () => {
    const z = new JSZip();
    z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
    z.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>잘린 문단</w:t></w:r><w:tbl><w:tr><w:tc><w:p><w:r><w:t>칸`);
    const broken = await ok(await z.generateAsync({ type: 'uint8array' }));
    expect(broken.data.needsReview).toBe(true);
    expect(warn(broken)).toMatch(/구조가 온전하지 않/);
    expect(JSON.stringify(broken.data.blocks)).toContain('잘린 문단');
    // 닫는 태그는 다 있지만 </w:document> 가 없는 잘린 파일도
    const z2 = new JSZip();
    z2.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>끝까지</w:t></w:r></w:p>`);
    expect((await ok(await z2.generateAsync({ type: 'uint8array' }))).data.needsReview).toBe(true);
    const fine = await ok(await docx(p(r('온전'))));
    expect(fine.data.needsReview).toBeUndefined();
  });

  it('같은 문단에서 이어진 런은 한 곳, 사이에 표시 없는 런이 끼면 두 곳', async () => {
    const res = await ok(await docx(p(r('취소선', '<w:strike/>') + r(' 글자', '<w:strike/>')) + p(r('가', '<w:color w:val="FF0000"/>') + r('나') + r('다', '<w:color w:val="FF0000"/>'))));
    expect(res.data.marks).toMatchObject({ strike: 1, colored: 2 });
  });

  it('글자색·형광펜 — auto·000000·text1·하이퍼링크 색은 세지 않는다', async () => {
    const body =
      p(r('빨강', '<w:color w:val="FF0000"/>')) +
      p(r('자동', '<w:color w:val="auto"/>') + r('검정', '<w:color w:val="000000"/>') + r('본문색', '<w:color w:val="000000" w:themeColor="text1"/>')) +
      p(`<w:hyperlink r:id="rId9" xmlns:r="x">${r('링크', '<w:color w:val="0563C1"/><w:u w:val="single"/>')}</w:hyperlink>`) +
      p(r('노랑', '<w:highlight w:val="yellow"/>') + r('없음', '<w:highlight w:val="none"/>') + r('음영', '<w:shd w:val="clear" w:color="auto" w:fill="FFFF00"/>') + r('흰음영', '<w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/>'));
    const res = await ok(await docx(body));
    expect(res.data.marks).toMatchObject({ colored: 1, highlighted: 2 });
    expect(warn(res)).toMatch(/글자색 1곳/);
    expect(warn(res)).toMatch(/형광펜·음영 2곳/);
  });

  it('mc:AlternateContent — Choice 글만, Fallback 의 같은 글은 두 번 넣지 않는다', async () => {
    const body = p(`<mc:AlternateContent><mc:Choice Requires="wps">${r('상자글')}</mc:Choice><mc:Fallback><w:pict>${r('상자글')}</w:pict></mc:Fallback></mc:AlternateContent>`);
    const res = await ok(await docx(body));
    expect(texts(res)).toEqual(['상자글']);
  });

  it('메모·각주는 읽지 않고 개수만 경고(각주 구분선 id 0·-1 제외)', async () => {
    const comments = `<?xml version="1.0"?><w:comments ${W}><w:comment w:id="0">${p(r('메모'))}</w:comment><w:comment w:id="1">${p(r('메모2'))}</w:comment></w:comments>`;
    const notes = `<?xml version="1.0"?><w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"/><w:footnote w:type="continuationSeparator" w:id="0"/><w:footnote w:id="1">${p(r('각주'))}</w:footnote></w:footnotes>`;
    const res = await ok(await docx(p(r('본문')), { 'word/comments.xml': comments, 'word/footnotes.xml': notes }));
    expect(texts(res)).toEqual(['본문']);
    expect(res.data.marks).toMatchObject({ comments: 2, footnotes: 1 });
    expect(warn(res)).toMatch(/메모 2개/);
    expect(warn(res)).toMatch(/각주 1개/);
  });

  it('표 속 표는 바깥 칸의 줄로 편다', async () => {
    const inner = '<w:tbl><w:tr><w:tc>' + p(r('a')) + '</w:tc><w:tc>' + p(r('b')) + '</w:tc></w:tr></w:tbl>';
    const res = await ok(await docx('<w:tbl><w:tr><w:tc>' + p(r('바깥')) + inner + '</w:tc></w:tr></w:tbl>'));
    expect(res.data.blocks).toEqual([{ kind: 'table', rows: [['바깥\na | b']] }]);
  });

  it('우리 docx.make 결과를 다시 읽으면 제목·본문·표가 그대로', async () => {
    const made = await makeDocxFromMarkdown('# 합성 제목\n\n본문입니다.\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |', L);
    if (!made.ok) throw new Error(made.message);
    const res = await ok(made.files![0].bytes);
    expect(res.data.blocks).toEqual([
      { kind: 'p', style: 'heading 1', text: '합성 제목' },
      { kind: 'p', style: 'Normal', text: '본문입니다.' },
      { kind: 'table', rows: [['가', '나'], ['1', '2']] },
    ]);
  });

  it('실패 — zip 아님·본문 없음·입력 상한·표 칸 상한', async () => {
    const notZip = await extractDocx(new TextEncoder().encode('hello'), L);
    expect(notZip).toMatchObject({ ok: false, code: 'UNSUPPORTED_INPUT' });
    const z = new JSZip();
    z.file('a.txt', 'x');
    const noDoc = await extractDocx(await z.generateAsync({ type: 'uint8array' }), L);
    expect(noDoc).toMatchObject({ ok: false, code: 'UNSUPPORTED_INPUT' });
    const big = await extractDocx(await docx(p(r('가'))), { limits: { ...DEFAULT_LIMITS, maxInputBytes: 10 } });
    expect(big).toMatchObject({ ok: false, code: 'INPUT_TOO_LARGE' });
    const tbl = '<w:tbl>' + '<w:tr><w:tc>' + p(r('x')) + '</w:tc><w:tc>' + p(r('y')) + '</w:tc></w:tr>'.repeat(1) + '</w:tbl>';
    const many = await extractDocx(await docx(tbl + tbl), { limits: { ...DEFAULT_LIMITS, maxCells: 3 } });
    expect(many).toMatchObject({ ok: false, code: 'WORKLOAD_TOO_LARGE' });
  });

  it('닫히지 않은 태그가 잔뜩 있어도 선형 시간', async () => {
    const t0 = Date.now();
    const res = await extractDocx(await docx('<w:p><w:r><w:t>'.repeat(50_000) + 'x'), L);
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(res.ok).toBe(true);
  });
});
