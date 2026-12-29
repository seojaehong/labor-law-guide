/** Stable test target; analytics and theme scripts are not part of the calculator. */
export function extractSeveranceScript(html: string): string {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
    .filter(([, attrs]) => /(?:^|\s)id\s*=\s*(["'])severance-engine\1(?:\s|$)/.test(attrs));
  if (scripts.length !== 1) {
    throw new Error('Expected exactly one severance-engine script; found ' + scripts.length);
  }
  const [, attrs, body] = scripts[0];
  if (/(?:^|\s)src\s*=/i.test(attrs) || !body.trim()) {
    throw new Error('Expected a nonempty inline severance-engine script');
  }
  return body;
}
