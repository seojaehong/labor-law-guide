// 부품 그리기에 필요한 만큼만 적은 슬라이드 모양 — 라이브러리(pptxgenjs) 타입을 묶음 타입 선언에 드러내지 않으려고 따로 둔다.
/**
 * 부품이 쓰는 도형 허용 목록(OOXML 기본 도형 이름 = pptxgenjs ShapeType 값). 목록 밖 이름은 타입에서 막는다.
 * chevron·homePlate = 단계 띠 · blockArc = 도넛 조각(angleRange·arcThicknessRatio) · parallelogram = 경고띠 ·
 * noSmoking = 금지 기호(원+사선) · diamond = 표지점 · rightArrow = 전후 화살표 · wedgeRoundRectCallout = 말풍선
 */
export const DECK_SHAPES = Object.freeze(['rect', 'roundRect', 'ellipse', 'line', 'triangle', 'chevron', 'homePlate', 'blockArc', 'parallelogram', 'noSmoking', 'diamond', 'rightArrow', 'wedgeRoundRectCallout'] as const);
export type DeckShapeName = (typeof DECK_SHAPES)[number];
export interface DeckPptx {
  ShapeType: Record<DeckShapeName, unknown>;
}
export interface DeckSlide {
  background?: unknown;
  addText(text: unknown, options: Record<string, unknown>): unknown;
  addShape(shape: unknown, options: Record<string, unknown>): unknown;
  addTable(rows: unknown, options: Record<string, unknown>): unknown;
  addImage(options: Record<string, unknown>): unknown;
}
