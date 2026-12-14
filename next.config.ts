import type { NextConfig } from "next";
import { embedFrameAncestors } from "./src/lib/hwp/embed-frame";

const nextConfig: NextConfig = {
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  compiler: {
    // 운영 빌드에서도 오류·경고는 남긴다 — 다 지우면 서버 오류가 Vercel 로그에 안 남는다(261119)
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'date-fns', 'react-markdown', 'remark-gfm'],
  },
  // 2026-09-12 — 검색 진입로 다섯을 /decisions 하나로 모았다.
  // /search 는 서버 렌더 본문이 240자뿐인 껍데기였고, /database 는 같은 일을 브라우저에서 했다.
  // 둘 다 영구 이동으로 넘긴다. **q 같은 질의 문자열은 Next 가 그대로 붙여 준다.**
  // /cases 는 남긴다 — 손으로 고른 핵심 판례 6건 요약이라 검색과 목적이 다르다.
  // /cases/:id · /decisions/:id · /interpretations/:id 상세는 건드리지 않는다(사이트맵에 실린 주소다).
  async redirects() {
    return [
      // 🔴 `/search` 는 여기에 두지 않는다. **next.config 의 redirects 가 미들웨어보다 먼저 돈다.**
      // 여기 두면 미들웨어가 /search 를 보기도 전에 /decisions 로 넘어가,
      // 옛 `?category=` → `?reason=` 매핑이 영영 실행되지 않는다.
      // 그래서 /search 는 쿼리 유무와 무관하게 src/middleware.ts 가 전담한다.
      { source: '/database', destination: '/decisions', permanent: true },
      // 사업장 규모 카드는 단독 페이지를 접고 인원을 받는 도구마다 「사업자등록번호로 불러오기」로 넣었다(261028)
      { source: '/tools/workplace', destination: '/duties', permanent: true },
      // 강의 페이지(/lecture/ai-isan-2026·교재)를 내렸다(261105). 옛 주소는 홈으로 임시 이동.
      { source: '/lecture/:path*', destination: '/', permanent: false },
      // 도구 안내(/howto/*)는 정적 페이지 묶음이라 목록 페이지가 없다 — 도구 모음으로 보낸다(261119)
      { source: '/howto', destination: '/gov-tools', permanent: false },
    ];
  },
  async rewrites() {
    return [
      // 도구 안내 — public/howto/<도구>/index.html 을 /howto/<도구> 로 연다(261119). 디자인은 public/howto/howto.css 하나를 함께 쓴다
      { source: '/howto/:slug', destination: '/howto/:slug/index.html' },
      // 🔴 퇴직금 계산기만 공개 주소가 `.html` 로 남아 있다(도구 29개 중 유일). #303
      //    클린 URL 을 **별칭으로만** 살린다 — 301 도, canonical 변경도 하지 않는다.
      //    이유: 이 페이지가 네이버 검색 수요 1위(「퇴직금계산기」 월 263,300회)이고
      //    `shared/NOW.md` 가 「이미 색인된 글의 URL 변경」을 금지한다. 색인 신호는 `.html` 에 둔다.
      //    정적 파일의 canonical·og:url 이 `.html` 을 가리키므로 이 주소로 들어와도
      //    색인은 `.html` 로 합산된다(2026-11-26 파일·라이브 양쪽 확인).
      //    ⏳ 301 전환은 NOW.md 에 날짜를 박아 뒀다 — 잊으면 두 주소가 영구 공존한다.
      { source: '/tools/severance', destination: '/tools/severance.html' },
      { source: '/sitemap_index.xml', destination: '/sitemap.xml' },
      { source: '/wp-sitemap.xml', destination: '/sitemap.xml' },
      { source: '/mcp/server-card.json', destination: '/.well-known/mcp/server-card.json' },
      { source: '/agent-skills/index.json', destination: '/.well-known/agent-skills/index.json' },
      { source: '/agent-skills/:path*', destination: '/.well-known/agent-skills/:path*' },
      { source: '/agent-card.json', destination: '/.well-known/agent-card.json' },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-XSS-Protection', value: '1; mode=block' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      // 한글 편집기(rhwp-studio, public/hwp-editor/)는 /hwp-editor 페이지 안 iframe 으로 뜬다.
      // 위의 DENY 가 걸리면 편집기가 안 뜨므로, 이 정적 파일들에만 같은 출처 iframe 을 허용한다.
      // 🔴 위 항목보다 뒤에 둔다 — 같은 헤더 키는 뒤 항목이 이긴다. `:path+` 라 /hwp-editor 페이지 자체는 DENY 그대로다.
      // 대화 안 뷰어(MCP Apps)가 /doc-edit 를 띄우면 그 안의 편집기 iframe 도 앱 화면 아래에 놓인다 — frame-ancestors 는 모든 조상을 보므로
      // 편집기 정적 파일에도 같은 앱 출처를 연다(src/lib/hwp/embed-frame.ts). 정적 파일에는 로그인·사용자 값이 없다.
      // frame-ancestors 가 있으면 브라우저는 X-Frame-Options 를 보지 않는다(HTML 표준). SAMEORIGIN 은 frame-ancestors 를 모르는 옛 브라우저용.
      {
        source: '/hwp-editor/:path+',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: embedFrameAncestors() },
        ],
      },
      // 대화 안 편집 화면 — 이 경로만 정한 앱 화면 안에 뜰 수 있다. 위의 DENY 는 frame-ancestors 가 있어 무시된다(옛 브라우저는 계속 막는다)
      {
        source: '/doc-edit',
        headers: [
          { key: 'Content-Security-Policy', value: embedFrameAncestors() },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/',
        headers: [
          {
            key: 'Link',
            value: '</.well-known/mcp/server-card.json>; rel="mcp-server", </.well-known/agent-card.json>; rel="agent-card", </llms.txt>; rel="llms-txt"',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
