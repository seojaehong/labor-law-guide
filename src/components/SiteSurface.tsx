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
  // 🔴 경계 밖 경로(/decisions·/decisions/*·/interpretations/*·/cases·/cases/*·/tools·/tools/*·/laws/연도·/blog·/blog/*)는 hydration 불일치가 화면 전체로 번진다.
  //    렌더 중에 new Date()·Date.now()·localStorage·window 를 읽지 말고, 필요하면 useEffect 안에서 읽는다.
  // 261224 마케팅 — 판례 화면(/cases 목록, /decisions/번호·/interpretations/번호 상세)도 같은 이유로 경계 밖에 둔다.
  // 상세 화면은 decisions/[id]/loading.tsx 가 따로 Suspense 를 만들어 본문을 숨은 칸으로 보냈으므로 그 파일도 뺐다.
  // 판례 쪽 클라이언트 컴포넌트(복사·내보내기·판시 접기)는 document·navigator·Date 를 처리기와 useEffect 안에서만 쓴다.
  // 261224 마케팅 — 글 목록(/blog)과 글 화면(/blog/글주소)도 같은 이유로 경계 밖에 둔다. 네이버 방문이 가장 많은 화면이다.
  // 글 쪽 클라이언트 컴포넌트(BlogClient·SubscribeForm·SubscribeImpression)는 보기 방식·구독 기록을 useEffect 와 처리기 안에서만
  // 읽는다. 날짜는 서버 컴포넌트에서 Asia/Seoul 로 고정해 그린다. /blog/category/* 는 그대로 둔다. 따로 근거가 있어서가 아니라
  // 이번에 확인하지 않은 화면이라 범위에서 뺐다(12/24 에 열어 본 /blog/category/labor 는 404 였다).
  // 261230 마케팅 — 노란봉투법 해석지침(/guide)도 경계 밖에 둔다. 첫 HTML 의 <main> 이 비고 본문이 숨은 칸에만 있었다.
  // 하위 컴포넌트 중 GuideScrollTracker 만 클라이언트이고 document 는 useEffect 안에서만 읽는다.
  const guideView = pathname === '/guide';
  // 261230 마케팅 — 홈(/)도 경계 밖에 둔다. #548 뒤에 남은 마지막 한 곳이었다.
  // 네이버 로봇 흉내로 첫 HTML 을 받아 재니 <main> 이 0자였다(/guide 3,154 · /cases 4,824 · /decisions 15,187).
  // 홈 page.tsx 는 DB 를 읽는 async 서버 컴포넌트라 경계 안에서는 첫 HTML 에 껍데기만 나가고
  // 본문은 뒤에 스트림으로 온다. 「노란봉투법」 은 사이트 이름이자 대표 질의이고 12/21 주에
  // 데이터랩 수요가 역대 최고였는데, 그 주 네이버 첫 페이지에 우리가 없었다.
  // 하위 클라이언트는 HomeClient 하나이고 렌더 중 Date·document·window 를 읽지 않는다.
  // 새해 배너는 useSyncExternalStore 의 서버 스냅샷이 false 로 고정돼 SSR 과 어긋나지 않는다.
  const homeView = pathname === '/';
  const caseView = pathname === '/cases' || pathname.startsWith('/decisions/') || pathname.startsWith('/interpretations/');
  const blogView = pathname === '/blog' || (pathname.startsWith('/blog/') && !pathname.startsWith('/blog/category/'));
  const outsideBoundary = pathname === '/decisions' || pathname.startsWith('/cases/') || pathname === '/tools' || pathname.startsWith('/tools/')
    || /^\/laws\/\d{4}$/.test(pathname) || caseView || blogView || guideView || homeView;
  const content = outsideBoundary ? children : <Suspense fallback={null}>{children}</Suspense>;
  return <div className={privateView ? 'private-surface' : 'public-surface'} data-family={family}>{content}</div>;
}
