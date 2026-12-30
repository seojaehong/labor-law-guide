import { FORM_IDS, hasIdentifier, type Party } from './fields';

export const STORAGE = 'mandate-forms.agency';
const keys = ['mgmtNo', 'name', 'addr', 'tel', 'bizNo', 'owner'] as const;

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
    // Older versions retained a corporate-number field that could contain a
    // personal identifier. Remove it before restoring preferences.
    const legacyCorpNo = isRecord(parsed) && Object.hasOwn(parsed, 'corpNo');
    if (legacyCorpNo && isRecord(parsed)) delete parsed.corpNo;
    const safe = toRemember(parsed);
    if (isRecord(parsed) && Object.keys(parsed).length === Object.keys(safe).length &&
        (!safe.mgmtNoBy || (isRecord(parsed.mgmtNoBy) &&
          Object.keys(parsed.mgmtNoBy).length === Object.keys(safe.mgmtNoBy).length))) {
      if (legacyCorpNo) {
        storage.removeItem(STORAGE);
        storage.setItem(STORAGE, JSON.stringify(safe));
      }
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
