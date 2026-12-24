import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const src = readFileSync('src/app/laws/LawsClient.tsx', 'utf8');
const hero = src.slice(src.indexOf('<header className="lr-hero">'), src.indexOf('</header>'));

describe('/laws 공개 데이터 날짜', () => {
  it('수집 기준일을 게시된 스냅샷의 날짜로 표시한다', () => {
    expect(hero).toContain('현재 공개 데이터의 수집 기준일: {index.generated}');
    expect(hero).not.toContain('{index.generated} 갱신');
  });

  it('독립 기록을 갖기 전에는 최신 수집 확인일이나 반영일로 재사용하지 않는다', () => {
    expect(hero).toContain('마지막 수집 확인일: 별도 확인 기록 없음');
    expect(hero).toContain('마지막 데이터 반영일: 별도 확인 기록 없음');
    expect(hero.match(/\{index\.generated\}/g)).toHaveLength(1);
  });
});
