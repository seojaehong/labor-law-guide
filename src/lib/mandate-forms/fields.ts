import { FIELD, FUND, NAMES, PROBLEM, UI } from '../../app/tools/mandate-forms/copy';
import { normalizeBizNo } from '../workplace-lookup';

export const FORM_IDS = ['COMWEL_43_ENTRUST', 'NHIS_EDI_6_MANDATE', 'NPS_EDI_4_AGENCY'] as const;
export type FormId = typeof FORM_IDS[number];
export const [COMWEL, NHIS, NPS] = FORM_IDS;

export interface Party {
  mgmtNo: string;
  mgmtNoBy?: Partial<Record<FormId, string>>;
  name: string;
  addr: string;
  tel?: string;
  bizNo?: string;
  corpNo?: string;
  owner: string;
  birth7: string;
}

export interface MandateInput {
  forms: FormId[];
  agency: Party;
  client: Party;
  workers?: string;
  bizType?: string;
  insurances: { ei: boolean; ia: boolean };
  startDate?: string;
  signDate: string;
  nhisBranch?: string;
  npsBranch?: string;
  accept: boolean;
  stamps?: { client?: Uint8Array; agency?: Uint8Array };
}

export function newClientFields(today = '') {
  return {
    client: { mgmtNo: '', name: '', addr: '', owner: '', birth7: '' },
    workers: '', bizType: '', nhisBranch: '', npsBranch: '',
    accept: false, signDate: today, startDate: today,
  };
}

export function usesAgencyStamp({ forms, accept }: MandateInput): boolean {
  return forms.includes(NPS) || (forms.includes(COMWEL) && accept);
}

export function pdfFileName(form: FormId, clientName: string): string {
  return NAMES[form] + '_' + clientName.trim().replace(/[\\/:*?"<>|]/g, '_') + '.pdf';
}

export function management(party: Party, id: FormId): string {
  const number = party.mgmtNoBy?.[id]?.trim() || party.mgmtNo || '';
  return number.replace(/[\s-]/g, '');
}

export function birthDotted(birth7: string): string {
  const parts = /^(\d{2})(\d{2})(\d{2})-?(\d)$/.exec(birth7?.trim());
  if (!parts) return '';
  const [, year, month, day, code] = parts;
  const century = '90'.includes(code) ? 18 : '3478'.includes(code) ? 20 : 19;
  return `${century}${year}.${month}.${day}`;
}

export function branchStem(name?: string): string {
  return (name ?? '').trim().replace(/지사장?$/, '').trim();
}

// Birth dates may precede 1900, unlike NHIS filing dates.
function realDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false;
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

// 전각 숫자·긴 줄표로 적어도 같은 번호로 읽는다
function plain(value: string): string {
  return value.normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-');
}

export function hasIdentifier(value?: string): boolean {
  if (!value) return false;
  for (const [, date, code] of plain(value).matchAll(/(?<!\d)(\d{6})\s*-?\s*(\d)\d{6}(?!\d)/g)) {
    if (realDate(birthDotted(date + code).replaceAll('.', '-'))) return true;
  }
  return false;
}

// 법인등록번호 앞 네 자리는 등기소 번호이고 모두 11~28 로 시작한다(부동산등기용등록번호 규칙 별표 2, 2025. 10. 31. 개정).
// 110111-… 처럼 날짜로도 읽히는 정상 번호는 받고, 그 밖에 생년월일로 읽히는 번호만 막는다. 끝자리 검증번호는 2024. 11. 29. 개정으로 없어졌다.
export function personalCorpNo(value: string): boolean {
  const digits = plain(value).replace(/\D/g, '');
  return hasIdentifier(digits) && !/^(1[1-9]|2[0-8])/.test(digits);
}

export function validate(input: MandateInput): string[] {
  if (!input.forms?.length || input.forms.some(id => !FORM_IDS.includes(id))) return [PROBLEM.forms];
  const problems: string[] = [];
  const entrust = input.forms.includes(COMWEL);
  const pension = input.forms.includes(NPS);
  const health = input.forms.includes(NHIS);
  const edi = pension || health;
  const shown = { workers: entrust, bizType: entrust, nhisBranch: health, npsBranch: pension };
  for (const key of ['workers', 'bizType', 'nhisBranch', 'npsBranch'] as const) {
    if (shown[key] && hasIdentifier(input[key])) problems.push(`${FIELD[key]} · ${PROBLEM.identifier}`);
  }
  for (const role of ['agency', 'client'] as const) {
    const party = input[role];
    const client = role === 'client';
    const label = UI[role];
    const issue = (message: string) => problems.push(`${label} · ${message}`);
    const detail = client || edi || (entrust && input.accept);
    const printed = {
      name: true, addr: detail, owner: detail, mgmtNo: client || edi,
      tel: health || (client && entrust), bizNo: pension || (client && health),
    };
    for (const key of ['mgmtNo', 'name', 'addr', 'tel', 'bizNo', 'owner'] as const) {
      if (printed[key] && hasIdentifier(party?.[key])) issue(`${!client && key === 'name' ? FIELD.agencyName : FIELD[key]} · ${PROBLEM.identifier}`);
    }
    for (const id of input.forms) {
      if ((client || id !== COMWEL) && hasIdentifier(party?.mgmtNoBy?.[id])) issue(`${FUND[id]} ${FIELD.mgmtNo} · ${PROBLEM.identifier}`);
    }
    if (!party?.name?.trim()) issue(`${client ? FIELD.name : FIELD.agencyName} ${PROBLEM.required}`);
    if (detail) {
      if (!party?.addr?.trim()) issue(`${FIELD.addr} ${PROBLEM.required}`);
      if (!party?.owner?.trim()) issue(`${FIELD.owner} ${PROBLEM.required}`);
    }
    for (const id of input.forms) {
      if (!client && id === COMWEL) continue;
      if (!party || !/^\d{11}$/.test(management(party, id))) issue(`${FUND[id]} ${PROBLEM.mgmtNo}`);
    }
    if (edi) {
      const birth = birthDotted(party?.birth7);
      if (!birth) issue(PROBLEM.birth);
      else if (!realDate(birth.replaceAll('.', '-'))) issue(PROBLEM.birthDate);
      if ((client || pension) && !normalizeBizNo(party?.bizNo ?? '')) issue(PROBLEM.bizNo);
    }
    if (pension && party?.corpNo?.trim()) {
      const digits = party.corpNo.replace(/[\s-]/g, '');
      if (!/^\d{13}$/.test(digits)) issue(PROBLEM.corpNo);
      else if (personalCorpNo(digits)) issue(PROBLEM.corpNoPersonal);
    }
  }
  if (entrust) {
    if (!input.insurances?.ei && !input.insurances?.ia) problems.push(PROBLEM.insurance);
    if (input.workers && !/^\d+$/.test(input.workers)) problems.push(PROBLEM.workers);
    if (input.startDate && !realDate(input.startDate)) problems.push(PROBLEM.startDate);
  }
  if (!realDate(input.signDate)) problems.push(PROBLEM.signDate);
  return problems;
}
