import { FORM_IDS, hasIdentifier, personalCorpNo, type Party } from './fields';

export const STORAGE = 'mandate-forms.agency';
const keys = ['mgmtNo', 'name', 'addr', 'tel', 'bizNo', 'corpNo', 'owner'] as const;

function allowedNumber(value: string, length: number) {
  return !hasIdentifier(value) && value.replace(/\D/g, '').length <= length;
}

export function toRemember(agency: unknown): Partial<Party> {
  if (!isRecord(agency)) return {};
  const result: Partial<Party> = {};
  for (const key of keys) {
    const value = agency[key];
    if (value === undefined) continue;
    if (typeof value !== 'string') return {};
    if (key === 'mgmtNo' || key === 'bizNo') {
      if (!allowedNumber(value, key === 'mgmtNo' ? 11 : 10)) continue;
    } else if (key === 'corpNo') {
      // 서류에 찍을 수 있는 13자리만 남긴다
      if (value && (!/^\d{13}$/.test(value.replace(/[\s-]/g, '')) || personalCorpNo(value))) continue;
    } else if (hasIdentifier(value)) continue;
    result[key] = value;
  }
  if (agency.mgmtNoBy !== undefined) {
    if (!isRecord(agency.mgmtNoBy)) return {};
    if (Object.keys(agency.mgmtNoBy).length === 0) result.mgmtNoBy = {};
    for (const id of FORM_IDS) {
      const value = agency.mgmtNoBy[id];
      if (value === undefined) continue;
      if (typeof value !== 'string') return {};
      if (allowedNumber(value, 11)) (result.mgmtNoBy ??= {})[id] = value;
    }
  }
  return result;
}

type Preferences = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function readRemembered(storage: Preferences): Partial<Party> | null {
  const raw = storage.getItem(STORAGE);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    const safe = toRemember(parsed);
    // 전에 저장한 법인번호를 쓸 수 없으면 그 칸만 지운다. 나머지 대행기관 정보는 그대로 둔다
    const dropped = isRecord(parsed) && typeof parsed.corpNo === 'string' && safe.corpNo === undefined;
    if (dropped) delete parsed.corpNo;
    if (isRecord(parsed) && Object.keys(parsed).length === Object.keys(safe).length &&
        (!safe.mgmtNoBy || (isRecord(parsed.mgmtNoBy) &&
          Object.keys(parsed.mgmtNoBy).length === Object.keys(safe.mgmtNoBy).length))) {
      if (dropped) storage.setItem(STORAGE, JSON.stringify(safe));
      return safe;
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  storage.removeItem(STORAGE);
  return null;
}

export function saveRemembered(storage: Preferences, party: Party, optIn: boolean): boolean {
  const data = JSON.stringify(toRemember(party));
  if (!optIn && storage.getItem(STORAGE) === null) return false;
  storage.setItem(STORAGE, data);
  return true;
}
