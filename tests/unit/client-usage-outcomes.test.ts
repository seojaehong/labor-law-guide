import HwpEditorClient from '@/app/hwp-editor/HwpEditorClient';
import { isValidElement, type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CouncilGraph from '@/app/tools/council-graph/CouncilGraphClient';
import HwpTool from '@/app/tools/hwp/HwpToolClient';
import ToegoTrial from '@/app/tools/toego/ToegoTrial';
import WeeklyHoliday from '@/app/tools/weekly-holiday-pay/WeeklyHolidayClient';
import RulesCheck, { PeriodResults, SAMPLE } from '@/app/laws/RulesCheck';

// Exercise the components' handlers and committed effects without a browser or a network.
const hooks = vi.hoisted(() => ({
  slots: [] as unknown[], cursor: 0, effects: [] as (() => void)[],
  openStudio: vi.fn(), check: vi.fn(), checkSync: vi.fn(),
  record: vi.fn(() => true), renderer: vi.fn(), exportDoc: vi.fn(),
}));
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    const i = hooks.cursor++;
    const slots = hooks.slots;
    if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
    return [slots[i], (value: unknown) => {
      slots[i] = typeof value === 'function' ? value(slots[i]) : value;
    }];
  },
  useRef: (initial: unknown) => hooks.slots[hooks.cursor++] ??= { current: initial },
  useMemo: (factory: () => unknown, deps: unknown[]) => {
    const i = hooks.cursor++;
    const old = hooks.slots[i] as { deps: unknown[]; value: unknown } | undefined;
    if (old && deps.every((dep, k) => Object.is(dep, old.deps[k]))) return old.value;
    const value = factory();
    hooks.slots[i] = { value, deps };
    return value;
  },
  useEffect: (effect: () => void, deps: unknown[]) => {
    const i = hooks.cursor++;
    const old = hooks.slots[i] as unknown[] | undefined;
    if (!old || !deps.every((dep, k) => Object.is(dep, old[k]))) hooks.effects.push(effect);
    hooks.slots[i] = deps;
  },
}));
vi.mock('@/lib/browser-tool-usage', () => ({ recordBrowserToolUsage: hooks.record }));
vi.mock('@/app/laws/observation-availability', () => ({ useObservationAvailability: () => 'disabled' }));
vi.mock('@/lib/toego/engine.bundle.mjs', () => ({
  runToegoBrowser: () => ({ ok: false, prose: { ok: false }, norms: { ok: true } }),
}));
vi.mock('sigma', () => ({ default: class {
  constructor(private readonly graph: unknown) { hooks.renderer(); }
  getGraph() { return this.graph; }
  refresh() {}
  on() {}
} }));
vi.mock('@/lib/hwp/open-studio', () => ({ openStudio: hooks.openStudio }));
vi.mock('@/lib/toego/editor-runner', () => ({
  createEditorRunner: () => ({ ready: Promise.resolve(), check: hooks.check, checkSync: hooks.checkSync }),
}));
vi.mock('@/lib/hwp/hwp-doc', () => ({
  sniffKind: () => 'hwpx', hasViewText: () => false, MAX_EDIT_BYTES: 1024,
  HwpEditDoc: { open: () => ({ kind: 'hwp', pageCount: 0, text: () => '', export: hooks.exportDoc }) },
  editedName: () => 'fixture.hwp',
}));

type Props = {
  children?: unknown; type?: string; value?: string; ref?: { current: unknown };
  onClick?: () => unknown; onChange?: (event: { target: { value?: string; files?: unknown[] } }) => unknown;
  onChangeCapture?: () => void; 'data-testid'?: string;
};
function elements(node: unknown): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Props>(node)) return [];
  return [node, ...Object.values(node.props).flatMap(elements)];
}
function render(component: () => ReactElement, commitEffects = true) {
  hooks.cursor = 0;
  const tree = elements(component());
  tree.forEach(({ props }) => { if (props.ref && props['data-testid'] === 'council-graph') props.ref.current = {}; });
  const effects = hooks.effects.splice(0);
  if (commitEffects) effects.forEach(effect => effect());
  return (predicate: (element: ReactElement<Props>) => boolean) => {
    const found = tree.find(predicate);
    if (!found) throw new Error('Control missing from rendered component');
    return found.props;
  };
}
beforeEach(() => { hooks.slots = []; hooks.effects = []; vi.clearAllMocks(); });
afterEach(() => vi.unstubAllGlobals());

it('records a successful file open while the review engine is still loading', async () => {
  hooks.openStudio.mockResolvedValueOnce({
    loadFile: async () => ({ pageCount: 1 }), element: { contentWindow: {} },
  });
  const find = render(HwpEditorClient, false);
  await find(e => e.type === 'input' && e.props.type === 'file').onChange!({
    target: { files: [new File(['fixture'], 'fixture.hwpx')] },
  });
  expect(hooks.record.mock.calls).toEqual([['hwp-editor', 'ok']]);
});

it('sends a four-argument protocol 2 iframe review through the worker runner', async () => {
  const signal = new AbortController().signal;
  const bindDocument = vi.fn((_readOnly: boolean, analyze: (text: string, privacy: string, genre: 'general', signal: AbortSignal) => unknown) =>
    analyze('문서', '', 'general', signal));
  const legacyBind = vi.fn();
  hooks.openStudio.mockResolvedValueOnce({
    loadFile: async () => ({ pageCount: 1 }),
    element: { contentWindow: { llgReviewV2: { protocolVersion: 2, bindDocument }, llgReview: { bindDocument: legacyBind } } },
  });
  const find = render(HwpEditorClient);
  await vi.dynamicImportSettled();
  await find(e => e.type === 'input' && e.props.type === 'file').onChange!({
    target: { files: [new File(['fixture'], 'fixture.hwpx')] },
  });
  await vi.dynamicImportSettled();
  expect(bindDocument).toHaveBeenCalledOnce();
  expect(hooks.check).toHaveBeenCalledWith(expect.objectContaining({ text: '문서', genre: 'general' }), signal);
  expect(legacyBind).not.toHaveBeenCalled();
  expect(hooks.checkSync).not.toHaveBeenCalled();
});

it('records a partial Toego engine failure once even when both sections exist', () => {
  vi.stubGlobal('window', { setTimeout: (callback: () => void) => callback() });
  render(ToegoTrial)(e => String(e.props.children).startsWith('예시:')).onClick!();
  expect(hooks.record.mock.calls).toEqual([['toego', 'error']]);
});

it.each([['169', 'error'], ['35', 'ok'], ['', null]])('records the weekly outcome for hours %j', (value, expected) => {
  const find = render(WeeklyHoliday);
  expect(hooks.record).not.toHaveBeenCalled();
  find(e => !!e.props.onChangeCapture).onChangeCapture!();
  find(e => e.type === 'input' && e.props.value === '40').onChange!({ target: { value } });
  render(WeeklyHoliday);
  render(WeeklyHoliday);
  expect(hooks.record.mock.calls).toEqual(expected ? [['weekly-holiday-pay', expected]] : []);
});

it.each(['ok', 'error'])('records one graph outcome after WebGL initialization (%s)', async outcome => {
  if (outcome === 'error') hooks.renderer.mockImplementationOnce(() => { throw new Error('renderer unavailable'); });
  render(CouncilGraph)(e => e.props.children === '가상 예시 보기').onClick!();
  expect(hooks.record).not.toHaveBeenCalled();
  render(CouncilGraph);
  await vi.dynamicImportSettled();
  expect(hooks.renderer).toHaveBeenCalledOnce();
  const filter = render(CouncilGraph)(e => e.props.type === 'date');
  filter.onChange!({ target: { value: '2025-01-01' } });
  render(CouncilGraph);
  await vi.dynamicImportSettled();
  expect(hooks.record.mock.calls).toEqual([['council-graph', outcome]]);
});

it('preserves graph file read rejection and records its fixed error outcome', async () => {
  const failure = new Error('fixture read failure');
  const picker = render(CouncilGraph)(e => e.props.type === 'file');
  const files = [{ name: 'fixture.json', text: () => Promise.reject(failure) }];
  await expect(picker.onChange!({ target: { files } })).rejects.toBe(failure);
  expect(hooks.record.mock.calls).toEqual([['council-graph', 'error']]);
});

it('preserves HWP save rejection and counts the failed save', async () => {
  const failure = new Error('fixture export failure');
  hooks.exportDoc.mockImplementationOnce(() => { throw failure; });
  await render(HwpTool)(e => e.props.type === 'file').onChange!({
    target: { files: [{ name: 'fixture.hwp', arrayBuffer: () => new ArrayBuffer(0) }] },
  });
  const save = render(HwpTool)(e => e.type === 'button' && String(e.props.children).endsWith(' hwp 로 저장'));
  await expect(save.onClick!()).rejects.toBe(failure);
  expect(hooks.record.mock.calls).toEqual([['hwp', 'ok'], ['hwp', 'error']]);
});

it('records load failure and completed results once per shared rules run', () => {
  const data = { std: [], events: [], rules: [], art93: [], since: '', rulesVersion: '' };
  const base = { from: '20250101', to: '20260101', text: SAMPLE, source: null, onRetry: vi.fn(), onFresh: vi.fn(), toast: vi.fn() };
  const show = (runId: string, state: 'loading' | 'failed' | 'ready') => render(() => PeriodResults({
    ...base, data: state === 'ready' ? data : null, loadError: state === 'failed', runId, currentRun: { current: runId },
  }));
  show('first', 'loading');
  show('first', 'failed');
  show('second', 'ready');
  show('second', 'ready');
  show('third', 'ready');
  expect(hooks.record.mock.calls).toEqual([['work-rules', 'error'], ['work-rules', 'ok'], ['work-rules', 'ok']]);
});

it('counts a live laws check once while typing, and counts explicit new and sample checks', () => {
  const modal: unknown[] = [], results: unknown[] = [];
  const data = { std: [], events: [], rules: [], art93: [], since: '', rulesVersion: '' };
  const show = () => {
    hooks.slots = modal;
    const find = render(() => RulesCheck({ onClose: vi.fn(), toast: vi.fn() }), false);
    const props = find(e => e.type === PeriodResults) as Parameters<typeof PeriodResults>[0];
    hooks.slots = results;
    render(() => PeriodResults({ ...props, data }));
    return { find, props };
  };
  show().find(e => e.type === 'textarea').onChange!({ target: { value: SAMPLE } });
  show().find(e => e.type === 'textarea').onChange!({ target: { value: SAMPLE + ' A' } });
  show().props.onFresh();
  show().find(e => e.props.children === '지우기').onClick!();
  show().find(e => e.props.children === '예시로 해보기').onClick!();
  show();
  expect(hooks.record.mock.calls).toEqual([['work-rules', 'ok'], ['work-rules', 'ok'], ['work-rules', 'ok']]);
});
