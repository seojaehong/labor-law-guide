import { readFileSync } from 'node:fs';
import { isValidElement, type ReactElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AiPromptPanel from '@/app/laws/[year]/AiPromptPanel';
import NewYearClient from '@/app/laws/[year]/NewYearClient';
import TemplatePicker from '@/app/laws/[year]/TemplatePicker';
import { newYearEdition } from '@/content/laws-newyear';
import { buildNewYear } from '@/lib/laws/newyear';

// 브라우저 없이 버튼 손잡이를 직접 눌러, 기록이 막혀도 받기와 복사가 끝나는지와 무엇을 보내는지 본다.
const hooks = vi.hoisted(() => ({ slots: [] as unknown[], cursor: 0 }));
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = initial;
    return [hooks.slots[i], (value: unknown) => { hooks.slots[i] = value; }];
  },
  useRef: (initial: unknown) => hooks.slots[hooks.cursor++] ??= { current: initial },
  useEffect: () => { hooks.cursor++; },
}));
vi.mock('@/lib/laws/use-newyear-promo', () => ({ useNewYearPromo: () => true }));

type Props = Record<string, unknown> & { children?: unknown };
type Call = (...args: unknown[]) => unknown;
const model = buildNewYear(newYearEdition(2027)!, JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')));
const base = { year: 2027, checked: '2026-12-22', model } as unknown as Parameters<typeof NewYearClient>[0];
const page = () => NewYearClient({ ...base, areaLabels: {} as never, prenoticesChecked: '', payroll: null, children: null });

function elements(node: unknown): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Props>(node)) return [];
  return [node, ...elements(node.props.children)];
}
const text = (node: unknown): string => Array.isArray(node) ? node.map(text).join('')
  : isValidElement<Props>(node) ? text(node.props.children) : typeof node === 'string' ? node : '';
function find(component: () => unknown, predicate: (element: ReactElement<Props>) => boolean) {
  hooks.cursor = 0;
  const found = elements(component()).find(predicate);
  if (!found) throw new Error('Control missing from rendered component');
  return found.props;
}
const button = (label: string) => (e: ReactElement<Props>) => e.type === 'button' && text(e) === label;

let sent: unknown[], files: string[], copied: string[];
beforeEach(() => {
  hooks.slots = []; sent = []; files = []; copied = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('document', { createElement: () => { const a = { download: '', click: () => files.push(a.download) }; return a; } });
  vi.stubGlobal('navigator', { clipboard: { writeText: async (value: string) => { copied.push(value); } } });
  vi.stubGlobal('fetch', async (url: string, init?: { body: string }) => {
    if (url !== '/api/laws/usage') return new Response(readFileSync('public' + url));
    sent.push(JSON.parse(init!.body));
    throw new Error('recording blocked');
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('PPT 받기: 고른 디자인과 글꼴로 한 번 센다', async () => {
  (find(page, e => e.props.name === 'ppt-style' && e.props.value === 'toss').onChange as Call)();
  (find(page, e => e.props.name === 'ppt-font' && e.props.value === 'square').onChange as Call)();
  await (find(page, button('PPT 내려받기')).onClick as Call)();
  expect(files).toEqual([expect.stringContaining('카드형_나눔스퀘어 네오')]);
  expect(sent).toEqual([{ action: 'ppt-toss-square', ok: true }]);
}, 20000);

it('회사 양식: 못 여는 파일, 연 파일, 만든 단계를 나눠 센다', async () => {
  const picked: File[] = [];
  const choose = async (name: string, bytes: BlobPart) => {
    const before = sent.length;
    picked.push(new File([bytes], name));
    (find(page, e => e.props.type === 'file').onChange as Call)({ currentTarget: { files: picked.slice(-1), value: '' } });
    await vi.waitFor(() => expect(sent.length).toBeGreaterThan(before), 10000);
  };
  await choose('company.txt', 'x');
  await choose('broken.pptx', 'not a pptx');
  await choose('company.pptx', readFileSync('tests/fixtures/office/newyear-company.pptx'));
  await vi.waitFor(() => expect(find(page, e => e.type === TemplatePicker).preview).toBeTruthy(), 10000);
  const picker = find(page, e => e.type === TemplatePicker) as unknown as Parameters<typeof TemplatePicker>[0];
  await picker.onMake(picker.preview!.choice, {}, false);
  expect(files).toEqual([expect.stringContaining('_회사양식')]);
  expect(sent).toEqual([
    { action: 'ppt-company-open', ok: false }, { action: 'ppt-company-open', ok: false },
    { action: 'ppt-company-open', ok: true }, { action: 'ppt-company-3', ok: true },
  ]);
}, 30000);

it('복사: 전체와 항목을 나눠 세고, 클립보드가 막히면 실패로 센다', async () => {
  await (find(page, button('전체 복사')).onClick as Call)();
  await (find(page, button('복사')).onClick as Call)();
  expect(copied).toHaveLength(2);
  vi.stubGlobal('navigator', {});
  await (find(page, button('전체 복사')).onClick as Call)();
  expect(sent).toEqual([{ action: 'copy-all', ok: true }, { action: 'copy-item', ok: true }, { action: 'copy-all', ok: false }]);
});

it('프롬프트 복사: 적은 회사 정보는 복사한 글에만 있고 기록에는 없다', async () => {
  const panel = () => AiPromptPanel(base as unknown as Parameters<typeof AiPromptPanel>[0]);
  for (const target of ['client', 'notice', 'checklist', 'ppt']) {
    (find(panel, e => e.props.value === target).onChange as Call)();
    (find(panel, e => e.props.placeholder === '예) 제조업').onChange as Call)({ target: { value: '비밀업종' } });
    await (find(panel, button('프롬프트 복사')).onClick as Call)();
    hooks.slots[2] = 'idle';
  }
  expect(copied).toHaveLength(4);
  expect(copied.every(value => value.includes('비밀업종'))).toBe(true);
  expect(sent).toEqual(['client', 'notice', 'checklist', 'ppt'].map(target => ({ action: `prompt-${target}`, ok: true })));
});
