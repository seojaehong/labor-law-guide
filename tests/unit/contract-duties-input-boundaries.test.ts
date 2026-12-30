import { describe, expect, it } from 'vitest';
import { registerContract } from '../../tools/k-labor/groups/contract.mjs';
import { registerDuties } from '../../tools/k-labor/groups/duties.mjs';
import { validateInput } from '@/offline/contract-check/entry';

type Handler = (args: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;
function handler(register: (server: unknown) => void, name: string): Handler {
  const handlers = new Map<string, Handler>();
  register({ registerTool: (key: string, _cfg: unknown, run: Handler) => handlers.set(key, run) });
  return handlers.get(name)!;
}
async function call(run: Handler, args: Record<string, unknown>) {
  return JSON.parse((await run(args)).content[0].text);
}

describe('contract and duties input boundaries (#429)', () => {
  const check = handler(registerContract, 'check_contract');
  const duties = handler(registerDuties, 'list_employer_duties');

  it.each([
    ['work_time.days_per_week', { work_time: { days_per_week: -1 } }],
    ['work_time.days_per_week', { work_time: { days_per_week: 8 } }],
    ['wage.monthly_total', { wage: { monthly_total: -100 } }],
    ['wage.items[0].amount', { wage: { items: [{ code: 'MEAL', amount: -1 }] } }],
    ['work_time.breaks[0].minutes', { work_time: { breaks: [{ minutes: -30 }] } }],
    ['work_time.weekly_actual_hours', { work_time: { weekly_actual_hours: 169 } }],
  ])('%s: rejects impossible inputs through shared validator and MCP handler', async (field, contract) => {
    expect(validateInput(contract).errors.join()).toContain(field);
    const result = await call(check, { contract });
    expect(result.ok).toBe(false);
    expect(result.errors.join()).toContain(field);
    expect(result.results).toBeUndefined();
  });

  it('preserves legitimate zero amounts and unknown values, fractional days and signed early-writing offset', async () => {
    const contract = { work_time: { days_per_week: 5.5, weekly_overtime_hours: 0 },
      wage: { monthly_total: null, items: [{ code: 'MEAL', amount: 0 }] },
      signatures: { retroactive_days: -2 } };
    expect(validateInput(contract).errors).toEqual([]);
    expect((await call(check, { contract })).ok).toBe(true);
  });

  it('rejects non-finite and nested fixture negative values', () => {
    expect(validateInput({ wage: { monthly_total: Infinity } }).errors).not.toEqual([]);
    const fixture = { common: { wage_common: { items_fixed: [{ code: 'BASE', amount: -1 }] } },
      contracts: [{ contract_id: 'synthetic' }] };
    expect(validateInput(fixture).errors.join()).toContain('common.wage_common.items_fixed[0].amount');
  });

  it('zero employees is outside the positive size tiers, not a blanket legal exemption', async () => {
    const result = await call(duties, { headcount: 0 });
    expect(result.ok).toBe(true);
    expect(result.tier).toBeNull();
    expect(result.headcount).toBe(0);
    expect(result.count).toBe(0);
    expect(result.duties).toEqual([]);
    expect(result.next.tier.label).toBe('1~4명');
    expect(result.notice).toContain('모든 의무');
  });

  it('one employee retains the existing first size tier', async () => {
    const result = await call(duties, { headcount: 1 });
    expect(result.tier.label).toBe('1~4명');
    expect(result.count).toBeGreaterThan(0);
  });
});
