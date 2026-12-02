// docx 양식 바탕(D6) — 기관 양식 docx 에서 「모양」만 꺼낸다. 한글 템플릿 모드 T4(바탕 정화)와 같은 판단.
// 꺼내는 것 = 스타일(styles)·번호 매기기(numbering)·테마·글꼴 표·마지막 구역 설정(용지·여백·단·첫쪽 다름)·머리말/꼬리말.
// 옮기지 않는 것 = 본문 예시 글·docProps(작성자·사용자 속성·썸네일)·메모·각주 본문·customXml·용어집·설정(settings)·rsid·
//   프린터 설정·포함 글꼴·그림 글머리·데이터 바인딩. 결과 zip 은 우리가 새로 짜므로 여기서 고른 것만 들어간다.
// 양식은 믿을 수 없는 입력이다 — readZipGuarded 로 풀고, 문자열 처리는 indexOf 로 앞으로만 훑는 선형 함수만 쓴다
//   (짝 맞추기 정규식은 짝 없는 시작 태그가 많으면 제곱 시간이 된다 — #334·#336 G4).
import { readZipGuarded, type Limits } from '../limits';

export interface DocxTemplatePart {
  kind: 'header' | 'footer';
  /** default·first·even */
  type: string;
  xml: string;
  /** 이 부품의 rels(그림만 남김). 없으면 null */
  rels: string | null;
  /** 함께 옮길 그림 — 결과 zip 경로 → 바이트 */
  media: Map<string, Uint8Array>;
}

export interface DocxTemplate {
  /** 정리한 양식 styles.xml. 양식에 없으면 null(우리 스타일을 쓴다) */
  styles: string | null;
  styleIds: Set<string>;
  /** 기본 문단 스타일 id(w:default="1") */
  defaultPara: string | null;
  /** 제목 1~4 스타일 id(이름 「heading N」으로 찾음, 대소문자 무관). 없으면 null */
  headings: (string | null)[];
  numbering: string | null;
  theme: string | null;
  fontTable: string | null;
  /** 구역 설정 자식 — 머리말·꼬리말 참조·프린터 설정·구역 변경 기록을 뺀 것. 없으면 null(우리 용지를 쓴다) */
  sectRest: string | null;
  pageW: number;
  pageH: number;
  land: boolean;
  /** 표 폭 기준(용지 − 좌우 여백 − 제본 여백, 단이 여럿이면 한 단 폭) */
  usable: number;
  parts: DocxTemplatePart[];
  evenAndOdd: boolean;
  warnings: string[];
}

export type ReadTemplateResult = { ok: true; tpl: DocxTemplate } | { ok: false; code: 'UNSUPPORTED_INPUT' | 'INPUT_TOO_LARGE' | 'ZIP_TOO_LARGE'; message: string };

const utf8 = new TextDecoder('utf-8');

/** 태그 이름 경계 — 「<w:num」이 「<w:numPicBullet」에 걸리지 않게 */
function tagAt(xml: string, name: string, from: number): number {
  let i = xml.indexOf(`<${name}`, from);
  while (i >= 0) {
    const c = xml.charAt(i + name.length + 1);
    if (c === ' ' || c === '>' || c === '/' || c === '\t' || c === '\n' || c === '\r') return i;
    i = xml.indexOf(`<${name}`, i + 1);
  }
  return -1;
}

/** `<name …/>`·`<name …>…</name>` 을 모두 지운다. 닫는 태그가 없으면 여는 태그만 지운다. 앞으로만 훑어 선형 */
export function removeElements(xml: string, name: string): string {
  let out = '';
  let pos = 0;
  let noClose = false; // 닫는 태그가 한 번 없으면 뒤에도 없다 — 다시 끝까지 찾지 않는다(선형)
  for (let i = tagAt(xml, name, 0); i >= 0; i = tagAt(xml, name, pos)) {
    const gt = xml.indexOf('>', i);
    if (gt < 0) break;
    out += xml.slice(pos, i);
    if (xml.charAt(gt - 1) === '/') {
      pos = gt + 1;
      continue;
    }
    const end = noClose ? -1 : xml.indexOf(`</${name}>`, gt);
    if (end < 0) noClose = true;
    pos = end < 0 ? gt + 1 : end + name.length + 3;
  }
  return out + xml.slice(pos);
}

/** `<name …>…</name>` 덩어리를 차례로(닫는 태그가 없으면 거기서 멈춤) */
function* elements(xml: string, name: string): Generator<{ open: string; body: string; start: number; end: number }> {
  let pos = 0;
  for (let i = tagAt(xml, name, 0); i >= 0; i = tagAt(xml, name, pos)) {
    const gt = xml.indexOf('>', i);
    if (gt < 0) return;
    const open = xml.slice(i, gt + 1);
    if (open.endsWith('/>')) {
      yield { open, body: '', start: i, end: gt + 1 };
      pos = gt + 1;
      continue;
    }
    const end = xml.indexOf(`</${name}>`, gt);
    if (end < 0) return;
    yield { open, body: xml.slice(gt + 1, end), start: i, end: end + name.length + 3 };
    pos = end + name.length + 3;
  }
}

/** 속성 값(따옴표 안 그대로). 이름 앞이 공백류일 때만 */
export function attrOf(tag: string, name: string): string | undefined {
  for (const sep of [' ', '\t', '\n', '\r']) {
    const i = tag.indexOf(`${sep}${name}="`);
    if (i < 0) continue;
    const s = i + name.length + 3;
    const e = tag.indexOf('"', s);
    return e < 0 ? undefined : tag.slice(s, e);
  }
  return undefined;
}

/** w:rsid* 속성과 w:rsid 원소를 지운다(편집 이력 식별자) */
function stripRsid(xml: string): string {
  return removeElements(xml, 'w:rsid').replace(/ w:rsid[A-Za-z]*="[^"]*"/g, '');
}

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : d;
};

/** 부품 경로 기준 상대 대상 → zip 경로 */
function resolve(baseDir: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = baseDir.split('/').filter(Boolean);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg) parts.push(seg);
  }
  return parts.join('/');
}

type Rel = { id: string; type: string; target: string; external: boolean };
function relsOf(xml: string | null): Rel[] {
  if (!xml) return [];
  const out: Rel[] = [];
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const t = m[0];
    out.push({ id: attrOf(t, 'Id') ?? '', type: (attrOf(t, 'Type') ?? '').replace(/^.*\//, ''), target: attrOf(t, 'Target') ?? '', external: attrOf(t, 'TargetMode') === 'External' });
  }
  return out;
}

/** 부품 안 관계 참조(r:id·r:embed·r:link·r:pict) */
function relRefs(xml: string): string[] {
  return [...xml.matchAll(/\br:(?:id|embed|link|pict)="([^"]*)"/g)].map((m) => m[1]);
}

const A4 = { w: 11906, h: 16838 };

export function readDocxTemplate(bytes: Uint8Array, limits: Limits): ReadTemplateResult {
  if (bytes.length > limits.maxInputBytes) return { ok: false, code: 'INPUT_TOO_LARGE', message: `양식이 ${limits.maxInputBytes} 바이트를 넘습니다.` };
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { ok: false, code: 'UNSUPPORTED_INPUT', message: '양식이 zip(docx) 형식이 아닙니다.' };
  const z = readZipGuarded(bytes, limits);
  if (!z.ok) return z.code === 'ZIP_TOO_LARGE' ? { ok: false, code: 'ZIP_TOO_LARGE', message: z.message } : { ok: false, code: 'UNSUPPORTED_INPUT', message: `양식 zip 을 열지 못했습니다: ${z.message}` };
  const text = (p: string) => {
    const f = z.parts.get(p);
    return f ? utf8.decode(f) : null;
  };
  const doc = text('word/document.xml');
  if (doc === null) return { ok: false, code: 'UNSUPPORTED_INPUT', message: '양식에 word/document.xml 이 없습니다(docx 가 아님).' };
  const warnings: string[] = [];
  const docRels = relsOf(text('word/_rels/document.xml.rels'));
  const partOf = (type: string, fallback: string) => {
    const r = docRels.find((x) => x.type === type && !x.external);
    return r ? resolve('word', r.target) : fallback;
  };

  // 스타일
  let styles = text(partOf('styles', 'word/styles.xml'));
  const styleIds = new Set<string>();
  let defaultPara: string | null = null;
  const headings: (string | null)[] = [null, null, null, null];
  if (styles !== null) {
    styles = stripRsid(styles);
    for (const s of elements(styles, 'w:style')) {
      const id = attrOf(s.open, 'w:styleId');
      if (!id) continue;
      styleIds.add(id);
      const type = attrOf(s.open, 'w:type');
      if (type !== 'paragraph') continue;
      if (!defaultPara && /^(1|true|on)$/i.test(attrOf(s.open, 'w:default') ?? '')) defaultPara = id;
      const nameTag = /<w:name\b[^>]*>/.exec(s.body)?.[0];
      const name = (nameTag ? attrOf(nameTag, 'w:val') : undefined)?.toLowerCase();
      const lvl = name ? /^heading ([1-4])$/.exec(name)?.[1] : undefined;
      if (lvl && !headings[Number(lvl) - 1]) headings[Number(lvl) - 1] = id;
    }
  }

  // 번호 매기기 — 그림 글머리는 numbering 의 rels(그림)를 옮기지 않으므로 뗀다
  let numbering = text(partOf('numbering', 'word/numbering.xml'));
  if (numbering !== null) {
    numbering = stripRsid(removeElements(removeElements(numbering, 'w:numPicBullet'), 'w:lvlPicBulletId'));
    if (relRefs(numbering).length) {
      numbering = null;
      warnings.push('양식 번호 매기기에 외부 참조가 있어 번호 매기기는 넣지 않았습니다.');
    }
  }

  // 테마 — 그림 참조가 있으면 rels 없이 깨지므로 뺀다
  let theme = text(partOf('theme', 'word/theme/theme1.xml'));
  if (theme !== null && relRefs(theme).length) {
    theme = null;
    warnings.push('양식 테마에 그림 참조가 있어 테마는 넣지 않았습니다(글꼴·색은 스타일 값이 쓰입니다).');
  }

  // 글꼴 표 — 포함 글꼴 참조를 지운다(글꼴 파일은 옮기지 않는다)
  let fontTable = text(partOf('fontTable', 'word/fontTable.xml'));
  if (fontTable !== null) {
    for (const n of ['w:embedRegular', 'w:embedBold', 'w:embedItalic', 'w:embedBoldItalic']) fontTable = removeElements(fontTable, n);
    if (relRefs(fontTable).length) fontTable = null;
  }

  // 마지막(본문) 구역 설정
  let sectRest: string | null = null;
  let pageW = A4.w;
  let pageH = A4.h;
  let land = false;
  let usable = 0;
  const refs: { kind: 'header' | 'footer'; type: string; id: string }[] = [];
  let last = -1;
  for (let i = tagAt(doc, 'w:sectPr', 0); i >= 0; i = tagAt(doc, 'w:sectPr', i + 1)) last = i;
  if (last >= 0) {
    const gt = doc.indexOf('>', last);
    const end = doc.indexOf('</w:sectPr>', gt);
    if (gt >= 0 && end >= 0 && doc.charAt(gt - 1) !== '/') {
      let inner = doc.slice(gt + 1, end);
      for (const kind of ['header', 'footer'] as const) {
        for (const e of elements(inner, `w:${kind}Reference`)) {
          const id = attrOf(e.open, 'r:id');
          if (id) refs.push({ kind, type: attrOf(e.open, 'w:type') ?? 'default', id });
        }
        inner = removeElements(inner, `w:${kind}Reference`);
      }
      inner = stripRsid(removeElements(removeElements(inner, 'w:printerSettings'), 'w:sectPrChange'));
      if (relRefs(inner).length) warnings.push('양식 구역 설정의 알 수 없는 참조는 지웠습니다.');
      inner = inner.replace(/<[^<>]*\br:(?:id|embed|link)="[^"]*"[^<>]*\/>/g, '');
      const pgSz = /<w:pgSz\b[^>]*>/.exec(inner)?.[0] ?? '';
      const pgMar = /<w:pgMar\b[^>]*>/.exec(inner)?.[0] ?? '';
      const cols = /<w:cols\b[^>]*>/.exec(inner)?.[0] ?? '';
      pageW = num(attrOf(pgSz, 'w:w'), A4.w);
      pageH = num(attrOf(pgSz, 'w:h'), A4.h);
      land = attrOf(pgSz, 'w:orient') === 'landscape' || pageW > pageH;
      const side = num(attrOf(pgMar, 'w:left'), 0) + num(attrOf(pgMar, 'w:right'), 0) + num(attrOf(pgMar, 'w:gutter'), 0);
      usable = pageW - side;
      const n = num(attrOf(cols, 'w:num'), 1);
      if (n > 1) usable = Math.floor((usable - num(attrOf(cols, 'w:space'), 0) * (n - 1)) / n);
      if (usable < 1000) usable = Math.max(1000, pageW - 2268);
      sectRest = inner;
    }
  }

  // 머리말·꼬리말 — 그림 관계만 허용(바깥 링크·다른 부품을 가리키면 그 부품을 통째로 뺀다)
  const settings = text(partOf('settings', 'word/settings.xml')) ?? '';
  const evenAndOdd = tagAt(settings, 'w:evenAndOddHeaders', 0) >= 0 && !/<w:evenAndOddHeaders\b[^>]*w:val="(false|0|off)"/.test(settings);
  const parts: DocxTemplatePart[] = [];
  let dropped = 0;
  let mediaNo = 0;
  for (const ref of refs) {
    if (ref.type === 'even' && !evenAndOdd) continue;
    const rel = docRels.find((x) => x.id === ref.id && !x.external);
    if (!rel) continue;
    const path = resolve('word', rel.target);
    let xml = text(path);
    if (xml === null) continue;
    xml = stripRsid(removeElements(xml, 'w:dataBinding'));
    const dir = path.slice(0, path.lastIndexOf('/'));
    const file = path.slice(path.lastIndexOf('/') + 1);
    const prels = relsOf(text(`${dir}/_rels/${file}.rels`));
    const known = new Set(prels.map((x) => x.id));
    const okRels = prels.every((x) => !x.external && x.type === 'image' && z.parts.has(resolve(dir, x.target)));
    if (!okRels || relRefs(xml).some((id) => !known.has(id))) {
      dropped++;
      continue;
    }
    const media = new Map<string, Uint8Array>();
    const relXml = prels.length
      ? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        prels
          .map((x) => {
            const src = resolve(dir, x.target);
            const ext = src.slice(src.lastIndexOf('.') + 1).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
            const name = `media/tpl${++mediaNo}.${ext}`;
            media.set(`word/${name}`, z.parts.get(src)!);
            return `<Relationship Id="${x.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${name}"/>`;
          })
          .join('') +
        '</Relationships>'
      : null;
    parts.push({ kind: ref.kind, type: ref.type, xml, rels: relXml, media });
  }
  if (dropped) warnings.push(`양식 머리말·꼬리말 ${dropped}개는 바깥 링크나 그림 아닌 참조가 있어 넣지 않았습니다.`);

  return {
    ok: true,
    tpl: {
      styles,
      styleIds,
      defaultPara,
      headings,
      numbering,
      theme,
      fontTable,
      sectRest,
      pageW,
      pageH,
      land,
      usable,
      parts,
      evenAndOdd: evenAndOdd && parts.some((p) => p.type === 'even'),
      warnings,
    },
  };
}

/** 양식 numbering 에 우리 글머리(abstractNum + num)를 겹치지 않는 번호로 덧붙인다. 반환 = [numbering xml, 우리 numId] */
export function appendBullet(numbering: string, abstractBody: string): [string, number] {
  let maxA = -1;
  let maxN = 0;
  for (const m of numbering.matchAll(/w:abstractNumId(?:\s+w:val)?="(\d+)"/g)) maxA = Math.max(maxA, Number(m[1]));
  for (const e of elements(numbering, 'w:num')) maxN = Math.max(maxN, Number(attrOf(e.open, 'w:numId') ?? 0));
  const a = maxA + 1;
  const n = maxN + 1;
  const abs = `<w:abstractNum w:abstractNumId="${a}">${abstractBody}</w:abstractNum>`;
  const numEl = `<w:num w:numId="${n}"><w:abstractNumId w:val="${a}"/></w:num>`;
  const firstNum = tagAt(numbering, 'w:num', 0);
  const close = numbering.lastIndexOf('</w:numbering>');
  if (close < 0) return [numbering, n];
  let out = firstNum >= 0 ? numbering.slice(0, firstNum) + abs + numbering.slice(firstNum) : numbering.slice(0, close) + abs + numbering.slice(close);
  const close2 = out.lastIndexOf('</w:numbering>');
  out = out.slice(0, close2) + numEl + out.slice(close2);
  return [out, n];
}
