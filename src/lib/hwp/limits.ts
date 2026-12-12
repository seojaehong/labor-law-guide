// 브라우저 한글 편집기(/hwp-editor·/tools/hwp)가 여는 파일 크기 한도. 문서 도구(k-labor)의 「편집기에서 열기」 링크도 이 값을 본다.
const MB = 1024 * 1024;
/** 브라우저에서 여는 한글 문서 크기 한도. rhwp 는 파일 크기의 약 4.5배를 메모리로 쓴다(32MB hwpx → 약 160MB, 59MB → 약 270MB, Node 측정).
 *  큰 hwpx 는 대개 그림이 차지하고, 쪽을 그릴 때 그 쪽의 그림만 풀어 그린다 */
export const MAX_EDIT_BYTES = 64 * MB;
/** 휴대폰·태블릿(터치가 주 입력)이나 메모리가 4GB 이하인 기기 — 탭이 메모리 부족으로 닫히지 않게 절반으로 둔다 */
export const MAX_EDIT_BYTES_SMALL = 32 * MB;

