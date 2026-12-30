import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { FORM_IDS, MandateError, buildForm, validate, type MandateInput } from '../../src/lib/mandate-forms/build';
import { PROBLEM } from '../../src/app/tools/mandate-forms/copy';

type FileInput = Omit<MandateInput, 'stamps'> & { stamps?: { agency?: string; client?: string } };

async function main(): Promise<void> {
  const [inputPath, outDir] = process.argv.slice(2);
  if (!inputPath || !outDir) throw new MandateError(['사용법: npx tsx scripts/mandate-forms/make.ts <input.json> <outDir>']);
  const raw = await readFile(inputPath, 'utf8');
  const { stamps, ...data } = JSON.parse(raw.replace(/^\uFEFF/, '')) as FileInput;
  data.accept ??= false;
  if (!Array.isArray(data.forms) || typeof data.accept !== 'boolean' ||
      typeof data.insurances?.ei !== 'boolean' || typeof data.insurances?.ia !== 'boolean') {
    throw new MandateError(['서류 목록과 수탁 승낙 여부, 보험 선택값을 확인해 주세요.']);
  }
  const problems = validate(data);
  if (problems.length) throw new MandateError(problems);

  const images: NonNullable<MandateInput['stamps']> = {};
  const input: MandateInput = { ...data, stamps: images };
  for (const role of ['agency', 'client'] as const) {
    if (role === 'agency' && !data.forms.includes('NPS_EDI_4_AGENCY') &&
        !(data.forms.includes('COMWEL_43_ENTRUST') && data.accept)) continue;
    const file = stamps?.[role];
    if (!file) continue;
    try {
      images[role] = new Uint8Array(await readFile(resolve(dirname(inputPath), file)));
    } catch {
      throw new MandateError([PROBLEM.stamp]);
    }
  }
  const font = new Uint8Array(await readFile('public/fonts/llg-forms/LLGFormsSans-Regular.ttf'));
  const pdfs = [];
  for (const form of FORM_IDS.filter(id => input.forms.includes(id))) {
    const formPdf = new Uint8Array(await readFile(`public/forms/mandate/${form}.pdf`));
    const { bytes } = await buildForm({ formPdf, font }, form, input);
    pdfs.push({ form, bytes });
  }
  await mkdir(outDir, { recursive: true });
  for (const { form, bytes } of pdfs) await writeFile(join(outDir, form + '.pdf'), bytes);
  console.log(`PDF ${pdfs.length}개를 만들었습니다.`);
}

// File paths, parser errors and PDF engine diagnostics can contain private values.
main().catch((error: unknown) => {
  const messages = error instanceof MandateError ? error.problems : ['입력 JSON, 서식 파일과 출력 폴더를 확인해 주세요.'];
  for (const message of messages) console.error(message);
  process.exitCode = 1;
});
