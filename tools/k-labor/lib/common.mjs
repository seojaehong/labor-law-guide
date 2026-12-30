// 도구 묶음이 함께 쓰는 것 — 응답 만들기, 숫자만 남기기, 자산 경로, 새 파일 쓰기.
import { legacyLike, maskRrn, rrnMatches } from './rrn.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 묶은 뒤에는 dist/server.mjs 하나라 here = dist/ 다. 자산은 dist/assets/ 에 복사된다.
const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * 새 파일만 쓴다(flag 'wx'). 이미 있으면 쓰지 않고 false.
 * 있는지 먼저 보는 것만으로는 같은 이름으로 동시에 부른 두 호출이 둘 다 통과해 한쪽이 덮인다(261120 적대 검토).
 * 여러 파일을 쓰는 도구는 false 를 받으면 거기서 멈춘다 — 같은 순서로 쓰므로 첫 파일을 먼저 쓴 호출이 전부 쓰고,
 * 늦은 호출은 아무것도 쓰지 않은 채 거절된다. 덧붙이는 기록(.jsonl)은 이것을 쓰지 않는다.
 */
export function writeNew(file, bytes) {
  try {
    fs.writeFileSync(file, bytes, { flag: 'wx' });
    return true;
  } catch (e) {
    if (e?.code === 'EEXIST') return false;
    throw e;
  }
}

/** 서식·글꼴 경로. LLG_ROOT 를 주면 저장소의 public/ 에서, 아니면 패키지 안 dist/assets 에서 읽는다. */
export function assetPath(name) {
  const root = process.env.LLG_ROOT;
  if (root) {
    const pdfDir = /^(COMWEL|NPS|NHIS_EDI)_/.test(name) ? 'public/forms/mandate' : 'public/forms/nhis';
    const sub = name.endsWith('.pdf') ? pdfDir : 'public/fonts/llg-forms';
    return path.join(root, sub, name);
  }
  return path.join(here, 'assets', name);
}

export const mask = (s) => maskRrn(s);
const originalLike = new RegExp(legacyLike.source);
const digest = /\b[0-9a-f]{64}\b/gi;
export const looksLikeRrn = (s) => originalLike.test(s) || textHasRrn(s) || !rrnMatches(s, 'prose').next().done;
export function argsLookLikeRrn(a, { exemptDigests = true } = {}) {
  // Some tool groups originally inspected the entire JSON including digests.
  const json = JSON.stringify(a, (_, v) => typeof v === 'bigint' ? String(v) : v);
  const strip = s => exemptDigests ? s.replace(digest, '') : s;
  return originalLike.test(strip(json ?? '')) || valuesHaveRrn(a, s =>
    originalLike.test(strip(s)) || textHasRrn(s) || !rrnMatches(s, 'prose').next().done);
}

export function textHasRrn(s) {
  return !rrnMatches(s).next().done;
}
/** 글 속 주민번호 모양을 숫자 13자리로 — textHasRrn 과 같은 규칙·면제 */
export const rrnNumbers = (s, policy = 'document') => Array.from(rrnMatches(s, policy), m => m.digits);
/**
 * 고친 글(after)에 원래 글(before)보다 많이 나오는 번호가 있나 — 번호별 개수로 비교한다.
 * 원본에 이미 있던 번호는 막지 않고(서식·고객 문서를 고치는 도구), 편집으로 새로 생긴 번호만 잡는다(#336 G4 후속 261201).
 */
export function newRrnNumbers(before, after) {
  return countIncreased(before, after, 'legacyDocument') || countIncreased(before, after, 'document');
}
function countIncreased(before, after, policy) {
  const n = new Map();
  for (const { digits: x } of rrnMatches(before, policy)) n.set(x, (n.get(x) ?? 0) + 1);
  for (const { digits: x } of rrnMatches(after, policy)) {
    const c = n.get(x) ?? 0;
    if (c <= 0) return true;
    n.set(x, c - 1);
  }
  return false;
}
/**
 * 도구 입력 값을 하나씩(글·숫자·객체 키) textHasRrn 으로 본다. 64자 16진 해시는 뺀다.
 * Each key and value is scanned independently, before JSON escaping.
 */
export function valuesHaveRrn(v, check = textHasRrn) {
  if (typeof v === 'string') return check(v);
  if (typeof v === 'number' || typeof v === 'bigint') return check(String(v));
  if (Array.isArray(v)) return v.some(x => valuesHaveRrn(x, check));
  if (v && typeof v === 'object') return Object.entries(v).some(([k, x]) => check(k) || valuesHaveRrn(x, check));
  return false;
}
const xmlText = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
// 속성값 안의 「>」「/」 도 견디는 태그 속성 꼴
const ATTRS = `(?:\\s(?:[^>"'/]|"[^"]*"|'[^']*'|/(?!>))*)?`;
const BREAK = /^<(?:w:br|w:cr|hp:lineBreak|a:br)\b/;
/**
 * XML 의 문단별 글. 문단 열림·닫힘 태그 경계로 끊는다 — 한글(hwpx) 표 칸 문단은 바깥 문단 안에 중첩돼 쌍 맞추기가 어긋난다.
 * 줄바꿈 요소(w:br·w:cr·hp:lineBreak·파워포인트 a:br)는 「\n」으로 남긴다(explicit dashes can span a line break). 그 밖의 자식 요소(탭 등)는 지우고 잇는다.
 * Keep paragraph boundaries for the document scanner.
 */
export function paragraphTexts(xml, para, run) {
  // 문단 안에 표·글상자가 들어 있으면(문단 > 표 > 칸 > 문단) 바깥 문단의 표 앞 글과 표 뒤 글은 한 줄에 이어 그려진다 —
  // 문단 태그를 깊이로 따라가 바깥 문단 글을 잇는다(안쪽 문단은 따로 낸다, #338 G4 M3)
  const tok = new RegExp(`<(/?)${para}(${ATTRS})(/?)>|<${run}${ATTRS}>((?:(?!</?${para}[\\s/>])[\\s\\S])*?)</${run}>|<(?:w:br|w:cr|hp:lineBreak|a:br)\\b${ATTRS}/>`, 'g');
  const out = [];
  const stack = [];
  let cur = '';
  const emit = () => {
    if (cur.trim()) out.push(xmlText(cur));
  };
  for (const m of xml.matchAll(tok)) {
    if (m[1] !== undefined) {
      if (m[3] === '/') continue;
      if (m[1] === '') {
        stack.push(cur);
        cur = '';
      } else {
        emit();
        cur = stack.length ? stack.pop() : '';
      }
    } else if (m[4] === undefined) cur += BREAK.test(m[0]) ? '\n' : '';
    else cur += m[4].replace(/<(?:hp:lineBreak|w:br|w:cr|a:br)\b[^>]*\/>/g, '\n').replace(/<[^>]*>/g, '');
  }
  emit();
  while (stack.length) {
    cur = stack.pop();
    emit();
  }
  return out;
}
/** 문서(docx·hwpx·pptx 바이트)의 문단별 글(body)과 한글 미리보기 글(Preview/PrvText.txt, preview). docTexts 는 둘을 이은 목록 */
const DOC_PARTS = {
  // docx 머리말·꼬리말은 이름이 header1·footer1 만이 아니다 — 양식 바탕(D6)은 tplheader1·tplfooter2 로 넣는다(word/ 바로 아래 *header*·*footer* 전부)
  docx: [/^word\/(document|[A-Za-z0-9_]*(header|footer)\d*)\.xml$/, 'w:p', 'w:t'],
  hwpx: [/^Contents\/section\d+\.xml$/i, 'hp:p', 'hp:t'],
  // pptx — 장(표 칸 포함)과 발표자 메모, 그림·도형 대체 텍스트·이름(p:cNvPr 의 descr·title·name 속성 — 장에 안 보여도 파일에 남는다)
  pptx: [/^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/, 'a:p', 'a:t'],
};
const CNVPR = new RegExp(`<p:cNvPr(${ATTRS})/?>`, 'g');
const ALT_ATTR = /\s(?:descr|title|name)=(?:"([^"]*)"|'([^']*)')/g;
// 속성값 정규화(XML 1.0 §3.3.3) — 읽는 쪽은 속성값 안의 날 줄바꿈(CRLF·CR·LF)·탭을 빈칸 하나로 읽는다(속성값은 한 줄).
//   엔티티를 풀기 전에 같은 정규화를 한다 — 문자 참조(&#10;)로 적은 줄바꿈은 정규화 뒤에도 줄바꿈이라 그대로 둔다
const attrNorm = (s) => s.replace(/\r\n?|[\n\t]/g, ' ');
/** pptx 그림·도형 대체 텍스트·이름(속성 값) */
function altTexts(xml) {
  const out = [];
  for (const m of xml.matchAll(CNVPR)) for (const a of (m[1] ?? '').matchAll(ALT_ATTR)) if ((a[1] ?? a[2]).trim()) out.push(xmlText(attrNorm(a[1] ?? a[2])));
  return out;
}
export async function docParts(bytes, kind) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const [re, para, run] = DOC_PARTS[kind] ?? DOC_PARTS.hwpx;
  const body = [];
  // Keep different package parts and individual metadata attributes independent.
  for (const name of Object.keys(zip.files).filter((n) => re.test(n)).sort()) {
    const xml = await zip.files[name].async('string');
    body.push(paragraphTexts(xml, para, run).join('\n'));
    if (kind === 'pptx') for (const p of altTexts(xml)) body.push(p);
  }
  let preview = '';
  if (kind !== 'docx' && kind !== 'pptx') {
    const prv = Object.keys(zip.files).find((n) => /^Preview\/PrvText\.txt$/i.test(n));
    if (prv) preview = await zip.files[prv].async('string');
  }
  return { body, preview };
}
export async function docTexts(bytes, kind) {
  const { body, preview } = await docParts(bytes, kind);
  return preview ? [...body, preview] : body;
}
/**
 * 고친 문서에 원본에 없던 번호가 생겼나 — 본문은 번호별 개수로, 미리보기 글(본문을 줄여 다시 만든 사본)은
 * 「원본 본문·원본 미리보기·고친 본문 어디에도 없는 번호」가 있는지로만 본다(미리보기가 새로 생기거나 사라져도 두 번 세지 않게).
 * 입력 = { body: string, preview: string }
 */
export function newRrnInParts(src, out) {
  if (newRrnNumbers(src.body, out.body)) return true;
  return ['legacyDocument', 'document'].some(policy => {
    const known = new Set([src.body, src.preview, out.body].flatMap(s => rrnNumbers(s, policy)));
    return rrnNumbers(out.preview, policy).some(x => !known.has(x));
  });
}
/** 만든 문서의 문단마다(한글은 미리보기 글까지) 주민번호 모양을 본다 */
export async function docHasRrn(bytes, kind) {
  return (await docTexts(bytes, kind)).some(textHasRrn);
}
/**
 * 문서 글(원문)에서 주민번호 모양이 시작하는 줄 번호(1부터, 겹치지 않게). 숫자는 돌려주지 않는다.
 */
export function rrnLines(s) {
  const t = String(s ?? '');
  const lines = [];
  let line = 1;
  let at = 0;
  for (const m of rrnMatches(t, 'prose')) {
    for (; at < m.start; at++) {
      const c = t.charCodeAt(at);
      if (c === 10 || (c === 13 && t.charCodeAt(at + 1) !== 10)) line++;
    }
    if (lines[lines.length - 1] !== line) lines.push(line);
  }
  return lines;
}

/** MCP 텍스트 응답. 나가기 전에 주민번호 모양을 가린다.
 * 객체는 글자 값만 가린다 — 직렬화한 JSON 전체에 정규식을 걸면 13자리 금액(숫자)이 「******-*******」로 바뀌어 JSON 이 깨진다
 * (적대 검토 261104 — 일용근로 원천세 milli·지연이자 금액). 주민번호는 모든 도구가 글자로만 받는다. */
// 파일 바이트 칸(키 이름 base64, 값이 base64 문자열)은 가리지 않는다 — 가리면 결과 파일이 조용히 깨진다(G4 Act on 9).
// 한글 무압축 바이트의 base64 에 숫자 13자리가 우연히 이어질 수 있다. 바이트 안의 글자는 도구가 입력 단계에서 주민번호를 거부한다.
const B64_VALUE = /^[A-Za-z0-9+/]*={0,2}$/;
export const isBytesField = (k, v) => k === 'base64' && typeof v === 'string' && v.length % 4 === 0 && B64_VALUE.test(v);
// Keep the structured failure flag available to the remote dispatcher. Symbols
// never enter the JSON-RPC payload and require no second pass over the text.
export const toolFailure = Symbol('tool failure code');
export const text = (obj, failureCode = 'internal_error') => ({
  ...(obj?.ok === false ? { [toolFailure]: failureCode } : {}),
  content: [{
    type: 'text',
    text: typeof obj === 'string' ? mask(obj) : JSON.stringify(obj, (k, v) => (typeof v === 'string' && !isBytesField(k, v) ? mask(v) : v), 2),
  }],
});
export const digits = (s) => String(s ?? '').replace(/\D/g, '');

// 퇴고 도구(check_prose·check_norms·check_rewrite) 공용 — 주민번호 멈춤 글·줄 번호 상한, 오류 글에 문서·팩 내용이 실리지 않게 stderr 에는 오류 종류와 「at」 줄만
export const PROSE_RRN_STOP = '입력에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 가린 뒤 다시 점검해 주세요.';
export const RRN_LINES_MAX = 50;
export const stackOnly = (e) => (e instanceof Error ? `${e.name}\n${String(e.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n')}` : 'unknown');
