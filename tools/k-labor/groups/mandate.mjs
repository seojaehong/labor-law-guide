// mandate 묶음 — 4대보험 사무대행을 맡길 때 공단에 내는 위임 서류 3종 PDF.
// 사이트 /tools/mandate-forms 와 같은 엔진(src/lib/mandate-forms)을 그대로 불러온다 — 서식·칸·검사가 한 벌이다.
// ★ 대표자 주민등록번호 앞부분(뒤 첫 1자리까지)은 birthFile 로만 받는다. 도구 인자·inputFile·응답 어디에도 싣지 않는다.
// ★ 이 PC 의 파일을 읽고 쓰므로 원격판에는 싣지 않는다.
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { buildForm, FORM_IDS, MandateError, validate } from '@/lib/mandate-forms/build';
import { birthDotted, COMWEL, pdfFileName, usesAgencyStamp } from '@/lib/mandate-forms/fields';
import { validInput } from '@/lib/mandate-forms/input';
import { checkPngHeader, hasVisibleInk, inkBounds, removePaper, STAMP_EDGE } from '@/lib/seal/seal';
import { text, assetPath, writeNew } from '../lib/common.mjs';

export const mandateTools = ['make_mandate_forms'];

const ROLES = ['agency', 'client'];
// 번호 파일은 어느 사업장·대표자의 것인지 함께 적어 두고, 다르면 쓰지 않는다 — 앞 사업장 번호가 다음 서류에 들어가지 않게
const ownerOf = (party) => `${party.name.trim()} / ${party.owner.trim()}`;
const birthFileFor = (inputFile) => path.join(path.dirname(inputFile), `${path.parse(inputFile).name}_대표자번호.json`);

/** 글 칸에 섞인 주민등록번호 앞 7자리(하이픈이 없어도). 상호는 파일 이름과 응답에 나간다 */
function hasBirth7(value) {
  return [...String(value ?? '').normalize('NFKC').matchAll(/(?<!\d)(\d{6})[-\s]?(\d)(?!\d)/g)].some(([, date, code]) => {
    const [y, m, d] = birthDotted(date + code).split('.').map(Number);
    const day = new Date(Date.UTC(y, m - 1, d));
    return day.getUTCMonth() === m - 1 && day.getUTCDate() === d;
  });
}

class Stop extends Error {}

// 파서 오류문에는 파일 내용 조각이 실린다 — 종류만 알린다
function readJson(file, name) {
  try {
    const bytes = fs.readFileSync(file);
    return JSON.parse(bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Stop(`${name} 을 읽지 못했습니다: ${e?.code || 'JSON 형식 오류'}`);
  }
}

// 사이트의 그림 올리기와 같은 손질 — 줄이고, 흰 종이를 지우고, 여백을 자른다
async function readStamp(file, role) {
  let canvasKit;
  try {
    canvasKit = await import('@napi-rs/canvas');
  } catch {
    throw new Stop('도장 그림을 다루는 부품(@napi-rs/canvas)이 설치돼 있지 않습니다. stamps 를 빼고 만든 뒤 직접 날인하거나, 선택 부품을 포함해 다시 설치해 주세요.');
  }
  try {
    const png = fs.readFileSync(file);
    checkPngHeader(png, png.length);
    const image = await canvasKit.loadImage(png);
    const ratio = Math.min(1, STAMP_EDGE / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * ratio));
    const height = Math.max(1, Math.round(image.height * ratio));
    const canvas = canvasKit.createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    pixels.data.set(removePaper(pixels.data));
    const box = inkBounds(pixels.data, width, height, 1);
    if (!box || !hasVisibleInk(pixels.data, width, height)) throw new Error('seal_blank');
    const out = canvasKit.createCanvas(box.width, box.height);
    out.getContext('2d').putImageData(pixels, -box.x, -box.y);
    return new Uint8Array(out.toBuffer('image/png'));
  } catch (e) {
    const why = e?.message === 'seal_size' ? '5MB·한 변 6000픽셀 안으로 줄여 주세요' : 'PNG 파일이 맞는지, 도장이 보이는지 확인해 주세요';
    throw new Stop(`stamps.${role} 그림을 쓸 수 없습니다. ${why}.`);
  }
}

export function registerMandate(server) {
  server.registerTool(
    'make_mandate_forms',
    {
      title: '4대보험 사무대행 위임 서류 PDF 만들기(로컬 전용)',
      description: [
        '사업장이 4대보험 업무를 노무법인·세무사 같은 대행기관에 맡길 때 공단에 내는 서류를 공단 원본 서식 위에 채워 서류마다 PDF 한 파일로 만든다.',
        'COMWEL_43_ENTRUST = 근로복지공단 보험사무대행기관 사무위탁서(별지 제43호), NHIS_EDI_6_MANDATE = 건강보험 EDI 업무대행 위임장(별지 제6호), NPS_EDI_4_AGENCY = 국민연금 웹 EDI 업무대행 신청서(별지 제4호).',
        '값은 inputFile(JSON)로 받는다: {forms:[서류 id], agency:{mgmtNo,name,addr,owner,bizNo,tel?,corpNo?}, client:{같은 칸}, insurances:{ei:고용,ia:산재}, workers?, bizType?, startDate?, signDate, nhisBranch?, npsBranch?, accept?(대행기관 승낙란까지 채울지), stamps?:{client:PNG 경로,agency:PNG 경로}}. insurances 의 두 칸과 accept 만 true/false 이고 나머지는 근로자 수까지 모두 따옴표로 감싼 문자열이다. bizNo(사업자등록번호)는 건강보험이면 사업장, 국민연금이면 양쪽 모두 필요하다. 날짜는 YYYY-MM-DD, mgmtNo 는 사업장관리번호 11자리이고 공단마다 다르면 mgmtNoBy:{서류 id:번호} 를 더한다.',
        '관리번호·주소를 모르면 지어내지 말고 사용자에게 묻는다. 도장은 명의자가 동의한 그림만 쓰고, 없으면 stamps 를 빼서 서명란을 비운다.',
        '건강보험·국민연금 서류에 필요한 대표자 주민등록번호 앞부분(뒤 첫 1자리까지)은 대화로 받지 않는다. birthFile 이 없으면 적을 빈 파일을 만들고 이름을 알려 주니, 사용자가 그 파일에 직접 적게 하고 파일 내용을 읽지 않는다. 이 파일은 사업장마다 따로 쓴다.',
      ].join(' '),
      inputSchema: {
        inputFile: z.string().max(400).describe('입력 JSON 파일 경로(주민등록번호를 넣지 않는다)'),
        outDir: z.string().max(400).describe('PDF 를 저장할 폴더(없으면 만든다). 같은 이름의 파일이 있으면 아무것도 쓰지 않는다'),
        birthFile: z.string().max(400).optional().describe('대표자 주민등록번호 앞부분을 사용자가 직접 적는 JSON 파일. 없으면 도구가 만든다. 비우면 inputFile 옆의 <입력 파일 이름>_대표자번호.json'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ inputFile, outDir, birthFile }) => {
      try {
        const raw = readJson(inputFile, 'inputFile');
        if (ROLES.some((role) => raw?.[role]?.birth7 !== undefined)) {
          throw new Stop('inputFile 에 birth7(주민등록번호 앞부분)을 넣지 마세요. 사용자가 birthFile 에 직접 적습니다.');
        }
        if (!validInput(raw)) throw new Stop('inputFile 의 항목 이름과 값의 형식을 확인해 주세요. insurances 의 ei·ia 와 accept 는 true/false, 나머지는 문자열이고 모르는 칸은 빼야 합니다.');
        for (const [key, value] of [...ROLES.flatMap((role) => ['name', 'owner', 'addr'].map((k) => [`${role}.${k}`, raw[role][k]])), ...['bizType', 'nhisBranch', 'npsBranch'].map((k) => [k, raw[k]])]) {
          if (hasBirth7(value)) throw new Stop(`inputFile 의 ${key} 에 주민등록번호 앞부분으로 보이는 숫자가 있어 멈췄습니다. 지운 뒤 다시 부르세요.`);
        }
        const { stamps: stampFiles, ...rest } = raw;
        const data = { ...rest, forms: [...new Set(rest.forms)], accept: rest.accept ?? false };

        const edi = data.forms.some((id) => id !== COMWEL);
        // 다른 칸을 먼저 본다 — 번호를 다 적은 뒤에야 빠진 칸을 알려 주지 않게
        const draft = edi ? { ...data, agency: { ...data.agency, birth7: '900101-1' }, client: { ...data.client, birth7: '900101-1' } } : data;
        const missing = validate(draft);
        if (missing.length) return text({ ok: false, problems: missing });

        if (edi) {
          const file = birthFile || birthFileFor(inputFile);
          const where = birthFile ? 'birthFile 로 준 경로의 파일' : `inputFile 과 같은 폴더의 「${path.basename(file).normalize('NFC')}」`;
          const ask = { ok: false, needUserInput: hasBirth7(where) ? 'inputFile 과 같은 폴더의 <입력 파일 이름>_대표자번호.json' : where, next: '사용자가 이 파일을 열어 대행기관(agency)과 사업장(client) 대표자의 주민등록번호를 뒤 첫 1자리까지만(생년월일 6자리-뒤 첫 1자리) 직접 적고 저장하게 하세요. 대화로 받거나 이 파일을 읽지 말고, 적었다고 하면 같은 인자로 다시 부르세요.' };
          if (!fs.existsSync(file)) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            writeNew(file, `${JSON.stringify({ for: { agency: ownerOf(data.agency), client: ownerOf(data.client) }, agency: '', client: '' }, null, 2)}\n`);
            return text({ ...ask, reason: '대표자 주민등록번호 앞부분을 적을 빈 파일을 만들었습니다.' });
          }
          const births = readJson(file, 'birthFile');
          if (ROLES.some((role) => births?.for?.[role] !== ownerOf(data[role]))) {
            throw new Stop('birthFile 의 for 칸이 이번 대행기관·사업장의 이름과 대표자가 아닙니다. 다른 사업장의 번호가 들어가지 않게 멈췄습니다. birthFile 에 새 파일 경로를 주면 빈 파일을 새로 만듭니다.');
          }
          if (ROLES.some((role) => typeof births?.[role] !== 'string' || !births[role].trim())) {
            return text({ ...ask, reason: 'birthFile 에 비어 있는 칸이 있습니다.' });
          }
          for (const role of ROLES) data[role] = { ...data[role], birth7: births[role] };
        }

        const problems = validate(data);
        if (problems.length) return text({ ok: false, problems });
        const files = FORM_IDS.filter((id) => data.forms.includes(id)).map((form) => ({ form, path: path.join(outDir, pdfFileName(form, data.client.name)) }));
        const exists = files.map((f) => f.path).filter((p) => fs.existsSync(p)).map((p) => path.basename(p));
        if (exists.length) return text({ ok: false, reason: '이미 있는 파일은 덮어쓰지 않습니다', exists });

        const stamps = {};
        for (const role of ROLES) {
          if (stampFiles?.[role] === '') throw new Stop(`stamps.${role} 가 비어 있습니다. 도장을 찍지 않으려면 칸을 빼세요.`);
          if (!stampFiles?.[role] || (role === 'agency' && !usesAgencyStamp(data))) continue;
          stamps[role] = await readStamp(path.resolve(path.dirname(inputFile), stampFiles[role]), role);
        }
        // 한 서류라도 만들 수 없으면 아무것도 쓰지 않는다
        const font = new Uint8Array(fs.readFileSync(assetPath('LLGFormsSans-Regular.ttf')));
        for (const f of files) {
          const formPdf = new Uint8Array(fs.readFileSync(assetPath(`${f.form}.pdf`)));
          f.bytes = (await buildForm({ formPdf, font }, f.form, { ...data, stamps })).bytes;
        }
        fs.mkdirSync(outDir, { recursive: true });
        const written = [];
        try {
          for (const f of files) {
            if (!writeNew(f.path, f.bytes)) throw new Stop('같은 이름의 파일이 방금 생겨 멈췄습니다. 이번에 쓴 파일은 지웠습니다.');
            written.push(f.path);
          }
        } catch (e) {
          for (const p of written) fs.rmSync(p, { force: true });
          throw e;
        }
        return text({
          ok: true,
          files: files.map((f) => ({ form: f.form, file: path.basename(f.path), bytes: f.bytes.length })),
          folder: 'outDir 로 준 폴더',
          stamped: Object.keys(stamps),
          check: '내기 전에 PDF 를 열어 칸과 도장을 확인하세요. 서류마다 내는 곳이 다르므로 합치지 않습니다. 서명란이 비어 있으면 서명하거나 날인해야 합니다.',
        });
      } catch (e) {
        if (e instanceof MandateError) return text({ ok: false, problems: e.problems });
        if (e instanceof Stop) return text({ ok: false, reason: e.message });
        return text({ ok: false, reason: `서류를 만들지 못했습니다(${e?.code || 'internal'}).` });
      }
    },
  );
}
