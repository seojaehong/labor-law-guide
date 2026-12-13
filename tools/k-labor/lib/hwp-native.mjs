// hwp(HWP 5.x)를 형식 변환 없이 바로 고친다 — 글자색 바꾸기와 찾아 바꾸기.
//   hwp→hwpx→hwp 왕복은 쪽 수가 늘고 문서 요약정보가 바뀐다(개선 필요사항 20: 67쪽 → 68쪽).
//   여기서는 OLE2(CFB) 저장소를 열어 고쳐야 하는 흐름(DocInfo·BodyText/SectionN·PrvText)만 바꾸고,
//   나머지 흐름(요약정보·그림·스크립트 등)은 바이트 그대로 다시 담는다.
// ★ 글자색 = DocInfo 의 글자 모양(HWPTAG_CHAR_SHAPE) 안 글자색 4바이트만 바꾼다.
// ★ 찾아 바꾸기 = 문단 글자(PARA_TEXT)에서 조종 문자와 글자 모양 경계 사이 조각 안에서만 바꾸고,
//   글자 수(PARA_HEADER)·글자 모양 위치·줄 정보 위치·영역 표시 위치를 그만큼 옮긴다.
//   글자 수가 바뀐 문단의 줄 나눔은 한글이 열 때 다시 잡는다고 보지 않는다 — warnings 로 알린다.
// ★ 못 하는 문서(암호·배포용·DRM·전자서명·읽을 수 없는 기록)는 NativeUnsupported 를 던진다. 부르는 쪽이 대체 경로를 고른다.
// 근거: 한글과컴퓨터 「한글 문서 파일 구조 5.0」(공개 문서) 레코드·글자 모양 배치. 다른 라이브러리는 쓰지 않는다.
import zlib from 'node:zlib';
import { hasExpectedCounts, planReplacements } from './replace-counts.mjs';

export class NativeUnsupported extends Error {}

// ── OLE2(CFB) 읽기·쓰기 — 디렉터리 항목(이름·나무 연결·시각)은 그대로 두고 흐름 배치만 새로 한다

const FREESECT = 0xffffffff;
const ENDOFCHAIN = 0xfffffffe;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;
const NOSTREAM = 0xffffffff;
const SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** CFB 를 연다. 돌려줌 { entries:[{raw(128B 사본), name, type, path}], streams: Map(path → Uint8Array) } */
export function readCfb(u8) {
  if (!SIG.every((b, i) => u8[i] === b)) throw new NativeUnsupported('OLE2 문서가 아닙니다');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const u32 = (o) => dv.getUint32(o, true);
  const ssz = 1 << dv.getUint16(0x1e, true);
  const msz = 1 << dv.getUint16(0x20, true);
  const cutoff = u32(0x38);
  const nSect = Math.ceil((u8.length - ssz) / ssz);
  const sect = (i) => {
    if (i >= nSect) throw new NativeUnsupported('저장소 구획 번호가 파일 밖을 가리킵니다');
    return u8.subarray((i + 1) * ssz, (i + 2) * ssz);
  };
  // DIFAT → FAT 구획 목록
  const fatSects = [];
  for (let i = 0; i < 109; i++) { const s = u32(0x4c + i * 4); if (s < DIFSECT) fatSects.push(s); }
  let dif = u32(0x44);
  for (let guard = 0; dif < DIFSECT; guard++) {
    if (guard > nSect) throw new NativeUnsupported('DIFAT 사슬이 돕니다');
    const b = sect(dif);
    const bv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let i = 0; i < ssz / 4 - 1; i++) { const s = bv.getUint32(i * 4, true); if (s < DIFSECT) fatSects.push(s); }
    dif = bv.getUint32(ssz - 4, true);
  }
  const fat = [];
  for (const s of fatSects) { const b = sect(s); const bv = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let i = 0; i < ssz / 4; i++) fat.push(bv.getUint32(i * 4, true)); }
  const chain = (start, table) => {
    const out = [];
    for (let s = start; s < DIFSECT; s = table[s]) {
      if (out.length > table.length || s >= table.length) throw new NativeUnsupported('구획 사슬이 깨졌습니다');
      out.push(s);
    }
    return out;
  };
  const readChain = (start) => { const c = chain(start, fat); const out = new Uint8Array(c.length * ssz); c.forEach((s, i) => out.set(sect(s), i * ssz)); return out; };
  const dir = readChain(u32(0x30));
  const entries = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const raw = dir.slice(o, o + 128);
    const ev = new DataView(raw.buffer);
    const nlen = ev.getUint16(64, true);
    const name = nlen >= 2 ? String.fromCharCode(...new Uint16Array(raw.buffer.slice(0, Math.min(64, nlen - 2)))) : '';
    entries.push({ raw, name, type: raw[66], left: ev.getUint32(68, true), right: ev.getUint32(72, true), child: ev.getUint32(76, true), start: ev.getUint32(116, true), size: ev.getUint32(120, true) });
  }
  if (!entries.length || entries[0].type !== 5) throw new NativeUnsupported('저장소 뿌리 항목이 없습니다');
  // 작은 흐름(mini)
  const mini = entries[0].start < DIFSECT ? readChain(entries[0].start) : new Uint8Array(0);
  const mfat = [];
  if (u32(0x3c) < DIFSECT) { const b = readChain(u32(0x3c)); const bv = new DataView(b.buffer); for (let i = 0; i < b.length / 4; i++) mfat.push(bv.getUint32(i * 4, true)); }
  const readStream = (e) => {
    if (e.size === 0) return new Uint8Array(0);
    if (e.size < cutoff) {
      const c = chain(e.start, mfat);
      const out = new Uint8Array(c.length * msz);
      c.forEach((s, i) => { if ((s + 1) * msz > mini.length) throw new NativeUnsupported('작은 흐름이 저장소 밖을 가리킵니다'); out.set(mini.subarray(s * msz, (s + 1) * msz), i * msz); });
      return out.slice(0, e.size);
    }
    return readChain(e.start).slice(0, e.size);
  };
  // 경로 — 나무(left·right 형제, child 자식)를 따라 이름을 잇는다
  const streams = new Map();
  const seen = new Set();
  const walk = (id, prefix) => {
    if (id === NOSTREAM || id >= entries.length || seen.has(id)) return;
    seen.add(id);
    const e = entries[id];
    walk(e.left, prefix);
    walk(e.right, prefix);
    e.path = prefix + e.name;
    if (e.type === 2) streams.set(e.path, readStream(e));
    if (e.type === 1) walk(e.child, `${e.path}/`);
  };
  walk(entries[0].child, '');
  return { entries, streams };
}

/** readCfb 결과를 다시 쓴다(v3, 512바이트 구획). streams 에서 바뀐 흐름만 새 바이트로 준다. 같은 입력이면 같은 바이트 */
export function writeCfb({ entries, streams }) {
  const SSZ = 512;
  const MSZ = 64;
  const CUT = 4096;
  const ents = entries.map((e) => ({ ...e, raw: e.raw.slice() }));
  const data = ents.map((e) => (e.type === 2 ? streams.get(e.path) ?? new Uint8Array(0) : null));
  const small = [];
  const big = [];
  data.forEach((d, i) => { if (d && d.length) (d.length < CUT ? small : big).push(i); });
  let miniSectors = 0;
  const miniStart = new Map();
  for (const i of small) { miniStart.set(i, miniSectors); miniSectors += Math.ceil(data[i].length / MSZ); }
  const miniBytes = miniSectors * MSZ;
  const nMiniStream = Math.ceil(miniBytes / SSZ);
  const nMiniFat = Math.ceil(miniSectors / (SSZ / 4));
  const nDir = Math.ceil(ents.length / 4);
  const nBig = big.reduce((a, i) => a + Math.ceil(data[i].length / SSZ), 0);
  const base = nMiniFat + nDir + nMiniStream + nBig;
  let nFat = 1;
  let nDif = 0;
  for (;;) {
    nDif = nFat > 109 ? Math.ceil((nFat - 109) / (SSZ / 4 - 1)) : 0;
    if (nFat * (SSZ / 4) >= base + nFat + nDif) break;
    nFat++;
  }
  const total = nFat + nDif + base;
  const fat = new Uint32Array(nFat * (SSZ / 4)).fill(FREESECT);
  let at = 0;
  const run = (n) => { const s = at; for (let k = 0; k < n; k++) fat[at + k] = k === n - 1 ? ENDOFCHAIN : at + k + 1; at += n; return n ? s : ENDOFCHAIN; };
  for (let k = 0; k < nFat; k++) fat[at++] = FATSECT;
  const difStart = at;
  for (let k = 0; k < nDif; k++) fat[at++] = DIFSECT;
  const miniFatStart = run(nMiniFat);
  const dirStart = run(nDir);
  const miniStreamStart = run(nMiniStream);
  const bigStart = new Map();
  for (const i of big) bigStart.set(i, run(Math.ceil(data[i].length / SSZ)));
  if (at !== total) throw new Error('저장소 배치 계산이 어긋났습니다');
  const out = new Uint8Array((total + 1) * SSZ);
  const ov = new DataView(out.buffer);
  const sectOff = (s) => (s + 1) * SSZ;
  // 머리
  out.set(SIG, 0);
  ov.setUint16(0x18, 0x3e, true);
  ov.setUint16(0x1a, 3, true);
  ov.setUint16(0x1c, 0xfffe, true);
  ov.setUint16(0x1e, 9, true);
  ov.setUint16(0x20, 6, true);
  ov.setUint32(0x2c, nFat, true);
  ov.setUint32(0x30, dirStart, true);
  ov.setUint32(0x38, CUT, true);
  ov.setUint32(0x3c, nMiniFat ? miniFatStart : ENDOFCHAIN, true);
  ov.setUint32(0x40, nMiniFat, true);
  ov.setUint32(0x44, nDif ? difStart : ENDOFCHAIN, true);
  ov.setUint32(0x48, nDif, true);
  for (let k = 0; k < 109; k++) ov.setUint32(0x4c + k * 4, k < nFat ? k : FREESECT, true);
  // DIFAT 구획 — 110번째 FAT 구획부터
  for (let d = 0; d < nDif; d++) {
    const o = sectOff(difStart + d);
    for (let k = 0; k < SSZ / 4 - 1; k++) { const f = 109 + d * (SSZ / 4 - 1) + k; ov.setUint32(o + k * 4, f < nFat ? f : FREESECT, true); }
    ov.setUint32(o + SSZ - 4, d === nDif - 1 ? ENDOFCHAIN : difStart + d + 1, true);
  }
  // FAT
  for (let k = 0; k < fat.length; k++) ov.setUint32(sectOff(Math.floor(k / (SSZ / 4))) + (k % (SSZ / 4)) * 4, fat[k], true);
  // 작은 FAT·작은 흐름
  const mfat = new Uint32Array(nMiniFat * (SSZ / 4)).fill(FREESECT);
  for (const i of small) {
    const s = miniStart.get(i);
    const n = Math.ceil(data[i].length / MSZ);
    for (let k = 0; k < n; k++) mfat[s + k] = k === n - 1 ? ENDOFCHAIN : s + k + 1;
    const base0 = sectOff(miniStreamStart);
    // 작은 흐름은 이어진 구획에 놓았으니 바로 이어 쓴다
    out.set(data[i], base0 + s * MSZ);
  }
  for (let k = 0; k < mfat.length; k++) ov.setUint32(sectOff(miniFatStart) + k * 4, mfat[k], true);
  for (const i of big) out.set(data[i], sectOff(bigStart.get(i)));
  // 디렉터리 — 원래 128바이트에서 시작 구획·크기만 바꾼다
  ents.forEach((e, i) => {
    const ev = new DataView(e.raw.buffer);
    if (i === 0) { ev.setUint32(116, nMiniStream ? miniStreamStart : ENDOFCHAIN, true); ev.setUint32(120, miniBytes, true); }
    else if (e.type === 2) {
      const d = data[i];
      ev.setUint32(116, !d.length ? ENDOFCHAIN : d.length < CUT ? miniStart.get(i) : bigStart.get(i), true);
      ev.setUint32(120, d.length, true);
    }
    ev.setUint32(124, 0, true);
    out.set(e.raw, sectOff(dirStart) + i * 128);
  });
  for (let i = ents.length; i < nDir * 4; i++) {
    const o = sectOff(dirStart) + i * 128;
    ov.setUint32(o + 68, NOSTREAM, true);
    ov.setUint32(o + 72, NOSTREAM, true);
    ov.setUint32(o + 76, NOSTREAM, true);
  }
  return out;
}

// ── HWP 기록(레코드)

const TAG = { CHAR_SHAPE: 21, PARA_HEADER: 66, PARA_TEXT: 67, PARA_CHAR_SHAPE: 68, PARA_LINE_SEG: 69, PARA_RANGE_TAG: 70 };
const FLAG = { compressed: 1, password: 2, distribution: 4, drm: 16, signature: 128, certEncrypt: 256 };

export function parseRecords(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const out = [];
  let p = 0;
  while (p < u8.length) {
    if (p + 4 > u8.length) throw new NativeUnsupported('기록 머리가 잘렸습니다');
    const h = dv.getUint32(p, true);
    p += 4;
    let size = h >>> 20;
    const ext = size === 0xfff;
    if (ext) { if (p + 4 > u8.length) throw new NativeUnsupported('기록 크기가 잘렸습니다'); size = dv.getUint32(p, true); p += 4; }
    if (p + size > u8.length) throw new NativeUnsupported('기록 내용이 잘렸습니다');
    out.push({ tag: h & 0x3ff, level: (h >>> 10) & 0x3ff, ext, data: u8.subarray(p, p + size) });
    p += size;
  }
  return out;
}

export function serializeRecords(recs) {
  const len = recs.reduce((a, r) => a + 4 + (r.ext || r.data.length >= 0xfff ? 4 : 0) + r.data.length, 0);
  const out = new Uint8Array(len);
  const dv = new DataView(out.buffer);
  let p = 0;
  for (const r of recs) {
    const ext = r.ext || r.data.length >= 0xfff;
    dv.setUint32(p, (r.tag & 0x3ff) | ((r.level & 0x3ff) << 10) | ((ext ? 0xfff : r.data.length) << 20), true);
    p += 4;
    if (ext) { dv.setUint32(p, r.data.length, true); p += 4; }
    out.set(r.data, p);
    p += r.data.length;
  }
  return out;
}

const inflate = (b) => { try { return new Uint8Array(zlib.inflateRawSync(b)); } catch { throw new NativeUnsupported('압축된 흐름을 풀지 못했습니다'); } };
const deflate = (b) => new Uint8Array(zlib.deflateRawSync(b, { level: 9 }));

// 조종 문자 크기(WCHAR 수) — 1: 0·10·13·24~31, 그 밖의 0~31 은 8(인라인·확장 조종)
const ctrlSize = (c) => (c === 0 || c === 10 || c === 13 || c >= 24 ? 1 : 8);

/** 문단 하나 — 기록 번호들 */
function paragraphs(recs) {
  const out = [];
  for (let i = 0; i < recs.length; i++) {
    if (recs[i].tag !== TAG.PARA_HEADER) continue;
    const lv = recs[i].level;
    const p = { head: i };
    for (let j = i + 1; j < recs.length && recs[j].level > lv; j++) {
      if (recs[j].level !== lv + 1) continue;
      if (recs[j].tag === TAG.PARA_TEXT) p.text = j;
      else if (recs[j].tag === TAG.PARA_CHAR_SHAPE) p.cs = j;
      else if (recs[j].tag === TAG.PARA_LINE_SEG) p.ls = j;
      else if (recs[j].tag === TAG.PARA_RANGE_TAG) p.rt = j;
    }
    out.push(p);
  }
  return out;
}

const u16s = (d) => { const a = new Uint16Array(d.length >> 1); const v = new DataView(d.buffer, d.byteOffset, d.byteLength); for (let i = 0; i < a.length; i++) a[i] = v.getUint16(i * 2, true); return a; };
const fromU16 = (a) => { const o = new Uint8Array(a.length * 2); const v = new DataView(o.buffer); a.forEach((c, i) => v.setUint16(i * 2, c, true)); return o; };
const str = (a) => { let s = ''; for (let i = 0; i < a.length; i += 4096) s += String.fromCharCode(...a.subarray(i, i + 4096)); return s; };
const countOf = (s, f) => { let n = 0; for (let i = s.indexOf(f); i >= 0; i = s.indexOf(f, i + f.length)) n++; return n; };

/** 문단 글자를 글자 조각(조종 문자·글자 모양 경계 사이)으로 자른다 */
function segmentsOf(chars, bounds) {
  const segs = [];
  let s = -1;
  for (let i = 0; i < chars.length;) {
    const c = chars[i];
    if (c < 32) { if (s >= 0) segs.push([s, i]); s = -1; i += ctrlSize(c); continue; }
    if (s >= 0 && bounds.has(i)) { segs.push([s, i]); s = -1; }
    if (s < 0) s = i;
    i++;
  }
  if (s >= 0) segs.push([s, chars.length]);
  return segs;
}

/** 바뀐 조각들로 옛 위치 → 새 위치 */
function mapper(changes) {
  return (p) => {
    let off = 0;
    for (const c of changes) {
      const oldLen = c.end - c.start;
      if (p >= c.end) { off += c.newLen - oldLen; continue; }
      if (p > c.start) return c.start + off + Math.min(c.newLen, Math.round(((p - c.start) * c.newLen) / oldLen));
      break;
    }
    return p + off;
  };
}

function patchU32s(rec, stride, fields, map) {
  const d = rec.data.slice();
  const v = new DataView(d.buffer);
  for (let o = 0; o + stride <= d.length; o += stride) for (const f of fields) v.setUint32(o + f, map(v.getUint32(o + f, true)), true);
  rec.data = d;
}

function paragraphRuns(recs, p) {
  const chars = u16s(recs[p.text].data);
  const csd = p.cs !== undefined ? recs[p.cs].data : new Uint8Array(0);
  const csv = new DataView(csd.buffer, csd.byteOffset, csd.byteLength);
  const bounds = new Set();
  for (let o = 0; o + 8 <= csd.length; o += 8) bounds.add(csv.getUint32(o, true));
  const segs = segmentsOf(chars, bounds);
  return { chars, segs };
}

function checkedHwpReplacements(sections, replacements) {
  const groups = [];
  for (const recs of sections) {
    for (const p of paragraphs(recs)) {
      if (p.text === undefined) continue;
      const { chars, segs } = paragraphRuns(recs, p);
      let runs;
      let end;
      for (const [a, b] of segs) {
        // Formatting boundaries are transparent, control characters are not.
        if (end !== a) {
          runs = [];
          groups.push({ runs });
        }
        runs.push({ text: str(chars.subarray(a, b)) });
        end = b;
      }
    }
  }
  return planReplacements(groups, replacements);
}

/** 흐름 하나(풀린 기록)의 찾아 바꾸기. 돌려줌 { recs, counts[], before:[], after:[], joined, lenChanged } */
function replaceInRecords(recs, replacements) {
  const counts = replacements.map(() => 0);
  const before = [];
  const after = [];
  const joined = [];
  let lenChanged = 0;
  for (const p of paragraphs(recs)) {
    if (p.text === undefined) continue;
    const { chars, segs } = paragraphRuns(recs, p);
    const changes = [];
    const newSegs = [];
    for (const [a, b] of segs) {
      const t = str(chars.subarray(a, b));
      let s = t;
      replacements.forEach((r, i) => { const c = countOf(s, r.find); if (c) { counts[i] += c; s = s.split(r.find).join(r.replace ?? ''); } });
      before.push(t);
      after.push(s);
      newSegs.push(s);
      if (s !== t) changes.push({ start: a, end: b, newLen: s.length, text: s });
    }
    joined.push(newSegs.join(''));
    if (!changes.length) continue;
    // 새 글자 배열
    const parts = [];
    let last = 0;
    for (const c of changes) {
      parts.push(chars.subarray(last, c.start));
      const u = new Uint16Array(c.text.length);
      for (let i = 0; i < c.text.length; i++) u[i] = c.text.charCodeAt(i);
      parts.push(u);
      last = c.end;
    }
    parts.push(chars.subarray(last));
    const n = parts.reduce((a, x) => a + x.length, 0);
    const nc = new Uint16Array(n);
    let q = 0;
    for (const x of parts) { nc.set(x, q); q += x.length; }
    if (n !== chars.length) lenChanged++;
    const map = mapper(changes);
    recs[p.text] = { ...recs[p.text], data: fromU16(nc) };
    // 문단 머리 글자 수(맨 윗 비트는 표시)
    const hd = recs[p.head].data.slice();
    const hv = new DataView(hd.buffer);
    const old = hv.getUint32(0, true);
    if ((old & 0x7fffffff) !== chars.length) throw new NativeUnsupported('문단 글자 수가 기록과 맞지 않습니다');
    hv.setUint32(0, ((old & 0x80000000) | n) >>> 0, true);
    recs[p.head] = { ...recs[p.head], data: hd };
    if (p.cs !== undefined) { recs[p.cs] = { ...recs[p.cs] }; patchU32s(recs[p.cs], 8, [0], map); }
    if (p.ls !== undefined) { recs[p.ls] = { ...recs[p.ls] }; patchU32s(recs[p.ls], 36, [0], map); }
    if (p.rt !== undefined) { recs[p.rt] = { ...recs[p.rt] }; patchU32s(recs[p.rt], 12, [0, 4], map); }
  }
  return { recs, counts, before, after, joined, lenChanged };
}

const hex6 = (c) => String(c).replace(/^#/, '').toUpperCase();

/**
 * hwp 를 바로 고친다. replacements: [{find, replace}], recolor: {from:[#RRGGBB], to, allNonBlack}
 * 돌려줌 { bytes, counts, crossRun, recolored, textBefore, textAfter, changedStreams[], warnings[] }
 * @param {Uint8Array} bytes
 * @param {import('./replace-counts.mjs').EditOptions} [options]
 */
export function editHwpNative(bytes, { replacements = [], recolor } = {}) {
  for (const r of replacements) {
    if (!r.find) throw new Error('찾을 글자가 비었습니다');
    if ([...r.find, ...(r.replace ?? '')].some((ch) => ch.charCodeAt(0) < 32)) throw new Error(`찾을·바꿀 글자에 줄바꿈·탭 같은 조종 문자를 넣을 수 없습니다: ${r.find}`);
  }
  const cfb = readCfb(bytes);
  const fh = cfb.streams.get('FileHeader');
  if (!fh || fh.length < 40 || String.fromCharCode(...fh.subarray(0, 17)) !== 'HWP Document File') throw new NativeUnsupported('HWP 5.x 머리가 아닙니다');
  const flags = new DataView(fh.buffer, fh.byteOffset).getUint32(36, true);
  if (flags & FLAG.password) throw new NativeUnsupported('암호가 걸린 문서입니다');
  if (flags & FLAG.distribution) throw new NativeUnsupported('배포용 문서입니다');
  if (flags & (FLAG.drm | FLAG.certEncrypt)) throw new NativeUnsupported('보안(DRM·인증서 암호) 문서입니다');
  if (flags & FLAG.signature) throw new NativeUnsupported('전자 서명된 문서라 고치면 서명이 깨집니다');
  const compressed = !!(flags & FLAG.compressed);
  const unpack = (b) => (compressed ? inflate(b) : b);
  const pack = (b) => (compressed ? deflate(b) : b);
  const warnings = [];
  const changed = [];

  // 찾아 바꾸기 — 본문 구역마다
  const counts = replacements.map(() => 0);
  const before = [];
  const after = [];
  const joined = [];
  let lenChanged = 0;
  const sections = [...cfb.streams.keys()].filter((k) => /^BodyText\/Section\d+$/.test(k)).sort((a, b) => Number(a.slice(16)) - Number(b.slice(16)));
  if (!sections.length) throw new NativeUnsupported('본문(BodyText) 흐름이 없습니다');
  const records = name => parseRecords(unpack(cfb.streams.get(name)));
  const checked = hasExpectedCounts(replacements) ? new Map(sections.map(name => [name, records(name)])) : null;
  const plan = checked && checkedHwpReplacements(checked.values(), replacements);
  if (replacements.length) {
    for (const name of sections) {
      const recs = checked?.get(name) ?? records(name);
      const r = replaceInRecords(recs, replacements);
      r.counts.forEach((c, i) => { counts[i] += c; });
      before.push(...r.before);
      after.push(...r.after);
      joined.push(r.joined.join('\n'));
      lenChanged += r.lenChanged;
      if (r.counts.some((c) => c > 0)) { cfb.streams.set(name, pack(serializeRecords(r.recs))); changed.push(name); }
    }
    // 미리보기 글(PrvText) — 옛 글자가 남지 않게 같은 바꾸기를 한다
    const prv = cfb.streams.get('PrvText');
    if (prv && prv.length >= 2 && counts.some((c) => c > 0)) {
      const t = str(u16s(prv));
      let s = t;
      for (const r of replacements) s = s.split(r.find).join(r.replace ?? '');
      if (s !== t) { const u = new Uint16Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); cfb.streams.set('PrvText', fromU16(u)); changed.push('PrvText'); }
    }
    if (counts.some((c) => c > 0) && cfb.streams.get('PrvImage')?.length) warnings.push('파일 탐색기용 미리보기 그림(PrvImage)은 고치기 전 모습 그대로입니다. 한글에서 한 번 저장하면 새로 만들어집니다.');
    if (lenChanged) warnings.push(`글자 수가 바뀐 문단 ${lenChanged}개는 줄 나눔 위치만 옮겼습니다. 한글에서 열어 줄바꿈·쪽 나눔을 확인하세요.`);
  }
  const joinedAfter = joined.join('\n');
  const crossRun = plan?.crossRun ?? replacements
    .map((r) => ({ find: r.find, left: r.replace?.includes(r.find) ? 0 : countOf(joinedAfter, r.find) }))
    .filter((x) => x.left > 0);

  // 글자색 — DocInfo 의 글자 모양
  let recolored = null;
  if (recolor) {
    const want = new Set((recolor.from ?? []).map(hex6));
    const target = hex6(recolor.to ?? '#000000');
    recolored = {};
    const di = cfb.streams.get('DocInfo');
    if (!di) throw new NativeUnsupported('DocInfo 흐름이 없습니다');
    const recs = parseRecords(unpack(di));
    let n = 0;
    for (const r of recs) {
      if (r.tag !== TAG.CHAR_SHAPE) continue;
      if (r.data.length < 56) throw new NativeUnsupported('글자 모양 기록이 짧습니다');
      const d = r.data;
      const rgb = [d[52], d[53], d[54]].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase(); // COLORREF = RR GG BB 00
      if (rgb === target) continue;
      const hit = recolor.allNonBlack ? rgb !== '000000' && rgb !== 'FFFFFF' : want.has(rgb);
      if (!hit) continue;
      const nd = d.slice();
      nd[52] = parseInt(target.slice(0, 2), 16);
      nd[53] = parseInt(target.slice(2, 4), 16);
      nd[54] = parseInt(target.slice(4, 6), 16);
      r.data = nd;
      recolored[`#${rgb}`] = (recolored[`#${rgb}`] ?? 0) + 1;
      n++;
    }
    if (n) { cfb.streams.set('DocInfo', pack(serializeRecords(recs))); changed.push('DocInfo'); }
  }
  const out = changed.length ? writeCfb(cfb) : bytes;
  return {
    bytes: out,
    counts: plan?.counts ?? replacements.map((r, i) => ({ find: r.find, replaced: counts[i] })),
    crossRun,
    recolored,
    textBefore: before.join('\n'),
    textAfter: after.join('\n'),
    changedStreams: changed,
    warnings,
  };
}

/** 두 hwp 의 흐름 비교 — 바뀐·빠진·생긴 흐름 이름 */
export function diffHwpStreams(a, b) {
  const A = readCfb(a).streams;
  const B = readCfb(b).streams;
  const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
  return {
    changed: [...A.keys()].filter((k) => B.has(k) && !same(A.get(k), B.get(k))),
    removed: [...A.keys()].filter((k) => !B.has(k)),
    added: [...B.keys()].filter((k) => !A.has(k)),
  };
}
