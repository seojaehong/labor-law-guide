// 문서 묶음 — 마크다운 원고를 한글(hwpx) 파일로 만든다.
//   make_hwpx_from_markdown  md → hwpx(프리셋 internal·tribunal). 변환 규칙은 src/lib/md-hwpx
//   read_hwp_as_markdown · fill_hwp_form · patch_hwp_from_markdown  한글 읽기·서식 채우기·되쓰기(lib/hangul-kordoc.mjs, kordoc)
//   check_prose  퇴고 문체 점검 — 규칙·검출식은 팩(JSON): lib/prose/generic-pack.json·legal-ai-pack.json + env PROSE_PACK_DIR(261123·261219)
//   check_norms  퇴고 공개 규범 점검 — 한글 맞춤법 제5장 띄어쓰기·부록 문장 부호·연결어미 뒤 쉼표(lib/prose/norms.mjs, 261124) + 적어야 도는 문서 안 일관성(목록 끝맺음·기관 약칭, 261125)
//   check_semantic · check_rhetoric  퇴고 의미범주·AI 수사 점검 — 식·낱말·규칙은 비공개 팩의 semantic·rhetoric 절에만 있다(261124)
//   check_rewrite  퇴고 윤문 전후 보존 대조 — 수치·인용·[관련 …] 블록·법령 용어·당위/추측·대구 + 글자 변경률(lib/prose/preserve.mjs, 261124)
//   stamp_exhibit_pdf  제출 서증 PDF 첫 장 상단에 호증 표시(세로형 10×50mm) 날인(lib/exhibit-stamp.mjs, 261124)
// ★ 파일을 읽고 쓰므로 원격판(remote.mjs)에서 불러오지 않는다. stdio 판(server.mjs)으로만 켠다.
// ★ 공개 문구 금지어 + 포괄·대신·대행·대리·지도를 이 묶음의 글(설명·결과)에 쓰지 않는다.
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { mdHwpxSummary, mdToHwpx, parseMarkdown } from '@/lib/md-hwpx';
import { fillCells, replaceText } from '@/lib/md-hwpx/postedit';
import { mdToHwpxWithTemplate } from '@/lib/md-hwpx/template';
import { argsLookLikeRrn, docHasRrn, mask, newRrnInParts, text, textHasRrn, valuesHaveRrn, writeNew } from '../lib/common.mjs';
import { DETAIL_SCHEMA, GENRE_SCHEMA, LABEL_SCHEMA, NORM_CHECKS_SCHEMA, normsResult, PROSE_GENRE_SCHEMA, PROSE_TEXT_SCHEMA, proseResult, rhetoricResult, rrnStop, semanticResult, TEXT_SCHEMA } from '../lib/prose/toego.mjs';
import { capSkipped, decodeMarkdown, fillHangul, hangulKind, hangulText, maskExcerpt, MAX_MARKDOWN_BYTES, patchHangul, patchVerdict, readHangul, sanitizeReason } from '../lib/hangul-kordoc.mjs';
import { rewriteResult, rewriteRrnStop } from '../lib/prose/preserve.mjs';
import { StampStop, stampExhibitPdf } from '../lib/exhibit-stamp.mjs';
import { fileURLToPath } from 'node:url';

export const docsTools = ['make_hwpx_from_markdown', 'edit_hwpx_text', 'read_hwp_as_markdown', 'fill_hwp_form', 'patch_hwp_from_markdown', 'check_prose', 'check_norms', 'check_semantic', 'check_rhetoric', 'check_rewrite', 'stamp_exhibit_pdf'];

// 호증 도장 글자 윤곽 — 사이트·contract 묶음과 같은 나눔고딕(OFL). 글꼴은 PDF 에 넣지 않고 윤곽선만 그린다
const here = path.dirname(fileURLToPath(import.meta.url));
const STAMP_FONT = 'NanumGothic-Regular.ttf';
const stampFontPath = () => (process.env.LLG_ROOT ? path.join(process.env.LLG_ROOT, 'public/fonts', STAMP_FONT) : path.join(here, 'assets', STAMP_FONT));
const MAX_PDF = 100 * 1024 * 1024;

const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const fail = (error, extra = {}) => text({ ok: false, error, ...extra });
const EXISTS_MD = '이미 있는 파일은 덮어쓰지 않습니다. fileBase 나 outDir 를 바꿔 주세요.';
const EXISTS_EDIT = '이미 있는 파일은 덮어쓰지 않습니다. outFile 을 바꿔 주세요.';
// 마지막 쓰기는 공용 writeNew(없을 때만 만들기, wx) — 늦은 쪽은 앞 검사와 같은 거절을 받는다(261120 적대 검토)
const RRN_STOP = '입력에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 이 도구는 주민등록번호를 받지 않습니다.';
const RRN_OUT = '고친 문서에 원본에 없던 주민등록번호 모양의 숫자가 생겨 저장하지 않았습니다. 편집·채울 값이 앞뒤 글자와 이어져 번호가 되지 않는지 확인해 주세요.';
const RRN_UNREAD = '고친 문서를 끝까지 다시 읽지 못해 주민등록번호 검사를 마치지 못했습니다. 저장하지 않았습니다.';
const RRN_UNREAD_SRC = '원본 문서를 끝까지 읽지 못해 주민등록번호 검사를 마치지 못했습니다. 저장하지 않았습니다. 한글에서 다시 저장해 주세요.';
const RRN_FAIL = { code: 'RRN_BLOCKED' };
const safeName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
const MAX_FILE = 2 * 1024 * 1024;
const MAX_HANGUL = 30 * 1024 * 1024;

export function registerDocs(server) {
  server.registerTool(
    'make_hwpx_from_markdown',
    {
      title: '마크다운을 한글(hwpx) 파일로 만들기(로컬 전용)',
      description:
        '마크다운 원고(의견서·답변서·검토 메모·양식집·보고서)를 한글 파일로 만든다. # ~ #### 제목(## 은 앞에 □, Ⅰ~Ⅹ 로 시작하면 쪽을 나눔), 본문 **굵게**, 판례 번호(「대법원 … 선고 … 판결」) 자동 굵게, 목록, 표(첫 행 = 머리행 음영·반복, 열 폭 자동, :---: 가운데·---: 오른쪽, 칸 안 <br> 줄바꿈, 7열 이상은 작은 글자, 긴 표는 쪽을 넘긴다), ' +
        '끝 15줄 안의 날짜만 있는 줄부터 서명부(오른쪽 정렬), 아래 가운데 쪽번호를 넣는다. 표 칸은 어절 단위로 줄을 나누고 줄간격 150%(tableLineSpacing 으로 조정), orientation landscape 면 A4 가로.기본으로는 병합 칸·밑줄·인용 블록·그림·링크를 만들지 않는다(결과 leftovers 에 남은 기호로 알린다). features 를 켜면 기호 내어쓰기·강조 밑줄·인용 블록·그림·표 선택값(떠 있는 표·열 폭·삼선표·가로·세로 병합)을 쓴다. ' +
        'preset = internal(내부 문서: 행간 160%·여백 20mm) / tribunal(법원·위원회 제출: 행간 200%·위 45·아래 30·좌우 20mm). 기관 서식이 따로 있으면 그 서식을 따른다. 곧은 큰따옴표(")는 원고 전체에서 앞에서부터 여는 따옴표(“)와 닫는 따옴표(”)로 번갈아 바꾼다(문단을 넘어 이어 센다. 짝이 안 맞으면 뒤 인용의 방향이 뒤집힌다). 이미 있는 파일은 덮어쓰지 않는다.',
      inputSchema: {
        markdown: z.string().max(1_000_000).optional().describe('마크다운 원고(글). markdownFile 과 둘 중 하나'),
        markdownFile: z.string().max(400).optional().describe('마크다운 파일 경로(.md, UTF-8, 2MB 이하)'),
        preset: z.enum(['internal', 'tribunal']).describe('internal 내부 문서 / tribunal 법원·위원회 제출'),
        outDir: z.string().describe('저장할 폴더(없으면 만든다)'),
        fileBase: z.string().max(120).optional().describe('파일 이름(확장자 빼고). 비우면 첫 # 제목, 그것도 없으면 md 파일 이름'),
        pageBreak: z.boolean().optional().describe('Ⅰ~Ⅹ 로 시작하는 ## 앞에서 쪽을 나눈다(기본 true)'),
        footer: z.boolean().optional().describe('아래 가운데 「- N -」 쪽번호(기본 true)'),
        orientation: z.enum(['portrait', 'landscape']).optional().describe('용지 방향: portrait A4 세로(기본) / landscape A4 가로(열이 많은 표). 표 폭·배치도 가로 본문 폭을 따른다. templateFile 을 주면 양식의 쪽 설정이 우선'),
        tableLineSpacing: z.number().int().min(100).max(250).optional().describe('표 칸 줄간격(%), 100~250. 기본 150. 삼선표는 110% 그대로'),
        templateFile: z.string().max(400).optional().describe('기관·고객 양식 hwpx 경로. 주면 양식의 글자·문단 모양과 쪽 설정을 그대로 쓰고 본문만 새로 채운다(양식 미리보기 그림은 옮기지 않음)'),
        templateSamples: z
          .object({
            body: z.string().max(200).optional(),
            h1: z.string().max(200).optional(),
            h2: z.string().max(200).optional(),
            h3: z.string().max(200).optional(),
            h4: z.string().max(200).optional(),
            cell: z.string().max(200).optional().describe('표 본문 칸 글자. 주면 표 칸 문단·글자를 그 모양으로(가운데·오른쪽 정렬 칸은 정렬만 바꾼 복제, 칸 안 굵게는 굵게만 더한 복제)'),
            cellHead: z.string().max(200).optional().describe('표 머리행 칸 글자. 주면 머리행 칸 문단·글자를 그 모양으로(안 주면 cell 의 가운데·굵게 복제)'),
          })
          .optional()
          .describe('양식 안에서 역할별 모양을 찾을 글자(그 글자가 든 문단의 모양을 쓴다). body 를 비우면 양식에서 가장 많이 쓴 본문 모양. 표 칸 줄간격은 tableLineSpacing 을 주면 그 값, 아니면 양식 값이고 칸은 어절 단위로 줄을 나눈다. 칸 테두리·머리행 음영은 엔진 것 그대로'),
        features: z
          .object({
            indent: z.boolean().optional().describe('기호 문단 내어쓰기·공백 들여쓰기 없앰'),
            underline: z.boolean().optional().describe('문장 안 **강조** = 굵게+밑줄, <u> = 밑줄'),
            quote: z.boolean().optional().describe('> 인용 블록(휴먼고딕 11pt·180%)'),
            image: z.boolean().optional().describe('![캡션](경로) 한 줄을 그림으로(경로는 md 파일 폴더 기준, PNG·JPEG·GIF·BMP)'),
            table: z
              .object({
                float: z.boolean().optional().describe('떠 있는 표(아래 여백 8.5mm)'),
                pageBreak: z.enum(['CELL', 'TABLE']).optional().describe('쪽 나눔 단위(기본 CELL)'),
                width: z.enum(['fit']).optional().describe('열 폭: 짧은 열 먼저·최장 낱말 하한·구분행 대시 비율'),
                align: z.enum(['left', 'justify']).optional().describe('표 본문 칸 정렬: left = 왼쪽(양식 칸 문단 복제·정렬만 변경), 기본 = 종전. 가운데·오른쪽 칸·머리행은 그대로'),
                style: z.enum(['threeLine']).optional().describe('삼선표'),
                merge: z.boolean().optional().describe('가로 병합: 칸 내용이 < 하나면 왼쪽 칸과 합침'),
                vmerge: z.boolean().optional().describe('세로 병합: 칸 내용이 ^ 하나면 위 칸과 합침(머리행 제외)'),
              })
              .optional(),
          })
          .optional()
          .describe('편집 기술 선택값(기본 모두 끔). 끄면 지금까지와 같은 파일이 나온다'),
      },
      annotations: WRITES,
    },
    async (a) => {
      if (argsLookLikeRrn({ ...a, markdown: '', outDir: '', markdownFile: '' })) return fail(RRN_STOP, RRN_FAIL);
      let md = a.markdown ?? '';
      if (!md && a.markdownFile) {
        const p = String(a.markdownFile).trim();
        if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return fail(`파일이 없습니다: ${p}`);
        if (fs.statSync(p).size > MAX_FILE) return fail('2MB 를 넘는 파일은 받지 않습니다.');
        md = fs.readFileSync(p, 'utf8').replace(/^﻿/, '');
      }
      if (!md.trim()) return fail('markdown 이나 markdownFile 중 하나를 주세요.');
      // 원고 검사(주석·그림 경로처럼 문서에 안 실리는 자리) + 아래 결과 글 검사(굵게·엔티티로 나눈 번호)
      if (textHasRrn(md)) return fail(RRN_STOP, RRN_FAIL);
      const items = parseMarkdown(md, { pageBreak: a.pageBreak, features: a.features });
      const h1 = items.find((x) => x.kind === 'h1');
      const base = safeName(
        (a.fileBase ?? '').trim() || (h1 && 'text' in h1 ? h1.text : '') || (a.markdownFile ? path.basename(a.markdownFile, path.extname(a.markdownFile)) : '') || '문서',
      );
      const out = path.join(a.outDir, `${base}.hwpx`);
      // 파일 이름(제목에서 온 해시 등)이 응답에서 가려지면 그 경로로 다시 열 수 없다 — 쓰기 전에 멈춘다(#336 G4)
      if (mask(out) !== out) return fail('만들 파일 이름에 주민등록번호 모양의 숫자가 있습니다. fileBase 로 다른 이름을 주세요.', { code: 'INVALID_ARGS' });
      if (fs.existsSync(out)) return fail(EXISTS_MD, { exists: out });
      const images = {};
      for (const x of items) {
        if (x.kind !== 'image') continue;
        const p = path.isAbsolute(x.src) ? x.src : path.join(a.markdownFile ? path.dirname(String(a.markdownFile).trim()) : process.cwd(), x.src);
        if (fs.existsSync(p) && fs.statSync(p).isFile() && fs.statSync(p).size <= 15 * 1024 * 1024) images[x.src] = new Uint8Array(fs.readFileSync(p));
      }
      let bytes;
      try {
        const o = { preset: a.preset, pageBreak: a.pageBreak, footer: a.footer, features: a.features, images, orientation: a.orientation, tableLineSpacing: a.tableLineSpacing };
        if (a.templateFile) {
          const tp = String(a.templateFile).trim();
          if (!/\.hwpx$/i.test(tp) || !fs.existsSync(tp) || !fs.statSync(tp).isFile()) return fail(`양식 hwpx 파일이 없습니다: ${tp}`);
          bytes = await mdToHwpxWithTemplate(md, new Uint8Array(fs.readFileSync(tp)), { ...o, samples: a.templateSamples });
        } else bytes = await mdToHwpx(md, o);
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
      if (await docHasRrn(bytes, 'hwpx')) return fail(RRN_STOP, RRN_FAIL);
      fs.mkdirSync(a.outDir, { recursive: true });
      if (!writeNew(out, bytes)) return fail(EXISTS_MD, { exists: out });
      const summary = mdHwpxSummary(items, a.features);
      return text({
        ok: true,
        file: { path: out, bytes: bytes.length },
        preset: a.preset,
        ...summary,
        notice:
          (summary.leftovers.length ? `옮기지 못한 마크다운 기호가 있습니다(${summary.leftovers.join(' ')}). 원고를 고치거나 한글에서 손봐 주세요. ` : '') +
          '쪽 나눔·표가 쪽에 걸치는 모양은 파일 안 글자로는 알 수 없습니다. 한글에서 열거나 PDF 로 바꿔 쪽마다 확인한 뒤 냅니다.',
      });
    },
  );

  server.registerTool(
    'edit_hwpx_text',
    {
      title: '한글(hwpx) 파일의 글자만 고치기(로컬 전용)',
      description:
        '이미 있는 hwpx 의 서식(header)은 바이트 그대로 두고 글자만 바꿔 새 파일로 저장한다. edits = 찾을 글자와 바꿀 글자 목록(찾는 글자는 문서 전체에서 정확히 1번, 한 글자 모양 안에 있어야 한다. 0번·2번 이상·강조 경계를 넘으면 아무것도 바꾸지 않고 멈춘다). ' +
        'fills = 표 칸 채우기(표 번호는 문서 순서 0부터, 행·열은 0부터). 넣은 글자는 예시 서식(파랑·기울임)을 물려받지 않고 header 에 있는 검정 글자 모양을 쓴다. 원본은 고치지 않고, 이미 있는 파일은 덮어쓰지 않는다. 쪽 나눔이 바뀌었는지는 한글에서 열어 고치기 전후 쪽을 대조한다.',
      inputSchema: {
        file: z.string().max(400).describe('고칠 hwpx 파일 경로'),
        edits: z.array(z.object({ old: z.string().min(1).max(2000), new: z.string().max(2000) })).max(200).optional().describe('글자 바꾸기 목록'),
        fills: z.array(z.object({ table: z.number().int().min(0), row: z.number().int().min(0), col: z.number().int().min(0), text: z.string().max(4000) })).max(500).optional().describe('표 칸 채우기 목록'),
        outFile: z.string().max(400).optional().describe('저장할 파일 경로(비우면 원래 이름 뒤에 _수정)'),
      },
      annotations: WRITES,
    },
    async (a) => {
      // 쓰는 값만 본다 — 찾을 글자(old)는 원본에 있던 것이라 막지 않는다(원래 번호를 가리는 편집, #338 G4). 이어 붙은 번호는 결과 검사가 잡는다
      if (valuesHaveRrn({ edits: a.edits?.map((e) => e.new), fills: a.fills?.map((f) => f.text) })) return fail(RRN_STOP, RRN_FAIL);
      const src = String(a.file).trim();
      if (!/\.hwpx$/i.test(src)) return fail('hwpx 파일만 받습니다.');
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return fail(`파일이 없습니다: ${src}`);
      if (!a.edits?.length && !a.fills?.length) return fail('edits 나 fills 중 하나를 주세요.');
      const out = (a.outFile ?? '').trim() || src.replace(/\.hwpx$/i, '_수정.hwpx');
      if (path.resolve(out) === path.resolve(src)) return fail('원본 파일에는 쓰지 않습니다. outFile 을 바꿔 주세요.');
      if (fs.existsSync(out)) return fail(EXISTS_EDIT, { exists: out });
      try {
        const orig = new Uint8Array(fs.readFileSync(src)); // 한 번만 읽어 편집과 비교에 함께 쓴다
        let bytes = orig.slice();
        let preview = [];
        if (a.edits?.length) ({ bytes, preview } = await replaceText(bytes, a.edits));
        if (a.fills?.length) bytes = await fillCells(bytes, a.fills);
        // 편집 둘을 이어 붙여 생긴 번호처럼 원본에 없던 번호가 만든 문서에 생기면 쓰기 전에 멈춘다(원본에 있던 번호는 그대로 둔다, #336 G4 후속)
        const bad = await newRrnIn(orig, bytes);
        if (bad) return fail(bad, RRN_FAIL);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        if (!writeNew(out, bytes)) return fail(EXISTS_EDIT, { exists: out });
        return text({ ok: true, file: { path: out, bytes: bytes.length }, edits: preview, fills: a.fills?.length ?? 0, notice: '서식(header)은 그대로입니다. 한글에서 열어 고치기 전후 쪽마다 첫 줄과 끝 줄을 대조해 주세요.' });
      } catch (e) {
        return fail(e instanceof Error ? e.message : String(e));
      }
    },
  );

  // ── kordoc 3도구 — 한글 읽기·서식 채우기·마크다운 되쓰기(lib/hangul-kordoc.mjs). 파일 경로를 받고 결과 파일을 새로 쓴다.
  // 결과 글은 주민번호 모양을 가리므로(common.text) 마크다운 본문은 응답에 싣지 않고 파일로만 낸다 — 가린 글로 되쓰면 원본이 망가진다.
  // 원칙(G4 261123): 덜 된 것을 ok 로 내지 않는다. 파일은 쓰되 ok:false·incomplete:true 로 알린다.
  // 모든 파일 입출력은 핸들러 안 try 경계 안에서 한다 — 예외 글(경로 원문)이 응답에 실리지 않게(A10)
  /** 입력 파일 읽기 — 확장자·존재·크기를 보고 바이트를 돌려준다(한글·PDF 공용) */
  const readInput = (p, { ext, kind, max, maxLabel }) => {
    const src = String(p ?? '').trim();
    if (!ext.test(src)) return { error: `${kind} 파일만 받습니다.` };
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return { error: `파일이 없습니다: ${src}` };
    if (fs.statSync(src).size > max) return { error: `${maxLabel} 를 넘는 파일은 받지 않습니다.` };
    return { src, bytes: new Uint8Array(fs.readFileSync(src)) };
  };
  const readHangulFile = (p) => readInput(p, { ext: /\.hwpx?$/i, kind: 'hwp·hwpx', max: MAX_HANGUL, maxLabel: '30MB' });
  const checkOut = (src, out, exts) => {
    if (!out) return 'outFile 을 주세요.';
    if (!exts.some((e) => out.toLowerCase().endsWith(e))) return `outFile 은 ${exts.join('·')} 로 끝나야 합니다.`;
    if (path.resolve(out) === path.resolve(src)) return '원본 파일에는 쓰지 않습니다. outFile 을 바꿔 주세요.';
    if (fs.existsSync(out)) return EXISTS_EDIT;
    return null;
  };
  /** 새 파일로 쓴다. 이미 있으면 'exists'. 이번 호출이 만든 파일은 쓰기 실패 시 지운다(wx 라 남의 파일은 아니다, A10) */
  const writeOut = (out, bytes) => {
    try {
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    } catch (e) {
      return { error: `저장할 폴더를 만들지 못했습니다(${e?.code || 'error'}).` };
    }
    try {
      return writeNew(out, bytes) ? { ok: true } : { exists: true };
    } catch (e) {
      try { fs.rmSync(out, { force: true }); } catch { /* 지우지 못해도 아래 오류로 알린다 */ }
      return { error: `파일을 쓰지 못했습니다(${e?.code || 'error'}).` };
    }
  };
  // 파일 시스템 오류(e.code 가 있는 것)는 글에 경로가 섞인다 — 코드만 남긴다. lib 는 바이트만 받으므로 그 오류 글에는 경로가 없다
  const errText = (e) => (e?.code ? `처리하지 못했습니다(${e.code}).` : sanitizeReason(e instanceof Error ? e.message : String(e)));
  const guard = (fn) => async (a) => {
    try {
      return await fn(a);
    } catch (e) {
      return fail(errText(e));
    }
  };
  const written = (w, out) => (w.exists ? fail(EXISTS_EDIT, { exists: out }) : fail(w.error));
  /** 결과 문서에 원본에 없던 주민번호 모양이 생겼으면 그 안내문, 아니면 null. 결과를 끝까지 못 읽으면 멈춘다 */
  const newRrnIn = async (srcBytes, outBytes) => {
    const after = await hangulText(outBytes);
    if (after === null) return RRN_UNREAD;
    const before = await hangulText(srcBytes);
    if (before === null) return RRN_UNREAD_SRC; // 원본을 못 읽으면 빈 원본으로 보지 않는다(원래 번호가 모두 새 번호로 잡힌다)
    return newRrnInParts(before, after) ? RRN_OUT : null;
  };

  server.registerTool(
    'read_hwp_as_markdown',
    {
      title: '한글(hwp·hwpx) 파일을 마크다운으로 읽기(로컬 전용)',
      description:
        '한글 파일(HWP 5.x·hwpx)을 마크다운 파일로 저장한다. 표는 마크다운 표로, 병합 칸이 있는 표는 colspan·rowspan 을 가진 HTML 표로 남는다. 그림 추출과 그림 속 글자 인식(OCR)은 하지 않는다. ' +
        "layout = visual(기본, 보이는 대로: 테두리 없는 틀 표는 글로 푼다, 읽기용) / keep(원본 표 구조 그대로). patch_hwp_from_markdown 으로 원본에 되쓸 원고는 layout 'keep' 으로 뽑는다. " +
        '일부만 읽었거나 손상을 복구하며 읽었을 때, 본문이 비었거나 배포용 안내문뿐일 때는 파일은 쓰되 ok:false·incomplete:true 와 problems 로 알린다. ' +
        '본문은 응답에 싣지 않고 outFile 에만 쓴다(응답 글은 주민등록번호 모양을 가리므로). 이미 있는 파일은 덮어쓰지 않는다. kordoc(MIT) 으로 읽는다.',
      inputSchema: {
        file: z.string().max(400).describe('읽을 hwp·hwpx 파일 경로'),
        outFile: z.string().max(400).describe('저장할 마크다운 파일 경로(.md)'),
        layout: z.enum(['visual', 'keep']).optional().describe('visual(기본) 읽기용 / keep 되쓰기(patch)용 원고'),
      },
      annotations: WRITES,
    },
    guard(async (a) => {
      const f = readHangulFile(a.file);
      if (f.error) return fail(f.error);
      const out = String(a.outFile ?? '').trim();
      const bad = checkOut(f.src, out, ['.md']);
      if (bad) return fail(bad, bad === EXISTS_EDIT ? { exists: out } : {});
      const r = await readHangul(f.bytes, { layout: a.layout ?? 'visual' });
      const body = Buffer.from(r.markdown, 'utf8');
      if (body.length > MAX_MARKDOWN_BYTES) return fail('읽은 마크다운이 30MB 를 넘어 쓰지 않았습니다.');
      const w = writeOut(out, body);
      if (!w.ok) return written(w, out);
      const incomplete = r.problems.length > 0;
      return text({
        ok: !incomplete,
        ...(incomplete ? { incomplete: true, error: '읽은 결과가 온전하지 않습니다(problems). 파일은 저장했습니다.', problems: r.problems } : {}),
        kind: r.kind,
        layout: r.layout,
        file: { path: out, bytes: body.length },
        chars: r.markdown.length,
        tables: (r.markdown.match(/<table>/g) ?? []).length + (r.markdown.match(/^\|\s*-{3}/gm) ?? []).length,
        warnings: r.warnings,
      });
    }),
  );

  server.registerTool(
    'fill_hwp_form',
    {
      title: '한글(hwp·hwpx) 서식 빈칸 채우기(로컬 전용)',
      description:
        '한글 서식의 라벨(예: 성명·주소) 옆 칸과 괄호 빈칸을 values 로 채워 새 파일로 저장한다. 원본 서식(테두리·글꼴·병합)은 그대로 두고 글자만 넣는다. hwp 서식은 서식 그대로 hwpx 로 바꿔 채우고, outFile 이 .hwp 면 HWP 5.x 로(되읽어 채운 값이 남았는지 대조), .hwpx 면 hwpx 로 저장한다. ' +
        '서식을 서식 그대로 바꾸지 못하거나 일부만 읽었으면 멈춘다. 띄어쓰기·괄호를 빼면 같아지는 라벨 둘은 채우지 않고 멈춘다(collisions). requireUnique(기본 true)면 두 곳 이상에 맞는 라벨(누름틀 포함)은 채우지 않는다. ' +
        '찾지 못한 라벨(unmatched)·두 곳 이상이라 채우지 않은 라벨(rejected)·칸보다 많아 남은 배열 값(leftover)·HWP 저장 때 빠진 내용(losses)·되읽어 없는 값이 있으면 파일은 저장하되 ok:false·incomplete:true 로 알린다. ' +
        'filled 에 값을 쓴 자리(표 번호·행·열 또는 누름틀 이름)를 싣는다. 주민등록번호 모양 값은 받지 않는다. 이미 있는 파일은 덮어쓰지 않는다. kordoc(MIT) 으로 채운다.',
      inputSchema: {
        file: z.string().max(400).describe('서식 hwp·hwpx 파일 경로'),
        values: z
          .record(z.string().max(200), z.union([z.string().max(4000), z.array(z.string().max(4000)).max(200)]))
          .describe('라벨 → 값. 배열이면 같은 라벨이 나오는 순서대로 하나씩(명부형 표)'),
        outFile: z.string().max(400).describe('저장할 파일 경로(.hwp 또는 .hwpx)'),
        requireUnique: z.boolean().optional().describe('라벨이 두 곳 이상에 맞으면 채우지 않고 rejected 로 알린다(기본 true, false 면 맞는 곳 전부 채움)'),
      },
      annotations: WRITES,
    },
    guard(async (a) => {
      if (valuesHaveRrn({ values: a.values })) return fail(RRN_STOP, RRN_FAIL);
      const f = readHangulFile(a.file);
      if (f.error) return fail(f.error);
      const out = String(a.outFile ?? '').trim();
      const bad = checkOut(f.src, out, ['.hwp', '.hwpx']);
      if (bad) return fail(bad, bad === EXISTS_EDIT ? { exists: out } : {});
      if (!a.values || !Object.keys(a.values).length) return fail('values 를 주세요.');
      const r = await fillHangul(f.bytes, a.values, { out: out.toLowerCase().endsWith('.hwpx') ? 'hwpx' : 'hwp', requireUnique: a.requireUnique !== false });
      if (r.refused) return fail(r.refused, { collisions: r.collisions });
      const rrnBad = await newRrnIn(f.bytes, r.bytes);
      if (rrnBad) return fail(rrnBad, RRN_FAIL);
      const w = writeOut(out, r.bytes);
      if (!w.ok) return written(w, out);
      const missing = r.verified?.missing ?? [];
      const n = { unmatched: r.unmatched.length, rejected: r.rejected.length, leftover: r.leftover.length, losses: r.losses.length, missing: missing.length };
      const incomplete = Object.values(n).some((x) => x > 0);
      return text({
        ok: !incomplete,
        ...(incomplete ? { incomplete: true, error: `다 채우지 못했습니다(못 찾음 ${n.unmatched} · 두 곳 이상 ${n.rejected} · 남은 값 ${n.leftover} · 저장 손실 ${n.losses} · 되읽어 없음 ${n.missing}). 파일은 저장했습니다.` } : {}),
        kind: r.kind,
        file: { path: out, bytes: r.bytes.length, format: r.out },
        filled: r.filled,
        unmatched: r.unmatched,
        rejected: r.rejected,
        leftover: r.leftover,
        losses: r.losses,
        ...(r.verified ? { verified: { checked: r.verified.checked, missing: missing.map(maskExcerpt) } } : {}),
        warnings: r.warnings,
        notice: '한글에서 열어 채운 칸과 쪽 나눔을 확인한 뒤 냅니다.',
      });
    }),
  );

  server.registerTool(
    'patch_hwp_from_markdown',
    {
      title: '고친 마크다운을 원본 한글 파일에 되쓰기(로컬 전용)',
      description:
        "read_hwp_as_markdown 을 layout 'keep' 으로 뽑은 마크다운을 고친 뒤, 바뀐 글자만 원본 hwp·hwpx 에 서식 그대로 되써 새 파일로 저장한다(원본이 hwp 면 .hwp, hwpx 면 .hwpx). " +
        "기본(visual) 원고로는 틀 표가 있는 문서의 원본 위치를 찾지 못해 멈춘다(layout 'keep' 으로 다시 뽑는다). " +
        '되쓰지 못한 편집(문단 추가·삭제, 표 구조 변경, 행 끝 공백 두 칸 줄바꿈 등)과 일부만 반영된 편집(partial)은 skipped(이유·전후 글자, 앞 20건과 skippedTotal)로, 되읽어 대조한 잔차는 verification 으로 돌려주고 ok:false·incomplete:true 로 알린다(되쓴 파일은 저장한다). changes 는 원본과 결과를 다시 읽어 센 줄 차이(removedLines 원본에서 빠진 줄·addedLines 결과에 생긴 줄)다. ' +
        'structure(hwpx 만) = 문단 추가·삭제 반영(기본 false: 원고에 없는 문단을 지우지 않는다). 원본에 없던 주민등록번호 모양이나 가림 표시가 원고에 있으면 멈춘다. 빈 원고는 받지 않는다. 이미 있는 파일은 덮어쓰지 않는다. kordoc(MIT) 으로 되쓴다.',
      inputSchema: {
        file: z.string().max(400).describe('원본 hwp·hwpx 파일 경로'),
        markdownFile: z.string().max(400).describe("고친 마크다운 파일 경로(.md, layout 'keep' 으로 뽑은 것. UTF-8 또는 EUC-KR)"),
        outFile: z.string().max(400).describe('저장할 파일 경로(원본과 같은 형식: .hwp 또는 .hwpx)'),
        structure: z.boolean().optional().describe('hwpx: 문단 추가·삭제 반영(기본 false)'),
      },
      annotations: WRITES,
    },
    guard(async (a) => {
      const f = readHangulFile(a.file);
      if (f.error) return fail(f.error);
      const mdPath = String(a.markdownFile ?? '').trim();
      if (!/\.md$/i.test(mdPath)) return fail('markdownFile 은 .md 파일이어야 합니다.');
      if (!fs.existsSync(mdPath) || !fs.statSync(mdPath).isFile()) return fail(`파일이 없습니다: ${mdPath}`);
      if (fs.statSync(mdPath).size > MAX_MARKDOWN_BYTES) return fail('30MB 를 넘는 마크다운은 받지 않습니다.');
      const out = String(a.outFile ?? '').trim();
      const bad = checkOut(f.src, out, ['.hwp', '.hwpx']);
      if (bad) return fail(bad, bad === EXISTS_EDIT ? { exists: out } : {});
      const md = decodeMarkdown(new Uint8Array(fs.readFileSync(mdPath)));
      if (md === null) return fail('마크다운에 깨진 글자가 있습니다. UTF-8(또는 EUC-KR)로 저장해 주세요.');
      const kind = await hangulKind(f.bytes);
      if (!kind) return fail('한글 문서(HWP 5.x 또는 hwpx)가 아닙니다.');
      const want = out.toLowerCase().endsWith('.hwpx') ? 'hwpx' : 'hwp';
      if (want !== kind) return fail(`원본이 ${kind} 이므로 outFile 도 .${kind} 로 주세요(되쓰기는 형식을 바꾸지 않습니다).`);
      const r = await patchHangul(f.bytes, md, { structure: a.structure === true });
      if (r.refused) return fail(r.refused, r.code ? { code: r.code } : {});
      const v = patchVerdict(r);
      const capped = capSkipped(r.skipped);
      const report = { applied: r.applied, ...capped, partialCount: v.partialCount, warnings: r.warnings, verification: r.verification, changes: r.changes };
      if (!r.success) return fail(`되쓰지 못했습니다: ${r.error}`, report);
      const rrnBad = await newRrnIn(f.bytes, r.bytes);
      if (rrnBad) return fail(rrnBad, RRN_FAIL);
      const w = writeOut(out, r.bytes);
      if (!w.ok) return written(w, out);
      return text({
        ok: !v.incomplete,
        ...(v.incomplete
          ? { incomplete: true, error: `다 되쓰지 못했습니다(건너뜀 ${v.missedCount} · 일부만 반영 ${v.partialCount} · 대조 잔차 ${v.residual ?? '대조 못 함'}). 되쓴 파일은 저장했습니다.` }
          : {}),
        kind: r.kind,
        file: { path: out, bytes: r.bytes.length },
        ...report,
        notice: '한글에서 열어 고친 곳과 쪽 나눔을 확인한 뒤 냅니다.',
      });
    }),
  );

  // ── 퇴고 — 문서 문체 점검(결정론). 규칙은 팩(JSON): 범용 팩·법률 글 AI 팩 + env PROSE_PACK_DIR 의 팩
  server.registerTool(
    'check_prose',
    {
      title: '퇴고: 문서 문체 점검(규칙 팩)',
      description:
        '의견서·보고서·강의안 같은 업무 문서에서 비유·구어 표현, 번역투, AI 문체 상투어, 서식 위반을 줄·칸 단위로 찾는다. > 인용 줄과 [관련 판결] 줄은 원문이라 본문 규칙을 보지 않는다. 표 칸의 「」·“ ” 안은 원문으로 보고 가린다. ' +
        'A = 고칠 표현, B = 문맥을 보고 판단할 표현. 빈도·문장 길이·종결어미 반복 같은 알림은 notes 에 따로 준다. 걸린 곳이 많으면 hits 는 500건까지(A 먼저, 같은 등급은 앞의 것부터) 싣고 truncated 로 알린다(counts 는 전부 센 수). 규칙은 범용 팩(im-not-ai 유래)·법률 글 AI 팩(AI 관용구·줄표는 B, legal 에서 몰리면 A 로 올리고 notes 에 escalate · 구조 알림 structure.*)과 이 PC 의 PROSE_PACK_DIR 팩에서 읽는다. 읽지 못하거나 점검 중 멈춘 팩이 있으면 그 팩을 빼고 ok:false·incomplete:true 와 skipped(고정 코드)로 알린다. ' +
        '공개 팩의 걸림에는 걸린 글자·고칠 말·규칙 이름이 붙는다. 비공개 팩은 위치·등급·짧은 사유만 주고(PROSE_ALLOW_FULL=1 인 PC 에서는 전부), full 을 달라고 했는데 줄였으면 withheld 로 알린다. 주민등록번호 모양이 있으면 점검하지 않고 rrnLines(줄 번호만)로 알린다. 모델을 부르지 않고, 문서 글을 밖으로 보내지 않는다.',
      inputSchema: {
        text: PROSE_TEXT_SCHEMA.describe('문서 글(40만 자까지). deck은 한 줄에 한 문단 또는 PPTX 문단 배열 [{slide, shape, text}]. slide는 장 번호, shape는 도형 번호.'),
        genre: PROSE_GENRE_SCHEMA.optional().describe('legal(기본: 의견서·조사보고서) / consulting / lecture / general / deck(비공개 deck 절 필요) / official(general 규칙으로 돌되 범용 팩의 법률 트랙 keep 5항목은 legal 처럼 꺼진다. 응답 genre 는 general, requestedGenre 는 official). 장르별 검사는 팩에 달려 있다'),
        detail: DETAIL_SCHEMA.optional().describe('비우면 공개 팩은 전부·비공개 팩은 위치만 / brief 모든 팩을 위치·등급·짧은 사유만 / full 비공개 팩도 전부(이 PC 가 허용할 때만)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) => {
      // 원문에서 찾는다(JSON 으로 감싸면 탭·줄바꿈 구분을 놓친다) — 멈추면 숫자 없이 줄 번호만
      if (Array.isArray(a.text) && a.genre !== 'deck') return text({ ok: false, error: 'INVALID_ARGS' });
      const stop = rrnStop(a.text);
      if (stop) return text(stop);
      // 점검·오류 처리는 lib/prose/toego.mjs 한 곳(가벼운 실행 파일 dist/toego.mjs 와 같은 함수)
      return text(proseResult(a));
    },
  );

  // ── 퇴고 — 공개 규범 점검(결정론). 규칙은 공개 규범이라 코드(lib/prose/norms.mjs)에 있다
  server.registerTool(
    'check_norms',
    {
      title: '퇴고: 띄어쓰기·문장 부호·쉼표 점검(한글 맞춤법)',
      description:
        '한글 맞춤법(문화체육관광부 고시 제2017-12호)의 제5장 띄어쓰기와 부록 「문장 부호」, 그리고 연결어미 뒤 쉼표(~하였고, ~경우, 꼴. 규정이 아니라 업무 문서 관행)를 줄 단위로 찾는다. ' +
        'A = 규정(쉼표는 관행)이 명시한 것을 어긴 곳, B = 규정이 권하는 쪽과 다르거나 문맥을 봐야 하는 곳. 규정이 둘 다 허용하는 것(단위 명사·보조 용언 붙여 쓰기 등)은 보지 않는다. ' +
        '보지 않는 줄은 검사마다 다르다. 띄어쓰기: # 제목·| 표·--- ·[관련 …]·[질의 …] 줄, > 인용 줄과 문장 안 “ ” 인용(quote 를 켜면 인용은 본다). 문장 부호: 같은 줄들과 따옴표 안 글자(quote 를 켜면 모두 본다). ' +
        '쉼표: > 인용·# 제목·그림 줄과 “ ” ‘ ’ 「 」 " " 안(quote 와 상관없이 늘 뺀다). | 표 줄과 [관련 …] 줄은 본다. warnOnly 를 켜면 쉼표 걸림을 B 로 낸다(PDF 에서 뽑은 글처럼 인용 표시가 사라진 글). ' +
        '문서 안 일관성 검사 둘은 checks 에 적어야만 돈다(B 만, 규정이 아니라 업무 문서 관행): listEnd = 같은 목록(- · * · 1. · 1) 줄, 항목 3개 이상)에서 대부분 문장(~다.)으로 끝나는데 몇 항목만 서술어 없이 끝나거나 그 반대(소수가 1/3 이하일 때만, 끝 괄호는 떼고 그 앞말로 판단), abbrev = 「한국」+X 꼴 기관 정식 명칭이 있는데 X 를 「(이하 「X」)」 정의 없이 쓴 곳과 기관 약칭을 정의보다 앞에서 쓴 곳(따옴표 안·> 인용·# 제목 줄은 빼고 표 줄은 본다). ' +
        'spell(표기)도 checks 에 적어야만 돈다(B 만): 맞춤법 본문·표준어가 한 꼴만 인정하는 낱말(됬·되요→돼요·함으로서→함으로써·몇 일→며칠·할께→할게·할려고→하려고·탐탁치→탐탁지·댓가→대가·환률→환율 등)을 띄어쓰기와 같은 줄에서 찾는다. ' +
        'plain(평이한 말)을 checks 에 넣으면 이중 피동(되어지다·보여지다·잊혀지다)과 겹친 말(약 10명 정도·매주마다·미리 예약하다)을 띄어쓰기와 같은 줄에서 찾아 B 로 알리고, 고칠 말은 걸린 표현에 맞춰 준다. 수량에 단위가 없거나(약 20 정도) 뜻이 둘인 낱말(약·사전·매)이 다른 뜻으로 읽힐 수 있는 꼴은 알리지 않는다. ' +
        '검사마다 counts(전부 센 수)와 hits(500건까지, A 먼저, 넘으면 truncated)를 준다. 주민등록번호 모양이 있으면 점검하지 않고 rrnLines(줄 번호만)로 알린다. 모델을 부르지 않고, 문서 글을 밖으로 보내지 않는다.',
      inputSchema: {
        text: TEXT_SCHEMA.describe('점검할 문서 글(md 또는 평문, 40만 자까지)'),
        checks: NORM_CHECKS_SCHEMA.optional().describe('spacing(띄어쓰기) / punct(문장 부호) / comma(연결어미 뒤 쉼표) / listEnd(목록 끝맺음) / abbrev(기관 약칭) / spell(표기) / plain(이중 피동·겹친 말). 비우면 앞의 셋(listEnd·abbrev·spell·plain 은 적어야 돈다)'),
        quote: z.boolean().optional().describe('켜면 띄어쓰기(spacing)·문장 부호(punct)·표기(spell)·평이한 말(plain) 검사에서 > 인용 줄과 “ ” 원문 인용도 본다. 쉼표·목록 끝맺음·기관 약칭에는 영향이 없다. 기본 끔'),
        warnOnly: z.boolean().optional().describe('켜면 쉼표 걸림을 B(경고)로 낸다. 기본 끔'),
        wrapped: z.boolean().optional().describe('PDF 에서 뽑은 글처럼 쪽 너비로 줄이 끊긴 글이면 켠다. 문단 안 줄을 이어 보고, 이은 자리를 덮는 걸림은 B 와 lineBreak:true 로 낸다(원문에 그 자리 빈칸이 있었는지 알 수 없다). 줄·칸은 원래 줄 기준. 기본 끔'),
        genre: GENRE_SCHEMA.optional().describe('legal 이면 연결어미 뒤 쉼표를 B 로 낸다(긴 법률 문장의 쉼표는 읽기를 돕기도 한다). 비우면 종전처럼 A'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) => {
      // 원문에서 찾는다(JSON 으로 감싸면 탭·줄바꿈 구분을 놓친다) — 멈추면 숫자 없이 줄 번호만
      const stop = rrnStop(a.text);
      if (stop) return text(stop);
      return text(normsResult(a));
    },
  );

  // ── 퇴고 — 의미범주·AI 수사 점검(결정론). 식·낱말·규칙은 비공개 팩(PROSE_PACK_DIR)의 semantic·rhetoric 절에만 있다
  const PRIVATE_ONLY =
    '규칙은 이 PC 의 PROSE_PACK_DIR 비공개 팩에서만 읽는다. 그 팩이 없거나 읽지 못하면 점검하지 않고 ok:false·incomplete:true 와 code(고정 코드)로 알린다. ' +
    '걸림은 위치·참조값만 주고(PROSE_ALLOW_FULL=1 인 PC 에서는 걸린 조각까지), full 을 달라고 했는데 줄였으면 withheld 로 알린다. hits 는 500건까지 싣고 넘으면 truncated. ' +
    '주민등록번호 모양이 있으면 점검하지 않고 rrnLines(줄 번호만)로 알린다. 모델을 부르지 않고, 문서 글을 밖으로 보내지 않는다.';
  server.registerTool(
    'check_semantic',
    {
      title: '퇴고: 의미범주 점검',
      description:
        '추상 개념을 사물·몸짓처럼 쓰는 비유 표현을 줄 단위로 찾는다. 팩이 정한 건너뛸 줄과 가릴 구간 안은 보지 않는다. ' +
        PRIVATE_ONLY,
      inputSchema: {
        text: TEXT_SCHEMA.describe('점검할 문서 글(md 또는 평문, 40만 자까지)'),
        genre: LABEL_SCHEMA.optional().describe('장르 이름(기본 legal). 팩에 그 장르의 허용 낱말이 있으면 그 낱말은 걸지 않는다'),
        detail: DETAIL_SCHEMA.optional().describe('brief 위치·참조값만 / full 걸린 조각까지(이 PC 가 허용할 때만)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) => {
      const stop = rrnStop(a.text);
      if (stop) return text(stop);
      return text(semanticResult(a));
    },
  );
  server.registerTool(
    'check_rhetoric',
    {
      title: '퇴고: AI 수사 점검',
      description:
        '생성형 모델 글에 잦은 수사 틀을 문장 단위로 찾는다. 줄로 갈린 문장은 이어 보고, 인용부호 안은 가린다. ' +
        'A = 고칠 수사, B = 문맥을 보고 판단할 수사. 등급은 트랙(legal·blog·consult·lecture)마다 다르다. counts 는 전부 센 수다. ' +
        PRIVATE_ONLY,
      inputSchema: {
        text: TEXT_SCHEMA.describe('점검할 문서 글(md 또는 평문, 40만 자까지)'),
        track: LABEL_SCHEMA.optional().describe('legal(기본) / blog / consult / lecture. 그 밖의 이름은 legal 로 보고 부른 이름을 requestedTrack 에 남긴다'),
        detail: DETAIL_SCHEMA.optional().describe('brief 위치·등급·참조값만 / full 걸린 조각·고칠 방향까지(이 PC 가 허용할 때만)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) => {
      const stop = rrnStop(a.text);
      if (stop) return text(stop);
      return text(rhetoricResult({ text: a.text, track: a.track, detail: a.detail })); // 화면은 500건 상한(게이트만 allA)
    },
  );
  // ── 퇴고 — 윤문 뒤 보존 대조(결정론). 대조 규칙은 공개(lib/prose/preserve.mjs, im-not-ai 발상 + [관련 …] 블록·법령 용어)
  server.registerTool(
    'check_rewrite',
    {
      title: '퇴고: 윤문 전후 보존 대조',
      description:
        '윤문 전 글(before)과 윤문한 글(after)을 견주어, 윤문이 바꾸면 안 되는 것이 바뀌었는지 줄 단위로 찾는다. 항목은 일곱이다. ' +
        '같은 문장은 통째로 맞추고, 바뀐 곳은 문장끼리 짝을 지어 짝 문장 안에서 견준다(글 전체 개수로 상쇄하지 않는다). ' +
        '수치(부호·값·만억·단위·이상이하 같은 비교어를 한 덩이로, 날짜와 조·항·호는 한 덩이로 센다. 짝 문장 안 차례가 바뀌어도 훼손. 전각 숫자·천 단위 쉼표·날짜 표기는 같은 값, 만·억 환산은 하지 않는다. 문장 머리 번호 1) · ① 같은 목록 꼴은 세지 않는다) · ' +
        '인용(“ ” 「 」 『 』 ‘ ’ 〈 〉 《 》, 짝이 맞는 곧은 따옴표, 머리줄 없는 > 줄 전체 안 글자. 부호만 걷어내도 훼손) · 판례 블록([관련 판결]·[관련 판례] 같은 [관련 …] 머리줄과 이어지는 > 줄, > 줄이 없으면 빈 줄 건너 원문 줄. check_citations 와 같은 범위이고 글자 그대로, 블록끼리 자리를 바꿔도 훼손. 블록으로 못 읽은 [관련 … 줄은 unrecognized 로 알리고, [관련 판결: … 처럼 판례 종류 이름이 붙은 줄은 빈 줄 앞까지 글자 그대로 견준다) · ' +
        '법령 용어(근로자·사용자·해고·징계·정당한 이유 같은 작은 공개 목록, legal 이면 하여야·할 수 있·아니하 도. 어간으로 센다. 당사자·징계 수위의 자리 맞바꿈도 훼손) · ' +
        '당위·추측 표현(~하여야 한다·~아니 된다 / ~로 보인다·~보기 어렵다 / ~바람직하다 같은 표현이 짝 문장에서 사라졌거나 생겼는지, 다른 절로 옮겨 붙었는지) · ' +
        '부정 표현(않·못·아니·없·부당·무효 같은 부정이 짝 문장에서 생겼거나 사라졌는지. 아니한다와 않는다는 같다) · ' +
        '대구(~가 아니라 같은 꼴이 5개 이상에서 0개가 되었거나 두 항이 맞바뀌었는지). 판례 블록 안 글은 블록 항목만 본다. ' +
        '항목마다 status(보존됨 또는 훼손)·count 와 changes(무엇이 어떻게: kind·줄·전후 짧은 글, 100건까지, 넘으면 truncated)를 준다. ' +
        '글자 변경률(같은 문장은 통째로 맞추고 바뀐 문단 안은 글자 최장 공통 부분으로 셈, 공백 덩어리는 한 칸)이 30% 이상이면 경고, 50% 이상이면 중단으로 changeRate.level 에 싣는다. 계산 예산을 넘은 문단은 짝 문장끼리 센 일치로 실제보다 높게(보수적으로) 셈하고 approximate 로 알린다. ' +
        '맨 위 status 는 하나다: 변경률 50% 이상이면 변경률 초과, 아니면 훼손 항목이 있으면 훼손, 아니면 30% 이상이면 변경률 초과, 아니면 보존됨. ' +
        '보존됨은 코드가 본 항목이 같다는 표시일 뿐 글 뜻 전체가 같다는 뜻이 아니다. 주민등록번호 모양이 있으면 대조하지 않고 rrnLines(before·after 줄 번호만)로 알린다. 모델을 부르지 않고, 문서 글을 밖으로 보내지 않는다.',
      inputSchema: {
        before: TEXT_SCHEMA.describe('윤문 전 글(md 또는 평문, 40만 자까지)'),
        after: TEXT_SCHEMA.describe('윤문한 글(md 또는 평문, 40만 자까지)'),
        genre: GENRE_SCHEMA.optional().describe('legal(기본: 의견서·조사보고서, 법령 문장 꼴 하여야·할 수 있·아니하 도 용어로 본다) / consulting / lecture / general / official'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (a) => {
      // 원문에서 찾는다(JSON 으로 감싸면 탭·줄바꿈 구분을 놓친다) — 멈추면 숫자 없이 줄 번호만
      const stop = rewriteRrnStop(a.before, a.after);
      if (stop) return text(stop);
      return text(rewriteResult(a));
    },
  );

  server.registerTool(
    'stamp_exhibit_pdf',
    {
      title: '서증 PDF 첫 장에 호증 표시 날인(로컬 전용)',
      description:
        '노동청·노동위원회·법원에 내는 서증 PDF 의 첫 장 상단 여백에 세로형 호증 표시(10×50mm 고무인 모양, 「사 제19호증」)를 그려 새 PDF 로 저장한다. 첫 장에만 찍고 나머지 쪽은 건드리지 않는다. ' +
        '위치는 대법원 전자민원센터 안내(첫 페이지 왼쪽 또는 오른쪽의 중간 상단부분)를 따라 기본 우측 상단(오른쪽 12mm·위 8mm), side 로 왼쪽. 쪽이 작아 도장이 쪽 높이의 25% 를 넘으면 줄인다. ' +
        'pad=always 면 첫 장을 지정한 쪽으로 34mm 넓혀 그 여백에 찍는다(PPT·캡처처럼 상단까지 내용이 찬 서증). 접두어는 제출처와 우리 쪽 지위에 맞게 고른다(법원 갑·을·병, 노동위원회 근·사, 가처분 소갑·소을). ' +
        '글자는 글꼴을 넣지 않고 윤곽선으로 그려 파일이 거의 커지지 않는다. 본문과 겹치는지는 보지 않으므로(overlapChecked:false) 결과 첫 장 상단을 눈으로 확인한다. pad=always 는 원본 내용을 원래 보이던 범위로 잘라 두어 숨겨 둔 영역이 새 여백에 드러나지 않는다. ' +
        '첫 장이 돌아가 있거나, 암호가 걸렸거나, 전자서명이 들어 있거나(날인하면 서명이 깨진다), 확대 배율이 걸렸거나, 쪽이 작아 여백에 도장이 들어가지 않으면 멈춘다. 이미 있는 파일은 덮어쓰지 않는다.',
      inputSchema: {
        file: z.string().max(400).describe('서증 PDF 경로'),
        outFile: z.string().max(400).describe('저장할 PDF 경로(.pdf, 없는 파일, 입력과 다른 경로)'),
        prefix: z.string().min(1).max(3).optional().describe('접두어(기본 사). 예: 갑·을·병·증·근·노·사·소갑·소을'),
        number: z.number().int().min(1).max(9999).optional().describe('호증 번호. 비우면 번호칸이 빈 도장(손으로 적는다)'),
        sub: z.number().int().min(1).max(99).optional().describe('가지번호(사 제9호증의 1 이면 1). number 가 있어야 한다'),
        side: z.enum(['right', 'left']).optional().describe('상단 여백의 오른쪽(기본)·왼쪽'),
        pad: z.enum(['never', 'always']).optional().describe('always = 첫 장을 34mm 넓혀 그 여백에 찍는다. 기본 never'),
        color: z.enum(['red', 'purple', 'black']).optional().describe('잉크 색(기본 red)'),
      },
      annotations: WRITES,
    },
    guard(async (a) => {
      if (argsLookLikeRrn(a)) return fail(RRN_STOP);
      if (a.sub != null && a.number == null) return fail('가지번호(sub)는 호증 번호(number)와 함께 주세요.');
      const f = readInput(a.file, { ext: /\.pdf$/i, kind: 'PDF', max: MAX_PDF, maxLabel: '100MB' });
      if (f.error) return fail(f.error);
      const out = String(a.outFile ?? '').trim();
      const bad = checkOut(f.src, out, ['.pdf']);
      if (bad) return bad === EXISTS_EDIT ? fail(bad, { exists: out }) : fail(bad);
      if (String.fromCharCode(...f.bytes.slice(0, 5)) !== '%PDF-') return fail('PDF 파일이 아닙니다.');
      const fontBytes = new Uint8Array(fs.readFileSync(stampFontPath()));
      let r;
      try {
        r = await stampExhibitPdf(f.bytes, fontBytes, a);
      } catch (e) {
        if (e instanceof StampStop) return fail(e.message);
        return fail('PDF 를 읽지 못했습니다. 파일이 깨졌을 수 있으니 PDF 보기 프로그램에서 열어 다시 저장해 주세요.');
      }
      const w = writeOut(out, r.bytes);
      if (!w.ok) return written(w, out);
      return text({
        ok: true,
        file: { path: out, bytes: r.bytes.length },
        label: r.label,
        side: r.side,
        padded: r.padded,
        pages: r.pages,
        firstPageMm: { width: Math.round(r.pageMm.w * 10) / 10, height: Math.round(r.pageMm.h * 10) / 10 },
        overlapChecked: false,
        notice: '본문과 겹치는지는 보지 않았습니다. 결과 첫 장 상단을 눈으로 확인하고, 내용 위에 찍혔으면 side 를 바꾸거나 pad=always 로 다시 만들어 주세요. 증거 목록의 번호와 찍힌 번호도 맞춰 보세요.',
      });
    }),
  );
}
