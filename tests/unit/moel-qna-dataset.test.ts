// 공공데이터포털 「고용노동부_노동포털 질의회시_AI친화 학습데이터」(15167750) 가져오기와 출처 표시.
import { describe, expect, it } from 'vitest';
import {
  MOEL_QNA_DATASET, parseCsv, decodeCsvBytes, toInterpretationRow, planImport, datasetAttribution,
} from '@/lib/same-question/moel-qna-dataset';

const HEADER = '연번,회시일,질의제목,질의,회시,문서번호';

describe('CSV 읽기', () => {
  it('따옴표 안의 쉼표·줄바꿈·두 겹 따옴표를 그대로 읽는다', () => {
    const rows = parseCsv(`${HEADER}\r\n1,2024-03-05,"연차, 수당","질의 첫줄\n둘째 줄","회시 ""인용"" 끝",근로기준정책과-123\r\n`);
    expect(rows).toEqual([{ 연번: '1', 회시일: '2024-03-05', 질의제목: '연차, 수당', 질의: '질의 첫줄\n둘째 줄', 회시: '회시 "인용" 끝', 문서번호: '근로기준정책과-123' }]);
  });

  it('머리글이 다르면 멈춘다', () => {
    expect(() => parseCsv('번호,제목\n1,a')).toThrow(/머리글/);
  });

  it('UTF-8(BOM 포함)과 EUC-KR 을 모두 읽는다', () => {
    const utf8 = new TextEncoder().encode(`﻿${HEADER}\n`);
    expect(decodeCsvBytes(utf8).startsWith('연번')).toBe(true);
    // 「연번」 EUC-KR 바이트
    const euckr = new Uint8Array([0xbf, 0xac, 0xb9, 0xf8]);
    expect(decodeCsvBytes(euckr)).toBe('연번');
  });
});

describe('행정해석 표 행으로 바꾸기', () => {
  const row = { 연번: '42', 회시일: '2024.03.05', 질의제목: ' 연차 사용 ', 질의: '질의 본문', 회시: '회시 본문', 문서번호: '근로기준정책과 - 123' };

  it('출처를 남기고 사이트의 기존 칼럼에 맞춘다', () => {
    expect(toInterpretationRow(row)).toEqual({
      id: 'dg15167750-42',
      title: '연차 사용',
      doc_number: '근로기준정책과 - 123',
      decision_date: '2024-03-05',
      summary: '질의 본문',
      holding_points: '회시 본문',
      agency: '고용노동부',
      original_url: MOEL_QNA_DATASET.pageUrl,
      source_path: 'data.go.kr/15167750#42',
    });
  });

  it('제목·질의·회시가 비면 버린다', () => {
    expect(toInterpretationRow({ ...row, 회시: ' ' })).toBeNull();
    expect(toInterpretationRow({ ...row, 질의제목: '' })).toBeNull();
  });

  it('날짜를 못 읽으면 비워 둔다', () => {
    expect(toInterpretationRow({ ...row, 회시일: '미상' })?.decision_date).toBeNull();
  });
});

describe('겹침 빼기', () => {
  it('사이트에 같은 문서번호(공백·대시 차이 무시)가 있으면 넣지 않는다', () => {
    const rows = [
      { 연번: '1', 회시일: '2024-01-01', 질의제목: 'a', 질의: 'q', 회시: 'r', 문서번호: '근로기준정책과－123' },
      { 연번: '2', 회시일: '2024-01-02', 질의제목: 'b', 질의: 'q', 회시: 'r', 문서번호: '임금근로시간과-9' },
      { 연번: '3', 회시일: '2024-01-03', 질의제목: 'c', 질의: 'q', 회시: 'r', 문서번호: '임금근로시간과 -9' },
      { 연번: '4', 회시일: '2024-01-04', 질의제목: 'd', 질의: 'q', 회시: '', 문서번호: 'x-1' },
    ];
    const plan = planImport(rows, new Set(['근로기준정책과-123']));
    expect(plan.insert.map((r) => r.id)).toEqual(['dg15167750-2']);
    expect(plan.skipped).toEqual({ existing: 1, duplicateInFile: 1, empty: 1 });
  });
});

describe('출처 표시', () => {
  it('공공데이터 행에만 출처와 이용조건을 붙인다', () => {
    expect(datasetAttribution('data.go.kr/15167750#42')).toBe('공공데이터포털 「고용노동부_노동포털 질의회시_AI친화 학습데이터」(이용허락범위 제한 없음)');
    expect(datasetAttribution(MOEL_QNA_DATASET.pageUrl)).toBe(datasetAttribution('data.go.kr/15167750#1'));
    expect(datasetAttribution('obsidian/행정해석/a.md')).toBeNull();
    expect(datasetAttribution(null)).toBeNull();
  });
});
