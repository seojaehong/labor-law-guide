import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newYearEdition } from '@/content/laws-newyear';
import { rateOn } from '@/content/rates';
import type { LawIndex } from '@/lib/laws/format';
import { buildNewYear, copyNewYear } from '@/lib/laws/newyear';
import { buildNewYearAiPrompt, PROMPT_TARGETS } from '@/lib/laws/newyear-ai-prompt';
import { bannedHits } from '@/lib/tool-kit/banned';

const edition = newYearEdition(2027)!;
const { year, checked } = edition;
const model = buildNewYear(edition, JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex);
const source = { year, checked, model };

describe.each(PROMPT_TARGETS)('$id prompt', ({ id, label, description }) => {
  const text = buildNewYearAiPrompt(id, source);

  it('asks for a downloadable file first and keeps the complete sourced data', () => {
    expect(text.split('\n')[0]).toMatch(/결과물은 파일.*파일 만들기.*기능을 사용/);
    expect(text).toContain(checked);
    expect(text).toContain(`■ 핵심 개정 15건\n${copyNewYear(model.items)}`);
    expect(text.match(/https:\/\/www\.law\.go\.kr\//g)).toHaveLength(model.items.flatMap(item => item.events).length);
    expect(text).toContain('10,320원 → 10,700원');
    expect(text).toContain('9.5% → 10%');
    for (const { key } of edition.rates) {
      expect(text).toContain(`\n  근거: ${rateOn(key, `${year}-01-01`)!.basis}\n`);
    }
    expect(bannedHits([label, description, text].join('\n'))).toEqual([]);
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
    const lines = text.split('\n');
    if (id === 'client' || id === 'education') {
      expect(lines.pop()).toContain(`발표용 PPT는 yellowenvelope.kr/laws/${year}의 PPT 내려받기를 쓰세요.`);
    }
    expect(lines.join('\n')).not.toMatch(/ppt|powerpoint|슬라이드|파워포인트/i);
  });
});
