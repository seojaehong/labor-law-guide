import { expect, it, vi } from 'vitest';
import { useCalculationUsage } from '../../src/lib/use-calculation-usage';

const state = vi.hoisted(() => ({ counted: { current: false }, handoff: vi.fn() }));
vi.mock('react', () => ({
  useState: () => [true, vi.fn()],
  useRef: () => state.counted,
  useEffect: (effect: () => void) => effect(),
}));
vi.mock('../../src/lib/browser-tool-usage', () => ({ recordBrowserToolUsage: state.handoff }));

it('keeps an edited calculator eligible until GA accepts one event', () => {
  state.handoff.mockReturnValueOnce(false).mockReturnValueOnce(true);
  useCalculationUsage('exit', true);
  expect(state.counted.current).toBe(false);
  useCalculationUsage('exit', true);
  useCalculationUsage('exit', true);
  expect(state.handoff.mock.calls).toEqual([['exit', 'ok'], ['exit', 'ok']]);
});
