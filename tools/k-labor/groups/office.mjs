// 오피스 묶음 — xlsx 서식 검사·행 추출·원본 서식 그대로 채우기·사양(JSON)으로 만들기 + 회의·TBM·전파본·교안 pptx 만들기·읽기 + 마크다운 → 워드(docx).
//   inspect_xlsx · extract_xlsx_rows · fill_xlsx_template · make_xlsx_from_spec · make_meeting_pptx · extract_pptx · make_tbm_pptx · make_broadcast_pptx · make_education_pptx · extract_docx · make_docx_from_markdown (+ 원격 …_bytes)
// 엔진 = src/lib/office(바이트 입출력 순수 함수). 이 파일만 경로를 읽고 쓴다.
// ★ stdio 판(server.mjs)은 파일 경로로 받는다. 결과 파일은 writeNew(덮어쓰지 않음).
// ★ 공개 문구 금지어 + 포괄·대신·대행·대리·지도를 이 묶음의 글(설명·결과)에 쓰지 않는다.
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
// 엔진은 라이브러리 입구(k-labor/office) 하나로만 부른다 — SafeClaw·작업자와 같은 함수·같은 Result
import { DEFAULT_LIMITS, DESIGN_IDS, DESIGN_VISIBILITY, extractDocx, extractPptx, extractXlsxRows, fillXlsxTemplate, inspectXlsx, makeBroadcastPptx, makeDocxFromMarkdown, makeEducationPptx, makeMeetingPptx, makeTbmPptx, makeXlsxFromSpec } from '@/lib/office';
import {
  MAX_MCP_BODY_BYTES,
  REMOTE_OFFICE_LIMITS,
  REMOTE_OFFICE_MAX_BASE64_CHARS,
  REMOTE_OFFICE_MAX_INPUT_BYTES,
  REMOTE_OFFICE_MAX_OUTPUT_BYTES,
} from '@/lib/mcp/request-boundary';
import { argsLookLikeRrn, docHasRrn, looksLikeRrn, text, textHasRrn, valuesHaveRrn, writeNew } from '../lib/common.mjs';

/** 파일 경로 입출력 — 이 PC 에서만 */
export const officeLocalOnly = ['inspect_xlsx', 'extract_xlsx_rows', 'fill_xlsx_template', 'make_xlsx_from_spec', 'make_meeting_pptx', 'extract_pptx', 'make_tbm_pptx', 'make_broadcast_pptx', 'make_education_pptx', 'extract_docx', 'make_docx_from_markdown'];
/** base64 입출력 — fs 없음, 원격판(remote.mjs)에 싣는다 */
export const officeRemoteSafe = ['inspect_xlsx_bytes', 'extract_xlsx_rows_bytes', 'fill_xlsx_template_bytes', 'make_xlsx_from_spec_bytes', 'make_meeting_pptx_bytes', 'extract_pptx_bytes', 'make_tbm_pptx_bytes', 'make_broadcast_pptx_bytes', 'make_education_pptx_bytes', 'extract_docx_bytes', 'make_docx_from_markdown_bytes'];
export const officeTools = [...officeLocalOnly, ...officeRemoteSafe];

const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const fail = (error, extra = {}) => text({ ok: false, error, ...extra });
const RRN_STOP = '입력에 주민등록번호 모양의 숫자가 있어 멈췄습니다. 이 도구는 주민등록번호를 받지 않습니다.';
const EXISTS = '이미 있는 파일은 덮어쓰지 않습니다. outFile 을 바꿔 주세요.';
const MAX_FILE = 20 * 1024 * 1024;
const NOT_SUPPORTED = '.xls(옛 형식)·암호 걸린 파일·매크로 파일(xlsm)·엑셀 라이브러리가 열지 못하는 파일은 지금 받지 않습니다. 엑셀에서 .xlsx 로 다시 저장해 주세요.';

const value = z.union([z.string().max(4000), z.number(), z.boolean(), z.null()]);
const cellsSchema = z.array(z.object({ sheet: z.string().max(100), cell: z.string().max(20), value: value.optional(), formula: z.string().max(8192).optional().describe("수식 칸의 수식을 바꿀 때(예 '=13200*C3'). value 와 둘 중 하나만") })).max(5000).optional().describe('칸 하나씩 채우기 — 값은 value, 수식 칸의 수식 교체는 formula');
const rowsSchema = z
  .object({
    sheet: z.string().max(100),
    startRow: z.number().int().min(1).max(1_000_000).describe('첫 자료 행 번호(1부터)'),
    columns: z.record(z.string().max(3), z.string().max(100)).describe('열 문자 → data 의 키(예 {"A":"id"})'),
    data: z.array(z.record(z.string().max(100), value.optional())).max(50_000),
    overflow: z.enum(['error', 'insertRows']).optional(),
  })
  .optional()
  .describe('표 행 채우기');
const specSchema = z
  .object({
    sheets: z
      .array(
        z.object({
          name: z.string().max(100),
          title: z.string().max(400).optional(),
          style: z.literal('report').optional(),
          info: z.array(z.object({ label: z.string().max(400), value: z.string().max(32767) })).max(200).optional(),
          rowHeight: z.number().positive().max(409).optional(),
          notes: z.array(z.string().max(32767)).max(200).optional(),
          columns: z.array(z.object({
            key: z.string().max(100),
            header: z.string().max(400),
            width: z.number().min(0).max(255).optional(),
            wrap: z.boolean().optional(),
            align: z.enum(['left', 'center', 'right']).optional(),
            group: z.string().max(400).optional(),
            tones: z.record(z.string(), z.enum(['red', 'amber', 'green', 'gray'])).optional(),
          })).max(200),
          headerRows: z.array(z.array(z.string().max(400).nullable()).max(200)).max(20).optional(),
          merges: z.array(z.string().max(30)).max(1000).optional(),
          validations: z.array(z.object({ range: z.string().max(30), list: z.array(z.string().max(255)).max(100) })).max(200).optional(),
          freeze: z.string().max(20).optional(),
          print: z
            .object({ orientation: z.enum(['landscape', 'portrait']), paper: z.literal('A4'), fitToWidth: z.number().int().min(1).max(10).optional(), printTitlesRows: z.string().max(20).optional(), footer: z.literal('page').optional() })
            .optional(),
          rows: z.array(z.record(z.string().max(100), value.optional())).max(50_000).optional(),
        }),
      )
      .max(50),
  })
  .describe('서식 사양');

// 회의 PPTX 스냅숏 — 엔진(makeMeetingPptx)이 내용을 검사하므로 여기서는 모양과 크기만 본다
const item = z.record(z.string().max(100), z.any());
const items = (n) => z.array(item).max(n).optional();
// 위험요인 — 대책 뒤 빈도·강도(선택, 1~5 정수, 둘 다 주거나 둘 다 비운다. null = 없음). 엔진 검사(deck-common residualErrors)와 같은 규칙
//   오류 글도 엔진과 같은 한국어(「<칸>: 1~5 정수여야 한다」) — 형식·소수·범위 밖 모두 같은 글
const residualScore = (key, what) => {
  const message = `${key}: 1~5 정수여야 한다`;
  return z
    .number({ invalid_type_error: message })
    .int({ message })
    .min(1, { message })
    .max(5, { message })
    .nullish()
    .describe(`대책 뒤 ${what}(1~5 정수, 선택) — residualFrequency·residualSeverity 는 둘 다 주거나 둘 다 비운다. design 이 editorial·consulting 일 때 회의 전 검토안·전파본에만 「대책 전 → 대책 뒤」 점수를 싣는다 — 대책 전 빈도·강도가 양의 정수이고 대책 뒤 빈도·강도가 축마다 대책 전보다 크지 않을 때만, 척도 상한(scale)은 보지 않는다. 못 실으면 빼고 warnings. 확정본·TBM·교안은 값 검사만 하고 싣지 않는다`);
};
// TBM·교안 엔진(hazardErrors)이 검사하는 위험요인 필수·선택 칸 — 공개 스키마 설명으로 알린다
const HAZARD_DESC = '위험요인 1개 이상(TBM 은 작업마다), 없으면 INVALID_ARGS 로 거절. 각 위험요인 필수: id(글자)·situation(글자)·measures(글자 배열). 선택: cause·consequence·grade(글자), frequency·severity(숫자), acceptability(unacceptable·conditional·acceptable), kind(new·changed·unchanged), seriousConcern(참·거짓), anchors(글자 배열), residualFrequency·residualSeverity';
const hazardItem = item
  .and(z.object({ residualFrequency: residualScore('residualFrequency', '빈도'), residualSeverity: residualScore('residualSeverity', '강도') }))
  .refine((h) => (h.residualFrequency == null) === (h.residualSeverity == null), { message: 'residualFrequency·residualSeverity 는 둘 다 주거나 둘 다 비운다' });
// 사진 한 모양(회의·TBM·교안·전파본 공용) — 상한 data 8,000,000자·200장은 원격 요청 본문 상한과 별개로 둔 값이라 바꾸지 않는다.
// 엔진이 머리·구조까지 읽어 PNG·JPEG 만 받고(깨진 사진은 INVALID_ARGS), 실을 때 EXIF·글 덩어리를 걷어 내고 EXIF 방향을 반영한다.
// 오류 글은 한국어(zod 3 — 글자 칸은 required_error·invalid_type_error·max message, 고르는 칸은 enum message)
/** 사진 글자 칸 — 없음·글자 아님·길이 넘침을 한국어로. josa = 「은/는」 중 칸 이름에 맞는 것 */
const photoText = (name, josa, max) =>
  z.string({ required_error: `${name} 필수(글자)`, invalid_type_error: `${name} ${josa} 글자여야 한다` }).max(max, { message: `${name} ${josa} ${max.toLocaleString('en-US')}자까지` });
const photoSchema = z.object(
  {
    itemId: photoText('itemId', '는', 100).describe('before·after = 전회 조치 id(prior[].id), site = 위험요인 id(hazards[].id)'),
    side: z.enum(['before', 'after', 'site'], { message: 'side 는 before·after·site 중 하나' }).describe('before·after = 완료된 전회 조치의 조치 전·후(회의 사전 P5·확정본 F4 뒤·전파본 B5 뒤), site = 위험요인 현장 사진(신규·변경 위험요인 — 회의 사전 P6 뒤·확정본 F4 뒤·전파본 B2 뒤, TBM 작업 장 뒤·교안 E3 뒤)'),
    data: photoText('data', '는', 8_000_000).optional().describe('사진 바이트(base64, 데이터 URL 머리 없이) — PNG·JPEG'),
    file: photoText('file', '은', 400).optional().describe('사진 파일 경로(로컬 판만, png·jpg)'),
    mime: photoText('mime', '은', 40).optional().describe('image/png·image/jpeg(없으면 바이트로 판정)'),
    caption: photoText('caption', '은', 200).optional().describe('사진 설명(200자) — 사진 곁에 보이고 대체 텍스트로도 쓴다'),
  },
  { invalid_type_error: 'photos 의 항목은 객체여야 한다', required_error: 'photos 의 항목은 객체여야 한다' },
);
/** TBM·교안 사진 — 위험요인 현장 사진(site)만 */
const sitePhotoSchema = photoSchema.extend({ side: z.enum(['site'], { message: 'side 는 site 만(위험요인 현장 사진)' }).describe('site 만 — itemId 는 위험요인 id') });
/** TBM 사진 — 현장 사진 + 실을 작업(taskId, 같은 위험요인 id 가 여러 작업에 있을 때) */
const tbmPhotoSchema = sitePhotoSchema.extend({ taskId: photoText('taskId', '는', 100).optional().describe('이 사진을 실을 작업 id(tasks[].id, 선택) — 없으면 그 위험요인을 카드에 처음 실은 작업 뒤에 한 번만') });
/** 사진 목록 — 200장까지, 오류 글 한국어 */
const photosOf = (schema) => z.array(schema, { invalid_type_error: 'photos 는 배열이어야 한다' }).max(200, { message: 'photos 는 200장까지' }).optional();
const PHOTO_DESC =
  '사진 받는 형식 = PNG·JPEG, HEIC 는 부르는 쪽에서 JPEG 로(아이폰 HEIC·AVIF·WebP·GIF·TIFF·BMP 는 형식 이름을 알려 주는 INVALID_ARGS). ' +
  '머리·구조까지 읽어(픽셀은 풀지 않는다) 깨졌거나 가로세로 비가 50:1·화소 1억을 넘으면 INVALID_ARGS, 실을 때 EXIF·위치·기기 정보를 걷어 내고 EXIF 방향대로 돌려 원본 비율로 싣는다.';
const SITE_PHOTO_DESC = `photos(선택, side site 만) = 위험요인 현장 사진 — 덱에 실린 위험요인의 사진만 두 장씩 싣고 나머지는 warnings. ${PHOTO_DESC}`;
const REMOTE_NO_FILE = '원격판은 사진 경로(file)를 받지 않습니다. data(base64)로 주세요.';
/** 로컬판 — 사진 경로(file)만 준 사진이 있나(읽어서 data 로) */
const hasFilePhoto = (snapshot) => Array.isArray(snapshot?.photos) && snapshot.photos.some((p) => p?.file && !p.data);
/** 원격판 — 사진에 file 칸이 있나(data 와 함께여도 거절 — 원격은 경로를 받지 않는다) */
const hasFileField = (snapshot) => Array.isArray(snapshot?.photos) && snapshot.photos.some((p) => p != null && typeof p === 'object' && p.file !== undefined);
const snapshotSchema = z
  .object({
    kind: z.enum(['pre', 'final']).optional(),
    site: z.string().max(200),
    cycle: z.string().max(200),
    basisDate: z.string().max(40),
    status: z.object({ label: z.enum(['초안', '확정']), version: z.number().int().min(1).optional() }),
    scaleId: z.string().max(100),
    scaleName: z.string().max(200),
    prior: items(1000),
    hazards: z.array(hazardItem.and(z.object({
      measures: z.object({ technical: z.string().nullish(), education: z.string().nullish(), management: z.string().nullish(), unclassified: z.string().nullish() }).passthrough().nullish(),
      owner: z.string().nullish(),
      due: z.string().nullish(),
    }))).max(1000).optional(),
    photos: photosOf(photoSchema),
    opinions: items(1000).describe('근로자 의견(id·from·text·relatedIds 등) — from(낸 사람)은 역할만 적고 실명은 적지 않는다(예 「작업자(역할)」). design 이 editorial·consulting 이면 전파본 맨 앞 회의일·의견 장에 그 글을 인용한다'),
    questions: items(500),
    decisions: items(500),
    actions: items(1000),
    deferred: items(1000),
    bestPractices: items(100),
    actualMeetingDate: z.string().nullish().describe('실제 회의일. 비우면 예정일·기존 표시를 따르고, 문자열 "미기재"를 주면 확정본과 전파본에 미기재로 표시한다'),
    attendees: z.object({
      planned: items(200),
      actual: z.array(item.and(z.object({ participantCount: z.number().int().nonnegative().optional() }))).max(200).optional(),
      workerRepresentativeParticipated: z.boolean().nullable().optional().describe('회의 단위 근로자대표 참여. null은 미확인'),
    }).optional(),
    anchors: items(5000),
  })
  .passthrough()
  .describe('회의 스냅숏(사업장·회차·기준일·상태·척도·전회 항목·위험요인·사진·의견·결정 질문·근거 anchor 등)');
/**
 * 디자인 프리셋(전파·회의·TBM·교안 덱 공용) — 스키마 목록(enum)·설명에는 보이는 기본 프리셋만 싣는다.
 * 그 밖의 값은 스키마에서 막지 않고 그대로 엔진에 넘긴다(.catch) — 숨김(legacy) 이름은 엔진이 받아 그리고(이름으로 부르던 호출 호환),
 * 없는 이름·문자열이 아닌 값은 엔진이 입력 오류(보이는 둘만 안내)로 돌려준다.
 * catch 함수는 ctx 없이도 던지지 않아야 한다 — zod 4(운영 경로는 루트 zod)는 JSON 스키마를 만들 때 ctx 없이 한 번 불러 보고, 던지면 tools/list 전체가 실패한다
 */
const VISIBLE_DESIGNS = DESIGN_IDS.filter((id) => DESIGN_VISIBILITY[id] === 'default');
const designOpt = z
  .enum(VISIBLE_DESIGNS)
  .catch((ctx) => ctx?.input)
  .optional()
  .describe('디자인 프리셋 — editorial(에디토리얼: 미색 바탕·먹색 머리줄·한 줄 결론 제목)·consulting(컨설팅 보고서: 남색 실행 제목·핵심 내용 판). 전 장의 제목 영역·색·부품 배치가 바뀌고 판형 기본이 16:9 가 된다. 둘 다 특수 구성을 더한다 — 전파본은 회의일·의견 인용 장, 대책 장은 기한별 열 + 위험요인별 조치 계획(단계 화살표·대책 전·뒤 점수 표), 회의 전 검토안·교안은 빈도·강도 점 척도 장. 미지정이면 기본 먹색 A4');
const meetingOpts = {
  kind: z.enum(['pre', 'final']).optional().describe("pre = 회의 전 검토안(P1~P10), final = 회의 후 확정본(F1~F8). 비우면 snapshot.kind, 없으면 pre"),
  fontFace: z.string().max(60).optional().describe('글꼴(기본 맑은 고딕)'),
  layout: z.enum(['A4', '16:9']).optional().describe('판형(기본 A4 가로, design 을 고르면 기본 16:9)'),
  design: designOpt,
};
const DOCX_DESC =
  '마크다운 원고를 워드(docx) 파일로 만든다. 서식은 한글 변환(make_hwpx_from_markdown)과 같다 — 휴먼명조, 본문 12pt, 제목 16·14·12·12pt(# 은 가운데, ## 앞에 □ — 이미 1.·가.·①·□ 로 시작하면 붙이지 않음), Ⅰ~Ⅹ 로 시작하는 ## 앞에서 쪽 나눔, '
  + '**굵게**·판례 번호 자동 굵게, - 글머리표(* 목록·##### 이하 제목·> 인용은 글자 그대로), 표(첫 행 머리행 음영·쪽마다 반복, 열 폭 자동, :---: 가운데·---: 오른쪽, 칸 안 <br> 줄바꿈, 7열 이상 8pt, 63열까지), 끝 날짜 줄부터 서명부 오른쪽 정렬, 아래 가운데 「- N -」 쪽번호. '
  + '줄간격은 고정값(글자 크기 × 160% 또는 200%). preset = internal(내부 문서: 행간 160%, 워드 본문 여백 위·아래 35·좌우 20mm) / tribunal(법원·위원회 제출: 행간 200%, 워드 본문 여백 위 60·아래 45·좌우 20mm — 한글 여백 45·30mm 에 머리말·꼬리말 15mm 를 더한 값), orientation landscape 면 A4 가로. '
  + '그림은 캡션 글자만, HTML 표의 rowspan·colspan 병합 칸은 빈 칸으로 두고 warnings 로 알린다(파이프 표의 < ^ 는 글자 그대로). '
  + '곧은 큰따옴표(")는 원고 전체에서 앞에서부터 여는 따옴표(“)와 닫는 따옴표(”)로 번갈아 바꾼다(문단을 넘어 이어 센다. 짝이 안 맞으면 뒤 인용의 방향이 뒤집힌다). '
  + '기관 양식 docx 를 주면 그 모양(스타일·번호 매기기·테마·용지·여백·머리말·꼬리말)만 가져오고 preset·orientation 은 쓰지 않는다 — 양식의 본문 예시 글·작성자 정보·메모·각주는 옮기지 않는다. '
  + '결과 글(양식에서 옮긴 머리말·꼬리말 포함)에 주민등록번호 모양이 남으면 파일을 만들지 않는다.';
const EXTRACT_DOCX_DESC =
  'docx 본문의 문단(스타일 이름과 함께)·표(행×칸 글자)를 문서 순서대로 읽는다. 파일은 고치지 않는다. 변경 추적은 삽입 뒤 글을 넣고 삭제된 글은 뺀 상태로 읽는다. '
  + '글자로 바꾸면 사라지는 표시 — 변경 추적·취소선·글자색·형광펜·메모·각주 — 를 marks 로 세고 warnings 로 알린다(취소선 글도 그대로 들어 있으니 삭제 표시인지 원본에서 확인한다). '
  + '구조가 깨진 문서는 읽은 만큼 내되 needsReview:true, zip(docx)이 아니거나 열지 못하면 ok:false·needsReview:true. 결과 글의 주민등록번호 모양은 가려서 돌려준다.';
const docxOpts = {
  preset: z.enum(['internal', 'tribunal']).optional().describe('internal(기본) 내부 문서 / tribunal 법원·위원회 제출'),
  orientation: z.enum(['portrait', 'landscape']).optional().describe('용지 방향(기본 A4 세로)'),
  pageBreak: z.boolean().optional().describe('Ⅰ~Ⅹ 로 시작하는 ## 앞 쪽 나눔(기본 true)'),
  footer: z.boolean().optional().describe('아래 가운데 쪽번호(기본 true)'),
};
const RRN_FAIL = { code: 'RRN_BLOCKED' };
const MAX_MD_FILE = 2 * 1024 * 1024;
const runDocx = (md, a, ctx, template) => makeDocxFromMarkdown(md, { ...ctx, preset: a.preset, orientation: a.orientation, pageBreak: a.pageBreak, footer: a.footer, ...(template ? { template } : {}) });
// 주민번호 — 원고(문서에 안 실리는 자리)와 만든 문서의 문단·칸 글(굵게·엔티티로 나눈 번호) 둘 다 본다. 규칙은 common.mjs textHasRrn(한글 변환과 같다)
/** 엔진 Result → 도구. 성공이어도 문서 글에 주민번호 모양이 있으면 막는다 */
async function docxChecked(r) {
  if (!r.ok) return r.code === 'INPUT_TOO_LARGE' ? { ...toTool(r), hint: '긴 원고는 로컬 판(make_docx_from_markdown)으로 만든다.' } : toTool(r);
  if (await docHasRrn(r.files[0].bytes, 'docx')) return { ok: false, error: RRN_STOP, ...RRN_FAIL };
  return null;
}
// 덱(pptx) 도구 — 입력(JSON 한 줄·ASCII 대시)을 지나도 그려진 글(엔대시·전각 숫자, 근거 출처+위치가 메모 한 줄로 이어짐)에 번호가 생긴다.
// 만든 덱의 장·발표자 메모 문단을 docx 와 같은 규칙으로 보고, 걸리면 파일·base64·장 목록 없이 멈춘다
/** 입력 — 스냅숏과 글꼴 이름(글꼴은 장 글이 아니라 결과 검사에 안 잡힌다) */
const pptxArgsHaveRrn = (a) => argsLookLikeRrn({ snapshot: a.snapshot }) || valuesHaveRrn(a.fontFace);
/** 결과 — 성공한 덱의 장·메모 글에 주민번호 모양이 있나 */
const pptxHasRrn = async (r) => r.ok && (await docHasRrn(r.files[0].bytes, 'pptx'));
const PPTX_RRN_BLOCKED = { ok: false, error: RRN_STOP, ...RRN_FAIL };
/** 로컬(stdio) 판 한도 — 라이브러리 기본값 */
const LOCAL = { limits: DEFAULT_LIMITS };

/** 라이브러리 Result → 도구 JSON. 성공은 data 를 펼치고(파일 바이트는 빼고), 실패는 code·error·details 를 펼친다 */
export function toTool(r) {
  if (r.ok) return { ok: true, ...r.data, warnings: r.warnings, engine: r.meta.engine };
  const d = r.details && typeof r.details === 'object' && !Array.isArray(r.details) ? r.details : {};
  return { ok: false, code: r.code, error: r.message, ...d, ...(d.needsReview ? { reason: r.message, notice: NOT_SUPPORTED } : {}), warnings: r.warnings };
}

const SKIPPED = new Set(['FORMULA_CELL_SKIPPED', 'NOT_FORMULA_CELL', 'MERGED_CELL_SKIPPED']);
/** 요청한 칸 수 — 같은 칸을 두 번 주면 한 번으로, rows 는 자료에 값이 있는 칸만 센다 */
const requestedCells = (a) =>
  new Set((a.cells ?? []).map((c) => `${c.sheet}!${String(c.cell).toUpperCase()}`)).size + (a.rows ? a.rows.data.reduce((n, row) => n + Object.values(a.rows.columns).filter((k) => row[k] !== undefined).length, 0) : 0);
/** 요청한 칸을 모두 건너뛰었으면 성공으로 돌려주지 않는다. 일부만 못 썼으면(나머지는 이미 같은 값이어도) skippedCells 로 알린다 */
export function fillOutcome(r, a) {
  if (!r.ok) return { stop: null, extra: {} };
  const skippedCells = r.warnings.filter((w) => SKIPPED.has(w.code)).map((w) => w.at);
  const nothing = r.data.changedCells.length === 0 && !(r.data.preserved?.insertedRows?.count > 0);
  if (skippedCells.length && nothing && skippedCells.length >= requestedCells(a)) {
    return { stop: { ok: false, code: 'NOTHING_FILLED', error: '요청한 칸을 하나도 쓰지 못해 파일을 만들지 않았습니다. warnings 를 보고 고쳐 주세요.', skippedCells, warnings: r.warnings }, extra: {} };
  }
  // 같은 값을 다시 넣거나 행만 늘어난 요청은 성공이다 — 열 이름이 틀린 경우도 있어 바뀐 칸이 없다고만 알린다
  if (nothing) return { stop: null, extra: { nothingChanged: '바뀐 칸이 없습니다. 이미 같은 값이거나 rows 의 열 이름이 자료와 맞지 않습니다.', ...(skippedCells.length ? { skippedCells } : {}) } };
  return { stop: null, extra: skippedCells.length ? { skippedCells } : {} };
}

/** 덱 만들기(라이브러리). 빈 배열 채우기는 엔진이 한다 */
const runMeeting = (snapshot, a, ctx) => makeMeetingPptx(snapshot, { ...ctx, kind: a.kind, fontFace: a.fontFace, layout: a.layout, design: a.design });
const MEETING_DESC =
  '회의 스냅숏(JSON)으로 위험성평가 회의 덱(pptx, 기본 A4 가로 — design 프리셋을 주고 layout 을 안 주면 16:9)을 만든다. kind pre = 회의 전 검토안(표지·개요·한눈 요약·전회 이행 현황·조치 전후·신규 후보·근로자 의견·회차 대비 변화·결정 필요 사항·근거), ' +
  'final = 회의 후 확정본(표지·참석·확정 결정·조치 계획·보류·우수 사례·다음 회차 이월·근거). 장마다 상태 배지(초안/확정 vN)와 notes 의 근거 anchor 목록을 넣는다. ' +
  'hazards·prior 항목에 선택 문자열 displayId(표시 번호)를 줄 수 있다. 사진 연결과 회차 비교는 원래 id를 쓴다. ' +
  '결과에 장 목록(slides)·글자 수로 추정한 넘침 후보(overflowEstimates)·확정본 이월 목록(carryOver, 다음 회차 prior 로 그대로 쓰는 모양)을 돌려준다. 넘침 정밀 확인은 PowerPoint 에서 한다. ' +
  `photos = side before·after(완료된 전회 조치 id — 사전 P5, 확정본 F4 뒤 「조치 전·후」 장) · site(신규·변경 위험요인 id — 사전 P6 뒤·확정본 F4 뒤 「현장 사진」 장). 못 싣는 사진(없는 id·완료 아님·신규·변경 아님·같은 쪽 둘째)은 warnings. ${PHOTO_DESC}`;

// TBM 카드 스냅숏 — 엔진(makeTbmPptx)이 내용을 검사하므로 여기서는 모양과 크기만 본다
const tbmSnapshotSchema = z
  .object({
    site: z.string().max(200),
    workDate: z.string().max(40),
    basisDate: z.string().max(40),
    cycle: z.string().max(200).optional(),
    revision: z.string().max(100).optional(),
    tasks: z.array(z.object({ id: z.string().max(100), process: z.string().max(300), place: z.string().max(300).optional(), hazards: z.array(hazardItem).max(200).describe(HAZARD_DESC), questions: z.array(z.string().max(300)).max(10).optional() }).passthrough()).max(100),
    anchors: items(5000),
    photos: photosOf(tbmPhotoSchema),
  })
  .passthrough()
  .describe('TBM 스냅숏(사업장·작업일·기준일 + 작업별 위험요인·대책·확인 질문 + 근거 anchor + 위험요인 현장 사진)');
const tbmOpts = {
  maxHazards: z.number().int().min(1).max(3).optional().describe('장당 위험 개수(1~3, 기본 3)'),
  signatureRows: z.number().int().min(1).max(20).optional().describe('서명란 행 수(1~20, 기본 8)'),
  fontFace: z.string().max(60).optional().describe('글꼴(기본 맑은 고딕)'),
  layout: z.enum(['A4', '16:9']).optional().describe('판형(기본 A4 가로, design 을 고르면 기본 16:9)'),
  design: designOpt,
};
const runTbm = (snapshot, a, ctx) => makeTbmPptx(snapshot, { ...ctx, maxHazards: a.maxHazards, signatureRows: a.signatureRows, fontFace: a.fontFace, layout: a.layout, design: a.design });
const TBM_DESC =
  'TBM 스냅숏(JSON)으로 작업 전 안전점검(TBM) 카드 덱(pptx, 기본 A4 가로 — design 프리셋을 주고 layout 을 안 주면 16:9)을 만든다. 작업마다 한 장 — 오늘 조심할 위험 3개 이내(허용 불가 → 조건부 → 신규·변경 → 중대재해 우려 순)·대책·확인 질문·빈 서명란. ' +
  '문장은 입력 원문 그대로 싣고, 확인 질문이 없으면 빈 줄로 둔다. 결과에 장 목록(slides)·작업별로 실은 것과 뺀 것(picks)·글자 수로 추정한 넘침 후보(overflowEstimates)를 돌려준다. ' +
  `${SITE_PHOTO_DESC} TBM 은 작업 장 뒤에, 카드 번호와 같은 번호로. 사진은 덱 전체에서 한 번만 싣는다 — 같은 위험요인 id 가 여러 작업에 있으면 taskId 로 작업을 고른다(없으면 처음 실은 작업).`;

const broadcastOpts = {
  signatureRows: z.number().int().min(1).max(30).optional().describe('공유 확인 서명란 행 수(1~30, 기본 12)'),
  fontFace: z.string().max(60).optional().describe('글꼴(기본 맑은 고딕)'),
  layout: z.enum(['A4', '16:9']).optional().describe('판형(기본 A4 가로, design 을 고르면 기본 16:9)'),
  design: designOpt,
};
const runBroadcast = (snapshot, a, ctx) => makeBroadcastPptx(snapshot, { ...ctx, signatureRows: a.signatureRows, fontFace: a.fontFace, layout: a.layout, design: a.design });
const BROADCAST_DESC =
  '확정된 회의 스냅숏(make_meeting_pptx 확정본과 같은 입력, status 확정)으로 근로자에게 전하는 회의 결과 전파본(pptx, 기본 A4 가로 — design 프리셋을 주고 layout 을 안 주면 16:9)을 만든다. ' +
  '한눈 요약 · 새로 생기거나 바뀐 위험 · 이번에 정한 대책(담당·기한) · 근로자 의견 처리 결과 · 지난 대책 이행 결과 · 다음으로 미룬 것 · 빈 공유 확인 서명란. ' +
  '문장은 스냅숏 원문 그대로 싣고 초안은 만들지 않는다. 결과에 장 목록(slides)·의견별 처리 결과(opinionResults)·넘침 후보(overflowEstimates)를 돌려준다. ' +
  `photos = 회의 덱과 같은 모양·검사 — site(신규·변경 위험요인 id)는 B2 뒤 「현장 사진」 장, before·after(완료된 전회 조치 id)는 B5 뒤 「조치 전·후」 장, 못 싣는 사진은 warnings. ${PHOTO_DESC}`;

// 교안 스냅숏 — 엔진(makeEducationPptx)이 내용을 검사하므로 여기서는 모양과 크기만 본다
const educationSnapshotSchema = z
  .object({
    site: z.string().max(200),
    basisDate: z.string().max(40),
    educationDate: z.string().max(40),
    course: z.enum(['regular', 'hire', 'change']),
    cycle: z.string().max(200).optional(),
    hazards: z.array(hazardItem).max(1000).describe(HAZARD_DESC),
    cases: z.array(item).max(20).optional(),
    quiz: z.array(item).max(20).optional(),
    photos: photosOf(sitePhotoSchema),
  })
  .passthrough()
  .describe('교안 스냅숏(사업장·기준일·교육일·교육 종류 regular 정기/hire 채용 시/change 작업내용 변경 시 + 위험요인·사고 사례(출처 포함)·확인 문제·위험요인 현장 사진)');
const educationOpts = {
  topN: z.number().int().min(1).max(12).optional().describe('주요 위험 장에 싣는 개수(1~12, 기본 6)'),
  signatureRows: z.number().int().min(1).max(30).optional().describe('교육 확인 서명부 행 수(1~30, 기본 16)'),
  fontFace: z.string().max(60).optional().describe('글꼴(기본 맑은 고딕)'),
  layout: z.enum(['A4', '16:9']).optional().describe('판형(기본 A4 가로, design 을 고르면 기본 16:9)'),
  design: designOpt,
};
const runEducation = (snapshot, a, ctx) => makeEducationPptx(snapshot, { ...ctx, topN: a.topN, signatureRows: a.signatureRows, fontFace: a.fontFace, layout: a.layout, design: a.design });
const EDUCATION_DESC =
  '위험성평가 결과(위험요인 목록)로 근로자 안전보건교육 교안(pptx, 기본 A4 가로 — design 프리셋을 주고 layout 을 안 주면 16:9)을 만든다 — 산업안전보건법 시행규칙 별표 5 제1호 가목(정기교육)·다목(채용 시·작업내용 변경 시 교육)의 「위험성 평가에 관한 사항」. ' +
  '표지(교육 종류·근거) · 결과 요약(허용 여부별 개수·재해 유형 상위) · 꼭 알아야 할 위험과 대책(TBM 과 같은 순서로 topN) · 사고 사례(입력한 것만, 출처 표시) · 확인 문제(답은 노트에만, 없으면 빈 줄) · 빈 교육 확인 서명부. ' +
  '문장은 입력 원문 그대로 싣는다. 결과에 장 목록(slides)·요약(summary)·실은 것과 뺀 것(shown·omitted)·넘침 후보(overflowEstimates)를 돌려준다. ' +
  `${SITE_PHOTO_DESC} 교안은 E3(topN) 뒤에.`;

/**
 * 로컬판 — 사진 경로(file)만 준 사진을 읽어 data(base64)로(회의·TBM·교안 공용). caption·mime 은 그대로 —
 * mime 을 주지 않았으면 확장자가 아니라 엔진이 바이트로 판정한다. 오류면 문자열
 */
function loadPhotoFiles(snapshot) {
  if (!hasFilePhoto(snapshot)) return snapshot;
  const photos = [];
  for (const p of snapshot.photos) {
    if (!p?.file || p.data) {
      photos.push(p);
      continue;
    }
    const f = readInput(p.file);
    if (typeof f === 'string') return `사진 ${p.itemId}: ${f}`;
    const rest = { ...p };
    delete rest.file;
    photos.push({ ...rest, data: Buffer.from(f.bytes).toString('base64') });
  }
  return { ...snapshot, photos };
}

/** 입력 파일을 읽는다. 오류면 문자열 */
function readInput(file) {
  const p = String(file ?? '').trim();
  if (!p) return '파일 경로를 주세요.';
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return `파일이 없습니다: ${p}`;
  if (fs.statSync(p).size > MAX_FILE) return '20MB 를 넘는 파일은 받지 않습니다.';
  return { path: p, bytes: new Uint8Array(fs.readFileSync(p)) };
}

/** 결과 파일 경로 검사. 오류면 문자열 */
function checkOut(outFile, src, ext = '.xlsx') {
  const out = String(outFile ?? '').trim();
  if (!out.toLowerCase().endsWith(ext)) return `outFile 은 ${ext} 로 끝나야 합니다.`;
  if (src && path.resolve(out) === path.resolve(src)) return '원본 파일에는 쓰지 않습니다. outFile 을 바꿔 주세요.';
  if (fs.existsSync(out)) return EXISTS;
  return { out };
}

function save(out, bytes) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  return writeNew(out, bytes);
}

export function registerOffice(server) {
  server.registerTool(
    'inspect_xlsx',
    {
      title: '엑셀(xlsx) 서식 구조 보기(로컬 전용)',
      description:
        'xlsx 파일의 시트별 크기·병합 범위·수식 칸 수·조건부서식 규칙 수·데이터 유효성 범위·그림 수·인쇄영역·인쇄제목·용지 방향·맞춤과 이름정의를 한 번에 돌려준다. 파일은 고치지 않는다. ' +
        `needsReview:true 는 이 엔진이 열지 않은 파일이라는 뜻이다(${NOT_SUPPORTED})`,
      inputSchema: { file: z.string().max(400).describe('xlsx 파일 경로(20MB 이하)') },
      annotations: READS,
    },
    async (a) => {
      const f = readInput(a.file);
      if (typeof f === 'string') return fail(f);
      return text({ file: f.path, ...toTool(await inspectXlsx(f.bytes, LOCAL)) });
    },
  );

  server.registerTool(
    'extract_xlsx_rows',
    {
      title: '엑셀(xlsx) 표 행을 칸 주소와 함께 읽기(로컬 전용)',
      description:
        '머리행 아래 행을 머리 이름별로 읽는다. 칸마다 원래 칸 주소(cell)·원문 값(raw, 글자는 숫자로 바꾸지 않음)·수식(formula)·저장된 계산값(cachedValue)·병합 출처(mergedFrom)를 붙인다. ' +
        '계산값이 저장되지 않은 수식 칸과 maxRows 로 잘린 행은 warnings 에 적는다. 파일은 고치지 않는다.',
      inputSchema: {
        file: z.string().max(400).describe('xlsx 파일 경로(20MB 이하)'),
        sheet: z.string().max(100).optional().describe('시트 이름(비우면 첫 시트)'),
        headerRow: z.number().int().min(1).max(1_000_000).optional().describe('머리행 번호(1부터, 기본 1)'),
        maxRows: z.number().int().min(1).max(100_000).optional().describe('읽을 최대 행 수(기본 10000)'),
      },
      annotations: READS,
    },
    async (a) => {
      const f = readInput(a.file);
      if (typeof f === 'string') return fail(f);
      const r = await extractXlsxRows(f.bytes, { ...LOCAL, sheet: a.sheet, headerRow: a.headerRow, maxRows: a.maxRows });
      return text({ file: f.path, ...toTool(r) });
    },
  );

  server.registerTool(
    'fill_xlsx_template',
    {
      title: '엑셀(xlsx) 원본 서식 그대로 칸 채우기(로컬 전용)',
      description:
        '원본 xlsx 의 지정 칸(cells)과 표 행(rows)만 채워 새 파일로 저장한다. 원본은 고치지 않고 이미 있는 파일은 덮어쓰지 않는다. ' +
        '수식 칸은 value 로 덮지 않는다 — 수식을 바꾸려면 formula 로 준다(괄호·따옴표·연산자의 뚜렷한 오류만 거르므로 함수 이름·인수는 엑셀에서 열어 확인한다. 120915/1500000 처럼 주민등록번호 모양이 되는 숫자는 받지 않으니 칸에 넣고 참조한다). 못 쓴 칸은 skippedCells 에 적고, 하나도 못 쓰면 파일을 만들지 않는다. ' +
        '수식 칸의 저장된 계산값은 지우고 열 때 다시 계산하게 표시한다(fullCalcOnLoad). preserved 에 병합·수식 수·조건부서식·유효성 범위·인쇄영역·인쇄제목·방향·맞춤·그림 수·이름정의를 채우기 전후로 비교해 돌려준다. ' +
        "rows 의 자료가 템플릿 빈 행보다 많으면 overflow='error'(기본) 는 채우지 않고 넘친 행 수를, 'insertRows' 는 행을 넣고 warnings 를 낸다.",
      inputSchema: {
        file: z.string().max(400).describe('원본(템플릿) xlsx 파일 경로(20MB 이하)'),
        outFile: z.string().max(400).describe('저장할 새 xlsx 파일 경로'),
        cells: cellsSchema,
        rows: rowsSchema,
      },
      annotations: WRITES,
    },
    async (a) => {
      if (argsLookLikeRrn({ cells: a.cells, rows: a.rows })) return fail(RRN_STOP);
      if (!a.cells?.length && !a.rows) return fail('cells 나 rows 중 하나를 주세요.');
      const f = readInput(a.file);
      if (typeof f === 'string') return fail(f);
      const o = checkOut(a.outFile, f.path);
      if (typeof o === 'string') return fail(o, o === EXISTS ? { exists: String(a.outFile).trim() } : {});
      const r = await fillXlsxTemplate(f.bytes, { ...LOCAL, cells: a.cells, rows: a.rows });
      if (!r.ok) return text(toTool(r));
      const { stop, extra } = fillOutcome(r, a);
      if (stop) return text(stop);
      const out = r.files[0];
      if (!save(o.out, out.bytes)) return fail(EXISTS, { exists: o.out });
      return text({ ...toTool(r), ...extra, file: { path: o.out, bytes: out.size, sha256: out.sha256 } });
    },
  );

  server.registerTool(
    'make_xlsx_from_spec',
    {
      title: '사양(JSON)으로 엑셀(xlsx) 서식 만들기(로컬 전용)',
      description:
        '시트마다 이름·제목(1행 병합)·열(key·머리·폭·줄바꿈)·추가 머리행·병합·유효성 목록(드롭다운)·틀고정·인쇄(가로/세로·A4·폭 맞춤·인쇄제목 행)·자료 행을 받아 xlsx 를 새로 만든다. ' +
        '이미 있는 파일은 덮어쓰지 않는다. 사양이 잘못되면(빈·중복 시트 이름, 열 key 중복 등) 만들지 않고 errors 를 돌려준다.',
      inputSchema: {
        spec: specSchema,
        outFile: z.string().max(400).describe('저장할 새 xlsx 파일 경로'),
      },
      annotations: WRITES,
    },
    async (a) => {
      if (argsLookLikeRrn({ spec: a.spec })) return fail(RRN_STOP);
      const o = checkOut(a.outFile);
      if (typeof o === 'string') return fail(o, o === EXISTS ? { exists: String(a.outFile).trim() } : {});
      const r = await makeXlsxFromSpec(a.spec, LOCAL);
      if (!r.ok) return text(toTool(r));
      const out = r.files[0];
      if (!save(o.out, out.bytes)) return fail(EXISTS, { exists: o.out });
      return text({ ...toTool(r), file: { path: o.out, bytes: out.size, sha256: out.sha256 } });
    },
  );

  server.registerTool(
    'make_meeting_pptx',
    {
      title: '회의 덱(pptx) 만들기(로컬 전용)',
      description: `${MEETING_DESC} 사진은 data(base64) 또는 file(경로)로 준다. 이미 있는 파일은 덮어쓰지 않는다.`,
      inputSchema: {
        snapshot: snapshotSchema,
        ...meetingOpts,
        outFile: z.string().max(400).describe('저장할 새 pptx 파일 경로'),
      },
      annotations: WRITES,
    },
    async (a) => {
      if (pptxArgsHaveRrn(a)) return fail(RRN_STOP, RRN_FAIL);
      const o = checkOut(a.outFile, undefined, '.pptx');
      if (typeof o === 'string') return fail(o, o === EXISTS ? { exists: String(a.outFile).trim() } : {});
      const s = loadPhotoFiles(a.snapshot);
      if (typeof s === 'string') return fail(s);
      const r = await runMeeting(s, a, LOCAL);
      if (!r.ok) return text(toTool(r));
      if (await pptxHasRrn(r)) return text(PPTX_RRN_BLOCKED);
      const out = r.files[0];
      if (!save(o.out, out.bytes)) return fail(EXISTS, { exists: o.out });
      return text({ ...toTool(r), file: { path: o.out, bytes: out.size, sha256: out.sha256 } });
    },
  );

  server.registerTool(
    'make_tbm_pptx',
    {
      title: 'TBM 카드 덱(pptx) 만들기(로컬 전용)',
      description: `${TBM_DESC} 이미 있는 파일은 덮어쓰지 않는다.`,
      inputSchema: { snapshot: tbmSnapshotSchema, ...tbmOpts, outFile: z.string().max(400).describe('저장할 새 pptx 파일 경로') },
      annotations: WRITES,
    },
    async (a) => {
      if (pptxArgsHaveRrn(a)) return fail(RRN_STOP, RRN_FAIL);
      const o = checkOut(a.outFile, undefined, '.pptx');
      if (typeof o === 'string') return fail(o, o === EXISTS ? { exists: String(a.outFile).trim() } : {});
      const s = loadPhotoFiles(a.snapshot);
      if (typeof s === 'string') return fail(s);
      const r = await runTbm(s, a, LOCAL);
      if (!r.ok) return text(toTool(r));
      if (await pptxHasRrn(r)) return text(PPTX_RRN_BLOCKED);
      const out = r.files[0];
      if (!save(o.out, out.bytes)) return fail(EXISTS, { exists: o.out });
      return text({ ...toTool(r), file: { path: o.out, bytes: out.size, sha256: out.sha256 } });
    },
  );

  server.registerTool(
    'make_broadcast_pptx',
    {
      title: '회의 결과 전파본(pptx) 만들기(로컬 전용)',
      description: `${BROADCAST_DESC} 사진은 data(base64) 또는 file(경로)로 준다. 이미 있는 파일은 덮어쓰지 않는다.`,
      inputSchema: { snapshot: snapshotSchema, ...broadcastOpts, outFile: z.string().max(400).describe('저장할 새 pptx 파일 경로') },
      annotations: WRITES,
    },
    async (a) => {
      if (pptxArgsHaveRrn(a)) return fail(RRN_STOP, RRN_FAIL);
      const o = checkOut(a.outFile, undefined, '.pptx');
      if (typeof o === 'string') return fail(o, o === EXISTS ? { exists: String(a.outFile).trim() } : {});
      const s = loadPhotoFiles(a.snapshot);
      if (typeof s === 'string') return fail(s);
      const r = await runBroadcast(s, a, LOCAL);
      if (!r.ok) return text(toTool(r));
      if (await pptxHasRrn(r)) return text(PPTX_RRN_BLOCKED);
      const out = r.files[0];
      if (!save(o.out, out.bytes)) return fail(EXISTS, { exists: o.out });
      return text({ ...toTool(r), file: { path: o.out, bytes: out.size, sha256: out.sha256 } });
    },
  );

  server.registerTool(
    'make_education_pptx',
    {
      title: '위험성평가 교육 교안(pptx) 만들기(로컬 전용)',
      description: `${EDUCATION_DESC} 이미 있는 파일은 덮어쓰지 않는다.`,
      inputSchema: { snapshot: educationSnapshotSchema, ...educationOpts, outFile: z.string().max(400).describe('저장할 새 pptx 파일 경로') },
      annotations: WRITES,
    },
    async (a) => {
      if (pptxArgsHaveRrn(a)) return fail(RRN_STOP, RRN_FAIL);
      const o = checkOut(a.outFile, undefined, '.pptx');
      if (typeof o === 'string') return fail(o, o === EXISTS ? { exists: String(a.outFile).trim() } : {});
      const s = loadPhotoFiles(a.snapshot);
      if (typeof s === 'string') return fail(s);
      const r = await runEducation(s, a, LOCAL);
      if (!r.ok) return text(toTool(r));
      if (await pptxHasRrn(r)) return text(PPTX_RRN_BLOCKED);
      const out = r.files[0];
      if (!save(o.out, out.bytes)) return fail(EXISTS, { exists: o.out });
      return text({ ...toTool(r), file: { path: o.out, bytes: out.size, sha256: out.sha256 } });
    },
  );

  server.registerTool(
    'extract_pptx',
    {
      title: '파워포인트(pptx) 장별 글자·표·notes 읽기(로컬 전용)',
      description:
        'pptx 의 장마다 도형(id·이름·글자)·표(행×칸 글자)·notes(발표자 메모)를 장 순서대로 읽는다. 파일은 고치지 않는다. zip(pptx)이 아니거나 열지 못하면 needsReview:true 와 이유를 돌려준다.',
      inputSchema: { file: z.string().max(400).describe('pptx 파일 경로(20MB 이하)') },
      annotations: READS,
    },
    async (a) => {
      const f = readInput(a.file);
      if (typeof f === 'string') return fail(f);
      return text({ file: f.path, ...toTool(await extractPptx(f.bytes, LOCAL)) });
    },
  );

  server.registerTool(
    'extract_docx',
    {
      title: '워드(docx) 문단·표 글자 읽기(로컬 전용)',
      description: EXTRACT_DOCX_DESC,
      inputSchema: { file: z.string().max(400).describe('docx 파일 경로(20MB 이하)') },
      annotations: READS,
    },
    async (a) => {
      const f = readInput(a.file);
      if (typeof f === 'string') return fail(f);
      return text({ file: f.path, ...toTool(await extractDocx(f.bytes, LOCAL)) });
    },
  );

  server.registerTool(
    'make_docx_from_markdown',
    {
      title: '마크다운을 워드(docx) 파일로 만들기(로컬 전용)',
      description: `${DOCX_DESC} markdown(글)과 markdownFile(경로) 중 하나만 준다. 이미 있는 파일은 덮어쓰지 않는다.`,
      inputSchema: {
        markdown: z.string().max(1_000_000).optional().describe('마크다운 원고(글). markdownFile 과 둘 중 하나만'),
        markdownFile: z.string().max(400).optional().describe('마크다운 파일 경로(UTF-8, 2MB 이하)'),
        ...docxOpts,
        templateFile: z.string().max(400).optional().describe('기관 양식 docx 경로(20MB 이하) — 주면 그 모양만 가져온다'),
        outFile: z.string().max(400).describe('저장할 새 docx 파일 경로'),
      },
      annotations: WRITES,
    },
    async (a) => {
      if (a.markdown !== undefined && a.markdownFile !== undefined) return fail('markdown 과 markdownFile 은 둘 중 하나만 주세요.', { code: 'INVALID_ARGS' });
      // 결과 경로가 주민번호 모양이면 응답에서 가려져 그 경로로 다시 열 수 없다 — 쓰기 전에 거절
      if (looksLikeRrn(String(a.outFile ?? ''))) return fail('outFile 경로에 주민등록번호 모양의 숫자가 있습니다. 경로를 바꿔 주세요.', { code: 'INVALID_ARGS' });
      let md = a.markdown ?? '';
      let src;
      if (a.markdownFile !== undefined) {
        src = String(a.markdownFile).trim();
        try {
          if (!fs.existsSync(src) || !fs.statSync(src).isFile()) return fail(`파일이 없습니다: ${src}`, { code: 'INVALID_ARGS' });
          if (fs.statSync(src).size > MAX_MD_FILE) return fail('2MB 를 넘는 파일은 받지 않습니다.', { code: 'INPUT_TOO_LARGE' });
          md = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(src));
        } catch (e) {
          if (e instanceof TypeError) return fail('UTF-8 이 아닌 파일입니다. UTF-8 로 다시 저장해 주세요.', { code: 'UNSUPPORTED_INPUT' });
          return fail(`파일을 읽지 못했습니다: ${e?.code ?? e?.message ?? e}`, { code: 'INVALID_ARGS' });
        }
      }
      if (!md.trim()) return fail('markdown 이나 markdownFile 중 하나를 주세요.', { code: 'INVALID_ARGS' });
      if (textHasRrn(md)) return fail(RRN_STOP, RRN_FAIL);
      let template;
      if (a.templateFile !== undefined) {
        const t = readInput(a.templateFile);
        if (typeof t === 'string') return fail(t, { code: 'INVALID_ARGS' });
        if (path.resolve(t.path) === path.resolve(String(a.outFile ?? '').trim())) return fail('양식 파일에는 쓰지 않습니다. outFile 을 바꿔 주세요.', { code: 'INVALID_ARGS' });
        template = t.bytes;
      }
      const o = checkOut(a.outFile, src, '.docx');
      if (typeof o === 'string') return fail(o, { code: 'INVALID_ARGS', ...(o === EXISTS ? { exists: String(a.outFile).trim() } : {}) });
      const r = await runDocx(md, a, LOCAL, template);
      const stop = await docxChecked(r);
      if (stop) return text(stop);
      const out = r.files[0];
      try {
        if (!save(o.out, out.bytes)) return fail(EXISTS, { code: 'INVALID_ARGS', exists: o.out });
      } catch (e) {
        return fail(`파일을 쓰지 못했습니다: ${e?.code ?? e?.message ?? e}`, { code: 'WRITE_FAILED' });
      }
      return text({ ...toTool(r), file: { path: o.out, bytes: out.size, sha256: out.sha256 } });
    },
  );

  registerOfficeRemote(server);
}

// ── 원격(HTTP)판 — base64 입출력. 아래 함수들은 fs·네트워크를 쓰지 않는다(remote.mjs 가 officeRemoteSafe 이름만 통과시킨다).
// ★ 원격 공개 입구(무인증)는 고객 파일 처리 대상이 아니다 — 합성 표본·작은 서식 맛보기용. 한도는 request-boundary.ts 가 단일 출처다(G4 Act on 1).
const REMOTE_READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// 채우기·만들기도 원격판에서는 서버에 아무것도 남기지 않고 바이트만 돌려준다
const REMOTE_MAKE = { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const KB = (n) => `${Math.floor(n / 1024)}KB`;
const REMOTE_IN = KB(REMOTE_OFFICE_MAX_INPUT_BYTES);
const REMOTE_OUT = `${REMOTE_OFFICE_MAX_OUTPUT_BYTES / 1024 / 1024}MB`;
/** 원격 도구 설명에 붙는 정책 문구 — 숫자는 request-boundary 상수에서 계산 */
export const REMOTE_POLICY =
  `원격 공개 도구는 고객 파일 처리용이 아니다(합성 표본·작은 서식 맛보기용). 입력 파일은 디코드 후 ${REMOTE_IN}(${REMOTE_OFFICE_MAX_INPUT_BYTES} 바이트)까지로, 요청 본문 상한 ${KB(MAX_MCP_BODY_BYTES)} 에서 계산한 값이다. ` +
  '고객 파일은 로컬 판(stdio) 또는 SafeClaw 작업자 경로로 처리한다.';
const b64In = (what) => z.string().max(REMOTE_OFFICE_MAX_BASE64_CHARS).describe(`${what} 파일 바이트(base64, 디코드 후 ${REMOTE_IN} 이하)`);

/** base64 → 바이트. 크기 검사(원격 정책). zip 실제 해제 상한·작업량은 엔진이 REMOTE_OFFICE_LIMITS 로 본다. 오류면 {ok:false, code, error} */
export function decodeRemoteInput(b64) {
  const s = String(b64 ?? '').replace(/\s+/g, '');
  if (!s) return { ok: false, code: 'BAD_BASE64', error: 'base64 를 주세요.' };
  if (s.length % 4 !== 0 || !B64_RE.test(s)) return { ok: false, code: 'BAD_BASE64', error: 'base64 형식이 아닙니다.' };
  if (Math.floor((s.length * 3) / 4) - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0) > REMOTE_OFFICE_MAX_INPUT_BYTES)
    return { ok: false, code: 'INPUT_TOO_LARGE', error: `디코드한 입력이 ${REMOTE_OFFICE_MAX_INPUT_BYTES} 바이트(${REMOTE_IN})를 넘습니다. ${REMOTE_POLICY}` };
  return { ok: true, bytes: new Uint8Array(Buffer.from(s, 'base64')) };
}

/** 결과 바이트 → base64. 원격 출력 상한을 넘으면 {ok:false, code:'OUTPUT_TOO_LARGE'} */
export function encodeRemoteOutput(bytes) {
  if (bytes.length > REMOTE_OFFICE_MAX_OUTPUT_BYTES) return { ok: false, code: 'OUTPUT_TOO_LARGE', error: `결과가 ${REMOTE_OFFICE_MAX_OUTPUT_BYTES} 바이트(${REMOTE_OUT})를 넘어 돌려주지 않습니다.`, bytes: bytes.length };
  return { ok: true, base64: Buffer.from(bytes).toString('base64') };
}

/** 원격 한도(request-boundary 단일 출처) */
const REMOTE = { limits: REMOTE_OFFICE_LIMITS };

/** 파일을 내는 원격 도구 — Result → 도구 JSON + base64 */
function remoteOut(r) {
  if (!r.ok) return toTool(r);
  const out = r.files[0];
  const o = encodeRemoteOutput(out.bytes);
  if (!o.ok) return o;
  return { ...toTool(r), base64: o.base64, outputBytes: out.size, sha256: out.sha256 };
}

function registerOfficeRemote(server) {
  server.registerTool(
    'inspect_xlsx_bytes',
    {
      title: '엑셀(xlsx) 서식 구조 보기(base64)',
      description:
        'base64 로 받은 xlsx 의 시트별 크기·병합 범위·수식 칸 수·조건부서식 규칙 수·데이터 유효성 범위·그림 수·인쇄영역·인쇄제목·용지 방향·맞춤과 이름정의를 돌려준다. 서버에 파일을 남기지 않는다. ' +
        `needsReview:true 는 이 엔진이 열지 않은 파일이라는 뜻이다(${NOT_SUPPORTED}) ${REMOTE_POLICY}`,
      inputSchema: { base64: b64In('xlsx') },
      annotations: REMOTE_READ,
    },
    async (a) => {
      const d = decodeRemoteInput(a.base64);
      if (!d.ok) return text(d);
      return text(toTool(await inspectXlsx(d.bytes, REMOTE)));
    },
  );

  server.registerTool(
    'extract_xlsx_rows_bytes',
    {
      title: '엑셀(xlsx) 표 행을 칸 주소와 함께 읽기(base64)',
      description:
        'base64 로 받은 xlsx 의 머리행 아래 행을 머리 이름별로 읽는다. 칸마다 칸 주소(cell)·원문 값(raw, 글자는 숫자로 바꾸지 않음)·수식·저장된 계산값·병합 출처를 붙인다. ' +
        `계산값이 저장되지 않은 수식 칸과 잘린 행은 warnings 에 적는다. ${REMOTE_POLICY}`,
      inputSchema: {
        base64: b64In('xlsx'),
        sheet: z.string().max(100).optional().describe('시트 이름(비우면 첫 시트)'),
        headerRow: z.number().int().min(1).max(1_000_000).optional().describe('머리행 번호(1부터, 기본 1)'),
        maxRows: z.number().int().min(1).max(100_000).optional().describe('읽을 최대 행 수(기본 10000)'),
      },
      annotations: REMOTE_READ,
    },
    async (a) => {
      const d = decodeRemoteInput(a.base64);
      if (!d.ok) return text(d);
      return text(toTool(await extractXlsxRows(d.bytes, { ...REMOTE, sheet: a.sheet, headerRow: a.headerRow, maxRows: a.maxRows })));
    },
  );

  server.registerTool(
    'fill_xlsx_template_bytes',
    {
      title: '엑셀(xlsx) 원본 서식 그대로 칸 채우기(base64)',
      description:
        'base64 로 받은 원본 xlsx 의 지정 칸(cells)과 표 행(rows)만 채워 새 xlsx 를 base64 로 돌려준다. 서버에 파일을 남기지 않는다. ' +
        '수식 칸은 value 로 덮지 않는다 — 수식을 바꾸려면 formula 로 준다(괄호·따옴표·연산자의 뚜렷한 오류만 거르므로 함수 이름·인수는 엑셀에서 열어 확인한다. 120915/1500000 처럼 주민등록번호 모양이 되는 숫자는 받지 않으니 칸에 넣고 참조한다). 못 쓴 칸은 skippedCells 에 적는다. ' +
        '수식 칸의 저장된 계산값은 지우고 열 때 다시 계산하게 표시한다(fullCalcOnLoad). preserved 에 서식 항목을 채우기 전후로 비교해 돌려준다. ' +
        `rows 가 템플릿 빈 행보다 많으면 overflow='error'(기본) 는 채우지 않고, 'insertRows' 는 행을 넣고 warnings 를 낸다. 결과는 ${REMOTE_OUT} 까지. ${REMOTE_POLICY}`,
      inputSchema: {
        base64: b64In('xlsx'),
        cells: cellsSchema,
        rows: rowsSchema,
      },
      annotations: REMOTE_MAKE,
    },
    async (a) => {
      if (argsLookLikeRrn({ cells: a.cells, rows: a.rows })) return fail(RRN_STOP);
      if (!a.cells?.length && !a.rows) return fail('cells 나 rows 중 하나를 주세요.');
      const d = decodeRemoteInput(a.base64);
      if (!d.ok) return text(d);
      const r = await fillXlsxTemplate(d.bytes, { ...REMOTE, cells: a.cells, rows: a.rows });
      const { stop, extra } = fillOutcome(r, a);
      return text(stop ?? { ...remoteOut(r), ...extra });
    },
  );

  server.registerTool(
    'make_xlsx_from_spec_bytes',
    {
      title: '사양(JSON)으로 엑셀(xlsx) 서식 만들기(base64)',
      description:
        '시트마다 이름·제목(1행 병합)·열·추가 머리행·병합·유효성 목록(드롭다운)·틀고정·인쇄(가로/세로·A4·폭 맞춤·인쇄제목 행)·자료 행을 받아 xlsx 를 만들어 base64 로 돌려준다. 서버에 파일을 남기지 않는다. ' +
        `사양이 잘못되면 만들지 않고 errors 를 돌려준다. 결과는 ${REMOTE_OUT} 까지.`,
      inputSchema: { spec: specSchema },
      annotations: REMOTE_MAKE,
    },
    async (a) => {
      if (argsLookLikeRrn({ spec: a.spec })) return fail(RRN_STOP);
      return text(remoteOut(await makeXlsxFromSpec(a.spec, REMOTE)));
    },
  );

  server.registerTool(
    'make_meeting_pptx_bytes',
    {
      title: '회의 덱(pptx) 만들기(base64)',
      description: `${MEETING_DESC} 사진은 data(base64)로만 받는다. 결과 pptx 를 base64 로 돌려주고 서버에 파일을 남기지 않는다. 결과는 ${REMOTE_OUT} 까지. 요청 본문은 ${KB(MAX_MCP_BODY_BYTES)} 까지라 사진은 작게 준다.`,
      inputSchema: { snapshot: snapshotSchema, ...meetingOpts },
      annotations: REMOTE_MAKE,
    },
    async (a) => {
      if (pptxArgsHaveRrn(a)) return fail(RRN_STOP, RRN_FAIL);
      if (hasFileField(a.snapshot)) return fail(REMOTE_NO_FILE);
      const r = await runMeeting(a.snapshot, a, REMOTE);
      if (await pptxHasRrn(r)) return text(PPTX_RRN_BLOCKED);
      return text(remoteOut(r));
    },
  );

  server.registerTool(
    'make_tbm_pptx_bytes',
    {
      title: 'TBM 카드 덱(pptx) 만들기(base64)',
      description: `${TBM_DESC} 사진은 data(base64)로만 받는다. 결과 pptx 를 base64 로 돌려주고 서버에 파일을 남기지 않는다. 결과는 ${REMOTE_OUT} 까지. 요청 본문은 ${KB(MAX_MCP_BODY_BYTES)} 까지라 사진은 작게 준다.`,
      inputSchema: { snapshot: tbmSnapshotSchema, ...tbmOpts },
      annotations: REMOTE_MAKE,
    },
    async (a) => {
      if (pptxArgsHaveRrn(a)) return fail(RRN_STOP, RRN_FAIL);
      if (hasFileField(a.snapshot)) return fail(REMOTE_NO_FILE);
      const r = await runTbm(a.snapshot, a, REMOTE);
      if (await pptxHasRrn(r)) return text(PPTX_RRN_BLOCKED);
      return text(remoteOut(r));
    },
  );

  server.registerTool(
    'make_broadcast_pptx_bytes',
    {
      title: '회의 결과 전파본(pptx) 만들기(base64)',
      description: `${BROADCAST_DESC} 사진은 data(base64)로만 받는다. 결과 pptx 를 base64 로 돌려주고 서버에 파일을 남기지 않는다. 결과는 ${REMOTE_OUT} 까지. 요청 본문은 ${KB(MAX_MCP_BODY_BYTES)} 까지라 사진은 작게 준다.`,
      inputSchema: { snapshot: snapshotSchema, ...broadcastOpts },
      annotations: REMOTE_MAKE,
    },
    async (a) => {
      if (pptxArgsHaveRrn(a)) return fail(RRN_STOP, RRN_FAIL);
      if (hasFileField(a.snapshot)) return fail(REMOTE_NO_FILE);
      const r = await runBroadcast(a.snapshot, a, REMOTE);
      if (await pptxHasRrn(r)) return text(PPTX_RRN_BLOCKED);
      return text(remoteOut(r));
    },
  );

  server.registerTool(
    'make_education_pptx_bytes',
    {
      title: '위험성평가 교육 교안(pptx) 만들기(base64)',
      description: `${EDUCATION_DESC} 사진은 data(base64)로만 받는다. 결과 pptx 를 base64 로 돌려주고 서버에 파일을 남기지 않는다. 결과는 ${REMOTE_OUT} 까지. 요청 본문은 ${KB(MAX_MCP_BODY_BYTES)} 까지라 사진은 작게 준다.`,
      inputSchema: { snapshot: educationSnapshotSchema, ...educationOpts },
      annotations: REMOTE_MAKE,
    },
    async (a) => {
      if (pptxArgsHaveRrn(a)) return fail(RRN_STOP, RRN_FAIL);
      if (hasFileField(a.snapshot)) return fail(REMOTE_NO_FILE);
      const r = await runEducation(a.snapshot, a, REMOTE);
      if (await pptxHasRrn(r)) return text(PPTX_RRN_BLOCKED);
      return text(remoteOut(r));
    },
  );

  server.registerTool(
    'extract_pptx_bytes',
    {
      title: '파워포인트(pptx) 장별 글자·표·notes 읽기(base64)',
      description:
        'base64 로 받은 pptx 의 장마다 도형(id·이름·글자)·표(행×칸 글자)·notes(발표자 메모)를 장 순서대로 읽는다. 서버에 파일을 남기지 않는다. ' +
        `zip(pptx)이 아니거나 열지 못하면 needsReview:true 와 이유를 돌려준다. ${REMOTE_POLICY}`,
      inputSchema: { base64: b64In('pptx') },
      annotations: REMOTE_READ,
    },
    async (a) => {
      const d = decodeRemoteInput(a.base64);
      if (!d.ok) return text(d);
      return text(toTool(await extractPptx(d.bytes, REMOTE)));
    },
  );

  server.registerTool(
    'extract_docx_bytes',
    {
      title: '워드(docx) 문단·표 글자 읽기(base64)',
      description: `base64 로 받은 ${EXTRACT_DOCX_DESC} 서버에 파일을 남기지 않는다. ${REMOTE_POLICY}`,
      inputSchema: { base64: b64In('docx') },
      annotations: REMOTE_READ,
    },
    async (a) => {
      const d = decodeRemoteInput(a.base64);
      if (!d.ok) return text(d);
      return text(toTool(await extractDocx(d.bytes, REMOTE)));
    },
  );

  server.registerTool(
    'make_docx_from_markdown_bytes',
    {
      title: '마크다운을 워드(docx) 파일로 만들기(base64)',
      description:
        `${DOCX_DESC} 결과 docx 를 base64 로 돌려주고 서버에 파일을 남기지 않는다. 원고는 UTF-8 ${REMOTE_OFFICE_MAX_INPUT_BYTES} 바이트(한글 약 ${Math.floor(REMOTE_OFFICE_MAX_INPUT_BYTES / 3)}자)까지, 결과는 ${REMOTE_OUT} 까지 — 긴 원고는 로컬 판(make_docx_from_markdown)으로 만든다. ` +
        '원격 공개 도구는 고객 문서 처리용이 아니다(합성 표본·짧은 원고 맛보기용). 고객 문서는 로컬 판 또는 SafeClaw 작업자 경로로 만든다.',
      inputSchema: {
        markdown: z.string().max(REMOTE_OFFICE_MAX_INPUT_BYTES).describe(`마크다운 원고(글, UTF-8 ${REMOTE_OFFICE_MAX_INPUT_BYTES} 바이트 이하)`),
        ...docxOpts,
        templateBase64: b64In('기관 양식 docx').optional(),
      },
      annotations: REMOTE_MAKE,
    },
    async (a) => {
      if (textHasRrn(a.markdown)) return fail(RRN_STOP, RRN_FAIL);
      let template;
      if (a.templateBase64 !== undefined) {
        const d = decodeRemoteInput(a.templateBase64);
        if (!d.ok) return text(d);
        template = d.bytes;
      }
      const r = await runDocx(a.markdown, a, REMOTE, template);
      const stop = await docxChecked(r);
      return text(stop ?? remoteOut(r));
    },
  );
}
