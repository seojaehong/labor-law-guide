// TBM 프리셋 판 첫 장 기하 — 그리기(tbm.ts)와 담기 판정(designsFor)이 같은 값·같은 계산을 쓴다.
// head·deck·lists 의 함수는 함수 안에서만 부른다(모듈 맨 위에서 실행하지 않는다 — design/index 와 서로 가져오는 고리에서 순서가 깨지지 않게).
import { bodyRoomFor } from './head';
import { calloutHeight, type CalloutPart } from './deck';
import { signRowsFit } from './lists';
import type { DeckDesign, DesignScale } from './index';

/** 왼쪽 위험 목록 폭 비율 · 오른쪽 칸 사이 간격(px) */
export const TBM_LEFT = 0.6;
export const TBM_GAP = 48;
/** 확인 질문 상자 아래 「확인 서명」 머리 글까지 · 머리 글 아래 서명란까지(px) */
const LABEL_GAP = 28;
const SIGN_GAP = 12;

/** 작업 장 제목 — 기본 출력과 같다 */
export const tbmTitle = (task: { process: string; place?: string }) => (task.place ? `${task.process}  ·  ${task.place}` : task.process);

/** 작업 장 요점 줄 — 실은 수·뺀 수(뺀 것 중 중대재해 우려가 있으면 note) */
export const tbmLead = (shown: number, omitted: number, note = '') => `오늘 이 작업에서 조심할 것 ${shown}가지${omitted ? `  ·  외 ${omitted}건${note} — 위험성평가표에서 확인` : ''}`;

/** 오른쪽 칸 x·폭(px) */
export function tbmRight(d: DeckDesign): { x: number; w: number; leftW: number } {
  const BW = d.head.right - d.head.left;
  const leftW = BW * TBM_LEFT;
  return { x: d.head.left + leftW + TBM_GAP, w: BW - leftW - TBM_GAP, leftW };
}

/** 확인 질문 상자 글 — 입력 원문 앞 2개, 없으면 빈 줄 둘 */
export function tbmQuestionParts(questions?: string[]): { qs: string[]; parts: CalloutPart[] } {
  const qs = questions?.length ? questions.slice(0, 2) : ['', ''];
  return {
    qs,
    parts: [
      { text: '확인 질문', bold: true, breakLine: true },
      ...qs.map((q, i) => ({ text: `${i + 1}. ${q || '______________________'}`, tone: q ? ('ink' as const) : ('ink2' as const), breakLine: i < qs.length - 1 })),
    ],
  };
}

/**
 * 첫 장 오른쪽 세로 배치(px, 본문 위 기준) — 질문 상자 높이 qh 다음 「확인 서명」 머리 글과 서명란 시작.
 * signFits = 본문 바닥(roomPx)까지 서명란 머리 행과 한 행이 드는가(드는 행 수는 lists.signRowsFit 과 같은 규칙)
 */
export function tbmFirstPage(d: DeckDesign, s: DesignScale, roomPx: number, qh: number): { labelY: number; labelH: number; signTop: number; signFits: boolean } {
  const labelY = qh + LABEL_GAP;
  const labelH = d.tokens.type.label * 1.3;
  const signTop = labelY + labelH + SIGN_GAP;
  return { labelY, labelH, signTop, signFits: signRowsFit(s.y(roomPx - signTop)) >= 1 };
}

/** 담기 판정용 — 이 작업의 첫 장에 서명란 머리 행과 한 행이 드는가(그리기와 같은 제목·요점 줄·질문 상자로 잰다) */
export function tbmSignFitsFirstPage(d: DeckDesign, s: DesignScale, task: { process: string; place?: string; questions?: string[] }, shown: number, omitted: number): boolean {
  const roomPx = bodyRoomFor(d, s, { title: tbmTitle(task), lead: tbmLead(shown, omitted), grow: true });
  const qh = calloutHeight({ d, s }, tbmRight(d).w, tbmQuestionParts(task.questions).parts);
  return tbmFirstPage(d, s, roomPx, qh).signFits;
}
