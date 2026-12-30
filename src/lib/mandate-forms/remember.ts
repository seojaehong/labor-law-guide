import { FORM_IDS, type Party } from './fields';

export function toRemember(agency: Party): Partial<Party> {
  const result: Partial<Party> = {};
  for (const key of ['mgmtNo', 'name', 'addr', 'tel', 'bizNo', 'corpNo', 'owner'] as const) {
    if (typeof agency[key] === 'string') result[key] = agency[key];
  }
  if (agency.mgmtNoBy) {
    result.mgmtNoBy = {};
    for (const id of FORM_IDS) {
      const number = agency.mgmtNoBy[id];
      if (typeof number === 'string') result.mgmtNoBy[id] = number;
    }
  }
  return result;
}
