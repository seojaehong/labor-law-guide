import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newYearEdition } from '@/content/laws-newyear';
import { rateOn } from '@/content/rates';
import type { LawIndex } from '@/lib/laws/format';
import { buildNewYear, newYearGuides } from '@/lib/laws/newyear';
import { prenoticeGuide, prenoticesFor } from '@/lib/laws/prenotices';
import { buildNewYearAiPrompt, presentationGuide, PROMPT_TARGETS } from '@/lib/laws/newyear-ai-prompt';
import { bannedHits } from '@/lib/tool-kit/banned';

const edition = newYearEdition(2027)!;
const { year, checked } = edition;
const index = JSON.parse(readFileSync('public/data/laws/index.json', 'utf8')) as LawIndex;
const built = buildNewYear(edition, index);
const model = { ...built, guides: newYearGuides(edition, built), prenotices: prenoticeGuide(year) };
const source = { year, checked, model };
const ids = ['client', 'notice', 'checklist', 'ppt'] as const;

it('offers two Word, one Excel and one PPT choice', () => {
  expect(PROMPT_TARGETS.map(target => target.id)).toEqual(ids);
  expect(PROMPT_TARGETS.map(target => target.description.split(' · ')[0])).toEqual(['Word', 'Word', 'Excel', 'PPT']);
  for (const { label, description } of PROMPT_TARGETS) {
    expect(bannedHits([label, description].join('\n'))).toEqual([]);
  }
});

it('separates statutory deadlines from effective dates in the checklist', () => {
  const text = buildNewYearAiPrompt('checklist', source);
  expect(text).toContain('적용 여부·판단 이유·할 일·시행일·법정 기한·근거·원문 링크·담당·완료');
  expect(text).toMatch(/법정 기한.*날짜.*빈칸/);
  expect(text).not.toContain('시행일 전까지');
  expect(text).toContain('「근거」 열에는 「근거 조문」 값만');
});

it('omits missing current rates without misdating the previous value', () => {
  const next = { ...edition, year: 2028, items: [], recap: [] };
  const text = buildNewYearAiPrompt('client', { ...next, model: buildNewYear(next, index) });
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

  it('limits assumptions, separates the start date and prioritizes a file', () => {
    const rules = text.split('■ 바뀌는 숫자')[0];
    expect(rules).toContain('해당(과태료 시작 2028. 1. 1.)');
    expect(rules).toContain('해당(적용 시작 날짜)');
    expect(rules).toContain('의무가 미뤄졌다고 쓰지 마세요');
    expect(rules).toMatch(/시행일.*법 시행일 그대로/);
    if (id === 'ppt') expect(rules).toMatch(/공사금액.*상시 근로자 수.*「확인 필요 — ○○ 기준 확인」/);
    else expect(rules).toMatch(/피보험자 수·공사금액.*상시 근로자 수.*「해당 아님」.*「확인 필요 — ○○ 기준 확인」/);
    expect(rules).toMatch(id === 'ppt' ? /외국인 고용·도급.*가정하지/ : /보험 가입·외국인 고용·도급.*가정하지/);
    expect(rules).toMatch(/「확인 필요」.*하위법령 미확정.*회사 정보 부족.*때만/);
    expect(rules).toMatch(/모든 행에.*「원문 확인 필요」.*붙이지/);
    expect(rules).toMatch(/코드 실행.*반드시 먼저 시도/);
    expect(rules).toMatch(/파일 생성이 불가능할 때만.*채팅/);
    expect(rules).toContain('3줄 이내');
    expect(rules.includes('[보내는 곳]')).toBe(id === 'client');
    // 2026-12-22: 카드에 과태료·벌칙 보완 문장을 넣으면서 길이 기준을 올렸다. 외부 검수 보완(작업중지 상대방·부담금 요건·전자카드 예고)으로 한 번 더 올렸다.
    // 2026-12-28: 예고 현황에 안전관리자 전담 한 줄이 늘어 ppt 만 100자 올렸다.
    // 확인된 세부 법령은 사실 자체와 출처만 길이 예산에 더한다. 나머지 프롬프트 예산은 유지한다.
    const details = edition.items.flatMap(item => item.detailGuide ? [
      item.detailGuide.title, item.detailGuide.lead, item.detailGuide.note ?? '',
      ...item.detailGuide.rows.map(row => row.join(': ')),
      ...(item.detailSources ?? []).map(source => `${source.label}: ${source.url}`),
    ] : []).join('\n');
    expect(text.length).toBeLessThanOrEqual({ client: 10750, notice: 12000, checklist: 10800, ppt: 17100 }[id] * 1.05 + details.length);
  });

  it('keeps checklist rules specific to the checklist', () => {
    const rules = text.split('■ 바뀌는 숫자')[0];
    for (const fragment of ['클릭 가능한 하이퍼링크', '「적용 여부」 옆에 판단 이유 한 줄', '「근거」 열에는 「근거 조문」 값만']) {
      expect(rules.includes(fragment), fragment).toBe(id === 'checklist');
    }
  });

  it('matches each original card and its own law index links', () => {
    expect(text).toContain(id === 'ppt' ? '화면 아래에 「근거 조문」 값을' : '항목마다 「근거 조문」');
    expect(edition.items).toHaveLength(15);
    const cards = text.split('■ 핵심 개정 15건\n')[1].split('\n\n출처: 일의무늬')[0].split(/\n\n■ (?:발표|공지)할 때 바로잡을 것/)[0].split('\n\n');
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
      expect(card!.match(/https?:\/\/\S+/g), item.id).toEqual([...(item.detailSources ?? []).map(source => source.url), ...urls]);
      if (item.detailGuide) for (const row of item.detailGuide.rows) expect(text).toContain(row[1]);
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

  it('requests just the chosen format', () => {
    expect(text.match(/Word\(\.docx\)|Excel\(\.xlsx\)|PowerPoint\(\.pptx\)/g)).toEqual([
      id === 'checklist' ? 'Excel(.xlsx)' : id === 'ppt' ? 'PowerPoint(.pptx)' : 'Word(.docx)',
    ]);
    if (id !== 'ppt') expect(text).not.toMatch(/ppt|powerpoint|슬라이드|파워포인트|골라 쓰는 표/i);
    expect(text).not.toContain('사용자 안내');
  });
});

// 261218 AI 3사 재시험 — 2개 사가 전 사업주 대상 항목을 「확인 필요」로, 1개 사가 열을 더 만들고 전년 근거를 빠뜨렸다
describe.each(ids)('%s prompt — 3사 재시험 반영', id => {
  const rules = buildNewYearAiPrompt(id, source).split('■ 바뀌는 숫자')[0];
  it('treats all-employer items and changing numbers as 해당 even without company info', () => {
    expect(rules).toMatch(/회사 정보가 비어 있어도.*모든 사업주.*「해당」/);
    expect(rules).toMatch(/「바뀌는 숫자」.*모든 사업주.*「해당」/);
  });
  it('asks for both years of basis and a single expert-check note', () => {
    expect(rules).toMatch(/「바뀌는 숫자」.*전년.*올해 근거.*모두/);
    expect(rules).toMatch({ client: /전문가 확인 권고는.*머리말에 한 번만/, checklist: /전문가 확인 권고는.*머리말에 한 번만/, notice: /전문가 확인 권고는.*맨 아래에 한 번만/, ppt: /전문가 확인 권고는.*표지에 한 번만/ }[id]);
  });
});

it('splits checklist rows per duty and forbids extra columns', () => {
  const text = buildNewYearAiPrompt('checklist', source);
  expect(text).toMatch(/의무가 둘 이상.*의무마다 행/);
  expect(text).toMatch(/열은 여기 적은 것만.*같은 칸에 줄을 바꿔/);
});

it('keeps penalty brackets in one row and puts start date in the applicability column', () => {
  const text = buildNewYearAiPrompt('checklist', source);
  expect(text).toMatch(/과태료 구간은 한 행에 모으세요/);
  expect(text).toMatch(/과태료만 나중에 붙으면 「적용 여부」 칸에 「해당\(과태료 시작 날짜\)」/);
  expect(text).not.toMatch(/[.。]「/);
});

// 261222 예전 공지문은 「직원이 할 일」 칸을 두었는데 카드의 할 일이 모두 회사 몫이라 「없음」만 줄줄이 나왔다
describe('notice prompt', () => {
  const text = buildNewYearAiPrompt('notice', source);
  const [rules, facts] = text.split('[확인된 사실]\n■');

  it('tells employees what changes for them and drops employer-only items', () => {
    expect(rules).toMatch(/직원에게 무엇이 달라지는지/);
    expect(rules).toMatch(/빼는 것:.*회사만 달라지는 항목.*통째로 빼세요/);
    expect(rules).not.toMatch(/직원이 할 일|없으면 「없음」/);
    expect(rules).toMatch(/A4 1쪽/);
    expect(rules).toMatch(/회사가 받는 벌칙과 금액은 적지 마세요/);
  });

  it('keeps unsettled and undetermined items out of the notice body', () => {
    expect(rules).toMatch(/외국인·단시간 직원처럼.*적혀 있을 때만/);
    expect(rules).toMatch(/「하위법령 확정 전」만 남은 항목도 빼지 말고/);
    expect(rules).toMatch(/「하위법령 확정 전」.*정해지면 다시 알려 드립니다/);
    expect(rules).toMatch(/공지문에는 「해당」「확인 필요」라는 말을 적지/);
  });

  it('corrects the risk assessment duty and pairs split leave with the timing exception', () => {
    expect(facts).toMatch(/지금도 회사의 의무입니다.*과태료뿐이니 이 항목은 공지문에서 빼세요/);
    expect(facts).toMatch(/나눠 쓰겠다는 청구를 받아야 하지만.*막대한 지장이 있으면 그 시기를 바꿀 수 있습니다/);
    expect(facts).toMatch(/「시간 단위 연차」 대신 「나눠 쓰는 연차」/);
    expect(facts).toMatch(/5명 미만이면.*이 항목을 빼고/);
    expect(facts).not.toContain('발표할 때');
  });
});

// 261222 가상 회사 세 곳으로 PPT 를 만들어 보고 고친 규칙 — 표만 보고 고르면 표에 없는 개정이 빠졌고, 도급·외국인 항목이 회사마다 다르게 갈렸다
describe('ppt prompt', () => {
  const text = buildNewYearAiPrompt('ppt', source, { industry: '제조업', headcount: '35명' });
  const [rules, facts] = text.split('[확인된 사실]\n■');

  it('classifies every core item before choosing what to present', () => {
    expect(rules).toContain(`먼저 핵심 개정 ${edition.items.length}건을 하나씩 나누세요.`);
    expect(rules).toMatch(/외국인 고용·도급·단시간 근로처럼.*적히지 않은.*「확인 필요」/);
    expect(rules).toMatch(/해당 항목이 모두 들어갔는지/);
    expect(rules).toMatch(/4건 이내/);
    expect(rules).toMatch(/최대 12장/);
  });

  it('asks for editable slides with speaker notes', () => {
    expect(rules).toMatch(/PowerPoint에서 고칠 수 있게/);
    expect(rules).toMatch(/슬라이드 노트.*발표 메모/);
    expect(rules).toMatch(/「확인 후 답변」/);
  });

  it('gives concrete design directions and lets a company template win', () => {
    const design = rules.split('[디자인]\n')[1];
    expect(design).toMatch(/회사 양식 파일이나.*먼저 따르고/);
    for (const part of ['여백 0.6인치', '10243E', '표지 제목 60pt', '열두 칸 띠', '화살표 흐름', '시간축', '질문 카드']) expect(design, part).toContain(part);
    expect(design).toMatch(/같은 구성을 되풀이하지 마세요/);
    expect(design).toMatch(/모든 장을 그림으로 바꿔 한 장씩 보고 고치세요/);
  });

  // 법률 제21374호 부칙 제1조 — 미뤄진 것은 제175조(과태료)뿐이고 제36조의 의무는 그대로다
  it('says that only the risk assessment fine starts later, never the duty', () => {
    expect(facts).toMatch(/위험성평가를 실시하고.*지금도 사업주의 의무입니다/);
    expect(facts).toMatch(/새로 시작하는 것은 과태료/);
    expect(edition.items.some(item => item.id === 'risk-assessment-fine')).toBe(true);
    for (const id of ['client', 'checklist'] as const) {
      expect(buildNewYearAiPrompt(id, source)).not.toContain('발표할 때 바로잡을 것');
    }
  });

  // 근로기준법 제60조제6항 단서(2027. 6. 10. 시행) — 벌칙만 적으면 어떤 경우에도 거부할 수 없는 것으로 읽힌다
  it('pairs the leave penalty with the employer right to change the timing', () => {
    expect(facts).toMatch(/사업 운영에 막대한 지장이 있으면 회사는 그 시기를 바꿀 수 있고, 나눠 쓰는 연차도 같습니다/);
    expect(facts).toMatch(/벌칙을 적는 장에는 이 예외를 반드시 같은 화면에/);
    expect(edition.items.some(item => item.id === 'annual-leave-hourly')).toBe(true);
  });

  it('carries the four verified guide tables with every cell filled', () => {
    expect(model.guides).toHaveLength(4);
    for (const { title, head, rows } of model.guides) {
      expect(facts).toContain(`[${title}] ${head.join(' | ')}`);
      for (const row of rows) expect(facts).toContain('- ' + row.join(' | '));
    }
    expect(facts).not.toMatch(/\{[^}]+\}/);
    expect(buildNewYearAiPrompt('ppt', { year, checked, model: built })).not.toContain('■ 골라 쓰는 표');
  });

  // 확정 전 금액·기준이 발표 자료에서 확정된 숫자처럼 읽히지 않게 일정만 싣는다
  it('carries the prenotice schedule without the proposed figures', () => {
    const [head, ...lines] = facts.split('■ 하위법령 예고 일정(확정 전)')[1].split('\n\n')[0].split('\n');
    expect(head).toMatch(/건수나 할 일의 기한으로 쓰지 말고.*금액과 기준은 찾아 넣지 마세요/);
    expect(rules).toMatch(/다시 볼 때:.*「확정 전」 딱지.*「시행 예정일 전 공포·고시 확인」/);
    const items = prenoticesFor(year);
    expect(lines).toHaveLength(items.length);
    items.forEach((item, i) => {
      expect(lines[i]).toContain(item.title);
      expect(lines[i]).toContain(`시행 예정: ${item.effective}`);
      expect(text).not.toContain(item.proposal);
    });
    for (const id of ['client', 'notice', 'checklist'] as const) expect(buildNewYearAiPrompt(id, source)).not.toContain('예고 일정');
    expect(buildNewYearAiPrompt('ppt', { year, checked, model: { ...model, prenotices: undefined } })).not.toContain('예고 일정');
  });

  it('tells the shared PPT download apart from the company deck', () => {
    expect(presentationGuide('ppt')).toMatch(/해당 항목만.*전체 항목은 위의 PPT 내려받기/);
    expect(presentationGuide('client')).toContain('「회사 맞춤 PPT」');
    expect(presentationGuide('checklist')).toBe('');
    for (const { id } of PROMPT_TARGETS) expect(bannedHits(presentationGuide(id))).toEqual([]);
  });
});
