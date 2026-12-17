import { expect, it } from 'vitest';
import { isNewYearPromoActive } from '@/lib/laws/newyear-promo';

it.each([
  ['2026-12-17T00:00:00Z', true],
  ['2027-01-31T14:59:59Z', true],
  ['2027-01-31T14:59:59.999Z', true],
  ['2027-01-31T15:00:00Z', false],
] as const)('shows the new year promotion at %s: %s', (instant, expected) => {
  expect(isNewYearPromoActive(new Date(instant))).toBe(expected);
});
