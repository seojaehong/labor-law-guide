// 문서 안 조문 인용을 뽑고(parseLawCitations), 법제처 판 본문의 조문 구조와 대조한다(judgeUnit) — 순수 함수(네트워크 없음).
// 원칙(261201 재설계, G4 3인 1·2차 검토 반영):
//  · 법령 이름은 목록(law-names.mjs)에 있는 것만 법령으로 읽는다. 목록 밖 이름(취업규칙·단체협약·사내 규정·다른 법령 등)은 법제처에 묻지 않고 「대조 대상 아님」으로 보인다.
//    목록 밖 법령이 조 없이 언급돼도 「같은 법」「시행령」이 가리킬 앞 법령 자리를 바꾼다(엉뚱한 법령에 묶어 차단하지 않는다).
//  · 차단은 「법령 본문을 받았고 그 조·항·호·목이 없거나 삭제됐다」를 확인했을 때만. 그 밖에 확인하지 못한 것은 「확인 못 함」으로 보인다.
//  · 인용 전체(조·항·호·목·단서·전단·후단)를 다 확인했을 때만 「일치」. 일부만 확인했으면 「확인 못 함」.
//  · 숫자(수량) 대조는 이 판에서 뺐다 — 귀속(어느 항의 숫자인가)을 정하지 못해 우연 통과·거짓 경고가 많았다.
import { LAW_BY_KEY, lawNamePattern, nameKey } from './law-names.mjs';

const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const isObj = (x) => x != null && typeof x === 'object';
const strOf = (v) => (Array.isArray(v) ? v.flat(Infinity).map(String).join('\n') : String(v ?? ''));
const sp = (s) => String(s).replace(/\s+/g, ' ').trim();

// ── 1. 인용 뽑기 ─────────────────────────────────────────
// 글은 먼저 줄마다 공백 덩어리를 한 칸으로 접는다(G4 2차 A14 — 공백 30만 자에서 정규식 폭주). 그래서 아래 정규식의 공백은 「 ?」 하나다.

const SUBW = '(?:시행령|시행규칙)';
// 「제26조의 30일」의 30 처럼 「의」 뒤 수량은 가지번호가 아니다(G4 2차 A11)
// (「만」「인」은 조사로도 쓴다 — 「제43조의6만」「제76조의3인 경우」는 가지번호, G4 3차)
const UNIT = '(?:일|개월|월|년|시간|분|초|원|명|회|차|세|번|가지|개|배|주|퍼센트|%|천|백|억|층|호봉|등급|점|건|곳)';
const BRANCH = `(?: ?의 ?(\\d+)(?!\\d)(?! ?${UNIT}))?`;
const OPENQ = `[「『"“'‘]{0,3}`;
const CLOSEQ = `[」』"”'’]{0,3}`;
const OLD_PRE = `(?<old>\\(구\\) ?|구 |구(?=[「『])|종전 ?(?:의 ?)?|개정 ?전 ?(?:의 ?)?|당시 ?)?`;
// 목록 이름 바로 뒤에 붙으면 다른 낱말이 되는 글자(「법원」「법률」「법령」「법인」「법리」…) — 그 밖의 붙여 쓴 꼴(「근로기준법대로」「…법소정의」)은 이름으로 읽는다(G4 3차)
const AFTER_NAME = '(?![원률령인학무안리규관칙정])';
const SAME = `같은 ?법(?:률)?(?: ?${SUBW})?|동 ?법(?:률)?(?: ?${SUBW})?|동령|(?:같은|동) ?(?:시행령|시행규칙|영|규칙)(?![가-힣])`;
// 띄어 쓴 「… 법률」(「계약에 관한 법률」) — 목록 이름이면 더 앞에서 이름 토큰으로 이미 읽혔다. 첫 낱말이 일반어(다른·관련·해당 …)면 법령으로 보지 않는다
const LAWISH = '[가-힣]{1,15} 법률';
const LAWISH_GENERIC = /^(?:다른|관련|관계|해당|개별|특별|일반|이|그|각|모든|기타|동|본|현행|하위|상위|위|아래|같은|노동|기존|새|신|구)$/;
const UNK =`[「『][^」』\\n]{1,80}[」』]|[가-힣A-Za-z0-9ㆍ·]{1,30}(?:법률|법|령|규칙|규정|지침|고시|훈령|예규|요령|기준|강령|협약|계약서|정관|내규|세칙|요강|약관)(?: ${SUBW})?`;
const LB = '(?<![가-힣A-Za-z0-9])';

function tokenRe(extraAliases) {
  const KNOWN = lawNamePattern(extraAliases);
  return new RegExp(
    `${LB}${OLD_PRE}${OPENQ}(?<known>${KNOWN})(?!재판|소원|불합치)(?: ?(?<suf1>${SUBW}))?${CLOSEQ}(?: ?(?<suf2>${SUBW}))?(?<draft> ?\\([가-힣]{0,4}안\\))?${AFTER_NAME}` +
      `|${LB}(?<sameart>같은 ?조|동조)(?= ?제 ?\\d+ ?[항호])` +
      `|${LB}(?<same>${SAME})` +
      `|${LB}(?<lawish>${LAWISH})(?=[^가-힣A-Za-z0-9]|$|[상의은는이가을를에과와도만으로및])` +
      `|${LB}(?<unk>${UNK})(?=[^가-힣A-Za-z0-9]|$|[상의은는이가을를에과와도만으로및])` +
      `|(?<![가-힣])(?<bare>제 ?\\d+ ?조)`,
    'g',
  );
}

const GAP_Y = /(?: ?\(([^()\n]{1,80})\))? ?(?:상|의)? ?\n? ?/y;
const BUCHIK_Y = /부칙 ?(?:\([^()\n]{1,40}\))? ?/y;
const ART_Y = new RegExp(`제 ?(\\d+) ?조${BRANCH}`, 'y');
const PAREN_Y = / ?\(([^()\n]{1,80})\)/y;
const HANG_FIRST_Y = / ?(?:\n ?(?=제 ?\d+ ?항))?(제)? ?(\d+) ?항/y; // 조 바로 뒤 — 「제60조\n제3항」 줄 넘김 하나까지
const HANG_Y = / ?(제)? ?(\d+) ?항/y;
const HO_Y = new RegExp(` ?(제)? ?(\\d+) ?호${BRANCH}`, 'y');
// 목 번호 — 가~하 다음은 거~허. 「각 목」의 「각」은 목 번호가 아니다(G4 2차 A12)
const MOK_SET = '가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허';
const PARTICLE = '[은는이가을를에과와도만의및으부까인상]';
const MOK_Y = new RegExp(` ?([${MOK_SET}]) ?목(?=$|[^가-힣]|${PARTICLE})`, 'y'); // 「가목에 따라」(G4 3차)
const ALL_MOK_Y = / ?각 ?목(?! ?외)/y; // 「각 목 외의 부분」은 호의 머리글 — 「각 목」 확인이 아니다
// 가지번호 뒤가 소수·범위·다른 낱말이면(「제56조의 1.5배」「제23조의 1항」「제24조의 4요건」) 가지번호인지 수량인지 모른다(G4 3차)
const branchUnsure = (s, i) => {
  const t = s.slice(i, i + 3);
  if (/^\.\d|^ ?[~∼～]|^,\d/.test(t)) return true;
  if (/^(?:[만천억] ?원|[만인] ?(?:이상|이하|미만|초과|명|가구))/.test(s.slice(i, i + 5))) return true;
  return /^[가-힣]/.test(t) && !new RegExp(`^(?:${PARTICLE}|제)`).test(t);
};
const MOK_ANY_Y = / ?([가-힣]) ?목(?![가-힣])/y; // 읽지 못한 목 번호(「갸목」) — 버리지 않고 보류
const PART_Y = / ?(본문|단서|전단|후단)/y;
const ALL_HO_Y = / ?각 ?호(?! ?외)(?![가-힣])/y;
const CONN_Y = / ?(?:부터|(?:까지 ?)?(?:,|ㆍ|·|및|와|과|또는|내지|그리고|이나|나)) ?/y;
const SAME_ART_Y = /(?:같은 ?조|동조) ?/y;
const SAME_HANG_Y = /(?:같은 ?항|동항) ?/y;
const DEF_ALIAS_Y = / ?\( ?이하 ?[「『"“'‘]?([^」』"”'’()\n]{1,20}?)[」』"”'’]? ?(?:이?라 ?한다|이?라고? ?함|이?라 ?함)? ?\)/y;
const ART_AHEAD = /^(?: ?\n? ?(?:부칙 ?)?|(?:상|의) ?)제 ?\d/;
const OLD_PAREN = /개정|전의 ?것|시행되기 ?전|폐지/;
// 목록 이름 앞에 붙어 다른 법령(외국법·군형법·국제형법·개정안)을 가리키는 말. 「개정 근로기준법」「공무원 노조법」은 빼지 않는다(G4 3차 — 시행 중인 개정법·목록 약칭)
const FOREIGN = /(?<![가-힣])(프랑스|독일|일본|미국|영국|중국|대만|스위스|이탈리아|스페인|캐나다|호주|북한|외국|네덜란드|오스트리아|군|국제|개정안)(?: ?의)? ?$/;
// 약칭으로 받지 않는 일반 낱말(「회사 규정 제300조」를 법령으로 읽지 않는다)
const GENERIC_ALIAS = /^(?:규정|내규|정관|약관|협약|지침|조례|고시|예규|훈령|계약|계약서|법령|법률|본법|이법|동법)$/;
// 줄 끝 법령 이름 다음 줄이 「제N조(제목) 본문…」 꼴이면 사규·서식의 조문 머리다 — 이어 읽지 않는다
// (「제23조(해고 등의 제한)에 위반」「제5조(목적) 제1항」은 아니다 — 괄호 뒤가 조사·「제N항/호」면 인용이다, G4 3차)
const ART_HEADING_LINE = /^제 ?\d+ ?조(?: ?의 ?\d+)? ?\([^)\n]*\) ?(?!제 ?\d+ ?[항호]|[에의을를과와이가은는로]|$)\S/;
// 「법」으로 끝나지만 법령 이름이 아닌 낱말 — 앞 법령 자리를 바꾸지 않는다(「산정방법」「위법」처럼 끝말로도 본다)
const GENERIC = /^(?:기본법|특별법|일반법|노동법|현행법|개정법|모법|본법|이법|신법|구법|실정법|국내법|외국법|관계법|관련법|해당법|하위법|상위법|법률|관계법률|관련법률)$/;
// (「사법」은 넣지 않는다 — 변호사법·약사법·세무사법 등 목록 밖 법령이 「…사법」으로 끝난다, G4 4차)
const GENERIC_END = /(?:방법|불법|위법|적법|합법|입법|편법|문법|어법|기법|수법|용법|화법|해법|요법|비법|탈법|준법|무법|작법|헌법적|법적)$/;
const LAW_LIKE = /(?:법률|법|령|규칙)(?: (?:시행령|시행규칙))?$/;
const MAX_ALIASES = 30;
const sticky = (re, s, i) => { re.lastIndex = i; return re.exec(s); };

// 항·호 번호 바로 뒤에 붙을 수 있는 글자 — 그 밖이면 수량(「12항목」「3호기」)일 수 있다(G4 4차)
const MORE_PARTICLE = '대로|처럼|마다|뿐|보다|내지|이나|이며|이고|이므로|에서|부터|까지|조차|마저|밖에|으로|로';
const AFTER_UNIT_OK = new RegExp(`^(?:${MORE_PARTICLE}|${PARTICLE}|제|본문|단서|전단|후단|각|[${MOK_SET}] ?목)`);
const AFTER_ALIAS_OK = new RegExp(`^(?:${MORE_PARTICLE}|${PARTICLE}|제 ?\\d|시행령|시행규칙)`);
const unitUnsure = (s, i) => /^[가-힣]/.test(s.slice(i, i + 1)) && !AFTER_UNIT_OK.test(s.slice(i, i + 3));
// 인용 끝에 남은, 읽지 못한 조문 단위(「제60조 ③」「제60조의 제3항」「중 제3항」「제2문」「각 호 외의 부분」「단서 후단」)
const TAIL_UNSURE_Y = /(?: ?[①-⑳㉑-㉟]| \d+\)| ?(?:의|중) ?제 ?\d+ ?(?:항|호|조|목)(?![가-힣])| ?제 ?\d+ ?문| ?각 ?[호목] ?외의? ?부분 ?(?:본문|단서|전단|후단)| ?(?:본문|단서|전단|후단))/y;
/** 이름 왼쪽이 이 법령 그 자체를 가리키는 꼴인가 — 「러시아 민법」「독일의 현행 민법」「합성국의 「…」」은 아니다(G4 4차) */
const LEFT_FUNC = /^(?:예컨대|가령|일단|만약|만일|예를|들어|예로|단지|다시|먼저|우선|끝으로|아예|이미|역시|비록|설령|오히려|물론|경우|때|바|등|외|및|또는|한편|또한|특히|즉|아울러|이에|다만|단|그|이|위|상기|다음|각|해당|관련|관계|현행|개정|구|신|당시|종전|전|후|중|및|모든|우리|국내|한국|대한민국|그리고|그러나|따라서|또|곧|결국|이후|이전|현재|당해|본|동)$/;
const LEFT_STEP = /^(?:현행|개정|구|신|당시|종전|관련|관계|해당|모든|국내)$/;
function leftOk(s, at, depth = 0) {
  if (at === 0) return true;
  const c = s[at - 1];
  if (c !== ' ') return !/[가-힣]/.test(c);
  const w = s.slice(Math.max(0, at - 16), at - 1).match(/([가-힣]+)$/);
  if (!w) return true;
  if (/의$/.test(w[1]) && !/^(?:소정의|규정의)$/.test(w[1])) return false;
  if (LEFT_STEP.test(w[1]) && depth < 1) return leftOk(s, at - 1 - w[1].length, depth + 1);
  if (LEFT_FUNC.test(w[1])) return true;
  return /(?:[은는이가을를에과와도며고서면니다요로든라여해써게지데나또한된른인할될던운]|및|또는)$/.test(w[1]);
}

/** 조문 경로 하나(제N조 … 단서)를 s 의 i 에서 읽는다. first 면 「제N조」로 시작해야 한다. 못 읽으면 null */
function readPath(s, i0, base, first) {
  let i = i0;
  const p = { artNo: null, artBranch: null, title: null, paragraph: null, item: null, mok: null, part: null, ...base, allHo: false, allMok: false };
  let hold = null;
  let old = false;
  let m;
  if ((m = sticky(ART_Y, s, i))) {
    Object.assign(p, { artNo: Number(m[1]), artBranch: m[2] != null ? Number(m[2]) : null, title: null, paragraph: null, item: null, mok: null, part: null });
    if (p.artBranch === 0) hold = '「조의0」은 없는 가지번호입니다.';
    i = ART_Y.lastIndex;
    if (p.artBranch != null && branchUnsure(s, i)) hold ??= `「제${p.artNo}조의${p.artBranch}」가 가지번호인지 수량인지 정하지 못했습니다.`;
    if ((m = sticky(PAREN_Y, s, i))) {
      i = PAREN_Y.lastIndex;
      const t = sp(m[1]);
      if (!/^이하/.test(t) && OLD_PAREN.test(t) && /전의 ?것|시행되기 ?전|폐지/.test(t)) old = true; // 「제66조의2(… 개정되기 전의 것)」= 구법
      // 「(2020. 3. 31. 개정)」은 제목이 아니다 — 숫자가 들어도 날짜·개정 이력 꼴이 아니면 제목(「(연차 1일 부여)」, G4 3차)
      else if (!/^이하/.test(t) && !(/\d/.test(t) && (OLD_PAREN.test(t) || /\d+ ?\. ?\d+ ?\.|신설|시행|법률 ?제|전문/.test(t)))) p.title = t;
    }
    if ((m = sticky(HANG_FIRST_Y, s, i))) {
      p.paragraph = Number(m[2]); i = HANG_FIRST_Y.lastIndex;
      if (unitUnsure(s, i)) hold ??= `「${p.paragraph}항」 뒤 글 때문에 항 번호인지 수량인지 정하지 못했습니다.`;
    }
  } else if (first || p.artNo == null) return null;
  else if ((m = sticky(HANG_Y, s, i)) && (m[1] || base.paragraph != null)) {
    Object.assign(p, { paragraph: Number(m[2]), item: null, mok: null, part: null });
    i = HANG_Y.lastIndex;
    if (unitUnsure(s, i)) hold ??= `「${p.paragraph}항」 뒤 글 때문에 항 번호인지 수량인지 정하지 못했습니다.`;
  } else if ((m = sticky(HO_Y, s, i)) && m[1]) {
    // 아래에서 호를 읽는다(열거 속 「제N호」= 같은 항의 다른 호)
  } else if (base.item && (m = sticky(MOK_Y, s, i))) {
    p.mok = m[1];
    p.part = null;
    i = MOK_Y.lastIndex;
    if ((m = sticky(PART_Y, s, i))) { p.part = m[1]; i = PART_Y.lastIndex; }
    return { path: p, end: i, hold, old };
  } else return null;
  if ((m = sticky(HO_Y, s, i))) {
    p.item = { n: Number(m[2]), b: m[3] != null ? Number(m[3]) : null }; p.mok = null; p.part = null; i = HO_Y.lastIndex;
    if (p.item.b === 0) hold ??= '「호의0」은 없는 가지번호입니다.';
    if (p.item.b != null && branchUnsure(s, i)) hold ??= `「제${p.item.n}호의${p.item.b}」가 가지번호인지 수량인지 정하지 못했습니다.`;
    else if (unitUnsure(s, i)) hold ??= `「${p.item.n}호」 뒤 글 때문에 호 번호인지 수량인지 정하지 못했습니다.`;
  }
  if (p.item && (m = sticky(ALL_MOK_Y, s, i))) { p.allMok = true; i = ALL_MOK_Y.lastIndex; }
  else if (!p.item && (m = sticky(ALL_HO_Y, s, i))) { p.allHo = true; i = ALL_HO_Y.lastIndex; }
  else if ((m = sticky(MOK_Y, s, i))) { p.mok = m[1]; i = MOK_Y.lastIndex; }
  else if ((m = sticky(MOK_ANY_Y, s, i)) && m[1] !== '각') { hold ??= `「${m[1]}목」을 목 번호로 읽지 못했습니다.`; i = MOK_ANY_Y.lastIndex; }
  if ((m = sticky(PART_Y, s, i))) { p.part = m[1]; i = PART_Y.lastIndex; }
  if (sticky(TAIL_UNSURE_Y, s, i)) hold ??= '인용 뒤에 읽지 못한 조문 단위가 남아 인용 전체를 확인하지 못했습니다.';
  return { path: p, end: i, hold, old };
}

const articleLabel = (p) => `제${p.artNo}조${p.artBranch ? `의${p.artBranch}` : ''}`;
function pathLabel(p) {
  return `${articleLabel(p)}${p.title ? `(${p.title})` : ''}${p.paragraph != null ? ` 제${p.paragraph}항` : ''}${p.item ? ` 제${p.item.n}호${p.item.b != null ? `의${p.item.b}` : ''}` : ''}${p.allMok ? ' 각 목' : ''}${p.mok ? ` ${p.mok}목` : ''}${p.part ? ` ${p.part}` : ''}`;
}

/** 「부터 … 까지」의 끝이 시작보다 앞서는가 */
function reversed(a, b) {
  if (a.artNo !== b.artNo || (a.artBranch ?? 0) !== (b.artBranch ?? 0)) return b.artNo < a.artNo;
  if (a.paragraph != null && b.paragraph != null && a.paragraph !== b.paragraph) return b.paragraph < a.paragraph;
  if (a.item && b.item && (a.paragraph ?? null) === (b.paragraph ?? null)) return b.item.n < a.item.n;
  return false;
}

/** 경로들(열거 포함)을 i 부터 읽는다. base 가 있으면(문장 첫 「같은 조」) 그 조에 이어 읽는다 */
function readChain(s, i0, base) {
  let i = i0;
  let paren = '';
  let buchik = false;
  let gapUnsure = false; // 이름과 조 사이에 괄호(약칭 정의·구법 표지 밖) — 직접 인용 자격 없음, 일치도 보류(G4 4차)
  let gapBreak = false; // 이름과 조 사이 줄바꿈 — 차단 자격만 없음(PDF 줄 넘김은 흔하다)
  let m;
  if (!base) {
    if ((m = sticky(GAP_Y, s, i))) {
      paren = m[1] ?? '';
      i = GAP_Y.lastIndex;
      if (m[0].includes('\n') && ART_HEADING_LINE.test(s.slice(i, i + 60))) return { end: i0, paths: [], paren };
      if (m[0].includes('\n')) gapBreak = true;
      if (/^ ?부칙 ?$/.test(paren)) buchik = true;
      else if (paren && !/^ ?이하/.test(paren) && !OLD_PAREN.test(paren)) gapUnsure = true;
    }
    if ((m = sticky(BUCHIK_Y, s, i))) { buchik = true; i = BUCHIK_Y.lastIndex; }
  }
  const paths = [];
  let r = readPath(s, i, base ?? {}, !base);
  if (!r) return { end: i0, paths, paren };
  const old = (Boolean(paren) && !/^ ?이하/.test(paren) && OLD_PAREN.test(paren)) || r.old;
  paths.push({ path: r.path, pos: i, flags: { buchik, old, hold: r.hold, unsure: gapUnsure, inherited: Boolean(base) || gapBreak } });
  i = r.end;
  let last = r.path;
  for (;;) {
    const c = sticky(CONN_Y, s, i);
    if (!c) break;
    let j = CONN_Y.lastIndex;
    let b = last;
    let viaSameRef = false; // 열거 속 「같은 조」「같은 항」 — 물려받은 경로(G4 4차)
    if ((m = sticky(SAME_ART_Y, s, j))) { b = { artNo: last.artNo, artBranch: last.artBranch }; j = SAME_ART_Y.lastIndex; viaSameRef = true; }
    else if ((m = sticky(SAME_HANG_Y, s, j))) { b = { artNo: last.artNo, artBranch: last.artBranch, paragraph: last.paragraph }; j = SAME_HANG_Y.lastIndex; viaSameRef = true; }
    r = readPath(s, j, b, false);
    if (!r) break;
    let hold = r.hold;
    if (/부터/.test(c[0]) && reversed(last, r.path)) {
      hold = '범위의 끝이 시작보다 앞섭니다(역순 범위).';
      paths[paths.length - 1].flags.hold ??= hold;
    }
    paths.push({ path: r.path, pos: j, flags: { buchik, old: old || r.old, hold, unsure: gapUnsure, inherited: Boolean(base) || viaSameRef || gapBreak, rangeEnd: /부터/.test(c[0]) } });
    if (/부터/.test(c[0])) paths[paths.length - 2].flags.rangeStart = true;
    last = r.path;
    i = r.end;
  }
  return { end: i, paths, paren };
}

/** 「같은 법」「동법 시행령」「같은 영」「같은 규칙」 → 가리키는 법령(앞 법령과 종류가 맞을 때만) */
function resolveSame(viaSame, prev) {
  const none = (reason) => ({ kind: 'none', reason });
  if (!prev) return none('「같은 법」이 가리키는 법령이 같은 묶음(제목·인용블록 경계 안)에 없습니다.');
  if (prev.kind === 'unknown') return { kind: 'unknown', name: prev.name };
  if (prev.kind === 'none') return prev;
  const v = viaSame.replace(/\s/g, '').replace(/^동령$/, '동영');
  let sub;
  if (/^(?:같은|동)법(?:률)?$/.test(v)) sub = '';
  else if (/시행령$/.test(v)) sub = '시행령';
  else if (/시행규칙$/.test(v)) sub = '시행규칙';
  else if (/영$/.test(v)) {
    if (prev.sub === '시행령') sub = '시행령';
    else if (!prev.sub && /령$/.test(prev.law)) sub = '';
    else return none('「같은 영」이 가리키는 시행령을 정할 수 없습니다(앞 법령이 시행령이 아님).');
  } else if (prev.sub === '시행규칙') sub = '시행규칙';
  else if (!prev.sub && /규칙$/.test(prev.law)) sub = '';
  else return none('「같은 규칙」이 가리키는 규칙을 정할 수 없습니다(앞 법령이 규칙이 아님).');
  return { kind: 'known', law: prev.law, lawId: prev.lawId, sub, old: prev.old, confident: prev.confident };
}

/**
 * 문서 글 → { cites, unbound }.
 * cite = { label, line, kind: 'check'|'skip'|'unresolved', reason?, law?, lawId?, viaSame?, path }
 * unbound = 법령 이름 없이 쓴 「제N조」(문장 첫 「같은 조」 포함)의 줄 번호(대조하지 않음 — 무엇을 가리키는지 모른다)
 */
export function parseLawCitations(text) {
  // 위치를 바꾸지 않는 정리는 없다 — 줄 번호만 지킨다: CRLF → LF, 전각 숫자 → 반각, 굵게(**) 지움, 줄마다 공백 덩어리 → 한 칸
  const lines = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[０-９（）]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/\*\*/g, ' ')
    .split('\n')
    .map((ln) => ln.replace(/[ \t 　]+/g, ' '));
  // 묶음: 제목 줄·인용블록 경계에서 끊는다(같은 법은 묶음 안에서만 앞 법령을 가리킨다)
  const blocks = [];
  let cur = null;
  lines.forEach((ln, idx) => {
    const quote = /^\s*>/.test(ln);
    const heading = /^\s*#/.test(ln);
    if (!cur || heading || cur.quote !== quote) { cur = { quote, first: idx, lines: [] }; blocks.push(cur); }
    cur.lines.push(quote ? ln.replace(/^\s*>/, ' ') : ln);
  });
  let off = 0;
  for (const b of blocks) { b.s = b.lines.join('\n'); b.off = off; off += b.s.length + 1; }

  // 문서 안 정의 약칭(「노동조합 및 노동관계조정법」(이하 "노조법"이라 한다)) — 목록 이름 바로 뒤의 정의만, 정의한 자리부터 적용.
  // 인용블록 안 정의는 그 블록 안에서만. 목록 이름·「같다」·빈 약칭은 등록하지 않는다. 약칭 30개까지(G4 2차 A2·A9·A14)
  const defs = new Map(); // 열쇠 → { main: [정의…], quote: Map(블록 번호 → [정의…]) } — 정의 = { g: 글 전체 위치, law, lawId, sub, old, alias, unknownName }
  const addDef = (k, bi, quote, def) => {
    if (!defs.has(k)) defs.set(k, { main: [], quote: new Map() });
    const e = defs.get(k);
    if (!quote) e.main.push(def);
    else { if (!e.quote.has(bi)) e.quote.set(bi, []); e.quote.get(bi).push(def); }
  };
  const forms = new Set();
  const re0 = tokenRe([]);
  blocks.forEach((b, bi) => {
    for (const m of b.s.matchAll(re0)) {
      const unkName = m.groups.unk ?? m.groups.lawish;
      if (!m.groups.known && !unkName) continue;
      const end = m.index + m[0].length;
      const d = sticky(DEF_ALIAS_Y, b.s, end);
      if (!d) continue;
      const a = sp(d[1]);
      const k = nameKey(a);
      if (!k || /같다$/.test(a) || GENERIC_ALIAS.test(k)) continue;
      if (LAW_BY_KEY.has(k) && nameKey(LAW_BY_KEY.get(k).law) === k) continue; // 목록 공식 이름은 약칭으로 덮지 않는다
      if (unkName) {
        // 목록 밖 법령에 붙인 약칭 — 목록 약칭과 같은 글자여도 그 자리부터는 목록 법령이 아니다(G4 4차 「합성기관 근무기준법」(이하 "근기법"))
        if (!LAW_LIKE.test(sp(unkName.replace(/^[「『]|[」』]$/g, '')))) continue;
        if (!LAW_BY_KEY.has(k)) { if (!forms.has(a) && forms.size >= MAX_ALIASES) continue; forms.add(a); }
        addDef(k, bi, b.quote, { g: b.off + end, alias: true, unknownName: sp(unkName.replace(/^[「『]|[」』]$/g, '')) });
        continue;
      }
      const hit = LAW_BY_KEY.get(nameKey(m.groups.known));
      if (!hit) continue;
      // 목록 약칭을 같은 법령으로 다시 정의해도 기록한다 — 앞선 재정의를 되돌리는 정의다(G4 5차). 이때는 목록 이름처럼 직접 인용
      const sameAsList = LAW_BY_KEY.get(k)?.law === hit.law;
      if (!LAW_BY_KEY.has(k)) {
        if (!forms.has(a) && forms.size >= MAX_ALIASES) continue;
        forms.add(a);
      }
      // 외국법·개정안·(안)에 붙인 약칭은 그 상태를 물려받는다(G4 3차)
      const foreign = b.s.slice(Math.max(0, m.index - 12), m.index).match(FOREIGN);
      const unknownName = foreign || m.groups.draft ? `${foreign ? `${foreign[1]} ` : ''}${sp(m.groups.known)}${m.groups.draft ? '(안)' : ''}` : null;
      addDef(k, bi, b.quote, { g: b.off + end, law: hit.law, lawId: hit.lawId, sub: m.groups.suf1 || m.groups.suf2 || '', old: Boolean(m.groups.old), alias: !(sameAsList && !unknownName), unknownName });
    }
  });
  const re = tokenRe([...forms]);
  const reBaseY = new RegExp(re0.source, 'y'); // 그 자리에서 무효인 약칭이 「시행령」「영」을 삼키지 않게 약칭 없이 다시 읽는다(G4 3차)
  /** 표기 → 목록 이름(목록이 이긴다) 또는 그 자리에서 유효한 약칭. 정의 앞의 약칭이면 null */
  // 문서가 정한 약칭이 목록 약칭보다 앞선다(G4 4차 — 「노조법」을 공무원노조법으로 정의한 문서). 정의 배열은 위치순 — 이분 탐색(같은 약칭 정의 수만 번에서 제곱 시간, G4 4차 F9)
  const lastBefore = (arr, g) => {
    if (!arr) return null;
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (arr[mid].g < g) lo = mid + 1; else hi = mid; }
    return lo ? arr[lo - 1] : null;
  };
  const lookup = (form, bi, g, noDefs = false) => {
    const k = nameKey(form);
    const e = noDefs ? null : defs.get(k);
    if (e) {
      const a = lastBefore(e.main, g);
      const q = lastBefore(e.quote.get(bi), g);
      const best = a && q ? (a.g > q.g ? a : q) : a ?? q;
      if (best) return best;
    }
    if (LAW_BY_KEY.has(k)) return { ...LAW_BY_KEY.get(k), sub: '', old: false, alias: false };
    return null;
  };

  const cites = [];
  const unbound = [];
  blocks.forEach((b, bi) => {
    const s = b.s;
    // 줄 시작 위치를 한 번 세 두고 이분 탐색(인용마다 앞 글을 다시 세면 한 줄 긴 글에서 제곱 시간)
    const nl = [];
    for (let k = s.indexOf('\n'); k >= 0; k = s.indexOf('\n', k + 1)) nl.push(k);
    const lineAt = (pos) => {
      let lo = 0;
      let hi = nl.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (nl[mid] < pos) lo = mid + 1; else hi = mid; }
      return b.first + 1 + lo;
    };
    let prev = null; // { kind: 'known', law, lawId, sub, old } | { kind: 'unknown', name }
    let lastCite = null; // 문장 첫 「같은 조」가 이을 { target, path, flags, end }
    // direct = 목록 이름(목록 약칭 포함)을 그 조 바로 앞에 쓴 인용. 같은 법·같은 조·문서 약칭·홀로 쓴 시행령으로 물려받은 인용은 차단 자격이 없다(G4 3차)
    const emit = (target, viaSame, { path, pos, flags }, direct) => {
      const line = lineAt(pos);
      const tail = pathLabel(path);
      if (b.quote && target.kind !== 'unknown') {
        const nm = target.law ? `${target.law}${target.sub ? ` ${target.sub}` : ''}` : (viaSame ?? '');
        cites.push({ label: `${nm} ${tail}`.trim(), line, kind: 'skip', reason: '인용블록(판결 인용문 등) — 대조하지 않음', path });
        return;
      }
      if (target.kind === 'none') { cites.push({ label: `${viaSame ?? ''} ${tail}`.trim(), line, kind: 'unresolved', reason: target.reason, path }); return; }
      if (target.kind === 'unknown') {
        cites.push({ label: `${target.name} ${tail}`, line, kind: 'skip', reason: '목록에 없는 이름(사내 규정·행정규칙·다른 법령 등) — 법제처에 묻지 않음', path });
        return;
      }
      const lawName = `${target.law}${target.sub ? ` ${target.sub}` : ''}`;
      const old = target.old || flags.old;
      const label = `${old ? '구 ' : ''}${lawName}${flags.buchik ? ' 부칙' : ''} ${tail}`;
      const row = { label, line, law: lawName, lawId: target.sub ? null : target.lawId, path, ...(viaSame ? { viaSame } : {}) };
      if (old) cites.push({ ...row, kind: 'skip', reason: '구법(개정 전 법령) — 현행판과 대조하지 않음' });
      else if (flags.buchik) cites.push({ ...row, kind: 'skip', reason: '부칙 — 대조하지 않음' });
      else if (flags.hold) cites.push({ ...row, kind: 'unresolved', reason: flags.hold });
      else {
        // direct = 차단 자격, confident = 일치 자격(이름 왼쪽·이름과 조 사이가 수상하면 둘 다 없음)
        const confident = target.confident !== false && !flags.unsure;
        cites.push({
          ...row, kind: 'check', direct: Boolean(direct) && confident && !flags.inherited, confident,
          ...(flags.rangeStart || flags.rangeEnd ? { range: true } : {}),
        });
      }
    };
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) {
      if (!m[0].length) { re.lastIndex++; continue; } // 빈 일치로 제자리를 돌지 않는다(G4 2차 A2)
      let g = m.groups;
      const at = m.index;
      let hit = g.known ? lookup(g.known, bi, b.off + at) : null;
      if (hit?.alias && /^[가-힣]/.test(s.slice(at + m[0].length)) && !AFTER_ALIAS_OK.test(s.slice(at + m[0].length))) continue;
      if (g.known && !hit) {
        // 그 자리에서 무효인 약칭(정의 앞·다른 인용블록의 정의) — 약칭 없이 같은 자리를 다시 읽는다(「시행령」「영」이면 그 규칙대로)
        reBaseY.lastIndex = at;
        const m2 = reBaseY.exec(s);
        if (!m2 || !m2[0].length) continue;
        m = m2;
        g = m.groups;
        hit = g.known ? lookup(g.known, bi, b.off + at) : null;
        if (g.known && !hit) continue;
        re.lastIndex = at + m[0].length;
      }
      const tokenEnd = at + m[0].length;
      let target = null; // 이 토큰 뒤 조문 경로가 가리킬 법령
      let viaSame = null;
      let base = null;
      let direct = false;
      let inherit = null; // 같은 조가 물려받는 구법·부칙 표지
      if (g.known) {
        const foreign = s.slice(Math.max(0, at - 12), at).match(FOREIGN);
        if (foreign || g.draft) target = { kind: 'unknown', name: `${foreign ? `${foreign[1]} ` : ''}${sp(g.known)}${g.draft ? '(안)' : ''}` };
        else if (hit.unknownName) target = { kind: 'unknown', name: hit.unknownName };
        else {
          const pm = sticky(PAREN_Y, s, tokenEnd);
          const parenOld = Boolean(pm) && !/^ ?이하/.test(pm[1]) && OLD_PAREN.test(pm[1]);
          target = { kind: 'known', law: hit.law, lawId: hit.lawId, sub: g.suf1 || g.suf2 || hit.sub || '', old: Boolean(g.old) || Boolean(hit.old) || parenOld, confident: leftOk(s, at) };
          direct = !hit.alias;
        }
        prev = target;
      } else if (g.sameart) {
        // 「같은 조」는 바로 앞 인용의 조 — 그 사이에 이름 없는 「제N조」나 빈 줄이 있으면 무엇인지 모른다(G4 3차)
        if (!lastCite || s.slice(lastCite.end, at).includes('\n\n')) { unbound.push(lineAt(at)); continue; }
        target = lastCite.target;
        inherit = lastCite.flags;
        base = { artNo: lastCite.path.artNo, artBranch: lastCite.path.artBranch };
      } else if (g.same) {
        viaSame = sp(g.same);
        target = resolveSame(viaSame, prev);
        if (target.kind === 'known') prev = target;
      } else if (g.lawish) {
        // 「… 관한 법률」처럼 띄어 쓴 목록 밖 법률(목록 이름이면 앞에서 이름으로 읽혔다). 일반어(「다른 법률」「관련 법률」)는 법령으로 보지 않는다
        const first = g.lawish.split(' ')[0];
        if (LAWISH_GENERIC.test(first)) continue;
        const name = sp(g.lawish);
        if (!ART_AHEAD.test(s.slice(tokenEnd, tokenEnd + 16))) {
          prev = { kind: 'none', reason: `앞에 목록에 없는 법령 이름(「…${name}」)이 있어 「같은 법」이 무엇인지 정하지 못했습니다.` };
          continue;
        }
        target = { kind: 'unknown', name: `…${name}` };
        prev = target;
      } else if (g.unk) {
        const name = sp(g.unk.replace(/^[「『]|[」』]$/g, ''));
        const hasArt = ART_AHEAD.test(s.slice(tokenEnd, tokenEnd + 16));
        if (/^(?:시행령|시행규칙)$/.test(name)) {
          // 홀로 쓴 「시행령」「시행규칙」(「근로기준법 제2조 및 시행령 제2조」)은 바로 앞 법령의 하위법령. 앞 법령이 없으면 정하지 못한다.
          // 바로 앞이 「…법」「…법률」「」」이면 목록에 없는 이름에 붙은 시행령이다(목록 이름이면 이미 이름 토큰으로 읽혔다)
          if (!hasArt) continue;
          viaSame = name;
          if (/(?:법|률|칙|[」』]) ?$/.test(s.slice(Math.max(0, at - 3), at))) target = { kind: 'unknown', name: `(목록에 없는 법령) ${name}` };
          else if (prev?.kind === 'known') { target = { ...prev, sub: name }; prev = target; }
          else if (prev?.kind === 'unknown') target = { kind: 'unknown', name: `${prev.name.replace(/ (?:시행령|시행규칙)$/, '')} ${name}` };
          else target = { kind: 'none', reason: '「시행령」「시행규칙」의 모법을 같은 묶음 안에서 정할 수 없습니다.' };
        } else if (!hasArt) {
          // 조 없이 언급한 목록 밖 법령(「출입국관리법은 …」) — 뒤 「같은 법」이 이것을 가리키게 한다
          // 법령 꼴 끝말(법·법률·령·규칙)일 때만 — 「「해고통지서」」「산정방법」은 앞 법령 자리를 바꾸지 않는다(G4 3차)
          const k = nameKey(name);
          if (LAW_LIKE.test(name) && k.length >= 3 && !GENERIC.test(k) && !GENERIC_END.test(k)) prev = { kind: 'unknown', name };
          continue;
        } else {
          target = { kind: 'unknown', name };
          prev = target;
        }
      } else if (g.bare) {
        unbound.push(lineAt(at));
        lastCite = null;
        continue;
      }
      const r = readChain(s, tokenEnd, base);
      for (const p of r.paths) {
        if (inherit) p.flags = { ...p.flags, old: p.flags.old || inherit.old, buchik: p.flags.buchik || inherit.buchik };
        emit(target, viaSame, p, direct);
      }
      if (r.paths.length && target.kind !== 'none') {
        const lp = r.paths[r.paths.length - 1];
        lastCite = { target, path: lp.path, flags: { old: lp.flags.old || Boolean(inherit?.old), buchik: lp.flags.buchik || Boolean(inherit?.buchik) }, end: r.end };
      }
      if (r.paths.length && target.kind === 'known' && r.paths[0].flags.old) prev = { ...target, old: true };
      re.lastIndex = Math.max(re.lastIndex, r.end);
    }
  });
  return { cites, unbound };
}

// ── 2. 판정 ─────────────────────────────────────────────

const CIRCLED = new Map();
for (let i = 0; i < 20; i++) CIRCLED.set(String.fromCodePoint(0x2460 + i), i + 1);
for (let i = 0; i < 15; i++) CIRCLED.set(String.fromCodePoint(0x3251 + i), i + 21);
for (let i = 0; i < 15; i++) CIRCLED.set(String.fromCodePoint(0x32b1 + i), i + 36);
const hangNo = (v) => {
  const s = String(v ?? '').trim();
  if (CIRCLED.has(s[0])) return CIRCLED.get(s[0]);
  const m = s.match(/^\(?(\d+)\)?$/);
  return m ? Number(m[1]) : null;
};
/** 호 번호 — 「3의2.」 또는 호번호 「3.」 + 호가지번호 칸 「2」(G4 2차) */
const hoNo = (x) => {
  const m = String(x?.호번호 ?? '').trim().match(/^(\d+)(?:\s*의\s*(\d+))?\s*\.?$/);
  if (!m) return null;
  const extra = Number(x?.호가지번호);
  const b2 = Number.isInteger(extra) && extra > 0 ? extra : null;
  if (m[2] && b2 != null && Number(m[2]) !== b2) return null; // 「1의2.」 + 호가지번호 「3」 — 서로 어긋난 응답(G4 3차)
  return { n: Number(m[1]), b: m[2] ? Number(m[2]) : b2 };
};
const mokNo = (v) => String(v ?? '').trim().match(new RegExp(`^([${MOK_SET}])`))?.[1] ?? null;
// 「제20조 내지 제22조 삭제」「제20조부터 제22조까지 삭제」 — 범위 삭제(그 범위의 조는 단위가 없을 수 있다)
const RANGE_DELETED = /^제\s*(\d+)\s*조(?:\s*의\s*\d+)?\s*(?:부터|내지|~|～)\s*제\s*(\d+)\s*조(?:\s*의\s*\d+)?\s*(?:까지)?\s*\(?\s*삭\s*제/;
const CIRCLED_RE = /[①-⑳㉑-㉟㊱-㊿]/;
// 「삭제」만 남은 항·호·목(번호 표지·개정일 꺾쇠는 허용) — 「삭제한 자료는…」 같은 살아 있는 문장은 아니다
const ONLY_DELETED = /^\s*(?:[^\s가-힣]{1,4}\s*|\d+(?:\s*의\s*\d+)?\.\s*|[가-하]\.\s*)?\(?\s*삭\s*제\s*\)?\s*(?:<[^>]*>|\[[^\]]*\]|\([^)]*\))?\s*$/;
// 단일 조의 정형 삭제 표지 — 「제23조 삭제 <2007.4.11> <종전 …>」처럼 꺾쇠·대괄호 주석은 여럿 붙을 수 있다(G4 3차)
const DELETED_ART = /^제\s*\d+\s*조(?:\s*의\s*\d+)?\s*(?:\([^)]*\))?\s*\(?\s*삭\s*제\s*\)?(?:\s*(?:<[^>]*>|\[[^\]]*\]))*\s*$/;
// 참고자료 안 기준일 뒤 시행일(대상 목록을 다 못 읽었을 수 있다) — 이런 단위·범위에서는 차단하지 않는다
const FUTURE_RE = /\[\s*시행일\s*:?\s*(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})/g;
const hasFuture = (u, ymd) => {
  const eff = String(u?.조문시행일자 ?? '').replace(/\D/g, '');
  if (/^\d{8}$/.test(eff) && eff > ymd) return true;
  for (const m of strOf(u?.조문참고자료).matchAll(FUTURE_RE)) if (`${m[1]}${m[2].padStart(2, '0')}${m[3].padStart(2, '0')}` > ymd) return true;
  return false;
};
const alive = (v) => { const t = strOf(v).trim(); return Boolean(t) && !ONLY_DELETED.test(t); };
const ART_HEAD = /^제\s*\d+\s*조(?:\s*의\s*\d+)?\s*(?:\([^)]*\))?/;

/**
 * 판 본문(법제처 「법령」 칸) → Map(「제N조(의M)」 → 조문단위).
 * 조문이 하나도 없거나, 조문여부·조문번호를 읽지 못한 단위가 있으면 null(응답이 온전하지 않음 — 부존재를 말할 수 없다, G4 2차 A3)
 */
export function articleUnits(law) {
  const out = new Map();
  for (const j of asList(law?.조문?.조문단위)) {
    if (!isObj(j) || j.조문여부 == null) return null;
    if (j.조문여부 !== '조문') continue;
    const no = Number(j.조문번호);
    if (!Number.isInteger(no) || no <= 0) return null;
    const br = j.조문가지번호 && Number(j.조문가지번호) > 0 ? Number(j.조문가지번호) : null;
    const key = `제${no}조${br ? `의${br}` : ''}`;
    if (out.has(key)) (out.dups ??= new Set()).add(key);
    out.set(key, j);
  }
  return out.size ? out : null;
}

/**
 * 조문참고자료 「[시행일: 2027.1.1] 제116조제1항제2호, 제60조제1항 및 제2항」 — 기준일 뒤에 시행되는 부분.
 * 「및」「ㆍ」로 나눈 뒤쪽 조각은 앞 조·항을 물려받는다. 「부터 … 까지」 범위는 그 조 전체로 본다(G4 2차 A4)
 */
function laterParts(unit, ymd) {
  const out = [];
  out.unsure = false; // 기준일 뒤 시행 목록을 다 읽지 못했다(대상 없음·모르는 꼴) — 이 조에서는 차단하지 않는다(G4 3차)
  for (const m of strOf(unit.조문참고자료).matchAll(/\[\s*시행일\s*:?\s*(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*\]\s*([^[]*)/g)) {
    const d = `${m[1]}${m[2].padStart(2, '0')}${m[3].padStart(2, '0')}`;
    if (d <= ymd) continue;
    let art = null;
    let p = null;
    let n = 0;
    for (const piece of m[4].replace(/\s/g, '').split(/,|ㆍ|·|및|그리고/)) {
      if (!piece) continue;
      const q = piece.match(/^(?:제(\d+)조(?:의(\d+))?)?(?:제(\d+)항)?(?:제(\d+)호(?:의(\d+))?)?/);
      if (q[1]) { art = `제${q[1]}조${q[2] ? `의${q[2]}` : ''}`; p = null; }
      if (!art || !q[0]) { out.unsure = true; continue; } // 「같은 조 제2항」·조 없이 시작한 목록 등 모르는 꼴
      if (/부터|까지|내지|~|∼|～/.test(piece)) { out.push({ art, p: null, i: null, ib: null }); n++; continue; }
      if (q[0].length !== piece.length) out.unsure = true; // 읽고 남은 글이 있다
      if (q[3]) p = Number(q[3]);
      out.push({ art, p: q[3] || q[4] ? p : null, i: q[4] ? Number(q[4]) : null, ib: q[5] ? Number(q[5]) : null });
      n++;
    }
    if (!n) out.unsure = true;
  }
  return out;
}
/** 기준일 뒤 시행 표지가 있는데 그 대상 목록을 다 읽지 못했나(조 전체가 뒤에 시행되는 조문시행일자는 judgeInner 가 먼저 본다) */
const futureUnsure = (unit, ymd) => hasFuture(unit, ymd) && laterParts(unit, ymd).unsure;
const overlaps = (x, c) =>
  x.art === articleLabel(c) &&
  (x.p == null || c.paragraph == null || x.p === c.paragraph) &&
  (x.i == null || c.item == null || (x.i === c.item.n && (x.ib ?? null) === (c.item.b ?? null)));
/** 한 단위 글의 문장 수(번호 표지 뒤 「…다.」 끝) */
const sentences = (t) => (String(t).match(/다\s*\.(?=\s|$)/g) ?? []).length;

const NO = (verdict, note) => ({ verdict, ...(note ? { note } : {}) });

/**
 * 조문 단위 Map + 인용 경로 + 기준일(YYYYMMDD) → { verdict, note?, articleTitle? }
 * 차단은 정형 증거만(G4 3차): 범위 삭제·기준일 뒤 시행일이 걸린 단위·번호가 겹친 응답·본문이 빈 부모에서는 차단하지 않고 「확인 못 함」.
 */
/** 판 전체에서 기준일 뒤 시행 표지가 가리키는 조 → 그 표지를 가진 단위들. 표지(시행일)별로 대상 글을 나눠 읽는다(G4 5차) */
const FUTURE_IDX = new WeakMap();
function futureTargets(units, ymd) {
  let byDay = FUTURE_IDX.get(units);
  if (!byDay) FUTURE_IDX.set(units, (byDay = new Map()));
  if (byDay.has(ymd)) return byDay.get(ymd);
  const idx = new Map();
  for (const u of units.values()) {
    const ref = strOf(u?.조문참고자료);
    const marks = [...ref.matchAll(FUTURE_RE)];
    marks.forEach((m, i) => {
      if (`${m[1]}${m[2].padStart(2, '0')}${m[3].padStart(2, '0')}` <= ymd) return;
      const seg = ref.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : ref.length).replace(/\s/g, '');
      for (const t of seg.matchAll(/제(\d+)조(?:의(\d+))?/g)) {
        const key = `제${t[1]}조${t[2] ? `의${t[2]}` : ''}`;
        if (!idx.has(key)) idx.set(key, []);
        idx.get(key).push(u);
      }
    });
  }
  byDay.set(ymd, idx);
  return idx;
}

export function judgeUnit(units, path, ymd) {
  if (units.dups?.has(articleLabel(path))) return NO('확인 못 함', '같은 조 번호가 두 번 온 응답입니다(응답 불완전).');
  const unit = units.get(articleLabel(path));
  if (!unit) {
    const label = articleLabel(path);
    for (const u of units.values()) {
      const r = strOf(u.조문내용).trim().match(RANGE_DELETED);
      if (r && Number(r[1]) <= path.artNo && path.artNo <= Number(r[2])) return NO('확인 못 함', `「${sp(r[0])}」 범위 삭제에 드는 것으로 보이나, 범위 표기만으로는 차단하지 않습니다.`);
      if (hasFuture(u, ymd) && strOf(u.조문참고자료).replace(/\s/g, '').includes(label)) return NO('확인 못 함', '기준일 뒤 시행 목록에 이 조가 있습니다.');
    }
    return NO('조문 없음');
  }
  const r = judgeInner(unit, path, ymd);
  const decisive = BLOCKING.has(r.verdict) || r.verdict === '일치';
  if (decisive && futureUnsure(unit, ymd)) return { ...r, verdict: '확인 못 함', note: `이 조에 기준일 뒤 시행되는 부분이 있어 「${r.verdict}」로 확정하지 않습니다.` };
  // 다른 조의 참고자료에 이 조를 가리키는 기준일 뒤 시행 표지가 있으면 확정하지 않는다(G4 4차)
  if (decisive && futureTargets(units, ymd).get(articleLabel(path))?.some((u) => u !== unit)) {
    return { ...r, verdict: '확인 못 함', note: `다른 조의 참고자료에 이 조의 기준일 뒤 시행 표지가 있어 「${r.verdict}」로 확정하지 않습니다.` };
  }
  return r;
}

function judgeInner(unit, path, ymd) {
  const articleTitle = String(unit.조문제목 ?? '');
  const res = (verdict, note) => ({ ...NO(verdict, note), ...(articleTitle ? { articleTitle } : {}) });
  // 시행일 먼저 — 기준일 뒤에 시행(삭제 포함)되는 부분은 그날의 효력을 확정하지 못한다
  const eff = String(unit.조문시행일자 ?? '').replace(/\D/g, '');
  if (/^\d{8}$/.test(eff) && eff > ymd) return res('확인 못 함', '이 조문은 기준일 뒤에 시행됩니다(조문시행일자).');
  if (laterParts(unit, ymd).some((x) => overlaps(x, path))) return res('확인 못 함', '기준일 뒤에 시행되는 부분입니다(조문참고자료의 시행일).');

  const body = strOf(unit.조문내용).trim();
  const hs = asList(unit.항).filter(isObj);
  // 삭제는 항 없이 본문이 단일 조 삭제 표지뿐일 때만(조 제목 「삭제」·「제5조(삭제)」 머리 뒤에 항이 있으면 아니다, G4 2차 A5·3차)
  if (!hs.length && DELETED_ART.test(body)) {
    const dm = body.match(/^제\s*(\d+)\s*조(?:\s*의\s*(\d+))?/);
    if (Number(dm[1]) !== path.artNo || (dm[2] != null ? Number(dm[2]) : null) !== (path.artBranch ?? null)) return res('확인 못 함', `삭제 표지의 조 번호(「${sp(dm[0])}」)가 응답 단위 번호와 다릅니다(응답 불완전).`);
    if (asList(unit.호).some((x) => isObj(x) && alive(x.호내용))) return res('확인 못 함', '조는 삭제로 표시됐지만 살아 있는 호가 딸려 있습니다(응답 불완전).');
    return res('삭제된 조문');
  }
  if (RANGE_DELETED.test(body)) return res('확인 못 함', '범위 삭제 표기라 차단하지 않습니다.');
  const rest = body.replace(ART_HEAD, '').trim();
  if (!rest && !hs.length && !asList(unit.호).length) return res('확인 못 함', articleTitle.trim() === '삭제' ? '조 제목만 「삭제」이고 본문이 비어 있습니다(응답 불완전).' : '조문 내용이 비어 있습니다(응답 불완전).');

  const numbered = hs.filter((h) => hangNo(h.항번호) != null);
  if (new Set(numbered.map((h) => hangNo(h.항번호))).size !== numbered.length) return res('확인 못 함', '항 번호가 겹친 응답입니다(응답 불완전).');
  const unnumbered = hs.length - numbered.length;
  let node = unit;
  let own = body;
  let hoList = null;

  if (path.paragraph != null) {
    if (path.paragraph <= 0) return res('항 없음');
    // 항 배열 없이 조문내용에 ①② 가 통째로 든 응답 — 구조를 받지 못했다
    if (!hs.length && CIRCLED_RE.test(body)) return res('확인 못 함', '이 조문의 항 구조를 받지 못했습니다(응답 불완전).');
    const h = numbered.find((x) => hangNo(x.항번호) === path.paragraph);
    if (!h) {
      if (unnumbered && (numbered.length || hs.length >= 2)) return res('확인 못 함', '항 번호를 읽지 못한 항이 있습니다(응답 불완전).');
      if (!numbered.length && path.paragraph === 1) return res('확인 못 함', '항 번호가 없는 조문에 제1항을 붙였습니다.');
      return res('항 없음');
    }
    own = strOf(h.항내용).trim();
    if (!own) return res('확인 못 함', '항 내용이 비어 있습니다(응답 불완전).');
    if (ONLY_DELETED.test(own)) return asList(h.호).some((x) => isObj(x) && alive(x.호내용)) ? res('확인 못 함', '항은 삭제로 표시됐지만 살아 있는 호가 딸려 있습니다(응답 불완전).') : res('삭제된 항');
    node = h;
    hoList = asList(h.호);
  } else if (path.item) {
    if (numbered.length || hs.length >= 2) return res('확인 못 함', '항 없이 호만 인용했습니다 — 여러 항 가운데 어느 항의 호인지 정할 수 없습니다.');
    hoList = [...hs.flatMap((h) => asList(h.호)), ...asList(unit.호)];
  } else if (!body && !hs.length) return res('확인 못 함', '조문 내용이 비어 있습니다(응답 불완전).');

  if (path.item) {
    if (path.item.n <= 0) return res('호 없음');
    const items = hoList.filter(isObj).map((x) => ({ x, no: hoNo(x) }));
    if (!items.length) return /각\s*호/.test(own) ? res('확인 못 함', '이 단위의 호 구조를 받지 못했습니다.') : res('호 없음');
    if (items.some((y) => !y.no)) return res('확인 못 함', '호 번호를 읽지 못했습니다.');
    if (new Set(items.map((y) => `${y.no.n}/${y.no.b ?? ''}`)).size !== items.length) return res('확인 못 함', '호 번호가 겹친 응답입니다(응답 불완전).');
    const hit = items.find((y) => y.no.n === path.item.n && (y.no.b ?? null) === (path.item.b ?? null));
    if (!hit) return res('호 없음');
    own = strOf(hit.x.호내용).trim();
    if (!own) return res('확인 못 함', '호 내용이 비어 있습니다(응답 불완전).');
    if (ONLY_DELETED.test(own)) return asList(hit.x.목).some((x) => isObj(x) && alive(x.목내용)) ? res('확인 못 함', '호는 삭제로 표시됐지만 살아 있는 목이 딸려 있습니다(응답 불완전).') : res('삭제된 호');
    node = hit.x;
  }

  if (path.mok) {
    if (!path.item) return res('확인 못 함', '호 없이 목만 인용했습니다.');
    const moks = asList(node.목).filter(isObj);
    if (!moks.length) return res('확인 못 함', '이 호의 목 구조를 받지 못했습니다.');
    const mk = moks.map((x) => mokNo(x.목번호));
    if (mk.some((v) => !v)) return res('확인 못 함', '목 번호를 읽지 못한 목이 있습니다(응답 불완전).');
    if (new Set(mk).size !== mk.length) return res('확인 못 함', '목 번호가 겹친 응답입니다(응답 불완전).');
    const hit = moks.find((x) => mokNo(x.목번호) === path.mok);
    if (!hit) return res('목 없음');
    own = strOf(hit.목내용).trim();
    if (!own) return res('확인 못 함', '목 내용이 비어 있습니다(응답 불완전).');
    if (ONLY_DELETED.test(own)) return res('삭제된 목');
  }

  if (path.allHo && !(path.paragraph != null ? asList(node.호) : [...hs.flatMap((h) => asList(h.호)), ...asList(unit.호)]).filter(isObj).length) return res('확인 못 함', '이 단위의 호 구조를 받지 못해 「각 호」를 확인하지 못했습니다.');
  if (path.allMok && !asList(node.목).filter((x) => isObj(x) && mokNo(x.목번호) && strOf(x.목내용).trim()).length) return res('확인 못 함', '이 호의 목 구조를 받지 못해 「각 목」을 확인하지 못했습니다.');
  // 단서·본문·전단·후단은 인용한 단위 자체의 글로만 확인한다(자식 호의 「다만」으로 부모 항의 단서를 인정하지 않는다). 못 하면 보류(G4 2차 A6)
  // 「다만,」 꼴만 단서로 본다 — 「“다만”이라는 용어」 같은 인용 낱말은 아니다(G4 3차)
  if ((path.part === '단서' || path.part === '본문') && !/(?:^|[.\s])다만\s*,/.test(own)) {
    return res('확인 못 함', `인용한 단위의 글에서 「다만,」 단서를 찾지 못해 ${path.part}을 확인하지 못했습니다(「그러나」 등 다른 꼴일 수 있어 차단하지 않습니다).`);
  }
  if ((path.part === '전단' || path.part === '후단') && sentences(own) < 2) return res('확인 못 함', `인용한 단위의 글이 두 문장으로 나뉘지 않아 ${path.part}을 확인하지 못했습니다.`);
  if (path.title) {
    const head = body.match(/^제\s*(\d+)\s*조(?:\s*의\s*(\d+))?\s*\(([^)]*)\)/);
    const headOk = head && Number(head[1]) === path.artNo && (head[2] != null ? Number(head[2]) : null) === (path.artBranch ?? null);
    const t = articleTitle.trim() || (headOk ? head[3].trim() : '');
    if (!t) return res('확인 못 함', '법제처 응답에서 조 제목을 찾지 못해 인용한 제목을 확인하지 못했습니다.');
    if (nameKey(path.title) !== nameKey(t)) return res('제목 다름', `법제처 조 제목은 「${t}」입니다.`);
  }
  return res('일치');
}

export const BLOCKING = new Set(['조문 없음', '삭제된 조문', '항 없음', '삭제된 항', '호 없음', '삭제된 호', '목 없음', '삭제된 목']);
export const REVIEW = new Set(['확인 못 함', '제목 다름']);
