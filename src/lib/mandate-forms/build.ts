import fontkit from '@pdf-lib/fontkit';
import { PROBLEM } from '../../app/tools/mandate-forms/copy';
import { fillForm, type FillReport, type FormMap } from '../nhis-forms/overlay';
import {
  COMWEL, NHIS, NPS, birthDotted, branchStem, management, validate,
  type FormId, type MandateInput,
} from './fields';
import entrust from './maps/COMWEL_43_ENTRUST.json';
import mandate from './maps/NHIS_EDI_6_MANDATE.json';
import agency from './maps/NPS_EDI_4_AGENCY.json';

export { FORM_IDS, birthDotted, branchStem, validate, type FormId, type MandateInput, type Party } from './fields';

const maps: Record<FormId, FormMap> = {
  [COMWEL]: entrust as FormMap,
  [NHIS]: mandate as FormMap,
  [NPS]: agency as FormMap,
};

type Values = Record<string, string | boolean | undefined>;

export class MandateError extends Error {
  constructor(public problems: string[], readonly checkText?: (input: MandateInput) => string[]) {
    super(problems.join(' / '));
    this.name = 'MandateError';
  }
}

function dateSlots(prefix: string, date?: string): Values {
  if (!date) return {};
  const [y, m, d] = date.split('-');
  return { [prefix + '_y']: y, [prefix + '_m']: String(Number(m)), [prefix + '_d']: String(Number(d)) };
}

export function valuesFor(form: FormId, input: MandateInput): Values {
  const { agency: a, client: c, signDate } = input;
  const common = {
    ...dateSlots('date', signDate),
    client_mgmt_no: management(c, form), client_name: c.name, client_addr: c.addr, client_owner: c.owner,
  };
  if (form === COMWEL) {
    const { ei, ia } = input.insurances;
    return {
      ...common, client_tel: c.tel, workers: input.workers, biz_type: input.bizType,
      scope_all: ei && ia, entrust_ei: ei, entrust_ia: ia, ...dateSlots('start', input.startDate),
      sign_addr: c.addr, sign_name: c.owner, to_agency: a.name,
      ...(input.accept ? {
        accept_ei: ei, accept_ia: ia, accept_yes: true, accept_mgmt_no: common.client_mgmt_no,
        ...dateSlots('accept_date', signDate),
        accept_name: a.name, accept_addr: a.addr, accept_owner: a.owner, accept_to: c.name,
      } : {}),
    };
  }
  const edi = {
    ...common, client_biz_no: c.bizNo, agency_mgmt_no: management(a, form),
    agency_name: a.name, agency_addr: a.addr, agency_owner: a.owner,
  };
  if (form === NHIS) {
    return {
      ...edi, agency_tel: a.tel, client_tel: c.tel, agency_birth7: a.birth7.replace('-', '').trim(),
      client_birth7: c.birth7.replace('-', '').trim(), signer: c.owner, branch: branchStem(input.nhisBranch),
    };
  }
  return {
    ...edi, agency_biz_no: a.bizNo, agency_corp_no: a.corpNo, client_corp_no: c.corpNo,
    agency_birth: birthDotted(a.birth7), client_birth: birthDotted(c.birth7),
    sign_agency: a.owner, sign_client: c.owner, branch: branchStem(input.npsBranch),
  };
}

// The two "○○ 귀하" blanks are short but tall, so long names go on two lines.
const TWO_LINES = ['to_agency', 'accept_to'];

function printedValue(key: string, value: string): string {
  if (key.endsWith('_mgmt_no')) return value.replace(/^(\d{3})(\d{2})(\d{5})(\d)$/, '$1-$2-$3-$4');
  if (key.endsWith('_biz_no')) return value.replace(/[\s-]/g, '').replace(/^(\d{3})(\d{2})(\d{5})$/, '$1-$2-$3');
  if (key.endsWith('_corp_no')) return value.replace(/[\s-]/g, '').replace(/^(\d{6})(\d{7})$/, '$1-$2');
  return value;
}

export async function buildForm(
  assets: { formPdf: Uint8Array; font: Uint8Array }, form: FormId, input: MandateInput,
): Promise<{ bytes: Uint8Array; report: FillReport }> {
  const problems = validate(input);
  if (problems.length) throw new MandateError(problems);
  if (!input.forms.includes(form)) throw new MandateError([PROBLEM.forms]);

  const map = maps[form];
  const formPdf = Uint8Array.from(assets.formPdf);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', formPdf);
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (hash !== map.source_sha256.toLowerCase()) throw new MandateError([PROBLEM.source]);

  const font = fontkit.create(assets.font);
  const width = (text: string, size: number) => font.layout(text).advanceWidth * size / font.unitsPerEm;
  const slots = { ...map.slots };
  function twoLines(text: string, max: number): number | undefined {
    return [6.5, 6, 5.5, 5].find(size => {
      let lines = 1, line = '';
      for (const ch of text) {
        if (width(line + ch, size) > max && line) { lines++; line = ch; } else line += ch;
      }
      return lines <= 2;
    });
  }
  function checkText(values: Values) {
    const problems: string[] = [];
    for (const [key, value] of Object.entries(values)) {
      const slot = map.slots[key];
      if (!slot) throw new Error(`Unknown slot: ${form}.${key}`);
      if (typeof value !== 'string' || !value) continue;
      const text = printedValue(key, value.normalize('NFC').trim());
      values[key] = text;
      if ([...text].some(ch => !font.hasGlyphForCodePoint(ch.codePointAt(0)!))) {
        problems.push(`${slot.label} · ${PROBLEM.glyph}`);
      } else if (slot.kind === 'text' && slot.maxWidth) {
        slots[key] = slot;
        const { x, y, page, label, maxWidth } = slot;
        const size = TWO_LINES.includes(key) && width(text, 6.5) > maxWidth ? twoLines(text, maxWidth) : undefined;
        if (size) {
          // Same baseline for the last line as the single-line slot.
          const y0 = y - 17 + size / 4;
          slots[key] = { kind: 'multiline', page, label, x0: x - 2, x1: x + maxWidth + 2, y0, y1: y0 + 18.5, size, lineHeight: 8 };
        } else if (width(text, 5) > maxWidth) problems.push(`${label} · ${PROBLEM.long}`);
      }
    }
    return problems;
  }
  const values = valuesFor(form, input);
  const textProblems = checkText(values);
  if (textProblems.length) {
    throw new MandateError(textProblems, next => next.forms.includes(form) ? checkText(valuesFor(form, next)) : []);
  }

  const stamps: Record<string, Uint8Array> = {};
  const spots = { ...map.stamps };
  for (const role of ['client', 'agency'] as const) {
    const png = input.stamps?.[role];
    const spot = spots[role];
    if (!png || !spot || (role === 'agency' && form === COMWEL && !input.accept)) continue;
    if (png.length < 24) throw new MandateError([PROBLEM.stamp]);
    // The shared overlay scales by width. Keep tall PNGs inside the signature area as well.
    const header = new DataView(png.buffer, png.byteOffset, png.byteLength);
    const width = header.getUint32(16), height = header.getUint32(20);
    if (header.getUint32(0) !== 0x89504e47 || !width || !height) throw new MandateError([PROBLEM.stamp]);
    if (height > width) spots[role] = { ...spot, size: spot.size * width / height };
    stamps[role] = png;
  }
  const result = await fillForm(formPdf, { ...map, slots, stamps: spots }, {
    fontBytes: assets.font, values, subset: false, stamps: Object.keys(stamps).length ? stamps : undefined,
  });
  if (result.bytes.length >= 1_000_000) throw new MandateError([PROBLEM.size]);
  return result;
}
