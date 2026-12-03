// 도구 묶음이 함께 쓰는 것 — 응답 만들기, 숫자만 남기기, 자산 경로, 새 파일 쓰기.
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
    const sub = name.endsWith('.pdf') ? 'public/forms/nhis' : 'public/fonts/llg-forms';
    return path.join(root, sub, name);
  }
  return path.join(here, 'assets', name);
}

// 주민번호 모양은 어떤 응답에서도 가린다 — 13자리 숫자 덩어리, 또는 「6자리-뒷자리(일부라도)」.
// 전화번호(11자리 이하)·접수번호(18자리)는 앞뒤 숫자 경계로 걸러져 가려지지 않는다.
// 사이 공백 길이는 따지지 않는다. 다만 \s*-?\s* 꼴은 긴 공백 덩어리에서 덩어리 길이의 제곱으로 되짚으므로(261123 적대 검토, 12만 칸 19초)
// 같은 뜻의 \s*(?:-\s*)? 로 쓴다 — 공백 덩어리를 두 몫으로 나눠 맞춰 보는 길이 없어 덩어리 길이에 비례해 끝난다
const RRN_FULL = /(?<!\d)\d{6}\s*(?:-\s*)?[1-8]\d{6}(?!\d)/g;
const RRN_DASH = /(?<!\d)\d{6}\s*-\s*[1-8]\d{0,6}(?!\d)/g;
// SHA-256 16진 문자열(64자)은 숫자가 13자리 이어질 수 있어 주민번호 모양으로 잘못 잡힌다 — 해시는 검사·가림에서 뺀다
const HEX64 = /^[0-9a-f]{64}$/i;
const HEX64_IN = /\b[0-9a-f]{64}\b/gi;
export const mask = (s) => (HEX64.test(s) ? s : s.replace(RRN_FULL, '******-*******').replace(RRN_DASH, '******-*******'));
/** 도구 입력 전체(JSON)에서 주민번호 모양을 찾는다. 파일 해시는 뺀다 */
export const argsLookLikeRrn = (a) => looksLikeRrn(JSON.stringify(a).replace(HEX64_IN, ''));
// 입력 거름 — 앞뒤가 숫자가 아니고(14자리 접수번호·더 긴 숫자 줄 속 13자리·「6자리-시행일 8자리」 법령 판 번호를 빼려고)
// 앞 6자리가 있을 법한 생년월일(월 01~12, 일 01~31)인 것만 잡는다(261120 적대 검토).
// ★ 끝자리 검증(체크섬)으로 거르지 않는다 — 2020. 10. 부터 새로 주는 주민번호는 끝자리 공식을 따르지 않아,
//   체크섬으로 거르면 진짜 번호가 그대로 통과한다. 법인등록번호(예: 110111-1234567)도 잡히지만 멈추는 쪽이 안전하므로 둔다.
// 응답 가림(mask)은 이 날짜 조건 없이 넓게 가린다.
const RRN_LIKE = /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\s*(?:-\s*)?[1-8]\d{6}(?!\d)/;
export const looksLikeRrn = (s) => RRN_LIKE.test(s);
const RRN_LIKE_G = new RegExp(RRN_LIKE.source, 'g');

// ── 글·만든 문서의 주민번호 검사(261201 — #335·#336 G4) ──
// 보이지 않는 글자(서식 문자 Cf·결합 표시 Mn·Me — ZWSP·LRM·RLM·방향 제어·이체자 선택자·SHY·BOM 등, 한글 채움 ᅟᅠㅤﾠ)는 지우고,
// NFKC(전각 숫자) 뒤 대시 모양 글자(유니코드 Pd 전부와 −˗➖ㅡー─━一)는 「-」로 본다. hr-forms/rrn.ts 보다 넓게 잡는다.
// #338 G4 — 제어 글자(Cc, 줄바꿈·탭 제외)·미배정(Cn)·사용자 영역(Co)·점자 빈칸·개체 치환·홑 CR·줄/문단 구분자(U+2028·2029)도 지운다
//   (쓰는 쪽은 이 글자로 줄을 나누지 않는다 — 검사만 끊으면 한 줄에 그려지는 번호가 통과했다)
const INVISIBLE = /[\p{Cf}\p{Mn}\p{Me}\p{Cn}\p{Co}\u0000-\u0008\u000B-\u001F\u007F-\u009F\u115F\u1160\u3164\uFFA0\u2800\uFFFC\u2028\u2029]/gu;
const DASHES = /[\p{Pd}\u2212\u02D7\u2796\u3161\u1173\u30FC\u2500\u2501\u4E00]/gu;
const ALNUM = /[0-9A-Za-z]/;
const HEX_LETTER = /[a-f]/i;
/** 정규화한 글 — 줄 단위 검사 전에 */
// 원문자·첨자·분수 같은 「다른 숫자」(No)는 NFKC 가 숫자로 바꿔 숫자 경계를 깬다(①900304-1234567 이 14자리로 빠짐, #338 G4) — 먼저 빈칸으로
const rrnNorm = (s) => String(s ?? '').replace(INVISIBLE, '').replace(/\p{No}/gu, '#').normalize('NFKC').replace(DASHES, '-');
// 검사용 꼴 — 6자리와 7자리 사이 구분: 붙여 쓴 좁은 기호 3자까지(- . / _ * ~ ( ), 「--」·「(-)」·「-**」) 또는 공백과 대시 3자까지(#338 G4).
//   띄어 쓴 쉼표·마침표·괄호(「261201, 1250000원」)는 번호로 보지 않는다(반영분 리뷰 — 날짜·금액 문장 오탐 18꼴). 원문자·첨자는 「#」로 바꿔 구분으로도 쓰이지 않게.
//   두 공백 덩어리가 맞붙지 않는 꼴이라 길이에 비례한다(「\s*기호{0,3}\s*」 는 12만 칸 공백에 12초). 자리 안 공백(9003 04-…)은 보지 않는다(후속).
const RRN_SCAN_G = /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])(?:[-./_*~()]{1,3}|\s*(?:-{1,3}\s*)?)[1-8]\d{6}(?!\d)/gu;
/**
 * 글에 주민번호 모양이 있나 — 줄마다 본다(줄을 넘어 잇지 않는다: 다른 문단·칸 안 줄바꿈의 날짜와 금액이 붙는 오탐, 줄 뒤 숫자를 붙여 숫자 경계를 깨는 우회 둘 다 막는다).
 * 면제는 하나뿐 — 13자리가 16자 이상 16진 낱말 안에 통째로 들고, 그 앞과 뒤에 둘 다 영문 16진 글자가 있을 때
 * (줄인 파일 해시, 261119 검수 기록 원고 「b9001011234568e9」). 한쪽에만 글자를 붙인 꼬리(9003041234567abc)·하이픈이 낀 매치는 면제하지 않는다.
 * 낱말 경계는 낱말마다 한 번만 넓힌다(매치마다 다시 넓히면 긴 낱말에서 제곱 시간 — #336 G4 실측 46KB 18~26초).
 */
function* rrnMatches(s) {
  for (const line of rrnNorm(s).split('\n')) {
    // 64자 16진 해시(SHA-256)는 입력·결과 검사 모두에서 같은 자리 수의 빈칸으로 바꿔 뺀다(#338 G4 — 입력은 빼고 결과는 막던 어긋남)
    const t = line.replace(HEX64_IN, (h) => ' '.repeat(h.length));
    let wl = -1;
    let wr = -1;
    let hexWord = false;
    for (const m of t.matchAll(RRN_SCAN_G)) {
      const ms = m.index;
      const me = ms + m[0].length;
      if (ms >= wr) {
        wl = ms;
        wr = me;
        while (wl > 0 && ALNUM.test(t[wl - 1])) wl--;
        while (wr < t.length && ALNUM.test(t[wr])) wr++;
        const word = t.slice(wl, wr);
        hexWord = word.length >= 16 && /^[0-9a-f]+$/i.test(word);
      }
      const exempt = hexWord && /^\d{13}$/.test(m[0]) && HEX_LETTER.test(t.slice(wl, ms)) && HEX_LETTER.test(t.slice(me, wr));
      if (!exempt) yield m[0].replace(/\D/g, '');
    }
  }
}
export function textHasRrn(s) {
  return !rrnMatches(s).next().done;
}
/** 글 속 주민번호 모양을 숫자 13자리로 — textHasRrn 과 같은 규칙·면제 */
export const rrnNumbers = (s) => [...rrnMatches(s)];
/**
 * 고친 글(after)에 원래 글(before)보다 많이 나오는 번호가 있나 — 번호별 개수로 비교한다.
 * 원본에 이미 있던 번호는 막지 않고(서식·고객 문서를 고치는 도구), 편집으로 새로 생긴 번호만 잡는다(#336 G4 후속 261201).
 */
export function newRrnNumbers(before, after) {
  const n = new Map();
  for (const x of rrnMatches(before)) n.set(x, (n.get(x) ?? 0) + 1);
  for (const x of rrnMatches(after)) {
    const c = n.get(x) ?? 0;
    if (c <= 0) return true;
    n.set(x, c - 1);
  }
  return false;
}
/**
 * 도구 입력 값을 하나씩(글·숫자·객체 키) textHasRrn 으로 본다. 64자 16진 해시는 뺀다.
 * argsLookLikeRrn(JSON 한 줄)은 「\n」 글자·따옴표에 끊기고 대시 모양·보이지 않는 글자를 못 본다 — 서로 다른 값끼리 잇지는 않는다(옆 칸 오탐).
 */
export function valuesHaveRrn(v) {
  if (typeof v === 'string') return textHasRrn(v);
  if (typeof v === 'number' || typeof v === 'bigint') return textHasRrn(String(v));
  if (Array.isArray(v)) return v.some(valuesHaveRrn);
  if (v && typeof v === 'object') return Object.entries(v).some(([k, x]) => textHasRrn(k) || valuesHaveRrn(x));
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
 * 줄바꿈 요소(w:br·w:cr·hp:lineBreak·파워포인트 a:br)는 「\n」으로 남긴다(textHasRrn 이 줄마다 본다). 그 밖의 자식 요소(탭 등)는 지우고 잇는다.
 * 문단끼리는 잇지 않는다(옆 칸 숫자끼리 붙어 오탐).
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
  // push(...큰 배열) 은 문단이 많으면 호출 스택을 넘는다(14만 문단 RangeError, #338 G4) — 하나씩 넣는다
  for (const name of Object.keys(zip.files).filter((n) => re.test(n)).sort()) {
    const xml = await zip.files[name].async('string');
    for (const p of paragraphTexts(xml, para, run)) body.push(p);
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
  const known = new Set([...rrnNumbers(src.body), ...rrnNumbers(src.preview), ...rrnNumbers(out.body)]);
  return rrnNumbers(out.preview).some((x) => !known.has(x));
}
/** 만든 문서의 문단마다(한글은 미리보기 글까지) 주민번호 모양을 본다 */
export async function docHasRrn(bytes, kind) {
  return (await docTexts(bytes, kind)).some(textHasRrn);
}
/**
 * 문서 글(원문)에서 주민번호 모양이 시작하는 줄 번호(1부터, 겹치지 않게). 숫자는 돌려주지 않는다.
 * argsLookLikeRrn 은 입력 전체를 JSON 으로 감싸 보므로 글 안의 탭·줄바꿈이 「\t」「\n」 글자로 바뀌어 그 사이로 나눈 번호를 놓친다(261124 G4) —
 * 글 하나를 받는 도구는 이것으로 원문을 본다. 64자 16진 해시는 같은 길이의 「_」로 바꿔 줄 위치를 지킨다.
 */
export function rrnLines(s) {
  const t = String(s ?? '').replace(HEX64_IN, (h) => '_'.repeat(h.length));
  const lines = [];
  let line = 1;
  let at = 0;
  for (const m of t.matchAll(RRN_LIKE_G)) {
    for (; at < m.index; at++) {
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
export const text = (obj) => ({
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
