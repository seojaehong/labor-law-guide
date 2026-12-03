// 회의·TBM·전파본·교안 덱 공용 — 선택값(판형·글꼴) 검사. 던지지 않고 오류 글로 돌려준다.
// 다른 덱 모듈을 가져오지 않는 잎(leaf) 모듈이다. fs·네트워크 없음.

/** 판형·글꼴 선택값 검사 — MCP 는 zod 로 막지만 작업자·라이브러리 직접 호출은 여기서 거른다 */
export function deckOptErrors(o: { layout?: unknown; fontFace?: unknown }): string[] {
  const e: string[] = [];
  if (o.layout !== undefined && o.layout !== 'A4' && o.layout !== '16:9') e.push(`layout 은 A4·16:9 중 하나(받은 값 ${typeof o.layout === 'string' ? o.layout : typeof o.layout})`);
  if (o.fontFace !== undefined && !(typeof o.fontFace === 'string' && o.fontFace.trim())) e.push('fontFace 는 빈 칸 아닌 글자여야 한다');
  return e;
}
