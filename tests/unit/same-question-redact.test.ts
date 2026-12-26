// 「나랑 같은 질문을 한 사람들」 — 질문 묶음에 남기는 앞부분은 사람을 알아볼 수 있는 것을 지운 뒤에만 저장한다.
import { describe, expect, it } from 'vitest';
import { redactQuestion, QUESTION_LABEL_MAX } from '@/lib/same-question/redact';

describe('redactQuestion', () => {
  it('전화번호·휴대폰 번호를 지운다', () => {
    expect(redactQuestion('사장님 번호 010-1234-5678 로 연락했는데')).not.toMatch(/\d{4}/);
    expect(redactQuestion('01012345678 으로 문자 주세요')).not.toContain('01012345678');
    expect(redactQuestion('사무실 02-123-4567 입니다')).not.toContain('123-4567');
    expect(redactQuestion('010 1234 5678')).toContain('[연락처]');
  });

  it('이메일·주소 링크를 지운다', () => {
    const out = redactQuestion('hong.gil@example.co.kr 으로 보냈고 https://example.com/a?b=1 도 봤어요');
    expect(out).not.toContain('example');
    expect(out).toContain('[이메일]');
    expect(out).toContain('[링크]');
  });

  it('주민등록번호·사업자등록번호·계좌처럼 긴 숫자를 지운다', () => {
    expect(redactQuestion('주민번호 900101-1234567')).not.toContain('1234567');
    expect(redactQuestion('사업자번호 123-45-67890')).not.toContain('67890');
    expect(redactQuestion('계좌 110-123-456789 로 받았어요')).not.toContain('456789');
  });

  it('성으로 시작하는 이름 뒤 호칭이 붙으면 이름을 지운다', () => {
    expect(redactQuestion('김철수 과장이 연차를 못 쓰게 해요')).toBe('OOO 과장이 연차를 못 쓰게 해요');
    expect(redactQuestion('박영희씨가 퇴사했어요')).toBe('OOO씨가 퇴사했어요');
    expect(redactQuestion('대표 이민호님이 해고했어요')).toBe('대표 OOO님이 해고했어요');
  });

  it('흔한 말은 이름으로 보지 않는다', () => {
    expect(redactQuestion('우리 사장님이 주휴수당을 안 줘요')).toBe('우리 사장님이 주휴수당을 안 줘요');
    expect(redactQuestion('정규직 직원이 퇴사하면')).toBe('정규직 직원이 퇴사하면');
  });

  it('회사 이름을 지운다', () => {
    expect(redactQuestion('(주)황금물산에서 일했어요')).toBe('[회사명]에서 일했어요');
    expect(redactQuestion('주식회사 한빛테크 직원인데')).toBe('[회사명] 직원인데');
    expect(redactQuestion('한빛테크(주) 다니는데')).toBe('[회사명] 다니는데');
  });

  it('금액·기간·날짜처럼 질문 뜻에 필요한 숫자는 남긴다', () => {
    expect(redactQuestion('월급 250만원, 3년 일했고 2026년 3월 1일 퇴사')).toBe('월급 250만원, 3년 일했고 2026년 3월 1일 퇴사');
  });

  it('공백을 하나로 줄이고 정해진 길이에서 자른다', () => {
    expect(redactQuestion('  연차   \n\n 질문  ')).toBe('연차 질문');
    const long = redactQuestion('가'.repeat(500));
    expect(long.length).toBeLessThanOrEqual(QUESTION_LABEL_MAX);
    expect(QUESTION_LABEL_MAX).toBe(120);
  });
});
