// ExcelJS 판독용 사본의 메모(주석) 부품 경로 맞추기 — 원본은 건드리지 않는다(#428 4번).
//
// ExcelJS 4.4 는 메모 부품을 `xl/commentsN.xml`, 그 그림 부품을 `xl/drawings/vmlDrawingN.vml` 이라는 이름으로만 읽고,
// 시트 관계(Target) 문자열이 정확히 `../commentsN.xml`·`../drawings/vmlDrawingN.vml` 일 때만 이어 붙인다.
// openpyxl 등은 `/xl/comments/comment1.xml` 처럼 다른 위치·절대 경로로 쓰므로 ExcelJS 가 메모를 못 찾고
// 「Cannot read properties of undefined (reading 'comments')」로 문서 전체를 열지 못했다.
// 여기서는 ExcelJS 에 넘기는 사본에서만 그 부품을 ExcelJS 가 아는 이름으로 옮기고 관계 Target 을 고친다.
// 출력(채우기·고치기)은 원본 부품(raw)을 바탕으로 하므로 메모는 원래 자리·내용 그대로 남는다.

const utf8 = new TextDecoder('utf-8');
const enc = new TextEncoder();

const REL_COMMENTS = /\/relationships\/comments$/;
const REL_VML = /\/relationships\/vmlDrawing$/;

/** 관계 파일 경로 + Target → zip 안 부품 경로(앞 / 없음). 해석 못 하면 null */
export function resolveRelTarget(relsPath: string, target: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null; // 외부 URL
  const clean = target.split('#')[0];
  if (clean.startsWith('/')) return clean.slice(1);
  // xl/worksheets/_rels/sheet1.xml.rels → 기준 폴더 xl/worksheets/
  const base = relsPath.replace(/_rels\/[^/]+\.rels$/, '').split('/').filter(Boolean);
  for (const seg of clean.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!base.length) return null;
      base.pop();
    } else base.push(seg);
  }
  return base.join('/');
}

export interface ExcelJsCompat {
  /** ExcelJS 사본에 새로 넣을 부품(이름 → 바이트). 관계 파일 고친 본도 여기 든다 */
  put: Map<string, Uint8Array>;
}

/**
 * 시트 관계 중 메모·VML 을 ExcelJS 가 아는 이름으로 옮길 계획을 만든다. 옮길 것이 없으면 put 이 비어 있다.
 * parts 는 판독용 사본(접두·BOM 제거본)이어도 원본이어도 된다 — 관계·메모 부품은 접두 정규화와 무관하다.
 */
export function planExcelJsCompat(parts: Map<string, Uint8Array>): ExcelJsCompat {
  const put = new Map<string, Uint8Array>();
  const taken = new Set(parts.keys());
  const fresh = (make: (n: number) => string) => {
    for (let n = 1; ; n++) {
      const name = make(n);
      if (!taken.has(name)) {
        taken.add(name);
        return name;
      }
    }
  };
  const relsFiles = [...parts.keys()].filter((k) => /^xl\/worksheets\/_rels\/[^/]+\.xml\.rels$/.test(k)).sort();
  for (const relsPath of relsFiles) {
    const xml = utf8.decode(parts.get(relsPath)!);
    let changed = false;
    const out = xml.replace(/<Relationship\b[^>]*\/?>/g, (tag) => {
      const type = /\bType\s*=\s*"([^"]*)"/.exec(tag)?.[1] ?? '';
      const targetM = /\bTarget\s*=\s*"([^"]*)"/.exec(tag);
      if (!targetM || /\bTargetMode\s*=\s*"External"/i.test(tag)) return tag;
      const isComments = REL_COMMENTS.test(type);
      const isVml = REL_VML.test(type);
      if (!isComments && !isVml) return tag;
      const target = targetM[1];
      const ok = isComments ? /^\.\.\/comments\d+\.xml$/ : /^\.\.\/drawings\/vmlDrawing\d+\.vml$/;
      if (ok.test(target)) return tag;
      const from = resolveRelTarget(relsPath, target);
      const bytes = from ? (put.get(from) ?? parts.get(from)) : undefined;
      if (!from || !bytes) return tag; // 부품이 없으면 손대지 않는다(ExcelJS 판단에 맡김)
      const already = isComments ? /^xl\/(comments\d+)\.xml$/.exec(from) : /^xl\/drawings\/(vmlDrawing\d+)\.vml$/.exec(from);
      const dest = already ? from : fresh(isComments ? (n) => `xl/comments${n}.xml` : (n) => `xl/drawings/vmlDrawing${n}.vml`);
      if (dest !== from) put.set(dest, bytes);
      const newTarget = isComments ? `../${dest.slice(3)}` : `../drawings/${dest.slice('xl/drawings/'.length)}`;
      changed = true;
      return tag.replace(targetM[0], `Target="${newTarget}"`);
    });
    if (changed) put.set(relsPath, enc.encode(out));
  }
  return { put };
}
