import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { FORM_IDS, MandateError, buildForm, validate, type MandateInput } from '../../src/lib/mandate-forms/build';
import { pdfFileName, usesAgencyStamp } from '../../src/lib/mandate-forms/fields';
import { checkPngHeader, hasVisibleInk, inkBounds, removePaper, STAMP_EDGE } from '../../src/lib/seal/seal';
import { PROBLEM, SEAL } from '../../src/app/tools/mandate-forms/copy';

type FileInput = Omit<MandateInput, 'stamps'> & { stamps?: { agency?: string; client?: string } };
const assets = fileURLToPath(new URL('../../public/', import.meta.url));

function record(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key));
}

function strings(value: unknown, keys: readonly string[]): boolean {
  return record(value, keys) && Object.values(value).every(v => typeof v === 'string');
}

function party(value: unknown): boolean {
  if (!record(value, ['mgmtNo', 'mgmtNoBy', 'name', 'addr', 'tel', 'bizNo', 'corpNo', 'owner', 'birth7'])) return false;
  return Object.entries(value).every(([key, v]) => key === 'mgmtNoBy' ? strings(v, FORM_IDS) : typeof v === 'string');
}

function validInput(value: unknown): value is FileInput {
  const text = ['workers', 'bizType', 'startDate', 'signDate', 'nhisBranch', 'npsBranch'];
  if (!record(value, [...text, 'forms', 'agency', 'client', 'insurances', 'accept', 'stamps'])) return false;
  const { forms, agency, client, insurances, accept, stamps } = value;
  return Array.isArray(forms) && forms.every(id => FORM_IDS.includes(id)) && party(agency) && party(client) &&
    record(insurances, ['ei', 'ia']) && typeof insurances.ei === 'boolean' && typeof insurances.ia === 'boolean' &&
    (accept === undefined || typeof accept === 'boolean') && (stamps === undefined || strings(stamps, ['agency', 'client'])) &&
    text.every(key => value[key] === undefined || typeof value[key] === 'string');
}

async function readStamp(path: string): Promise<Uint8Array> {
  try {
    const png = await readFile(path);
    checkPngHeader(png, png.length);
    const { data, info: { width, height } } = await sharp(png, { limitInputPixels: 24_000_000 })
      .resize(STAMP_EDGE, STAMP_EDGE, { fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const pixels = removePaper(data);
    const bounds = inkBounds(pixels, width, height, 1);
    if (!bounds || !hasVisibleInk(pixels, width, height)) throw new Error('seal_blank');
    return await sharp(pixels, { raw: { width, height, channels: 4 } })
      .extract({ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }).png().toBuffer();
  } catch (error) {
    throw new MandateError([error instanceof Error && error.message === 'seal_size' ? SEAL.sizeError : PROBLEM.stamp]);
  }
}

async function checkOutput(path: string, force: boolean) {
  try {
    const existing = await lstat(path);
    if (!force || !existing.isFile()) throw new MandateError(['같은 이름의 파일이 있습니다. 덮어쓰려면 --force를 붙여 주세요.']);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function main(): Promise<void> {
  const [inputPath, outDir, flag, ...rest] = process.argv.slice(2);
  if (!inputPath || !outDir || outDir === '--force' || (flag !== undefined && flag !== '--force') || rest.length) {
    throw new MandateError(['사용법: npx tsx scripts/mandate-forms/make.ts <input.json> <outDir> [--force]']);
  }
  const raw = await readFile(inputPath, 'utf8');
  const parsed: unknown = JSON.parse(raw.replace(/^\uFEFF/, ''));
  if (!validInput(parsed)) throw new MandateError(['입력 JSON의 항목 이름과 값의 형식을 확인해 주세요.']);
  const { stamps, ...data } = parsed;
  data.accept ??= false;
  const problems = validate(data);
  if (problems.length) throw new MandateError(problems);

  const files = FORM_IDS.filter(id => data.forms.includes(id)).map(form => ({
    form, path: join(outDir, pdfFileName(form, data.client.name)),
  }));
  for (const file of files) await checkOutput(file.path, flag === '--force');

  const images: NonNullable<MandateInput['stamps']> = {};
  for (const role of ['agency', 'client'] as const) {
    if (role === 'agency' && !usesAgencyStamp(data)) continue;
    const path = stamps?.[role];
    if (path !== undefined) images[role] = await readStamp(resolve(dirname(inputPath), path));
  }
  const input: MandateInput = { ...data, stamps: images };
  const font = await readFile(join(assets, 'fonts/llg-forms/LLGFormsSans-Regular.ttf'));
  await mkdir(outDir, { recursive: true });
  const temp = await mkdtemp(join(outDir, '.mandate-'));
  try {
    for (const { form } of files) {
      const formPdf = await readFile(join(assets, 'forms/mandate', form + '.pdf'));
      const { bytes } = await buildForm({ formPdf, font }, form, input);
      await writeFile(join(temp, form), bytes);
    }
    for (const file of files) await checkOutput(file.path, flag === '--force');
    for (const { form, path } of files) await rename(join(temp, form), path);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  console.log(`PDF ${files.length}개를 만들었습니다.`);
}

// File paths, parser errors and PDF engine diagnostics can contain private values.
main().catch((error: unknown) => {
  const messages = error instanceof MandateError ? error.problems : ['입력 JSON, 서식 파일과 출력 폴더를 확인해 주세요.'];
  for (const message of messages) console.error(message);
  process.exitCode = 1;
});
