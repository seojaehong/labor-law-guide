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

// ── 글·만든 문서의 주민번호 검사(261201 — #335 G4) ──
// 대시 변형(‐‑‒–—−﹣－)은 「-」로, 폭 없는 문자(ZWSP·ZWNJ·ZWJ·WJ·BOM·SHY)는 지운 뒤 NFKC(전각 숫자)로 본다.
const DASHES = /[‐-―−﹘﹣－]/g;
const ZERO_WIDTH = /[­​-‍⁠﻿]/g;
const ALNUM = /[0-9A-Za-z]/;
/**
 * 글 하나에 주민번호 모양이 있나. 면제는 하나뿐 — 하이픈·공백 없는 13자리가 영문이 섞인 16자 이상 16진 낱말 안에
 * 통째로 들어 있을 때(줄인 파일 해시, 261119 검수 기록 원고 「b9001011234568e9」). 14자 이하·하이픈이 끼면 면제하지 않는다.
 */
export function textHasRrn(s) {
  const t = String(s ?? '').replace(ZERO_WIDTH, '').normalize('NFKC').replace(DASHES, '-');
  for (const m of t.matchAll(RRN_LIKE_G)) {
    // 매치 앞뒤로 영숫자를 넓혀 낱말 하나를 잡는다 — 하이픈·공백이 낀 매치는 낱말이 16진이 아니게 되어 면제되지 않는다
    let l = m.index;
    let r = m.index + m[0].length;
    while (l > 0 && ALNUM.test(t[l - 1])) l--;
    while (r < t.length && ALNUM.test(t[r])) r++;
    const word = t.slice(l, r);
    if (word.length >= 16 && /^[0-9a-f]+$/i.test(word) && /[a-f]/i.test(word)) continue;
    return true;
  }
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
/**
 * XML 의 문단별 글. 문단 열림·닫힘 태그 경계로 끊는다 — 한글(hwpx) 표 칸 문단은 바깥 문단 안에 중첩돼 쌍 맞추기가 어긋난다.
 * 글 요소(run) 안 자식 요소(탭·줄바꿈) 뒤 글자까지 잇는다. 문단끼리는 잇지 않는다(옆 칸 숫자끼리 붙어 오탐).
 */
export function paragraphTexts(xml, para, run) {
  const runRe = new RegExp(`<${run}(?:\\s[^>]*[^/])?>([\\s\\S]*?)</${run}>`, 'g');
  const out = [];
  for (const seg of xml.split(new RegExp(`</?${para}(?:\\s[^>]*)?/?>`))) {
    const t = [...seg.matchAll(runRe)].map((m) => m[1].replace(/<[^>]*>/g, '')).join('');
    if (t) out.push(xmlText(t));
  }
  return out;
}
/** 만든 문서(docx·hwpx 바이트)의 문단마다 주민번호 모양을 본다 */
export async function docHasRrn(bytes, kind) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const [re, para, run] = kind === 'docx' ? [/^word\/(document|header\d*|footer\d*)\.xml$/, 'w:p', 'w:t'] : [/^Contents\/section\d+\.xml$/i, 'hp:p', 'hp:t'];
  for (const name of Object.keys(zip.files).filter((n) => re.test(n))) {
    if (paragraphTexts(await zip.files[name].async('string'), para, run).some(textHasRrn)) return true;
  }
  return false;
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
