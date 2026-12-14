// 대화 안 뷰어(MCP Apps, ui://k-labor/doc-preview.html)가 iframe 으로 띄우는 편집 화면.
// /hwp-editor 와 같은 편집기를 머리말 없이 띄우고, 「대화로 보내기」로 고친 문서를 문서 도구에 돌려보낸다.
// ★ 이 경로만 정한 앱 화면 출처 안에 iframe 으로 뜰 수 있다(next.config 의 frame-ancestors — src/lib/hwp/embed-frame.ts).
// ★ 검색에 올리지 않는다. 링크(#open=…&save=…) 없이 오면 아무것도 열지 않는다.
import type { Metadata } from 'next';
import HwpEditorClient from '../hwp-editor/HwpEditorClient';
import '../hwp-editor/hwp-editor.css';

export const metadata: Metadata = {
  title: '한글 문서 편집 | 대화 안 편집기',
  robots: { index: false, follow: false },
};

export default function DocEditPage() {
  return <HwpEditorClient embedded />;
}
