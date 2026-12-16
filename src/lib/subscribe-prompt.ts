export const MOBILE_QUERY = '(max-width: 639px)';

const KEY = 'nl_modal_v1';
const SUBSCRIBED = 'subscribed';
const QUIET_MS = 14 * 86_400_000;

export function shouldShowSubscribePrompt(): boolean {
  try {
    const value = window.localStorage.getItem(KEY);
    if (value === SUBSCRIBED) return false;
    const dismissedAt = Date.parse(value ?? '');
    return Number.isNaN(dismissedAt) || Date.now() - dismissedAt >= QUIET_MS;
  } catch {
    return false;
  }
}

export function rememberSubscribePrompt(subscribed: boolean): void {
  try {
    const storage = window.localStorage;
    if (subscribed || storage.getItem(KEY) !== SUBSCRIBED) {
      storage.setItem(KEY, subscribed ? SUBSCRIBED : new Date().toISOString());
    }
  } catch {
    // Storage may be disabled; do not interrupt a successful signup.
  }
}
