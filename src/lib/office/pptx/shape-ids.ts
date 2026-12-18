// 장(slide) 안 도형 번호(cNvPr id) 겹침 바로잡기 — #428 5번.
//
// pptxgenjs 4.0.1 은 표(graphicFrame)의 번호를 `표 순번 × 장 번호 + 1` 로 매기고, 글상자·도형은 `순서 + 2` 로 매긴다.
// 두 방식이 서로 모르고 매겨서 같은 장의 표와 도형이 같은 번호를 갖는 일이 잦다(예: 2장 제목 3 · 표 3).
// 같은 장 안 번호가 겹치면 PowerPoint 가 「복구」 안내를 띄울 수 있다(ECMA-376 은 장 안 고유를 요구).
// 여기서는 쓴 뒤 장 XML 만 열어, 겹친 번호 가운데 표(graphicFrame) 쪽 — 없으면 뒤에 나온 쪽 — 을 그 장에서 쓰지 않은 번호로 바꾼다.
// 겹침이 없는 덱은 바이트를 그대로 돌려준다. 장 XML 밖(노트·레이아웃·미디어)은 건드리지 않는다.
import JSZip from 'jszip';

const CNVPR = /<p:cNvPr\b[^>]*?\bid="(\d+)"/g;

/** 장 XML 하나의 겹친 번호를 고친 글과 바꾼 수. 겹침이 없으면 changed 0 */
export function dedupeSlideShapeIds(xml: string): { xml: string; changed: number } {
  const hits = [...xml.matchAll(CNVPR)].map((m) => {
    const at = m.index!;
    // 바로 앞 여는 태그가 nvGraphicFramePr 이면 표·그래프 틀이다
    const frame = /<p:nvGraphicFramePr>\s*$/.test(xml.slice(Math.max(0, at - 40), at));
    return { at, len: m[0].length, id: Number(m[1]), frame };
  });
  const byId = new Map<number, typeof hits>();
  for (const h of hits) byId.set(h.id, [...(byId.get(h.id) ?? []), h]);
  const dupGroups = [...byId.values()].filter((g) => g.length > 1);
  if (!dupGroups.length) return { xml, changed: 0 };

  let next = Math.max(...hits.map((h) => h.id)) + 1;
  const renumber = new Map<number, number>(); // 글 위치 → 새 번호
  for (const g of dupGroups) {
    // 하나만 남긴다: 표가 아닌 첫 도형(없으면 첫 것). 나머지는 새 번호
    const keep = g.find((h) => !h.frame) ?? g[0];
    for (const h of g) if (h !== keep) renumber.set(h.at, next++);
  }
  let out = '';
  let last = 0;
  for (const h of hits) {
    const id = renumber.get(h.at);
    if (id === undefined) continue;
    const tag = xml.slice(h.at, h.at + h.len);
    out += xml.slice(last, h.at) + tag.replace(/\bid="\d+"$/, `id="${id}"`);
    last = h.at + h.len;
  }
  out += xml.slice(last);
  return { xml: out, changed: renumber.size };
}

/** pptx 바이트의 모든 장에서 겹친 도형 번호를 고친다. 고칠 것이 없으면 받은 바이트 그대로 */
export async function dedupeShapeIds(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  let changed = 0;
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))) {
    const x = await zip.file(name)!.async('string');
    const r = dedupeSlideShapeIds(x);
    if (r.changed) {
      zip.file(name, r.xml);
      changed += r.changed;
    }
  }
  if (!changed) return bytes;
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** pptxgenjs 덱을 써서 겹친 도형 번호를 고친 바이트로 돌려준다 — 덱 생성기 공용 출구 */
export async function writeDeck(pptx: { write(o: { outputType: 'arraybuffer' }): Promise<unknown> }): Promise<Uint8Array> {
  const out = await pptx.write({ outputType: 'arraybuffer' });
  return dedupeShapeIds(new Uint8Array(out as ArrayBuffer));
}
