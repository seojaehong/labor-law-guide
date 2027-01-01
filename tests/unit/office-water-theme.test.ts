import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { makeXlsxFromSpec, type XlsxSpec } from '@/lib/office/xlsx/make';
import { MEETING_THEME, MEETING_THEMES, meetingThemeOf, themeValueError } from '@/lib/office/pptx/meeting-theme';
import { makeBroadcastPptx } from '@/lib/office/pptx/broadcast';
import { makeEducationPptx } from '@/lib/office/pptx/education';
import { makeMeetingPptx } from '@/lib/office/pptx/meeting';
import { makeTbmPptx } from '@/lib/office/pptx/tbm';
import { education, meetingFinal, meetingPre, tbm } from './office-pptx-decks.fixture';

const lum = (hex: string) => {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const spec = (theme?: 'water'): XlsxSpec => ({
  sheets: [{
    name: '표', title: '위험성평가표', style: 'report', ...(theme ? { theme } : {}), info: [{ label: '사업장', value: '가' }], notes: ['참고'],
    columns: [{ key: 'a', header: '작업', width: 20 }, { key: 'g', header: '위험성', width: 9, tones: { 상: 'red', 중: 'amber', 하: 'green', 미정: 'gray' } }],
    rows: [{ a: '운반', g: '상' }, { a: '절단', g: '중' }, { a: '청소', g: '하' }, { a: '정비', g: '미정' }],
  }],
});
async function cells(s: XlsxSpec) {
  const made = await makeXlsxFromSpec(s);
  if (!made.ok) throw new Error(made.errors.join());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(made.bytes as never);
  const out: { at: string; fill: string; ink: string }[] = [];
  wb.worksheets[0].eachRow((row) => row.eachCell((c) => {
    const fill = c.fill?.type === 'pattern' ? c.fill.fgColor?.argb?.slice(2) : undefined;
    out.push({ at: c.address, fill: fill ?? 'FFFFFF', ink: c.font?.color?.argb?.slice(2) ?? '000000' });
  }));
  return out;
}

describe('물빛 색 묶음', () => {
  it('엑셀은 모든 칸이 밝은 바탕에 4.5:1 이상으로 읽힌다', async () => {
    const got = await cells(spec('water'));
    for (const c of got) {
      expect(lum(c.fill), c.at).toBeGreaterThan(0.75);
      expect(contrast(c.ink, c.fill), c.at).toBeGreaterThanOrEqual(4.5);
    }
    expect(got.find((c) => c.at === 'A3')).toMatchObject({ fill: 'E4F4F8', ink: '0B2A36' });
  });

  it('고르지 않으면 엑셀 머리행은 그대로 남색이다', async () => {
    expect((await cells(spec())).find((c) => c.at === 'A3')).toMatchObject({ fill: '293440', ink: 'FFFFFF' });
  });

  it('모르는 색 묶음과 report 가 아닌 시트는 거절한다', async () => {
    const bad = spec('water');
    (bad.sheets[0] as { theme: string }).theme = 'toString';
    expect((await makeXlsxFromSpec(bad)).ok).toBe(false);
    const plain = spec('water');
    delete plain.sheets[0].style;
    expect((await makeXlsxFromSpec(plain)).ok).toBe(false);
  });

  it('덱 색도 흰 바탕과 띠 위에서 읽힌다', () => {
    const c = MEETING_THEMES.water.colors;
    for (const k of ['primary', 'accent', 'negative', 'positive', 'caution', 'text', 'muted'] as const)
      for (const b of [c.bg, c.band]) expect(contrast(c[k], b), k).toBeGreaterThanOrEqual(4.5);
    for (const k of [c.onPanel, c.panelLabel]) expect(contrast(k, c.panel)).toBeGreaterThanOrEqual(4.5);
    expect(meetingThemeOf()).toBe(MEETING_THEME);
  });

  it('덱 네 종 모두 모르는 값과 design 겹침을 거절한다', async () => {
    expect(themeValueError('water', undefined)).toBeUndefined();
    const decks = [[makeMeetingPptx, meetingPre()], [makeBroadcastPptx, meetingFinal()], [makeEducationPptx, education()], [makeTbmPptx, tbm()]] as unknown as [(s: unknown, o: unknown) => Promise<{ ok: boolean }>, unknown][];
    for (const [make, snapshot] of decks) {
      expect((await make(snapshot, { kind: 'pre', theme: 'water' })).ok).toBe(true);
      for (const o of [{ theme: 'toString' }, { theme: 'water', design: 'editorial' }]) {
        const r = await make(snapshot, { kind: 'pre', ...o });
        expect(r.ok).toBe(false);
        expect(JSON.stringify(r)).toContain('theme');
      }
    }
  });

  it('칸 이름은 물빛 묶음에서만 바뀐다', async () => {
    const text = async (r: { ok: boolean; bytes?: Uint8Array }) => {
      const zip = await JSZip.loadAsync(r.bytes!);
      const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
      return (await Promise.all(names.map((n) => zip.file(n)!.async('string')))).join('');
    };
    const pairs = [['허용 여부', '허용 가능 여부'], ['재해 유형', '재해형태'], ['잔여 위험', '개선 후 위험성']];
    const both = async (theme?: 'water') => (await text(await makeEducationPptx(education(), { theme }))) + (await text(await makeMeetingPptx(meetingPre(), { kind: 'pre', theme })));
    const [before, after] = [await both(), await both('water')];
    for (const [old, now] of pairs) {
      expect(before).toContain(old);
      expect(before).not.toContain(now);
      expect(after).toContain(now);
      expect(after).not.toContain(old);
    }
  });
});
