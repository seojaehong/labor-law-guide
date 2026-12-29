/** 수집 기준일은 현재 게시된 스냅샷의 날짜이며 최신 수집 확인일이나 반영일이 아니다. */
export default function LawDataFreshness({ generated }: { generated: string }) {
  return <div className="lr-eyebrow">현재 공개 데이터의 수집 기준일: {generated}</div>;
}
