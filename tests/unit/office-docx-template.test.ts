// docx 양식 바탕(D6) — 기관 양식 docx 의 스타일·번호·테마·용지·머리말/꼬리말만 가져오고 나머지는 옮기지 않는다.
// 고정물은 전부 이 파일 안에서 JSZip 으로 합성한다(실제 양식·작성자 메타 없음).
import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { DEFAULT_LIMITS, makeDocxFromMarkdown } from '@/lib/office';

const L = { limits: DEFAULT_LIMITS };
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const RT = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const rels = (list: [string, string, string, string?][]) =>
  `<?xml version="1.0"?><Relationships xmlns="${PKG}">${list.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${RT}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`).join('')}</Relationships>`;

const TPL_STYLES =
  `<?xml version="1.0"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="양식체" w:eastAsia="양식체"/></w:rPr></w:rPrDefault></w:docDefaults>` +
  '<w:style w:type="paragraph" w:default="1" w:styleId="a"><w:name w:val="Normal"/><w:rsid w:val="00AB12CD"/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="1"><w:name w:val="heading 1"/><w:basedOn w:val="a"/><w:rPr><w:color w:val="1F3864"/><w:sz w:val="36"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="2"><w:name w:val="Heading 2"/><w:basedOn w:val="a"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="TableText"><w:name w:val="양식 표 글"/></w:style>' +
  '</w:styles>';

type Opt = { footer?: boolean; even?: boolean; headerExternal?: boolean; themeEmbed?: boolean; noStyles?: boolean; cols?: number };
async function template(o: Opt = {}): Promise<Uint8Array> {
  const z = new JSZip();
  const hdrRefs = `<w:headerReference w:type="default" r:id="rIdH"/>${o.even ? '<w:headerReference w:type="even" r:id="rIdHE"/>' : ''}${o.footer ? '<w:footerReference w:type="default" r:id="rIdF"/>' : ''}`;
  const sect = `<w:sectPr w:rsidR="00AB12CD">${hdrRefs}<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1000" w:right="1200" w:bottom="1000" w:left="1200" w:header="500" w:footer="500" w:gutter="400"/>${o.cols ? `<w:cols w:num="${o.cols}" w:space="400"/>` : '<w:cols w:space="425"/>'}<w:titlePg/><w:printerSettings r:id="rIdP"/></w:sectPr>`;
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  z.file('_rels/.rels', rels([['rId1', 'officeDocument', 'word/document.xml'], ['rId2', 'metadata/thumbnail', 'docProps/thumbnail.jpeg'], ['rId3', 'custom-properties', 'docProps/custom.xml']]));
  z.file('docProps/thumbnail.jpeg', 'JPEG');
  z.file('docProps/custom.xml', '<Properties><property name="담당">양식비밀</property></Properties>');
  z.file('docProps/core.xml', '<cp:coreProperties><dc:creator>양식작성자</dc:creator></cp:coreProperties>');
  z.file('word/document.xml', `<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>양식 예시 본문 비밀</w:t></w:r></w:p>${sect}</w:body></w:document>`);
  z.file(
    'word/_rels/document.xml.rels',
    rels([
      ['rIdS', 'styles', 'styles.xml'],
      ['rIdN', 'numbering', 'numbering.xml'],
      ['rIdT', 'theme', 'theme/theme1.xml'],
      ['rIdFT', 'fontTable', 'fontTable.xml'],
      ['rIdH', 'header', 'header1.xml'],
      ['rIdHE', 'header', 'header2.xml'],
      ['rIdF', 'footer', 'footer1.xml'],
      ['rIdP', 'printerSettings', 'printerSettings/printerSettings1.bin'],
      ['rIdC', 'comments', 'comments.xml'],
      ['rIdFN', 'footnotes', 'footnotes.xml'],
      ['rIdG', 'glossaryDocument', 'glossary/document.xml'],
      ['rIdCX', 'customXml', '../customXml/item1.xml'],
    ]),
  );
  if (!o.noStyles) z.file('word/styles.xml', TPL_STYLES);
  z.file(
    'word/numbering.xml',
    `<?xml version="1.0"?><w:numbering ${W}><w:numPicBullet w:numPicBulletId="0"><w:pict><v:imagedata r:id="rIdPic" xmlns:v="urn:schemas-microsoft-com:vml"/></w:pict></w:numPicBullet>` +
      '<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlPicBulletId w:val="0"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="3"/></w:num></w:numbering>',
  );
  z.file('word/_rels/numbering.xml.rels', rels([['rIdPic', 'image', 'media/bullet.png']]));
  z.file('word/media/bullet.png', 'PNG');
  z.file('word/theme/theme1.xml', `<a:theme xmlns:a="x" name="양식테마">${o.themeEmbed ? '<a:blip r:embed="rId1"/>' : ''}</a:theme>`);
  z.file('word/fontTable.xml', `<?xml version="1.0"?><w:fonts ${W}><w:font w:name="양식체"><w:embedRegular r:id="rIdE" w:fontKey="{X}"/></w:font></w:fonts>`);
  z.file('word/_rels/fontTable.xml.rels', rels([['rIdE', 'font', 'fonts/font1.odttf']]));
  z.file('word/fonts/font1.odttf', 'FONT');
  z.file(
    'word/header1.xml',
    `<?xml version="1.0"?><w:hdr ${W}><w:p><w:r><w:t>양식 머리말</w:t></w:r>${o.headerExternal ? '<w:hyperlink r:id="rIdX"><w:r><w:t>링크</w:t></w:r></w:hyperlink>' : ''}<w:r><w:drawing><a:blip r:embed="rIdLogo" xmlns:a="x"/></w:drawing></w:r><w:sdt><w:sdtPr><w:dataBinding w:xpath="/a" w:storeItemID="{1}"/></w:sdtPr><w:sdtContent><w:r><w:t>바인딩값</w:t></w:r></w:sdtContent></w:sdt></w:p></w:hdr>`,
  );
  z.file('word/_rels/header1.xml.rels', rels([['rIdLogo', 'image', 'media/logo.png'], ...(o.headerExternal ? ([['rIdX', 'hyperlink', 'https://example.invalid/', 'External']] as [string, string, string, string][]) : [])]));
  z.file('word/media/logo.png', 'LOGO');
  z.file('word/header2.xml', `<?xml version="1.0"?><w:hdr ${W}><w:p><w:r><w:t>짝수쪽 머리말</w:t></w:r></w:p></w:hdr>`);
  z.file('word/footer1.xml', `<?xml version="1.0"?><w:ftr ${W}><w:p><w:r><w:t>양식 꼬리말</w:t></w:r></w:p></w:ftr>`);
  z.file('word/comments.xml', `<w:comments ${W}><w:comment w:id="0"><w:p><w:r><w:t>양식 메모</w:t></w:r></w:p></w:comment></w:comments>`);
  z.file('word/footnotes.xml', `<w:footnotes ${W}/>`);
  z.file('word/glossary/document.xml', '<w:glossaryDocument/>');
  z.file('customXml/item1.xml', '<root>양식비밀</root>');
  z.file('word/settings.xml', `<w:settings ${W}><w:evenAndOddHeaders/><w:attachedTemplate r:id="rIdTpl"/><w:rsids><w:rsidRoot w:val="00AB12CD"/></w:rsids></w:settings>`);
  return z.generateAsync({ type: 'uint8array' });
}

async function make(md: string, tpl: Uint8Array, extra: Record<string, unknown> = {}) {
  const r = await makeDocxFromMarkdown(md, { ...L, template: tpl, ...extra });
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  const zip = await JSZip.loadAsync(r.files![0].bytes);
  const part = async (n: string) => (await zip.file(n)?.async('string')) ?? null;
  return { r, zip, part, names: Object.keys(zip.files), doc: (await part('word/document.xml'))! };
}

/** 관계 불변식 — 모든 부품의 r:id·r:embed·r:link 가 그 부품 rels 에서 풀리고, 내부 대상은 zip 에 있으며, 모든 부품에 내용 형식이 있다 */
async function checkRelations(zip: JSZip): Promise<string[]> {
  const bad: string[] = [];
  const names = Object.keys(zip.files);
  const ct = (await zip.file('[Content_Types].xml')!.async('string'));
  for (const n of names) {
    if (n.endsWith('/') || n === '[Content_Types].xml') continue;
    const ext = n.slice(n.lastIndexOf('.') + 1);
    if (!ct.includes(`PartName="/${n}"`) && !ct.includes(`Extension="${ext}"`)) bad.push(`내용 형식 없음: ${n}`);
    if (n.endsWith('.rels')) continue;
    const xml = await zip.file(n)!.async('string');
    const ids = [...xml.matchAll(/\br:(?:id|embed|link|pict)="([^"]+)"/g)].map((m) => m[1]);
    const dir = n.slice(0, n.lastIndexOf('/') + 1);
    const relsName = `${dir}_rels/${n.slice(dir.length)}.rels`;
    const relXml = (await zip.file(relsName)?.async('string')) ?? '';
    const map = new Map([...relXml.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])![1], m[0]]));
    for (const id of ids) if (!map.has(id)) bad.push(`${n}: ${id} 가 rels 에 없음`);
    for (const [, rel] of map) {
      if (/TargetMode="External"/.test(rel)) continue;
      const target = /Target="([^"]+)"/.exec(rel)![1];
      const path = target.startsWith('/') ? target.slice(1) : (dir + target).replace(/[^/]+\/\.\.\//g, '');
      if (!names.includes(path)) bad.push(`${n}: 대상 없음 ${path}`);
    }
  }
  return bad;
}

describe('office/docx 양식 바탕(D6)', () => {
  it('양식의 스타일·테마·용지·머리말은 가져오고, 메타·메모·각주·사용자 XML·용어집·썸네일·rsid·예시 본문은 옮기지 않는다', async () => {
    const { names, part, doc, zip } = await make('# 합성 제목\n\n합성 본문.', await template());
    for (const n of names) expect(n).not.toMatch(/docProps|comments|footnotes|glossary|customXml|thumbnail|printerSettings|fonts\/|settings\.xml\.rels/);
    const all = (await Promise.all(names.filter((n) => !n.endsWith('/')).map((n) => zip.file(n)!.async('string')))).join('\n');
    for (const s of ['양식비밀', '양식작성자', '양식 메모', '양식 예시 본문', 'rsid', 'attachedTemplate', 'printerSettings', 'dataBinding']) expect(all).not.toContain(s);
    const styles = (await part('word/styles.xml'))!;
    expect(styles).toContain('양식체');
    expect(styles).toContain('<w:name w:val="heading 1"/>');
    expect((await part('word/theme/theme1.xml')) ?? '').toContain('양식테마');
    expect(doc).toMatch(/<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"\/>/);
    expect(doc).toContain('<w:titlePg/>');
    expect(doc).not.toMatch(/<w:sectPr [^>]*rsid/);
    expect(await checkRelations(zip)).toEqual([]);
  });

  it('제목은 양식 제목 스타일 id(이름으로 찾음, 대소문자 무관), 본문은 양식 기본 문단 스타일, 없는 제목·표 스타일은 덧붙이되 id 가 겹치지 않는다', async () => {
    const { part, doc, r } = await make('# 하나\n\n## 둘\n\n### 셋\n\n본문\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |', await template());
    expect(doc).toMatch(/<w:pStyle w:val="1"\/>[\s\S]*?하나/);
    expect(doc).toMatch(/<w:pStyle w:val="2"\/>[\s\S]*?둘/);
    const styles = (await part('word/styles.xml'))!;
    const ids = [...styles.matchAll(/w:styleId="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    const h3 = /<w:pStyle w:val="([^"]+)"\/>[^]*?셋/.exec(doc)![1];
    expect(ids).toContain(h3);
    expect(styles).toMatch(new RegExp(`w:styleId="${h3}"[^]*?<w:basedOn w:val="a"/>`));
    // 양식에 이미 TableText 가 있으므로 우리 표 글 스타일은 다른 id 로
    const cellStyle = /<w:tc>[\s\S]*?<w:pStyle w:val="([^"]+)"\/>/.exec(doc)![1];
    expect(cellStyle).not.toBe('TableText');
    expect(ids).toContain(cellStyle);
    expect(r.warnings.map((w) => w.message).join('\n')).toMatch(/제목 3/);
  });

  it('번호 매기기 — 양식 번호는 남기고 그림 글머리는 떼며, 우리 글머리 번호를 겹치지 않는 id 로 덧붙인다', async () => {
    const { part, doc } = await make('- 하나\n- 둘', await template());
    const num = (await part('word/numbering.xml'))!;
    expect(num).not.toMatch(/numPicBullet|lvlPicBulletId/);
    expect(num).toContain('w:abstractNumId="3"');
    const used = /<w:numId w:val="(\d+)"\/>/.exec(doc)![1];
    expect(used).not.toBe('5');
    expect(num).toContain(`<w:num w:numId="${used}">`);
    // abstractNum 은 모두 num 앞(스키마 순서)
    expect(num.lastIndexOf('<w:abstractNum ')).toBeLessThan(num.indexOf('<w:num '));
  });

  it('머리말 — 그림은 함께 옮기고, 바깥 링크가 든 머리말은 떼고 경고, 짝수쪽 머리말이 있으면 settings 에 evenAndOddHeaders', async () => {
    const plain = await make('본문', await template({ even: true }));
    const hdrs = plain.names.filter((n) => /^word\/[^/]*header[^/]*\.xml$/i.test(n));
    expect(hdrs.length).toBe(2);
    const h = await Promise.all(hdrs.map((n) => plain.part(n)));
    expect(h.join('')).toContain('양식 머리말');
    expect(h.join('')).toContain('바인딩값');
    expect(plain.names.some((n) => /^word\/media\//.test(n))).toBe(true);
    expect((await plain.part('word/settings.xml'))!).toContain('<w:evenAndOddHeaders/>');
    expect(await checkRelations(plain.zip)).toEqual([]);
    const ext = await make('본문', await template({ headerExternal: true }));
    expect(ext.names.filter((n) => /header/i.test(n) && n.endsWith('.xml'))).toEqual([]);
    expect(ext.r.warnings.map((w) => w.message).join('\n')).toMatch(/머리말/);
    expect(await checkRelations(ext.zip)).toEqual([]);
  });

  it('꼬리말 — 양식에 꼬리말이 있으면 양식 것, 없으면 우리 쪽번호(footer:false 면 없음)', async () => {
    const withTpl = await make('본문', await template({ footer: true }));
    const feet = withTpl.names.filter((n) => /footer[^/]*\.xml$/.test(n) && !n.includes('_rels'));
    expect(feet.length).toBe(1);
    expect(await withTpl.part(feet[0])).toContain('양식 꼬리말');
    expect(await withTpl.part(feet[0])).not.toContain('PAGE');
    const ours = await make('본문', await template());
    expect((await ours.part('word/footer1.xml')) ?? '').toContain('PAGE');
    const none = await make('본문', await template(), { footer: false });
    expect(none.names.some((n) => /footer/.test(n))).toBe(false);
    expect(await checkRelations(none.zip)).toEqual([]);
  });

  it('표 폭은 양식 용지·여백·제본 여백·단 기준이고 칸 여백을 표에 직접 적는다', async () => {
    const one = await make('| 가 | 나 |\n|---|---|\n| 1 | 2 |', await template());
    expect(one.doc).toContain(`<w:tblW w:w="${16838 - 1200 - 1200 - 400}" w:type="dxa"/>`);
    expect(one.doc).toMatch(/<w:tblLayout w:type="fixed"\/><w:tblCellMar>/);
    const two = await make('| 가 | 나 |\n|---|---|\n| 1 | 2 |', await template({ cols: 2 }));
    expect(two.doc).toContain(`<w:tblW w:w="${Math.floor((16838 - 1200 - 1200 - 400 - 400) / 2)}" w:type="dxa"/>`);
  });

  it('테마에 그림 참조가 있으면 테마를 빼고, 글꼴 표의 포함 글꼴 참조는 지운다', async () => {
    const { names, part, r } = await make('본문', await template({ themeEmbed: true }));
    expect(names).not.toContain('word/theme/theme1.xml');
    expect((await part('word/fontTable.xml')) ?? '').not.toMatch(/embedRegular|r:id/);
    expect(r.warnings.map((w) => w.message).join('\n')).toMatch(/테마/);
  });

  it('양식을 주면 preset·orientation 은 쓰지 않는다고 알린다', async () => {
    const { r, doc } = await make('본문', await template(), { orientation: 'portrait', preset: 'tribunal' });
    expect(doc).toContain('w:orient="landscape"');
    expect(r.warnings.map((w) => w.message).join('\n')).toMatch(/양식.*(preset|orientation)/);
  });

  it('양식 styles.xml 이 없으면 우리 스타일로, 용지·머리말은 양식', async () => {
    const { part, doc } = await make('# 제목', await template({ noStyles: true }));
    expect((await part('word/styles.xml'))!).toContain('Heading1');
    expect(doc).toContain('w:orient="landscape"');
  });

  it('실패 — 양식이 zip 아님·document.xml 없음·Uint8Array 아님', async () => {
    const bad = await makeDocxFromMarkdown('본문', { ...L, template: new TextEncoder().encode('not zip') });
    expect(bad).toMatchObject({ ok: false, code: 'UNSUPPORTED_INPUT' });
    const z = new JSZip();
    z.file('a.txt', 'x');
    const noDoc = await makeDocxFromMarkdown('본문', { ...L, template: await z.generateAsync({ type: 'uint8array' }) });
    expect(noDoc).toMatchObject({ ok: false, code: 'UNSUPPORTED_INPUT' });
    const notBytes = await makeDocxFromMarkdown('본문', { ...L, template: 'x' as unknown as Uint8Array });
    expect(notBytes).toMatchObject({ ok: false, code: 'INVALID_ARGS' });
    const big = await makeDocxFromMarkdown('본문', { limits: { ...DEFAULT_LIMITS, maxInputBytes: 100 }, template: await template() });
    expect(big).toMatchObject({ ok: false, code: 'INPUT_TOO_LARGE' });
  });

  it('양식 없이 만든 결과는 이 기능 전과 바이트 구조가 같다(표 칸 여백을 붙이지 않음)', async () => {
    const r = await makeDocxFromMarkdown('| 가 |\n|---|\n| 1 |', L);
    if (!r.ok) throw new Error(r.message);
    const doc = await (await JSZip.loadAsync(r.files![0].bytes)).file('word/document.xml')!.async('string');
    expect(doc).not.toMatch(/<w:tblPr>[^]*?<w:tblCellMar>/);
  });

  it('짝 없는 시작 태그가 잔뜩 든 양식도 선형 시간', async () => {
    const z = new JSZip();
    z.file('word/document.xml', `<w:document ${W}><w:body>${'<w:sectPr>'.repeat(30_000)}</w:body></w:document>`);
    z.file('word/styles.xml', `<w:styles ${W}>${'<w:style w:styleId="x">'.repeat(30_000)}</w:styles>`);
    z.file('word/numbering.xml', `<w:numbering ${W}>${'<w:numPicBullet>'.repeat(30_000)}</w:numbering>`);
    const t0 = Date.now();
    await makeDocxFromMarkdown('본문', { ...L, template: await z.generateAsync({ type: 'uint8array' }) });
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});
