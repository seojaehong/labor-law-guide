// 회의 PPTX(사전본·확정본) 및 전파본 displayId 수락 시험 — 합성 스냅숏으로만 시험한다(실명·실주소 없음).
// 근거: spec/SPEC.md, spec/ref_exports.txt, spec/ref_meeting_test_head.ts
// 참고: MeetingOptions 의 디자인 프리셋 옵션명·값 타입은 ref_exports.txt 및 ref_meeting_test_head.ts 에
// 드러나지 않아 사전본·확정본 모두 기본 판으로만 실행한다. 프리셋 옵션명이 확인되면 동일 스냅숏에
// 해당 옵션을 넘긴 케이스를 사전본·확정본 각각 추가한다.
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import {
  makeMeetingPptx,
  meetingSnapshotErrors,
  priorChanges,
  type MeetingSnapshot,
} from '../../src/lib/office/pptx/meeting';
import { makeBroadcastPptx } from '../../src/lib/office/pptx/broadcast';

// 1×1 투명 PNG (ref_meeting_test_head.ts 동일)
const PNG_1PX =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// 눈에 띄는 원래 내부 식별자 (보이는 슬라이드 글자에 0건이어야 한다)
const RAW_IDS = {
  priorDone: 'uuid-aaaa-1111',
  priorOpen: 'uuid-bbbb-2222',
  priorOverdue: 'uuid-cccc-3333',
  hazardNew: '추가-1a2b3c4d',
  hazardChanged: 'uuid-dddd-4444',
} as const;

const ALL_BASE_RAW_IDS: readonly string[] = [
  RAW_IDS.priorDone,
  RAW_IDS.priorOpen,
  RAW_IDS.priorOverdue,
  RAW_IDS.hazardNew,
  RAW_IDS.hazardChanged,
];

async function zipOf(bytes: Uint8Array): Promise<JSZip> {
  return JSZip.loadAsync(bytes);
}

async function slideXml(zip: JSZip, n: number): Promise<string> {
  const entry = zip.file(`ppt/slides/slide${n}.xml`);
  if (!entry) {
    throw new Error(`ppt/slides/slide${n}.xml not found in pptx archive`);
  }
  return entry.async('string');
}

function requireBytes(bytes: Uint8Array | undefined): Uint8Array {
  expect(bytes).toBeInstanceOf(Uint8Array);
  if (!bytes) {
    throw new Error('PPTX bytes were not returned');
  }
  return bytes;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m: string, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);/g, (_m: string, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

// slide XML 안의 <a:t> 글자만 문단(<a:p>) 단위로 이어 추출한다 (notesSlides 제외).
function extractVisibleLinesFromSlideXml(xml: string): string[] {
  const lines: string[] = [];
  for (const pMatch of xml.matchAll(/<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g)) {
    const pBody = pMatch[1];
    if (pBody === undefined) continue;
    const runs: string[] = [];
    for (const tMatch of pBody.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)) {
      if (tMatch[1] !== undefined) {
        runs.push(decodeXmlEntities(tMatch[1]));
      }
    }
    const line = runs.join('');
    if (line.length > 0) {
      lines.push(line);
    }
  }
  return lines;
}

// slide XML 안의 표 행(<a:tr>)별 셀(<a:tc>) 글자 배열을 추출한다.
function extractTableRowsFromSlideXml(xml: string): string[][] {
  const rows: string[][] = [];
  for (const trMatch of xml.matchAll(/<a:tr(?:\s[^>]*)?>([\s\S]*?)<\/a:tr>/g)) {
    const trBody = trMatch[1];
    if (trBody === undefined) continue;
    const cells: string[] = [];
    for (const tcMatch of trBody.matchAll(/<a:tc(?:\s[^>]*)?>([\s\S]*?)<\/a:tc>/g)) {
      const tcBody = tcMatch[1];
      if (tcBody === undefined) continue;
      cells.push(extractVisibleLinesFromSlideXml(tcBody).join('\n'));
    }
    if (cells.length > 0) {
      rows.push(cells);
    }
  }
  return rows;
}

function slideNumbersOf(zip: JSZip): number[] {
  const nums: number[] = [];
  for (const name of Object.keys(zip.files)) {
    const m = /^ppt\/slides\/slide(\d+)\.xml$/.exec(name);
    if (m && m[1] !== undefined) {
      nums.push(Number(m[1]));
    }
  }
  return nums.sort((a, b) => a - b);
}

async function allVisibleSlideText(zip: JSZip): Promise<string> {
  const nums = slideNumbersOf(zip);
  expect(nums.length).toBeGreaterThan(0);
  const parts: string[] = [];
  for (const n of nums) {
    const xml = await slideXml(zip, n);
    parts.push(extractVisibleLinesFromSlideXml(xml).join('\n'));
  }
  const combined = parts.join('\n');
  expect(combined.length).toBeGreaterThan(0);
  return combined;
}

async function slideXmlsByCode(
  zip: JSZip,
  slides: ReadonlyArray<{ code: string }>,
  code: string,
): Promise<string[]> {
  const xmls: string[] = [];
  for (const [i, slide] of slides.entries()) {
    if (slide.code === code) {
      xmls.push(await slideXml(zip, i + 1));
    }
  }
  return xmls;
}

async function visibleTextBySlideCode(
  zip: JSZip,
  slides: ReadonlyArray<{ code: string }>,
  code: string,
): Promise<string> {
  const xmls = await slideXmlsByCode(zip, slides, code);
  return xmls
    .map((xml) => extractVisibleLinesFromSlideXml(xml).join('\n'))
    .join('\n');
}

function assertNoRawIds(text: string, rawIds: readonly string[]): void {
  for (const rawId of rawIds) {
    expect(text, `보이는 글자에 원래 id(${rawId})가 남지 않아야 한다`).not.toContain(rawId);
  }
}

// 날짜·점수 숫자와 겹치지 않는 displayId(41~43, 51~53)를 쓴 사전본 스냅숏
function preSnapshotWithDisplayIds(): MeetingSnapshot {
  return {
    kind: 'pre',
    site: '합성 사업장',
    cycle: '2026년 2회차',
    meetingDate: '2026-11-30',
    basisDate: '2026-11-20',
    period: '2026-12-01 ~ 2027-05-31',
    author: '작성자(역할)',
    status: { label: '초안' },
    scaleId: 'scale-v1',
    scaleName: '빈도×강도 3×3',
    prior: [
      {
        id: RAW_IDS.priorDone,
        displayId: '41',
        hazard: '합성 전회 위험요인 갑',
        frequency: 2,
        severity: 3,
        grade: '중간 (6)',
        measure: '합성 전회 대책 갑',
        owner: '조치 담당(역할)',
        due: '2026-10-11',
        status: '완료',
        result: '전회 조치 완료 확인',
        verifier: '확인자(역할)',
        scaleId: 'scale-v1',
        anchors: ['ANC-P1'],
      },
      {
        id: RAW_IDS.priorOpen,
        displayId: '42',
        hazard: '합성 전회 위험요인 을',
        frequency: 2,
        severity: 2,
        grade: '중간 (4)',
        measure: '합성 전회 대책 을',
        owner: '조치 담당(역할)',
        due: '2026-10-12',
        status: '미완료',
        result: '',
        verifier: '확인자(역할)',
        scaleId: 'scale-v1',
        anchors: ['ANC-P2'],
      },
      {
        id: RAW_IDS.priorOverdue,
        displayId: '43',
        hazard: '합성 전회 위험요인 병',
        frequency: 3,
        severity: 2,
        grade: '중간 (6)',
        measure: '합성 전회 대책 병',
        owner: '조치 담당(역할)',
        due: '2026-10-13',
        status: '기한초과',
        result: '',
        verifier: '확인자(역할)',
        scaleId: 'scale-v1',
        anchors: ['ANC-P3'],
      },
    ],
    hazards: [
      {
        id: RAW_IDS.priorDone,
        displayId: '51',
        situation: '개선 후 통로 상태',
        cause: '조명 노후',
        consequence: '발헛디딤 우려',
        frequency: 1,
        severity: 3,
        grade: '낮음 (3)',
        kind: 'unchanged',
        anchors: ['ANC-H1'],
      },
      {
        id: RAW_IDS.hazardNew,
        displayId: '52',
        situation: '신규 작업발판 단차',
        cause: '고정 미흡',
        consequence: '넘어짐 우려',
        tags: ['넘어짐'],
        frequency: 2,
        severity: 2,
        grade: '중간 (4)',
        kind: 'new',
        sourceType: '근로자 의견',
        anchors: ['ANC-H2'],
      },
      {
        id: RAW_IDS.hazardChanged,
        displayId: '53',
        situation: '적재 구역 협소',
        cause: '물량 증가',
        consequence: '부딪힘 우려',
        frequency: 1,
        severity: 2,
        grade: '낮음 (2)',
        kind: 'changed',
        sourceType: '현장 순회',
        anchors: ['ANC-H3'],
      },
    ],
    // photos[].itemId 는 원래 id 를 그대로 쓴다 (SPEC.md:23)
    photos: [
      { itemId: RAW_IDS.priorDone, side: 'before', data: PNG_1PX, mime: 'image/png' },
      { itemId: RAW_IDS.priorDone, side: 'after', data: PNG_1PX, mime: 'image/png' },
      { itemId: RAW_IDS.hazardNew, side: 'after', data: PNG_1PX, mime: 'image/png' },
    ],
    opinions: [
      {
        id: 'O-1',
        from: '근로자(역할)',
        text: '작업발판 단차 보강이 필요하다',
        relatedIds: [RAW_IDS.hazardNew],
        anchors: ['ANC-O1'],
      },
    ],
    questions: [
      {
        id: 'Q-1',
        question: '신규 작업발판 단차를 이번 회차 조치 대상에 반영할지',
        targetIds: [RAW_IDS.hazardNew],
        options: ['반영', '보류'],
      },
    ],
    anchors: [
      { id: 'ANC-P1', source: '합성 평가표', location: '시트1!B5' },
      { id: 'ANC-P2', source: '합성 평가표', location: '시트1!B6' },
      { id: 'ANC-P3', source: '합성 평가표', location: '시트1!B7' },
      { id: 'ANC-H1', source: '합성 평가표', location: '시트2!B5' },
      { id: 'ANC-H2', source: '합성 순회 기록', location: '2쪽' },
      { id: 'ANC-H3', source: '합성 순회 기록', location: '3쪽' },
      { id: 'ANC-O1', source: '합성 의견 수렴표', location: '1행' },
    ],
  };
}

// 참고: ref_exports.txt 에 MeetingAttendee·MeetingDecision·MeetingAction·MeetingDeferred 의
// 세부 필드 본문이 없으므로, SPEC.md(id/targetIds/targetId)·ref_exports.txt(actionsByDue/MeetingStatus)·
// ref_meeting_test_head.ts(measure/owner/due/verifier/anchors)의 명명 규칙을 따른다.
function finalSnapshotWithDisplayIds(): MeetingSnapshot {
  const base = preSnapshotWithDisplayIds();
  return {
    ...base,
    kind: 'final',
    status: { label: '확정', version: 1 },
    // QA 보정(Claude 261211): 계약은 { planned, actual } 객체 — 기존 office-pptx-meeting.test.ts 와 같은 형식
    attendees: {
      planned: [{ role: '안전보건관리책임자(역할)' }, { role: '근로자대표', name: '대표(역할)' }],
      actual: [{ role: '안전보건관리책임자(역할)' }, { role: '근로자대표', name: '대표(역할)' }],
    },
    decisions: [
      {
        id: 'D-1',
        targetIds: [RAW_IDS.priorDone],
        decision: '통로 조명 개선 유지 확정',
        reason: '전회 조치 효과 확인',
        anchors: ['ANC-H1'],
      },
      {
        id: 'D-2',
        targetIds: [RAW_IDS.hazardNew],
        decision: '작업발판 단차 즉시 보강 확정',
        reason: '근로자 의견 채택',
        anchors: ['ANC-H2'],
      },
    ],
    actions: [
      {
        id: 'ACT-1',
        targetId: RAW_IDS.priorDone,
        measure: '통로 조도 정기 점검 유지',
        owner: '시설 담당(역할)',
        due: '2026-12-18',
        verifier: '안전 담당(역할)',
        anchors: ['ANC-H1'],
      },
      // ID와 대상이 같은 위험을 가리킬 때 한 행에 번호('52')가 두 번 나오지 않아야 한다 (SPEC.md:20)
      {
        id: RAW_IDS.hazardNew,
        targetId: RAW_IDS.hazardNew,
        measure: '작업발판 난간 보강 조치',
        owner: '시설 담당(역할)',
        due: '2026-12-20',
        verifier: '안전 담당(역할)',
        anchors: ['ANC-H2'],
      },
    ],
    deferred: [
      {
        id: RAW_IDS.hazardChanged,
        reason: '차기 적재 설비 재배치와 병행 검토',
        anchors: ['ANC-H3'],
      },
    ],
  } as MeetingSnapshot;
}

describe('회의 덱·전파본 displayId 수락 시험', () => {
  describe('합격 기준 2 — 사전본·확정본·전파본에서 원래 id 0건 및 displayId 표시', () => {
    it('사전본(기본 판): 보이는 슬라이드 글자에 원래 id 0건, P4·P5·P6·P8에 displayId·열 머리 「번호」가 보이고 changes[].id는 원래 id를 유지한다', async () => {
      const snap = preSnapshotWithDisplayIds();
      // 참고: MeetingOptions 프리셋 옵션명이 ref 에 없어 기본 판만 실행한다.
      const r = await makeMeetingPptx(snap, { kind: 'pre' });
      expect(r.ok).toBe(true);

      const zip = await zipOf(requireBytes(r.bytes));
      const allText = await allVisibleSlideText(zip);
      assertNoRawIds(allText, ALL_BASE_RAW_IDS);

      const p4Text = await visibleTextBySlideCode(zip, r.slides, 'P4');
      const p5Text = await visibleTextBySlideCode(zip, r.slides, 'P5');
      const p6Text = await visibleTextBySlideCode(zip, r.slides, 'P6');
      const p8Text = await visibleTextBySlideCode(zip, r.slides, 'P8');

      // P4·P5: 전회 {p.displayId}
      expect(p4Text).toMatch(/전회\s*41/);
      expect(p4Text).toMatch(/전회\s*42/);
      expect(p4Text).toMatch(/전회\s*43/);
      expect(p5Text).toMatch(/전회\s*41/);

      // P6: 신규·변경 위험 displayId(변경 없음 51 은 P6 에 싣지 않는다 — 명세 범위, QA 보정 261211)
      expect(p6Text).toContain('52');
      expect(p6Text).toContain('53');
      expect(p6Text).toContain('번호');

      // P8: 짝이 있는 항목은 「전회 41 → 51」, 이번 회차 짝이 없는 항목은 「전회 42」·「전회 43」
      expect(p8Text).toMatch(/전회\s*41\s*(?:→|->)\s*51/);
      expect(p8Text).toMatch(/전회\s*42(?!\s*(?:→|->))/);
      expect(p8Text).toMatch(/전회\s*43(?!\s*(?:→|->))/);

      // 응답의 changes[].id 는 displayId 로 바뀌지 않고 원래 id 를 유지한다
      if (r.changes && r.changes.length > 0) {
        const changeIds = r.changes.map((c) => c.id);
        expect(changeIds).toContain(RAW_IDS.priorDone);
        expect(changeIds).not.toContain('41');
        expect(changeIds).not.toContain('51');
      }
    });

    it('확정본(기본 판): 보이는 슬라이드 글자에 원래 id 0건, F3·F4·F5·F7에 displayId가 보이고 F4 한 행에 같은 번호가 두 번 나오지 않는다', async () => {
      const snap = finalSnapshotWithDisplayIds();
      // 참고: MeetingOptions 프리셋 옵션명이 ref 에 없어 기본 판만 실행한다.
      const r = await makeMeetingPptx(snap, { kind: 'final' });
      expect(r.ok).toBe(true);

      const zip = await zipOf(requireBytes(r.bytes));
      const allText = await allVisibleSlideText(zip);
      assertNoRawIds(allText, ALL_BASE_RAW_IDS);

      const f3Text = await visibleTextBySlideCode(zip, r.slides, 'F3');
      const f4Xmls = await slideXmlsByCode(zip, r.slides, 'F4');
      const f4Text = f4Xmls
        .map((xml) => extractVisibleLinesFromSlideXml(xml).join('\n'))
        .join('\n');
      const f5Text = await visibleTextBySlideCode(zip, r.slides, 'F5');
      const f7Text = await visibleTextBySlideCode(zip, r.slides, 'F7');

      // F3 결정표
      expect(f3Text).toContain('51');
      expect(f3Text).toContain('52');
      expect(f3Text).toContain('번호');

      // F4 조치표
      expect(f4Text).toContain('51');
      expect(f4Text).toContain('52');
      expect(f4Text).toContain('번호');

      // F4 조치표에서 id === targetId 인 행에 displayId('52')가 두 번 겹쳐 보이지 않는다
      const f4Rows = f4Xmls.flatMap((xml) => extractTableRowsFromSlideXml(xml));
      const actionRow = f4Rows.find((cells) =>
        cells.join(' ').includes('작업발판 난간 보강 조치'),
      );
      if (actionRow) {
        const occurrences = actionRow.join(' ').match(/(?<!\d)52(?!\d)/g) ?? [];
        expect(occurrences.length).toBe(1);
      }

      // F5·F7 보류/이월/사진 등에 보류 위험('53')이 표시된다
      expect(`${f5Text}\n${f7Text}`).toContain('53');
    });

    it('전파본(makeBroadcastPptx): 보이는 슬라이드 글자에 원래 id 0건, photos[].itemId는 원래 id를 유지하되 화면에는 displayId가 보인다', async () => {
      const snap = finalSnapshotWithDisplayIds();
      // QA 보정(261211, 명세 갱신 — 전파본 번호는 현장 사진 둘째 줄과 빈 문구 대체 자리에만):
      // 53 = 변경 위험의 현장 사진(side 'site' — 현장 사진은 신규·변경만), 52 = 위험 문구가 빈 행의 대체 글자
      (snap as any).photos = [{ itemId: RAW_IDS.hazardChanged, side: 'site', data: PNG_1PX, mime: 'image/png' }];
      (snap.hazards.find((h) => h.id === RAW_IDS.hazardNew) as any).situation = '';
      const r = await makeBroadcastPptx(snap);
      expect(r.ok).toBe(true);

      const zip = await zipOf(requireBytes(r.bytes));
      const allText = await allVisibleSlideText(zip);

      assertNoRawIds(allText, ALL_BASE_RAW_IDS);
      // 현장 사진(itemId: priorDone, hazardNew)과 조치·결정 대상의 displayId 가 보인다
      expect(allText).toContain('53');
      expect(allText).toContain('52');
    });
  });

  describe('합격 기준 3 — P8 순서 교체 및 displayId 순번 부여 시 id 기준 짝짓기 유지', () => {
    it('두 위험의 순서를 바꾸고 displayId를 1·2로 매겨도 수치 증감 짝은 id 기준으로 유지되고 표에 전회 1 → 2, 전회 2 → 1이 보인다', async () => {
      const idAlpha = 'uuid-swap-aaaa';
      const idBeta = '추가-swap-2b3c';
      const idGone = 'uuid-gone-9999';

      const snap: MeetingSnapshot = {
        ...preSnapshotWithDisplayIds(),
        prior: [
          {
            id: idAlpha,
            displayId: '1',
            hazard: '위험요인 알파',
            frequency: 1,
            severity: 2,
            grade: '낮음 (2)',
            measure: '알파 전회 대책',
            owner: '담당(역할)',
            due: '2026-10-11',
            status: '완료',
            result: '완료',
            verifier: '확인자(역할)',
            scaleId: 'scale-v1',
            anchors: ['ANC-P1'],
          },
          {
            id: idBeta,
            displayId: '2',
            hazard: '위험요인 베타',
            frequency: 3,
            severity: 3,
            grade: '높음 (9)',
            measure: '베타 전회 대책',
            owner: '담당(역할)',
            due: '2026-10-12',
            status: '완료',
            result: '완료',
            verifier: '확인자(역할)',
            scaleId: 'scale-v1',
            anchors: ['ANC-P2'],
          },
          {
            id: idGone,
            displayId: '9',
            hazard: '종결된 위험요인 감마',
            frequency: 2,
            severity: 2,
            grade: '중간 (4)',
            measure: '감마 전회 대책',
            owner: '담당(역할)',
            due: '2026-10-13',
            status: '미완료',
            result: '',
            verifier: '확인자(역할)',
            scaleId: 'scale-v1',
            anchors: ['ANC-P3'],
          },
        ],
        // 이번 회차는 베타·알파 순으로 뒤집고 displayId 를 순서대로 1·2 부여
        hazards: [
          {
            id: idBeta,
            displayId: '1',
            situation: '베타 개선 후 상황',
            cause: '베타 원인',
            consequence: '베타 결과',
            frequency: 1,
            severity: 2,
            grade: '낮음 (2)',
            kind: 'changed',
            anchors: ['ANC-H1'],
          },
          {
            id: idAlpha,
            displayId: '2',
            situation: '알파 악화 상황',
            cause: '알파 원인',
            consequence: '알파 결과',
            frequency: 3,
            severity: 3,
            grade: '높음 (9)',
            kind: 'changed',
            anchors: ['ANC-H2'],
          },
        ],
        photos: [],
        opinions: [],
        questions: [],
      };

      // 1) priorChanges 짝짓기·증감이 displayId 나 배열 순서가 아니라 id 기준으로 유지된다
      const changes = priorChanges(snap);
      const alphaChange = changes.find((c) => c.p.id === idAlpha);
      const betaChange = changes.find((c) => c.p.id === idBeta);
      const goneChange = changes.find((c) => c.p.id === idGone);

      expect(alphaChange?.cur?.id).toBe(idAlpha);
      expect(betaChange?.cur?.id).toBe(idBeta);
      expect(goneChange?.cur).toBeUndefined();

      // 알파: 2 -> 9(상승), 베타: 9 -> 2(하락) — 엇갈렸다면 둘 다 변동 없음이 된다
      expect(alphaChange?.pr).not.toBeNull();
      expect(alphaChange?.cr).not.toBeNull();
      expect(alphaChange!.cr!).toBeGreaterThan(alphaChange!.pr!);

      expect(betaChange?.pr).not.toBeNull();
      expect(betaChange?.cr).not.toBeNull();
      expect(betaChange!.cr!).toBeLessThan(betaChange!.pr!);

      expect(alphaChange!.delta).not.toBe(betaChange!.delta);

      // 2) 실제 P8 슬라이드 글자 확인
      const r = await makeMeetingPptx(snap, { kind: 'pre' });
      expect(r.ok).toBe(true);

      const zip = await zipOf(requireBytes(r.bytes));
      const allText = await allVisibleSlideText(zip);
      assertNoRawIds(allText, [idAlpha, idBeta, idGone]);

      const p8Xmls = await slideXmlsByCode(zip, r.slides, 'P8');
      const p8Text = p8Xmls
        .map((xml) => extractVisibleLinesFromSlideXml(xml).join('\n'))
        .join('\n');

      expect(p8Text).toMatch(/전회\s*1\s*(?:→|->)\s*2/);
      expect(p8Text).toMatch(/전회\s*2\s*(?:→|->)\s*1/);
      expect(p8Text).toMatch(/전회\s*9(?!\s*(?:→|->))/);

      // 표 행 단위에서도 알파↔베타가 엇갈리지 않음을 검증한다
      const p8Rows = p8Xmls.flatMap((xml) => extractTableRowsFromSlideXml(xml));
      if (p8Rows.length > 0) {
        const rowAlpha = p8Rows.find((cells) =>
          /전회\s*1\s*(?:→|->)\s*2/.test(cells.join(' ')),
        );
        const rowBeta = p8Rows.find((cells) =>
          /전회\s*2\s*(?:→|->)\s*1/.test(cells.join(' ')),
        );
        expect(rowAlpha).toBeDefined();
        expect(rowBeta).toBeDefined();
        expect(rowAlpha!.join(' ')).toContain('알파');
        expect(rowAlpha!.join(' ')).not.toContain('베타');
        expect(rowBeta!.join(' ')).toContain('베타');
        expect(rowBeta!.join(' ')).not.toContain('알파');
      }
    });

    it('P8에서 한쪽만 유효한 displayId를 갖고 반대쪽이 공백뿐이면 없는 쪽은 원래 id를 보인다', async () => {
      const idHalf = 'uuid-half-7777';
      const snap: MeetingSnapshot = {
        ...preSnapshotWithDisplayIds(),
        prior: [
          {
            id: idHalf,
            displayId: '7',
            hazard: '한쪽만 표시 번호가 있는 위험',
            frequency: 2,
            severity: 2,
            grade: '중간 (4)',
            measure: '전회 대책',
            owner: '담당(역할)',
            due: '2026-10-11',
            status: '완료',
            result: '완료',
            verifier: '확인자(역할)',
            scaleId: 'scale-v1',
            anchors: ['ANC-P1'],
          },
        ],
        hazards: [
          {
            id: idHalf,
            // 공백뿐인 displayId 는 없는 것으로 본다 (SPEC.md:12)
            displayId: '   ',
            situation: '금회 상황',
            cause: '금회 원인',
            consequence: '금회 결과',
            frequency: 1,
            severity: 2,
            grade: '낮음 (2)',
            kind: 'changed',
            anchors: ['ANC-H1'],
          },
        ],
        photos: [],
        opinions: [],
        questions: [],
      };

      const r = await makeMeetingPptx(snap, { kind: 'pre' });
      expect(r.ok).toBe(true);

      const zip = await zipOf(requireBytes(r.bytes));
      const p8Text = await visibleTextBySlideCode(zip, r.slides, 'P8');
      expect(p8Text).toMatch(/전회\s*7\s*(?:→|->)\s*uuid-half-7777/);
    });
  });

  describe('합격 기준 4 — 결정 targetIds가 둘 이상이면 각 대상의 displayId 표시', () => {
    it('F3 결정표에서 targetIds가 3개인 결정 행에 세 대상의 displayId가 모두 보이고 원래 id는 0건이다', async () => {
      const id1 = 'uuid-multi-1111';
      const id2 = '추가-multi-2b3c';
      const id3 = 'uuid-multi-3333';

      const baseFinal = finalSnapshotWithDisplayIds();
      const snap: MeetingSnapshot = {
        ...baseFinal,
        prior: [],
        hazards: [
          {
            id: id1,
            displayId: '71',
            situation: '다중 대상 위험 하나',
            cause: '원인 하나',
            consequence: '결과 하나',
            frequency: 2,
            severity: 2,
            grade: '중간 (4)',
            kind: 'new',
            anchors: ['ANC-H1'],
          },
          {
            id: id2,
            displayId: '72',
            situation: '다중 대상 위험 둘',
            cause: '원인 둘',
            consequence: '결과 둘',
            frequency: 2,
            severity: 3,
            grade: '중간 (6)',
            kind: 'new',
            anchors: ['ANC-H2'],
          },
          {
            id: id3,
            displayId: '73',
            situation: '다중 대상 위험 셋',
            cause: '원인 셋',
            consequence: '결과 셋',
            frequency: 1,
            severity: 3,
            grade: '낮음 (3)',
            kind: 'changed',
            anchors: ['ANC-H3'],
          },
        ],
        photos: [],
        opinions: [],
        questions: [],
        decisions: [
          {
            id: 'D-MULTI',
            targetIds: [id1, id2, id3],
            decision: '다중 대상 일괄 보강 확정',
            reason: '동일 작업 구역 일괄 개선',
            anchors: ['ANC-H1', 'ANC-H2', 'ANC-H3'],
          },
        ],
        actions: [
          {
            id: 'ACT-MULTI',
            targetId: id1,
            measure: '일괄 안전 보강 시행',
            owner: '시설 담당(역할)',
            due: '2026-12-20',
            verifier: '안전 담당(역할)',
            anchors: ['ANC-H1'],
          },
        ],
        deferred: [],
      } as MeetingSnapshot;

      const r = await makeMeetingPptx(snap, { kind: 'final' });
      expect(r.ok).toBe(true);

      const zip = await zipOf(requireBytes(r.bytes));
      const allText = await allVisibleSlideText(zip);
      assertNoRawIds(allText, [id1, id2, id3]);

      const f3Xmls = await slideXmlsByCode(zip, r.slides, 'F3');
      const f3Text = f3Xmls
        .map((xml) => extractVisibleLinesFromSlideXml(xml).join('\n'))
        .join('\n');

      expect(f3Text).toContain('71');
      expect(f3Text).toContain('72');
      expect(f3Text).toContain('73');

      const f3Rows = f3Xmls.flatMap((xml) => extractTableRowsFromSlideXml(xml));
      const decisionRow = f3Rows.find((cells) =>
        cells.join(' ').includes('다중 대상 일괄 보강 확정'),
      );
      if (decisionRow) {
        const rowText = decisionRow.join(' ');
        expect(rowText).toContain('71');
        expect(rowText).toContain('72');
        expect(rowText).toContain('73');
      }
    });
  });

  describe('합격 기준 5 — 형식 검사(meetingSnapshotErrors)', () => {
    it('HazardItem 또는 PriorItem의 displayId가 문자열이 아닌 숫자면 오류 문자열을 반환하고, 중복 문자열은 허용한다', () => {
      const valid = preSnapshotWithDisplayIds();
      expect(meetingSnapshotErrors(valid, 'pre')).toEqual([]);

      const badHazard: unknown = {
        ...valid,
        hazards: valid.hazards.map((h, i) => (i === 0 ? { ...h, displayId: 5 } : h)),
      };
      const hazardErrors = meetingSnapshotErrors(badHazard, 'pre');
      expect(hazardErrors.length).toBeGreaterThan(0);
      expect(hazardErrors.every((e) => typeof e === 'string' && e.trim().length > 0)).toBe(true);

      const badPrior: unknown = {
        ...valid,
        prior: valid.prior.map((p, i) => (i === 0 ? { ...p, displayId: 2 } : p)),
      };
      const priorErrors = meetingSnapshotErrors(badPrior, 'pre');
      expect(priorErrors.length).toBeGreaterThan(0);
      expect(priorErrors.every((e) => typeof e === 'string' && e.trim().length > 0)).toBe(true);

      // 중복 displayId 는 허용(검사하지 않음) (SPEC.md:13)
      const duplicateDisplayIds: unknown = {
        ...valid,
        hazards: valid.hazards.map((h) => ({ ...h, displayId: '99' })),
        prior: valid.prior.map((p) => ({ ...p, displayId: '99' })),
      };
      expect(meetingSnapshotErrors(duplicateDisplayIds, 'pre')).toEqual([]);
    });
  });
});
