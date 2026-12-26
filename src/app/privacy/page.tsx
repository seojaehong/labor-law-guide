import { publicMetadata } from '@/lib/public-metadata';
import { CONTACT_EMAIL } from '@/lib/site-contact';
import { RETENTION } from '@/lib/privacy-retention';
import type { Metadata } from 'next';

export const metadata: Metadata = publicMetadata({
  title: '개인정보처리방침 | 일의 무늬',
  description: '일의 무늬 개인정보처리방침',
});

// 근거: 개인정보 보호법 제30조(처리방침)·제28조의8(국외 이전). 보유기간 = src/lib/privacy-retention.ts.

const h2 = 'mt-10 text-base font-bold';
const link = { color: 'var(--color-accent-ink)' } as const;

export default function PrivacyPage() {
  return (
    <main className="layout-reading">
      <h1 className="t-h2" style={{ color: 'var(--color-text-primary)' }}>개인정보처리방침</h1>
      <p className="mt-4 text-sm text-gray-600">시행일: 2026-12-26</p>

      <div className="mt-8 space-y-4 text-sm leading-7 text-gray-800">
        <p>
          일의 무늬(yellowenvelope.kr, 이하 &lsquo;사이트&rsquo;)는 도구와 안내를 제공하는 데 필요한
          개인정보만 처리합니다. 회원가입은 없습니다. 계산기와 서식 도구 대부분은 이용자의 브라우저 안에서만
          계산하며, 입력값을 서버로 보내지 않습니다.
        </p>

        <h2 className={h2}>1. 처리하는 개인정보와 목적</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>AI 질문(/ai)</strong>: 대화 내용, 세션 ID. 답변을 만들고 답변 품질을 고치기 위해 씁니다.
            질문 앞부분 500자와 IP 해시를 저장하고, 대화에서 정리된 상황 정보(사업장 규모·근속·월급·고용형태 등)를
            세션 단위로 저장합니다.
            &lsquo;나랑 같은 질문을 한 사람들&rsquo; 수를 세려고, 이름·연락처·회사명 등을 지운 질문 앞부분 120자를
            비슷한 질문 묶음의 대표로 저장하고, 같은 사람을 두 번 세지 않도록 IP 해시를 한 번 더 해시한 값을 저장합니다.
            다른 이용자의 질문 내용은 화면에 보여 주지 않고 숫자만 보여 줍니다.
          </li>
          <li>
            <strong>검색·징계 사례 찾기</strong>: 검색어와 입력한 사건 설명. 결과를 찾기 위해 AI 업체로 보내며
            저장하지 않습니다.
          </li>
          <li>
            <strong>근로계약서 파일 자동 입력</strong>: 올린 사진·파일. 계약 조건(기간·근로시간·임금·조항)을 읽기 위해
            AI 업체로 보내며 저장하지 않습니다. <strong>파일은 통째로 전송되므로</strong> 이름·주민등록번호·주소는
            가린 뒤 올려 주세요. 자동 입력을 쓰지 않으면 계약 내용은 서버로 가지 않습니다.
          </li>
          <li>
            <strong>근로계약서 작성 이용 기록</strong>: 계약서 파일을 받았을 때 이 브라우저에서 처음인지 다시인지, 처음 받은 뒤
            나오는 질문에 고른 답(실제 업무·시험 삼아). 다시 쓰는 사람이 있는지와 실제 업무에 쓰이는지 세기 위해 씁니다.
            이 기록에는 방문자 번호·IP·계약서에 입력한 내용을 넣지 않습니다. 질문은 건너뛸 수 있습니다.
          </li>
          <li>
            <strong>퇴직금 계산기 근거 조회(/tools/severance)</strong>: &lsquo;근거 조회하기&rsquo;를 누를 때만 입사일·퇴직일·재직일수,
            1일 평균임금·통상임금, 1주 소정근로시간(적은 경우), 퇴직금, 고른 퇴직급여 제도와 미지급 여부를 사이트 서버로 보냅니다.
            확인할 점과 근거 자료를 찾기 위해 쓰며 저장하지 않습니다. 이름·사업장명·사업주명·생년월일은 보내지 않습니다.
            근거 자료를 찾을 때는 날짜와 금액이 없는 쟁점 문장만 AI 업체로 보냅니다.
          </li>
          <li>
            <strong>규정 정비 스캔 쪽 읽기</strong>: 읽기에 동의한 쪽의 이미지만 AI 업체로 보내며 저장하지 않습니다.
          </li>
          <li>
            <strong>취업규칙 점검(/laws)</strong>: 취업규칙 본문과 점검 요청. 점검 결과를 만들기 위해 AI 업체로
            보냅니다. 점검 기록은 남기며, 본문은 이용자가 보관에 동의한 경우에만 저장합니다.
          </li>
          <li>
            <strong>퇴고 AI 점검(/tools/toego, AI 도구 연결)</strong>: 점검할 글. 이용자가 AI 점검을 켜거나 연결한 AI 도구에서
            점검을 부를 때만 사이트 서버로 받아 문체를 점검합니다. 점검 규칙은 서버 안에서 돌며 AI 업체로 보내지 않고,
            글과 결과를 저장하지 않습니다. AI 점검을 켜지 않은 기본 점검은 브라우저 안에서만 돕니다.
          </li>
          <li>
            <strong>사업장 관할 찾기</strong>: 사업자등록번호·주소. 공공데이터포털(근로복지공단) 조회에만 쓰고
            저장하지 않습니다. 4대보험 서식의 주민등록번호는 브라우저 밖으로 나가지 않습니다.
          </li>
          <li>
            <strong>소식지 구독</strong>: 이메일, 동의 문구, 유입 경로(이전 페이지·광고 표시값), IP 해시, 브라우저
            정보. 소식지를 보내고 수신 상태를 관리하기 위해 씁니다.
          </li>
          <li>
            <strong>문의(/contact)</strong>: 이름, 연락처, 이메일, 문의 내용. 답변하기 위해 씁니다.
          </li>
          <li>
            <strong>새해 법령 페이지 의견란(/laws/2027)</strong>: 의견 내용, 적은 경우 이메일. 내용을 확인하고 답변하기 위해 쓰며,
            문의 메일과 같은 메일함에서 같은 기간 보관합니다.
          </li>
          <li>
            <strong>자동 수집</strong>: 접속 IP, 브라우저 정보, 접속 기록. 사이트 운영·보안과 이용 통계에 씁니다.
            IP는 이용 한도 계산을 위해 해시(되돌릴 수 없는 값)로 바꿔 저장합니다.
          </li>
        </ul>

        <h2 className={h2}>2. 보유기간과 파기</h2>
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b"><th className="py-2 pr-4">항목</th><th className="py-2">보유기간</th></tr>
          </thead>
          <tbody>
            {RETENTION.map((r) => (
              <tr key={r.item} className="border-b"><td className="py-2 pr-4">{r.item}</td><td className="py-2">{r.period}</td></tr>
            ))}
          </tbody>
        </table>
        <p>
          기간이 지나면 매일 도는 삭제 작업이 데이터베이스에서 지웁니다. 문의 메일은 메일함에서 직접 지웁니다.
          AI 업체로 보낸 내용은 사이트가 저장하지 않으며, 업체 쪽 보관은 아래 각 업체의 정책을 따릅니다.
        </p>

        <h2 className={h2}>3. 제3자 제공</h2>
        <p>개인정보를 제3자에게 제공하지 않습니다. 법령에 따른 요청이 있는 경우는 예외입니다.</p>

        <h2 className={h2}>4. 처리 위탁과 국외 이전</h2>
        <p>
          아래 업체에 처리를 맡기며, 대부분 국외에서 처리됩니다. 이전 시점은 이용자가 해당 기능을 쓸 때이고,
          방법은 암호화된 네트워크 전송입니다.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li><strong>Vercel Inc.</strong>(미국 법인, 서버 싱가포르·일부 기능 서울) — 사이트 운영. 모든 요청과 접속 기록, 퇴고 AI 점검에 보낸 글, 퇴직금 근거 조회에 보낸 값.</li>
          <li><strong>Supabase Inc.</strong>(미국 법인, 서버 싱가포르) — 데이터 저장. 2절의 저장 항목.</li>
          <li><strong>Cloudflare, Inc.</strong>(미국) — 네트워크 전달, 자동화(봇) 차단. 접속 IP와 브라우저 신호, 사이트와 주고받는 내용(전달만 합니다). AI 질문·계약서 파일·규정 정비·취업규칙 점검 화면은 접속만으로 봇 확인이 동작합니다.</li>
          <li><strong>Anthropic PBC</strong>(미국) — AI 답변·문서 읽기. 대화 내용, 검색어, 사건 설명, 계약서 파일, 스캔 쪽 이미지, 취업규칙 본문.</li>
          <li><strong>OpenAI, L.L.C.</strong>(미국) — AI 답변·검색. 질문, 검색어, 사건 설명, 퇴직금 근거 조회의 쟁점 문장.</li>
          <li><strong>Google LLC</strong>(미국 법인) — AI 답변(Vertex AI·Gemini, 대화 내용·사건 설명), 이용 통계(Google Analytics, 접속 정보·쓴 도구 이름과 성공 여부).</li>
          <li><strong>TypeSafe AI, Inc.</strong>(미국) — AI 질문에 맞는 안내 글 고르기. 질문과 안내 글 후보 제목.</li>
          <li><strong>Resend, Inc.</strong>(미국) — 메일 발송. 이메일 주소, 문의 내용, 새해 법령 페이지 의견, 소식지 수신 기록.</li>
        </ul>
        <p>
          국외 이전을 원하지 않으면 해당 기능(AI 질문, 검색, 파일 자동 입력, 취업규칙 점검, 퇴고 AI 점검, 퇴직금 근거 조회, 소식지, 문의, 새해 법령 페이지 의견란)을 쓰지
          않으면 됩니다. 브라우저 안에서 도는 계산기와 서식 도구는 그대로 쓸 수 있습니다. 다만 사이트 접속 자체는
          위 운영·전달 업체를 거칩니다.
        </p>

        <h2 className={h2}>5. 브라우저에 남는 정보와 쿠키</h2>
        <p>
          일부 도구는 다시 열 때 입력값을 채우려고 이용자 브라우저(localStorage 등)에 값을 남깁니다. 연차 도구에서
          &lsquo;기억하기&rsquo;를 켠 직원 명단, 퇴직금 계산기의 입력값이 그렇습니다. 사업장 카드에 저장한 직원은 그 직원 명단에 계약 조건(임금·근로시간·근무장소·업무·계약기간·수습 등)이
          함께 담깁니다. 근로계약서 작성 화면에서 저장한
          사업장 카드(사업장명·5명 이상 여부·대표자·직원 이름·입사일·계약 조건)도 이 브라우저에만 남으며, &lsquo;기억하기&rsquo;를 켜지
          않은 카드의 대표자·직원 정보는 탭을 닫으면 사라집니다. 근로계약서 작성 화면은 파일을 내려받을 때의
          최근 입력 5건(작성일 제외)도 같은 방식으로 둡니다. 기본은 탭을 닫으면 사라지고, &lsquo;최근 입력
          기억하기&rsquo;를 켜면 이 브라우저에 남습니다. 이 값은 서버로 가지 않습니다. 다만 퇴직금 계산기에서
          &lsquo;근거 조회하기&rsquo;를 누르면 1절에 적은 항목을 보냅니다. 근로계약서 작성 화면에서 파일을 처음 받은 날짜 또는
          다른 날 다시 받았다는 표시도 이 브라우저에 남으며, 서버에는 처음인지 다시인지만 보냅니다. 브라우저에 남은 값은
          브라우저의 사이트 데이터 삭제로 지울 수 있습니다. AI 질문의 세션 ID는 브라우저에 남고 질문할 때 서버로
          보냅니다.
        </p>
        <p>
          이용 통계에 Google Analytics 쿠키를 씁니다. 이 쿠키에는 브라우저를 구분하는 임의의 번호가 들어 있고, 본 화면과
          쓴 도구의 이름·성공 여부 등이 그 번호와 함께 Google로 갑니다. 1절의 근로계약서 작성 이용 기록(처음·다시, 고른 답)은
          Google로 보내지 않습니다. 브라우저 설정에서 쿠키를 막거나 Google의 차단 부가 기능을
          쓰면 수집되지 않으며, 사이트 이용에는 지장이 없습니다.
        </p>

        <h2 className={h2}>6. 이용자의 권리</h2>
        <p>
          이용자는 자기 개인정보의 열람·정정·삭제·처리정지를 요구할 수 있습니다. 아래 이메일로 요청하면 지체 없이
          처리합니다. 소식지는 메일 하단 링크로 바로 해지할 수 있고, AI 질문 화면의 상황 정보는 화면에서 지울 수
          있습니다. 회원가입이 없어 본인 확인이 어려운 기록(세션 ID·IP 해시로만 남은 기록)은 요청 시 확인 가능한
          범위에서 처리합니다.
        </p>

        <h2 className={h2}>7. 안전성 확보 조치</h2>
        <p>
          전송 구간 암호화, 데이터베이스 접근 권한 제한, 관리 키의 서버 환경 보관, IP 해시 저장, 보유기간 경과 자동
          삭제를 적용합니다.
        </p>

        <h2 className={h2}>8. 개인정보 보호책임자</h2>
        <p>
          서재홍 · <a className="underline underline-offset-2" style={link} href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
        <p>
          개인정보 침해는 개인정보침해신고센터(privacy.kisa.or.kr, 국번없이 118),
          개인정보분쟁조정위원회(kopico.go.kr, 1833-6972), 대검찰청(1301), 경찰청(ecrm.police.go.kr, 국번없이 182)에
          신고할 수 있습니다.
        </p>

        <h2 className={h2}>9. 변경</h2>
        <p>이 방침을 바꾸면 시행일과 함께 이 화면에 알립니다. 이전 방침: 2026-12-22, 2026-12-20, 2026-12-17, 2026-11-09, 2026-04-20.</p>
      </div>
    </main>
  );
}
