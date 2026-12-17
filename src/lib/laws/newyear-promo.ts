const year = 2027;

export const NEWYEAR_PROMO = {
  year,
  href: `/laws/${year}`,
  until: '2027-01-31',
  title: `${year}년 새해 달라지는 노동관계법령`,
} as const;

export const promoEndsAt = Date.parse(`${NEWYEAR_PROMO.until}T23:59:59.999+09:00`) + 1;

export function isNewYearPromoActive(now: Date): boolean {
  return now.getTime() < promoEndsAt;
}
