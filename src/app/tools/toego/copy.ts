// 퇴고 소개·체험 화면의 글. 예시는 전부 합성 글이다(실제 고객·사건 글을 넣지 않는다).
// tests/unit/toego-copy.test.ts 가 금지어(banned.ts)·보증 표현·화면 문장의 공개 규범 A 걸림을 막는다.
// 검사 종류를 늘릴 때(엔진에 새 검사가 들어온 뒤)는 CHECK_LABELS·WHAT_WE_CATCH 에 한 줄씩, 화면 계산은 src/lib/toego/highlight.ts 의 CHECKS 에 한 줄.

export const META = {
  title: '퇴고 | 업무 문서 문체·띄어쓰기·문장 부호 점검 | 일의 무늬',
  ogTitle: '퇴고 — 업무 문서 문체·맞춤법 점검 | 일의 무늬',
  description:
    '의견서·보고서·강의안·공문을 붙여 넣으면 AI 문체 상투어, 띄어쓰기, 문장 부호, 연결어미 뒤 쉼표를 줄과 칸 단위로 찾아 원문에 표시합니다. 점검은 브라우저 안에서만 돌고 글은 서버로 보내지 않습니다.',
  keywords: ['퇴고', '윤문', '맞춤법 점검', '띄어쓰기 점검', '문장 부호', 'AI 문체', '보고서 교정', 'k-labor', 'MCP'],
};

/** 서버 AI 점검이 켜진 배포의 메타 설명 — 「글은 서버로 보내지 않습니다」가 사실과 달라지므로 바꿔 쓴다 */
export const META_SERVER_DESCRIPTION =
  '의견서·보고서·강의안·공문을 붙여 넣으면 AI 문체 상투어, 띄어쓰기, 문장 부호, 연결어미 뒤 쉼표를 줄과 칸 단위로 찾아 원문에 표시합니다. 기본 점검은 브라우저 안에서 돕니다. AI 점검을 켰을 때만 글을 서버로 보냅니다.';

export const HERO = {
  title: '퇴고',
  lead: '업무 문서를 붙여 넣으면 상투어와 띄어쓰기·문장 부호·쉼표를 원문에 표시합니다. 낱말의 뜻이 어울리는지 살펴볼 구절과 강조 표현은 줄 번호와 함께 안내합니다.',
  note: '글은 이 브라우저 안에서만 점검하고 서버로 보내지 않습니다.',
  back: '← 계산·점검 도구',
};

export const CATCH = {
  heading: '무엇을 찾나',
  lead: '누가 썼는지 가리는 도구가 아닙니다. 아래 규칙에 걸린 표현만 찾습니다. 고칠지는 글쓴이가 정합니다.',
  sourceLabel: '규칙 출처',
};

export type ToegoGenre = 'legal' | 'consulting' | 'lecture' | 'general' | 'official';

export const GENRE_OPTIONS: { value: ToegoGenre; label: string; hint: string }[] = [
  { value: 'legal', label: '법률', hint: '의견서·답변서·조사보고서' },
  { value: 'consulting', label: '컨설팅', hint: '컨설팅 보고서·기획안' },
  { value: 'lecture', label: '강의안', hint: '교육 자료·발표 원고' },
  { value: 'general', label: '일반', hint: '그 밖의 업무 문서' },
  { value: 'official', label: '공문', hint: '기관에 보내는 공문·안내문' },
];

export const EXAMPLES: { label: string; genre: ToegoGenre; text: string }[] = [
  {
    label: '의견서',
    genre: 'legal',
    text: [
      '가상 회사의 징계 처분은 절차상 하자가 있다고 볼수 밖에 없으며, 재심 절차를 다시 밟아야 한다.',
      '이는 정보에 입각한 판단을 위해 회사가 진술 기회를 충분히 주어야 함을 의미한다.',
      '회사가 제출한 자료는 강력한 증거로 기능하기 어렵다 .',
    ].join('\n'),
  },
  {
    label: '보고서',
    genre: 'consulting',
    text: [
      '이번 조사는 현장의 숨결을 들여다보고, 부서 사이의 틈을 메우는 단단한 토대를 마련하는 자리였다.',
      '담당 부서는 개선안을 검토할수 있는 것으로 보이며, 세부 일정은 다음 회의에서 정한다 .',
      '구성원의 공감을 도모하고 성공을 달성하는 것이 목표다.',
    ].join('\n'),
  },
  {
    label: '강의안',
    genre: 'lecture',
    text: [
      '오늘은 일터의 풍경을 천천히 들여다보는 배움 여정입니다.',
      '그야말로 제도와 현장이 맞물리는 지점을 짚어 보겠습니다...',
      '근로시간 , 휴게 , 휴일을 차례로 봅니다.',
    ].join('\n'),
  },
  {
    label: '공문',
    genre: 'official',
    text: [
      '1. 관련 근거 : 근로기준법 제 17조 및 가상 회사 취업규칙 ( 2026. 3. 1. 시행 )',
      '2. 대상 부서는 인사팀및 총무팀이며, 회신 기한은 12월 5일입니다.',
      '3. 궁극적으로 서식 정비를 마치고자 하오니 협조 바랍니다.',
    ].join('\n'),
  },
];

export const CHECK_LABELS = {
  prose: '문체',
  spacing: '띄어쓰기',
  punct: '문장 부호',
  comma: '쉼표',
  semantic: '의미 범주',
  rhetoric: 'AI 수사',
} as const;

export const ADVICE = {
  displayed: '표시된 카드',
  semantic: '잠재력에 잠금 해제라는 말이 어울리는지 살펴보세요. 어떤 능력을 어떻게 쓸 수 있게 됐는지 적어 보세요.',
  rhetoric: '중요하다고 강조한 대목에서 독자가 알아야 할 사실을 구체적으로 적어 보세요.',
  line: '줄',
} as const;

export const GRADE_LABELS = { A: '반드시 교정', B: '문맥 확인' } as const;

export const EDITOR_REVIEW = {
  title: '퇴고', open: '퇴고 열기', close: '접기', link: '한글 파일에서 바로 점검하기 →',
  grades: { A: '고칠 것', B: '권함', note: '참고' },
  genre: '문서 종류', change: '바꾸기', show: '펼치기', hide: '접기', unit: '건',
  waiting: '문서를 열면 여기에서 점검할 수 있어요.', checking: '글을 점검하고 있어요.',
  empty: '본문에 글을 쓰거나 붙여 넣으면 퇴고를 시작합니다.',
  clean: '공개 규칙에 걸린 표현이 없어요.', failed: '글을 점검하지 못했습니다.',
  stale: '위치가 달라졌거나 편집할 수 없는 곳입니다.', retry: '다시 점검',
  limited: '표시할 수 있는 범위의 결과입니다.', hint: '고칠 방향',
  amounts: '원본 대비 금액 변경', skippedAmounts: '문서가 길어 비교를 건너뜀',
  numberKinds: { removed: '사라짐', added: '생김', changed: '바뀜', reordered: '순서 바뀜' },
  ambiguous: '어느 쪽인지 확정할 수 없습니다 — 후보', before: '원본', after: '현재',
  footer: '한글 맞춤법 · 공개 문체 규칙 · 고칠지는 글쓴이가 정합니다.',
} as const;

export const TRIAL = {
  heading: '바로 점검해 보기',
  genreLabel: '문서 종류',
  textLabel: '점검할 글',
  placeholder: '점검할 글을 붙여 넣어 주세요. 예시 버튼을 누르면 합성 예문이 들어갑니다.',
  examplesLabel: '합성 예문 넣기',
  run: '점검하기',
  clear: '지우기',
  running: '점검 중입니다.',
  limit: '40만 자까지 점검합니다.',
  empty: '점검할 글을 넣어 주세요.',
  tooLong: '글을 나눠서 다시 점검해 주세요.',
  rrnLines: '해당 줄',
  failed: '점검을 끝내지 못했습니다. 글을 조금 줄여 다시 점검해 주세요.',
  none: '걸린 곳이 없습니다. 이 점검이 보는 규칙 안에서는 고칠 곳을 찾지 못했다는 뜻입니다.',
  resultHeading: '점검 결과',
  originalHeading: '원문에 표시',
  listHeading: '걸린 곳',
  truncated: '걸린 곳이 많아 검사마다 500곳까지만 보여 줍니다(반드시 교정 먼저).',
  gradeNote: '반드시 교정은 고쳐 쓰라는 표시입니다. 띄어쓰기·문장 부호는 맞춤법 규정이, 쉼표는 업무 문서 관행이 근거입니다. 문맥 확인은 문맥에 따라 그대로 둘 수도 있는 표현입니다.',
  fixLabel: '고칠 방향',
  basisLabel: '근거',
  caption: '점검 결과는 규칙에 걸린 곳만 보여 줍니다. 글의 내용이 맞는지는 보지 않습니다.',
};

/** 무엇을 잡나 — 검사마다 한 장. 출처는 규칙이 나온 곳 */
export const WHAT_WE_CATCH: { key: keyof typeof CHECK_LABELS; title: string; body: string; source: string }[] = [
  {
    key: 'prose',
    title: '문체 상투어',
    body: '「정보에 입각한 판단」「단단한 토대」처럼 번역투와 비유가 섞인 상투어를 공개 사전에서 찾습니다. 법률 글에 자주 끼는 AI 관용구·줄표도 봅니다. 대부분 「문맥 확인」으로 표시하고 고칠 방향을 함께 적습니다. 법률 글에서 이런 관용구가 여러 번 나오면(서로 다른 관용구도 합쳐 셉니다) 「반드시 교정」으로 올립니다. 줄표도 따로 세어 올립니다.',
    source: 'im-not-ai 사전 145항목(v1.3 전 115항목과 v1.5 30항목, MIT 라이선스)과 k-labor 법률 글 공개 규칙(공개 판례·노동부 회신 빈도로 정함). 일부 항목은 법률·컨설팅·강의안에서만 봅니다.',
  },
  {
    key: 'spacing',
    title: '띄어쓰기',
    body: '「및」, 「수밖에」, 「제1조」의 「제-」, 의존 명사 「수·것」, 열거 뒤 「등」, 수의 만 단위를 봅니다. 규정이 둘 다 허용하는 표기(단위 명사·보조 용언 등)는 보지 않습니다.',
    source: '한글 맞춤법(문화체육관광부 고시 제2017-12호) 제5장 제41~45항',
  },
  {
    key: 'punct',
    title: '문장 부호',
    body: '쉼표·마침표·쌍점·괄호·따옴표 앞뒤 띄어쓰기, 줄임표, 일본식 모점, 가운뎃점과 쉼표를 섞어 쓴 열거를 봅니다.',
    source: '한글 맞춤법 부록 「문장 부호」',
  },
  {
    key: 'comma',
    title: '연결어미 뒤 쉼표',
    body: '「~하였고,」「~경우,」처럼 연결어미 뒤에 찍은 쉼표를 찾습니다. 「경고, 견책」처럼 「고」로 끝나는 명사는 뺍니다.',
    source: '맞춤법 규정이 아니라 업무 문서에서 굳어진 관행입니다. 필요한 쉼표인지는 글쓴이가 정합니다.',
  },
  {
    key: 'semantic', title: CHECK_LABELS.semantic,
    body: '「잠재력을 잠금 해제」처럼 추상적인 대상에 물건을 다루는 표현을 붙인 구절을 찾습니다.',
    source: 'im-not-ai 공개 사전 AST-01의 예문',
  },
  {
    key: 'rhetoric', title: CHECK_LABELS.rhetoric,
    body: '「이는 협업의 중요성을 강조한다」처럼 중요성을 되풀이하는 문형을 찾습니다.',
    source: 'im-not-ai 공개 사전 L-51의 문형',
  },
];

export const BEFORE_AFTER = {
  heading: '고치기 전과 후(합성 예문)',
  genre: 'consulting' as ToegoGenre,
  before: [
    '이번 조사는 현장의 숨결을 확인하였고, 부서 사이의 틈을 메우는 자리였다.',
    '담당 부서는 개선안을 검토할수 있다 .',
  ].join('\n'),
  after: [
    '이번 조사에서 현장 의견을 듣고 부서 간 업무 분담을 정리했다.',
    '담당 부서는 개선안을 검토할 수 있다.',
  ].join('\n'),
  changes: [
    '「현장의 숨결」「사이의 틈을 메우는」 — 비유를 빼고 한 일을 그대로 적었습니다.',
    '「확인하였고,」 — 연결어미 뒤 쉼표를 뺐습니다.',
    '「검토할수」 — 의존 명사 「수」를 띄었습니다.',
    '「있다 .」 — 마침표 앞 빈칸을 지웠습니다.',
  ],
  beforeLabel: '고치기 전',
  afterLabel: '고친 뒤',
  afterNote: '고친 글은 이 점검에서 걸린 곳이 없습니다.',
  changesLabel: '바꾼 곳',
};

export const MCP = {
  heading: '내 AI 도구에 연결해 쓰기',
  lead: 'Claude Code 같은 AI 도구에 k-labor의 문서 묶음(docs)을 연결하면 아래 세 도구를 별도 팩 없이 쓸 수 있습니다.',
  command: 'claude mcp add --scope user k-labor -- npx -y k-labor mcp --groups docs',
  tools: [
    { name: 'check_prose', body: '문체 상투어 점검. 이 화면과 같은 공개 사전을 씁니다. 내가 만든 규칙 묶음(JSON)을 더 얹을 수도 있습니다.' },
    { name: 'check_norms', body: '띄어쓰기·문장 부호·연결어미 뒤 쉼표 점검.' },
    { name: 'check_rewrite', body: '윤문 전후 보존 점검. 고치기 전과 후를 맞대어 금액·날짜·조항 같은 수치, 인용, 판례 블록, 법령 용어, 부정 표현이 그대로인지 보고, 글이 너무 많이 바뀌었으면 알립니다. AI 에게 윤문을 맡긴 뒤 뜻이 바뀌지 않았는지 확인할 때 씁니다.' },
  ],
  note: '이 화면에서는 의미 범주와 AI 수사의 공개 규칙도 점검합니다. MCP에서는 두 검사를 쓰려면 각각 해당 규칙이 담긴 별도 팩이 필요합니다. 고치기 전후 비교는 MCP에서 쓸 수 있습니다.',
  privacy: '연결해 쓰면 점검은 내 PC 에서 돕니다. 다만 AI 도구에 붙여 넣은 글은 그 서비스의 약관대로 처리됩니다.',
  more: 'AI 도구 연결 전체 안내',
  toolsLabel: '들어 있는 도구',
};

export const PRIVACY = {
  heading: '글은 어디로도 가지 않습니다',
  items: [
    '점검은 이 브라우저 안에서 돕니다. 점검하기를 눌러도 글을 서버로 보내지 않습니다.',
    '글을 저장하지 않습니다. 창을 닫으면 사라집니다.',
    '방문 통계에도 글을 싣지 않습니다. 주소창에도 글이 붙지 않습니다.',
    '주민등록번호 모양의 숫자가 보이면 점검하지 않고 멈춥니다. 가린 뒤 다시 점검해 주세요.',
  ],
};

// 서버 AI 점검 — TOEGO_SERVER_PACK 설정이 다 있을 때만 화면에 나온다(src/lib/toego/server-pack.ts).
// 비공개 규칙 팩은 서버에만 있고, 서버는 줄·칸·등급과 짧은 사유만 돌려준다.
export const SERVER_CHECK = {
  toggle: 'AI 점검도 함께 돌리기(서버)',
  hint: '켜면 글을 서버로 보내 비공개 규칙으로 AI 문체·의미 범주·AI 수사를 더 점검합니다. 글은 점검에만 쓰고 기록하거나 저장하지 않습니다. 한 번에 10만 자, 하루 20번까지 쓸 수 있습니다.',
  heading: 'AI 점검(서버)',
  running: '서버에서 AI 점검 중입니다.',
  none: '서버 AI 점검에서 걸린 곳이 없습니다.',
  limited: '오늘 쓸 수 있는 서버 AI 점검 횟수를 다 썼습니다. 내일 다시 써 주세요.',
  tooLong: '서버 AI 점검은 10만 자까지 받습니다. 나눠서 점검해 주세요.',
  timeout: '서버 AI 점검이 오래 걸려 멈췄습니다. 띄어쓰기나 줄바꿈이 없는 긴 부분을 나눈 뒤 다시 점검해 주세요.',
  failed: '서버 AI 점검을 하지 못했습니다. 잠시 뒤 다시 해 주세요.',
  note: '규칙 원문은 공개하지 않아 걸린 위치와 등급만 보여 줍니다. 원문의 같은 줄에서 확인해 주세요.',
  basicHeading: '기본 점검 결과',
  basicNone: '기본 점검에서 걸린 곳이 없습니다.',
  notesHeading: '글 전체에서 본 것',
  truncated: '걸린 곳이 많아 일부만 보여 줍니다. 고친 뒤 다시 점검해 주세요.',
  partFailed: (names: string) => `${names} 점검은 끝내지 못했습니다. 걸린 곳이 없다는 뜻이 아닙니다.`,
  lineOnly: '줄',
};

export const PRIVACY_SERVER = {
  heading: '글은 AI 점검을 켰을 때만 서버로 갑니다',
  items: [
    '기본 점검은 이 브라우저 안에서 돕니다. 「AI 점검도 함께 돌리기」를 켜지 않으면 글을 서버로 보내지 않습니다.',
    '켜면 글을 서버로 보내 점검합니다. 주민등록번호 모양의 숫자가 있으면 보내지 않습니다. 결과를 돌려준 뒤에는 글을 버리고 글과 결과를 기록하거나 저장하지 않습니다.',
    '방문 통계에도 글을 싣지 않습니다. 주소창에도 글이 붙지 않습니다.',
    '주민등록번호 모양의 숫자가 보이면 점검하지 않고 멈춥니다. 가린 뒤 다시 점검해 주세요.',
  ],
};
