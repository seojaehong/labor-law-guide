import { FORM_IDS, type MandateInput } from './fields';

/** JSON 파일로 받는 입력. 도장은 그림 파일 경로다. */
export type FileInput = Omit<MandateInput, 'stamps'> & { stamps?: { agency?: string; client?: string } };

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

export function validInput(value: unknown): value is FileInput {
  const text = ['workers', 'bizType', 'startDate', 'signDate', 'nhisBranch', 'npsBranch'];
  if (!record(value, [...text, 'forms', 'agency', 'client', 'insurances', 'accept', 'stamps'])) return false;
  const { forms, agency, client, insurances, accept, stamps } = value;
  return Array.isArray(forms) && forms.every(id => FORM_IDS.includes(id)) && party(agency) && party(client) &&
    record(insurances, ['ei', 'ia']) && typeof insurances.ei === 'boolean' && typeof insurances.ia === 'boolean' &&
    (accept === undefined || typeof accept === 'boolean') && (stamps === undefined || strings(stamps, ['agency', 'client'])) &&
    text.every(key => value[key] === undefined || typeof value[key] === 'string');
}
