'use client';
import { Suspense } from 'react';
import { usePathname } from 'next/navigation';
export default function SiteSurface({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const privateView = pathname.startsWith('/admin') || pathname.startsWith('/pkb');
  const family = pathname === '/' ? 'home' : /^(\/laws|\/tools|\/checklist|\/harassment|\/sanction|\/ai|\/stats|\/subsidy|\/contact)/.test(pathname) ? 'tool' : /^(\/blog\/[^/]+|\/cases\/[^/]+|\/decisions\/[^/]+|\/interpretations\/|\/guide|\/manual|\/privacy|\/terms)/.test(pathname) && !pathname.startsWith('/blog/category') ? 'document' : 'collection';
  // Route children can suspend while their server-component payload arrives.
  // Keep hydration retries inside this boundary instead of reusing the surface's DOM cursor.
  // The server-rendered decisions collection must remain visible without JS.
  // A case lookup must finish before streaming to preserve its HTTP 404.
  // 261224 마케팅 — 계산·점검 도구(/tools, /tools/*)도 경계 밖에 둔다. 경계 안에 있으면 첫 HTML 의 <main> 은 비고
  // 본문(제목·설명·계산 예시·질문 답)이 <div hidden> 에 들어갔다가 스크립트로 옮겨진다. 스크립트를 덜 돌리는 검색 수집기가
  // 본문을 못 읽을 수 있어, 판정례 목록처럼 처음부터 <main> 안에 그린다. 문장은 바꾸지 않는다.
  // 261224 마케팅 — 새해 법령 페이지(/laws/2027 처럼 연도 하나)도 같은 이유로 경계 밖에 둔다. 남은 날(D-8)과 분야
  // 필터는 NewYearClient 의 useEffect 안에서 읽으므로 첫 렌더는 서버와 같다. /laws 목록은 그대로 둔다.
  // 🔴 경계 밖 경로(/decisions·/decisions/*·/interpretations/*·/cases·/cases/*·/tools·/tools/*·/laws/연도)는 hydration 불일치가 화면 전체로 번진다.
  //    렌더 중에 new Date()·Date.now()·localStorage·window 를 읽지 말고, 필요하면 useEffect 안에서 읽는다.
  // 261224 마케팅 — 판례 화면(/cases 목록, /decisions/번호·/interpretations/번호 상세)도 같은 이유로 경계 밖에 둔다.
  // 상세 화면은 decisions/[id]/loading.tsx 가 따로 Suspense 를 만들어 본문을 숨은 칸으로 보냈으므로 그 파일도 뺐다.
  // 판례 쪽 클라이언트 컴포넌트(복사·내보내기·판시 접기)는 document·navigator·Date 를 처리기와 useEffect 안에서만 쓴다.
  const caseView = pathname === '/cases' || pathname.startsWith('/decisions/') || pathname.startsWith('/interpretations/');
  const outsideBoundary = pathname === '/decisions' || pathname.startsWith('/cases/') || pathname === '/tools' || pathname.startsWith('/tools/')
    || /^\/laws\/\d{4}$/.test(pathname) || caseView;
  const content = outsideBoundary ? children : <Suspense fallback={null}>{children}</Suspense>;
  return <div className={privateView ? 'private-surface' : 'public-surface'} data-family={family}>{content}</div>;
}
