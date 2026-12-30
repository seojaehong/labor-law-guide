// 연소자 여부 — MINOR-WORKER(misc)와 5명 미만 근로시간 판정(hours)이 같이 쓴다. 규칙 파일끼리 import 하지 않으려고 따로 둔다.
import type { Contract } from './types';

/** 만 나이(생일이 지나야 한 살 더). 날짜가 YYYY-MM-DD 가 아니면 null */
export function ageOn(birth: string | null | undefined, on: string | null | undefined): number | null {
  const re = /^(\d{4})-(\d{2})-(\d{2})$/;
  const b = birth ? re.exec(birth) : null;
  const d = on ? re.exec(on) : null;
  if (!b || !d) return null;
  const age = +d[1] - +b[1] - (+d[2] * 100 + +d[3] < +b[2] * 100 + +b[3] ? 1 : 0);
  return age >= 0 ? age : null;
}

export const MINOR_AGE = 18;

/** 연소자 여부 — is_minor 가 있으면 그대로, 없으면 생년월일로. 알 수 없으면 null(「아님」으로 보지 않는다) */
export function minorStatus(contract: Contract): { minor: boolean | null; age: number | null } {
  const e = contract.employee;
  if (e?.is_minor === true || e?.is_minor === false) return { minor: e.is_minor, age: null };
  const age = ageOn(e?.birth_date, contract.period?.start_date ?? e?.hire_date);
  return { minor: age == null ? null : age < MINOR_AGE, age };
}
