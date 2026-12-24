import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { extractSeveranceScript } from './support/severance-script';

describe('severance calculator script identity', () => {
  const engine = '<script id="severance-engine">calculator()</script>';
  it('does not select analytics or theme scripts', () => {
    expect(extractSeveranceScript('<script>analytics()</script>' + engine + '<script id="theme">theme()</script>')).toBe('calculator()');
  });
  it('fails loudly when the calculator script is missing or duplicated', () => {
    expect(() => extractSeveranceScript('<script>analytics()</script>')).toThrow(/exactly one.*found 0/);
    expect(() => extractSeveranceScript(engine + engine)).toThrow(/exactly one.*found 2/);
    expect(() => extractSeveranceScript('<script data-id="severance-engine">other()</script>')).toThrow(/found 0/);
  });
  it('does not accept an external script or an empty one', () => {
    expect(() => extractSeveranceScript('<script id="severance-engine" src="other.js">x</script>')).toThrow(/inline/);
    expect(() => extractSeveranceScript('<script id="severance-engine"> </script>')).toThrow(/inline/);
  });
  it('reads the real calculator with GA retained and evaluates without a window stub', () => {
    const html = readFileSync('public/tools/severance.html', 'utf8');
    expect(html).toContain('window.dataLayer=window.dataLayer||[]');
    const context = vm.createContext({ document: { addEventListener() {} } });
    vm.runInContext(extractSeveranceScript(html), context);
    expect(vm.runInContext('typeof createDefaultWorker', context)).toBe('function');
    expect(vm.runInContext('typeof validateWorkerInput', context)).toBe('function');
  });
});
