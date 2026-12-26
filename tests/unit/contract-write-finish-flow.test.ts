// 브라우저 없이 근로계약서 작성 화면의 내려받기·질문 버튼을 실제로 누른다. 진짜 브라우저 시험은 tests/e2e/contract-write-finish.spec.ts.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement } from 'react';

const hooks = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0, download: vi.fn(), usage: vi.fn() }));
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    const index = hooks.cursor++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [hooks.values[index], (next: unknown) => {
      hooks.values[index] = typeof next === 'function' ? next(hooks.values[index]) : next;
    }];
  },
  useMemo: (factory: () => unknown) => factory(),
}));
vi.mock('@/lib/tool-kit/download', () => ({ download: hooks.download }));
vi.mock('@/lib/browser-tool-usage', () => ({ recordBrowserToolUsage: hooks.usage }));
vi.mock('@/lib/contract-write/export', () => ({ buildContractXlsx: async () => new Uint8Array([1]), buildContractHwpx: async () => new Uint8Array([2]) }));

import ContractWriteClient from '@/app/tools/contract-write/ContractWriteClient';
import { FINISH_COPY, FinishQuestion } from '@/app/tools/contract-write/FinishQuestion';
import { INITIAL } from '@/app/tools/contract-write/formState';
import { RecentInputs } from '@/app/tools/contract-write/RecentInputs';

type El = ReactElement<Record<string, unknown>>;
function all(node: unknown): El[] {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!isValidElement(node)) return [];
  const el = node as El;
  return [el, ...all(el.props.children)];
}
const render = () => { hooks.cursor = 0; return all(ContractWriteClient()); };
const press = (tree: El[], name: string) => (tree.find((e) => e.type === 'button' && e.props.children === name)!.props.onClick as () => unknown)();
/** 떠 있는 질문을 펼친다. 없으면 null */
const question = () => {
  const el = render().find((e) => e.type === FinishQuestion);
  return el ? all(FinishQuestion(el.props as Parameters<typeof FinishQuestion>[0])) : null;
};
const fill = (over = {}) => (render().find((e) => e.type === RecentInputs)!.props.onLoad as (s: unknown) => void)({
  ...INITIAL, workplaceName: '합성테스트 사업장', ownerName: '합성대표', employeeName: '합성근로자', startDate: '2026-03-01',
  location: '합성테스트 본점', duty: '홀 서비스', monthlyTotal: '2,600,000', ...over,
});

let sent: unknown[];
beforeEach(() => {
  hooks.values = []; hooks.cursor = 0;
  hooks.download.mockReset(); hooks.usage.mockReset();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-26T03:00:00Z'));
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => { sent.push([url, JSON.parse(init.body)]); throw new Error('blocked'); }));
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) });
  fill();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const event = (name: string) => ['/api/tools/contract-write/usage', { event: name }];

it('처음 끝낸 뒤 한 번만 묻고, 기록 전송이 막혀도 파일은 받는다', async () => {
  expect(question()).toBeNull();
  await press(render(), '엑셀로 받기');
  expect(hooks.download).toHaveBeenCalledTimes(1);
  press(question()!, FINISH_COPY.work);
  expect(question()!.map((e) => e.props.children)).toEqual([FINISH_COPY.thanks]);
  // 입력을 비웠다 다시 채워도, 또 받아도 다시 묻지 않는다
  fill({ duty: '' });
  expect(question()).toBeNull();
  fill();
  await press(render(), '한글로 받기');
  expect(question()!.some((e) => e.type === 'button')).toBe(false);
  expect(sent).toEqual([event('first'), event('work')]);

  // 다른 날 새로 연 화면
  hooks.values = [];
  vi.setSystemTime(new Date('2026-12-28T03:00:00Z'));
  fill();
  await press(render(), '엑셀로 받기');
  expect(question()).toBeNull();
  expect(sent.slice(2)).toEqual([event('again')]);
  expect(hooks.download).toHaveBeenCalledTimes(3);
  expect(hooks.usage.mock.calls).toEqual(Array(3).fill(['contract-write', 'ok']));
});

it('건너뛰면 답을 보내지 않고 닫힌다', async () => {
  await press(render(), '엑셀로 받기');
  press(question()!, FINISH_COPY.skip);
  expect(question()).toBeNull();
  expect(sent).toEqual([event('first')]);
});

it('브라우저 저장이 막혀도 파일을 받고 완료로 남는다. 세지도 묻지도 않는다', async () => {
  vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
  await press(render(), '엑셀로 받기');
  expect(hooks.download).toHaveBeenCalledTimes(1);
  expect(hooks.usage.mock.calls).toEqual([['contract-write', 'ok']]);
  expect(question()).toBeNull();
  expect(sent).toEqual([]);
});
