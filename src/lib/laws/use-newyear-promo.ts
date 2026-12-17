'use client';

import { useSyncExternalStore } from 'react';
import { isNewYearPromoActive, promoEndsAt } from './newyear-promo';

const current = () => isNewYearPromoActive(new Date());
const server = () => false;

function subscribe(onChange: () => void) {
  let timer: number;
  function check() {
    window.clearTimeout(timer);
    onChange();
    // Cap long waits to stay within the browser's signed 32-bit timer limit.
    if (current()) timer = window.setTimeout(check, Math.min(promoEndsAt - Date.now(), 86_400_000));
  }
  check();
  window.addEventListener('pageshow', check);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener('pageshow', check);
  };
}

export function useNewYearPromo() {
  return useSyncExternalStore(subscribe, current, server);
}
