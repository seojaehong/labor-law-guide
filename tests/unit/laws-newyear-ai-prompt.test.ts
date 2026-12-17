import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newYearEdition } from '@/content/laws-newyear';
import { rateOn } from '@/content/rates';
import type { LawIndex } from '@/lib/laws/format';
import { buildNewYear } from '@/lib/laws/newyear';
import { buildNewYearAiPrompt, PROMPT_TARGETS } from '@/lib/laws/newyear-ai-prompt';
import { bannedHits } from '@/lib/tool-kit/banned';

const edition = newYearEdition(2027)!;
const { year, checked } = edition;
const index = JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex;
const model = buildNewYear(edition, index);
const source = { year, checked, model };
const ids = ['client', 'notice', 'education', 'checklist'] as const;

it('offers all four file choices', () => {
  expect(PROMPT_TARGETS.map(target => target.id)).toEqual(ids);
  for (const { label, description } of PROMPT_TARGETS) {
    expect(bannedHits([label, description].join('\n'))).toEqual([]);
  }
});

it('separates statutory deadlines from effective dates in the checklist', () => {
  const text = buildNewYearAiPrompt('checklist', source);
  expect(text).toContain('적용 여부·할 일·시행일·법정 기한·근거·원문 링크·담당·완료');
  expect(text).toMatch(/법정 기한이 명시되지 않으면.*빈칸/);
  expect(text).not.toContain('시행일 전까지');
  expect(text).toContain('「근거」 열에는 「근거 조문」 값만');
});

it('omits missing current rates without misdating the previous value', () => {
  const next = { ...edition, year: 2028, items: [], recap: [] };
  const text = buildNewYearAiPrompt('notice', { ...next, model: buildNewYear(next, index) });
  expect(text).not.toContain('최저임금(시간급)');
  expect(text).not.toContain('10,700원');
  expect(text).toContain('국민연금 보험료율');
});

describe.each(ids)('%s prompt', id => {
  const text = buildNewYearAiPrompt(id, source);

  it('asks for a downloadable file first and identifies the edition', () => {
    expect(text.split('\n')[0]).toMatch(/결과물은 파일.*파일 만들기.*기능을 사용/);
    expect(text).toContain(checked);
    expect(bannedHits(text)).toEqual([]);
  });

  it('matches each original card and its own law index links', () => {
    expect(text).toContain('항목마다 「근거 조문」');
    expect(edition.items).toHaveLength(15);
    const cards = text.split('■ 핵심 개정 15건\n')[1].split('\n\n출처: 일의무늬')[0].split('\n\n');
    expect(cards).toHaveLength(edition.items.length);
    for (const item of edition.items) {
      const card = cards.find(block => block.startsWith(item.title + '\n'));
      expect(card, item.id).toBeDefined();
      const lines = card!.split('\n');
      expect(lines).toContain('근거 조문: ' + model.items.find(i => i.id === item.id)!.basisText);
      expect(lines.filter(line => line.startsWith('• '))).toEqual(item.points.map(point => '• ' + point));
      expect(lines).toContain(`해당: ${item.who}`);
      expect(lines).toContain(`할 일: ${item.action}`);
      expect(lines.filter(line => line.startsWith('하위법령 확정 전:'))).toEqual(
        item.pending ? [`하위법령 확정 전: ${item.pending}`] : [],
      );
      for (const [word, meaning] of item.terms ?? []) expect(card).toContain(`${word} — ${meaning}`);
      const urls = item.events.map(eventId => {
        const event = index.events.find(e => e.id === eventId)!;
        const record = event.promulgations[0];
        expect(card).toContain(`근거: 「${event.law}」 ${event.lawKind} 제${record.no}호`);
        return `https://www.law.go.kr/lsInfoP.do?lsiSeq=${record.mst}&efYd=${event.date}`;
      });
      expect(card!.match(/https?:\/\/\S+/g), item.id).toEqual(urls);
    }
  });

  it('pairs both years with their sources for each rate', () => {
    expect(text).toContain('10,320원 → 10,700원');
    expect(text).toContain('9.5% → 10%');
    for (const { key, label } of edition.rates) {
      const row = text.split(`\n- ${label}: `)[1].split('\n- ')[0].split('\n\n')[0];
      for (const y of [year - 1, year]) {
        expect(row).toContain(`${y}년 근거: ${rateOn(key, `${y}-01-01`)!.basis}`);
      }
    }
  });

  it('leaves optional fields blank and uses supplied company details', () => {
    expect(text).toContain('[우리 회사]\n- 업종:\n- 상시 근로자 수:\n- 기존 규정·관행:\n');
    const filled = buildNewYearAiPrompt(id, source, { industry: ' 제조업 ', headcount: '35명', rules: '시차 출퇴근제' });
    expect(filled).toContain('- 업종: 제조업\n- 상시 근로자 수: 35명\n- 기존 규정·관행: 시차 출퇴근제\n');
    expect(buildNewYearAiPrompt(id, source, { rules: '   ' })).toBe(text);
  });

  it('requests just the chosen format and reserves presentations for the site', () => {
    expect(text.match(/Word\(\.docx\)|Excel\(\.xlsx\)/g)).toEqual([id === 'checklist' ? 'Excel(.xlsx)' : 'Word(.docx)']);
    if (id === 'notice') expect(text).toContain('A4 1쪽');
    if (id === 'education') expect(text).toContain('장마다 제목·핵심 3줄·발표 메모');
    expect(text).not.toMatch(/ppt|powerpoint|슬라이드|파워포인트|사용자 안내/i);
  });
});
