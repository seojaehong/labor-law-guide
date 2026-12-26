// 퇴고 — 공개 규범 검사(결정론). 한글 맞춤법(문화체육관광부 고시 제2017-12호)
//   · spacing = 제5장 띄어쓰기(제41~45항) · punct = 부록 「문장 부호」 · comma = 연결어미 뒤 쉼표(규정이 아니라 업무 문서 관행)
// 규칙은 공개 규범이라 코드에 둔다(비공개 팩이 아니다). 정규식은 파이썬 re 문법으로 쓰고 check.mjs 의 toJsSource 로 옮긴다.
// ★ 규정이 둘 다 허용하는 것(단위 명사·보조 용언·단음절 연속·고유 명사·이히, 절 사이·접속 부사 뒤 쉼표)은 넣지 않았다.
// ★ 모델을 부르지 않는다. 문서 글은 이 함수 밖으로 나가지 않는다.
// ★ 시간은 글 길이에 비례해야 한다(261124 G4) — 긴 한 줄·긴 공백 덩어리·닫히지 않는 따옴표·쉼표가 촘촘한 긴 낱말에서
//   되짚기가 제곱으로 늘지 않게, 파이썬 원본과 같은 판정을 내는 선형 식으로 쓴다(퍼즈로 파이썬 원본과 대조).
import { execAll, toJsSource } from './check.mjs';
import { tableRows, integerRangeCommas } from './table-boundaries.mjs';

// 파이썬 str.isspace 와 같은 공백(모두 BMP)
const WS = new Set([0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x1c, 0x1d, 0x1e, 0x1f, 0x85, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000].map((c) => String.fromCharCode(c)));
for (let c = 0x2000; c <= 0x200a; c++) WS.add(String.fromCharCode(c));
function strip(s) {
  let a = 0;
  let b = s.length;
  while (a < b && WS.has(s[a])) a++;
  while (b > a && WS.has(s[b - 1])) b--;
  return s.slice(a, b);
}
const leadWs = (s) => {
  let a = 0;
  while (a < s.length && WS.has(s[a])) a++;
  return a;
};
const isHi = (c) => c >= 0xd800 && c <= 0xdbff;
const isLo = (c) => c >= 0xdc00 && c <= 0xdfff;
const stepAt = (s, i) => (isHi(s.charCodeAt(i)) && isLo(s.charCodeAt(i + 1)) ? 2 : 1);
const cpLen = (s) => [...s].length;
/** UTF-16 위치 i 에서 n 코드포인트 앞·뒤 */
function cpBack(s, i, n) {
  while (i > 0 && n > 0) {
    i -= i > 1 && isLo(s.charCodeAt(i - 1)) && isHi(s.charCodeAt(i - 2)) ? 2 : 1;
    n--;
  }
  return i;
}
function cpFwd(s, i, n) {
  while (i < s.length && n > 0) { i += stepAt(s, i); n--; }
  return i;
}
/** 끝 코드포인트(서로게이트 쌍이면 둘 다) */
const lastCp = (s) => (s.length > 1 && isLo(s.charCodeAt(s.length - 1)) && isHi(s.charCodeAt(s.length - 2)) ? s.slice(-2) : s.slice(-1));

// UTF-16 위치 → 1부터 세는 코드포인트 칸. 줄마다 한 번만 표를 만든다(서로게이트가 없는 줄은 위치 + 1).
// 걸림마다 줄 처음부터 다시 세면 긴 한 줄에서 걸림 수 × 줄 길이가 된다(10만 자 한 줄 30초, 261124 G4)
let colLine = null;
let colTable = null;
function colOf(s, i) {
  if (colLine !== s) {
    colLine = s;
    colTable = null;
    if (/[\uD800-\uDFFF]/.test(s)) {
      colTable = new Uint32Array(s.length + 1);
      let k = 0;
      for (let j = 0; j < s.length; j++) {
        colTable[j] = k;
        if (stepAt(s, j) === 2) colTable[++j] = k;
        k++;
      }
      colTable[s.length] = k;
    }
  }
  return (colTable ? colTable[i] : i) + 1;
}
/** 파이썬 line[a-before : b+after].strip() (코드포인트 기준) */
const around = (s, start, end, before, after) => strip(s.slice(cpBack(s, start, before), cpFwd(s, end, after)));

const rx = (src) => new RegExp(toJsSource(src), 'gu');

// ── 띄어쓰기(제5장) — [식, 사유, 등급, 근거]
// 의존 명사 「수」가 관형형 어미 뒤에 붙은 것 — 실무 빈발 어형만 열거한다(앞에 한글이 와도 잡는다: 「확인할수」)
// 「등」으로 끝나는 한 낱말 — 가운뎃점 뒤 토큰이 통째로 이 낱말이면 열거 뒤 「등」으로 보지 않는다(「경고·해고등」은 계속 잡는다)
// (261203 말뭉치 붙임/띄움 집계로 보탬: 성평·손·발·형광·연·완·풀)
const DEUNG_WORDS = ['갈', '평', '차', '균', '동', '대', '열', '우', '고', '초', '중', '전', '부', '불평', '가로', '신호', '강', '반', '급', '월', '양성평', '남녀평', '성평', '손', '발', '형광', '연', '완', '풀', '하', '콧', '멱', '꼴', '꼽', '등', '등등'];
// 두 글자 이상 앞말 + 갈등·평등·신호등·폭등 = 합성어(노사갈등·임금평등·물가폭등). 앞말이 한 글자면 보지 않는다 — 「고갈등」「수평등」은 열거다
// (261204 쉼표 측정으로 보탬: 하등·콧등·멱등·꼴등·꼽등·등등·…강등(부당강등·직급강등). 「…차등」은 「자동차등」과 부딪혀 넣지 않았다)
const DEUNG_COMPOUND = '[가-힣]{2,}(?:갈|평|신호|폭|강)';
const DEUNG_END = '(?=[\\s,.이은을과와]|$)';
const DEUNG_EXCLUDE = `(?:${DEUNG_WORDS.join('|')}|${DEUNG_COMPOUND})등${DEUNG_END}`;
// 받침 ㅆ 음절(했·었·였·갔·났…) + 겠 — 이 뒤 「는데」는 과거·추측 어미다
const PAST = Array.from({ length: 399 }, (_, i) => String.fromCharCode(0xac00 + i * 28 + 20)).join('') + '겠';
// 받침 ㄴ·ㄹ 음절(한·된·본·할·될) — 관형형 어미 자리
const JONG = (j) => Array.from({ length: 399 }, (_, i) => String.fromCharCode(0xac00 + i * 28 + j)).join('');
const ADN_NL = JONG(4) + JONG(8);
// 「…바」로 끝나는 명사(261204 교정 말뭉치·사건 문서 측정) — 알바·와인바·올바르다·딸바·샐바·프로틴바·단백질바·스칸바·스콘바·리얼바
const BA_NOUN = '와인|프로틴|단백질|스칸|스콘|리얼|(?<![가-힣])[알올딸샐]';
// 「지」 앞 받침 ㄴ 음절 — 어미(는지·인지·든지)·부사(왠지·어쩐지·어떤지)·대명 어미(뭔지·건지·그런지·누군지·어딘지·아닌지)·명사(질문지·단지·챌린지·레인지·세먼지)를 이루는 글자는 뺀다(261204 측정)
const JI_SYL = [...JONG(4)].filter((c) => !'는인뭔왠건런단문렌린먼딘군닌든쩐떤'.includes(c)).join('');
// 기간 표현 — 「한 번」은 횟수라 넣지 않는다(같은지 한 번 더)
const JI_TIME = '(?:\\d|[한두세네몇] ?(?:달|해|시간|주)|일주일|며칠|수[년개일주]|[일이삼사오] ?년|오래|얼마|꽤|벌써|이미|한참|반년|약 ?\\d|거의)';
// 제48항 호칭 「씨」 — 세 음절 「…씨」 명사·상표(교정 말뭉치에서 붙여 쓴 채 남은 것)와 알파벳 이름 음절 약어(케이에프씨·아이티씨)를 뺀다(261204 측정)
// 「…글씨·…솜씨」 합성어(빨간글씨·요리솜씨)도 뺀다. 약어 음절에 「앤」(&, 케이앤씨)을 넣는다
const SSI_NOUN = '이상해|스테이|셀퓨전|복숭아|채송화|봉숭아|나팔꽃|민들레|소나무|해바라|아보카|[가-힣]{2}[글솜]';
const SSI_LETTER = '에이|비|디|이|에프|지|에이치|아이|제이|케이|엘|엠|엔|오|피|큐|알|에스|티|유|브이|더블유|엑스|와이|앤';
const SSI_END = '(?=[는가를의와도만]|에게|한테|께|,|\\.|\\s|\\)|$)';
// 제42항 나머지 의존 명사 — 관형형으로 굳은 꼴 뒤만 본다(명사 뒤면 조사: 예전만큼·반대로·사건뿐). 끝 = 낱말 끝이거나 조사(261204 측정)
const DEP_N = [...JONG(4)].filter((c) => c !== '는').join('');
const DEP_END = (pp) => `(?=${pp ? `[${pp}]|` : ''}[^가-힣]|$)`;
const SU = ['할','될', '볼', '올', '갈', '줄', '쓸', '들', '살', '알', '낼', '설', '있을', '없을', '받을', '만들', '내릴', '오를', '나올', '들어갈', '해낼'];
export const SPACING_RULES = [
  ['[가-힣]및(?=\\s)|(?<=\\s)및[가-힣]', '「및」은 띄어 쓴다(이사장 및 이사들)', 'A', '제45항'],
  ['수\\s+밖에', '「수밖에」는 붙여 쓴다 — 「밖에」가 조사다', 'A', '제41항'],
  // 「주 4.5일제 70%」의 「제」는 접두사가 아니다 — 앞에 한글이 오면 보지 않는다
  ['(?<![가-힣])제\\s+\\d', '순서를 나타내는 「제-」는 붙여 쓴다(제1항·제2조)', 'A', '제43항 다만'],
  [`(?:${SU.join('|')})수(?=\\s|[가는도도를의])`, '의존 명사 「수」는 띄어 쓴다(할 수 있다)', 'A', '제42항'],
  ['(?:하는|되는|있는|없는|같은|다른|이런|그런|저런)것(?=[\\s으이은을과와로도만])', '의존 명사 「것」은 띄어 쓴다(아는 것이 힘이다)', 'A', '제42항'],
  // 「데」 뒤에 조사 「에·가」가 붙으면 의존 명사다(어미 「-는데」 뒤에는 오지 않는다). 「데를」은 교정 말뭉치에서 근거가 약해 뺐고, 「쓸데없다」는 한 낱말
  [`(?<![${PAST}])(?:는|은|던|[할갈볼올살될줄알팔])데(?=에|가)`, '의존 명사 「데」(곳·일·경우)는 띄어 쓴다(이 일을 하는 데에 사흘이 걸렸다)', 'B', '제42항'],
  [`[가-힣]·(?!${DEUNG_EXCLUDE})[가-힣]+등${DEUNG_END}`,'열거 뒤의 「등」은 띄어 쓴다(책상, 걸상 등이 있다)', 'B', '제45항'],
  // 쉼표 열거는 쉼표가 두 번 이상일 때만 — 쉼표 한 번은 절 뒤에 법령 정의어(준법감시인등·피해근로자등)가 오는 경우가 대부분이다(261204 사건 문서 측정, 대장 #31)
  [`[가-힣]+, [가-힣]+, (?!${DEUNG_EXCLUDE})[가-힣]+등${DEUNG_END}`,'열거 뒤의 「등」은 띄어 쓴다(책상, 걸상 등이 있다)', 'B', '제45항'],
  ['(?<=\\d)(?:억|만)(?=\\d)', '수는 「만」 단위로 띄어 쓴다(12억 3456만 7898)', 'B', '제44항'],
  // 의존 명사 「바」 — 연결 어미 「-는바」(검토한바, …)와는 뒤를 보고 가른다: 조사가 붙거나 「있다·없다」가 오면 의존 명사다.
  // 「바가지」는 명사(한바가지), 「…바」 명사(알바·와인바)는 BA_NOUN 으로 뺀다
  [`(?:는|던|[${ADN_NL}])(?<!${BA_NOUN})바(?=와|를|가(?!지)|에|이다|이며|입니다|대로| ?있| ?없)`, '의존 명사 「바」는 띄어 쓴다(앞서 본 바와 같이·체결한 바 있다)', 'B', '제42항'],
  // 의존 명사 「지」(시간 경과) — 어미 「-ㄴ지」(했는지·가능한지)와는 뒤에 기간 표현이 오는지로 가른다. 두 음절 이상 낱말만 본다(간지·본지·산지).
  // 유원지·라운지·기안지(명사), 가능한지·같은지·있으신지(형용사·있다 뒤 어미)는 뺀다. 「지도」는 「개선 지도」와 부딪혀 「지가」만 더한다
  [`(?<=[가-힣])[${JI_SYL}](?<!유원|라운|가능한|기안|으신|같은)지(?=가? ${JI_TIME})`, '의존 명사 「지」(동안)는 띄어 쓴다(그를 만난 지 3년이 지났다)', 'B', '제42항'],
  // 호칭 「씨」 — 세 음절 이름(홍길동씨)과 가명(A씨·○○씨)만 본다. 한 음절 성(김씨)은 성씨를 가리키는 접미사 「-씨」와 갈리지 않아 보지 않는다
  [`(?<![가-힣A-Za-z○])(?:(?!(?:${SSI_NOUN})씨)(?!(?:${SSI_LETTER})+씨)[가-힣]{3}|[A-Z]|○{1,3})씨${SSI_END}`, '호칭 「씨」는 띄어 쓴다(홍길동 씨·A 씨)', 'B', '제48항'],
  [`(?<=[가-힣])(?:는|던|을|은|한|된|[할될볼줄])만큼${DEP_END('이은도의')}`, '의존 명사 「만큼」은 관형형 뒤에서 띄어 쓴다(노력한 만큼·먹을 만큼)', 'B', '제42항'],
  // 「무한대로」·「그런대로」는 한 낱말
  [`(?<=[가-힣])(?:는|던|은|된|(?<!무)한|드린)대로${DEP_END('의라')}`, '의존 명사 「대로」는 관형형 뒤에서 띄어 쓴다(시키는 대로·말씀드린 대로)', 'B', '제42항'],
  // 「일뿐」은 파일·메일·휴일 같은 명사와 겹쳐 「것일뿐」만 본다
  [`(?:(?<=[가-힣])을|[할될]|것일)뿐${DEP_END('만이인')}`, '의존 명사 「뿐」은 관형형 뒤에서 띄어 쓴다(했을 뿐·할 뿐이다)', 'B', '제42항'],
  // 「…듯하다」는 보조 용언이라 붙여 써도 된다(제47항). 불현듯·그럴듯은 한 낱말, 「언듯」은 「언뜻」의 잘못이라 뺀다
  // 받침 ㄴ·ㄹ 뒤는 동사 줄기 + 어미 「-듯(이)」(쳇바퀴 돌듯이·감싸안듯)와 갈리지 않아 「듯이」는 「-는·-던」 뒤만 본다
  [`(?:(?<=[가-힣])(?:는|던)듯(?=이|[^가-힣]|$)|[${DEP_N}${JONG(8)}](?<!불현|그럴|언|안)듯(?=[^가-힣]|$))`, '의존 명사 「듯」은 관형형 뒤에서 띄어 쓴다(화가 난 듯 보였다)', 'B', '제42항'],
  // 「…채」는 이름(○은채·○민채)과 겹쳐 굳은 꼴만 본다
  [`(?:않은|아니한|못한|있는|없는|(?<=[가-힣]{2})[한된])채(?=로|[\\s,.]|$)`, '의존 명사 「채」는 띄어 쓴다(동의하지 않은 채)', 'B', '제42항'],
  // 「…척하다」는 보조 용언이라 붙여 써도 된다(제47항). 친척·진척·친인척·인척은 명사
  [`(?<=[가-힣])(?:는|던|[${DEP_N.replace(/[친진]/g, '')}])(?<!친인)척(?=[을이도]|[\\s,.]|$)`, '의존 명사 「척」은 띄어 쓴다(모른 척을 했다)', 'B', '제42항'],
  [`(?<=[가-힣])때문(?=[에이])`, '의존 명사 「때문」은 띄어 쓴다(그것 때문에)', 'B', '제42항'],
  // 혼자서는 낱말이 될 수 없는 조사가 띄어져 있으면 잡는다(직원 에게·위원회 에서). 보다(해 보다)·밖에(문 밖에)·마저(부사)는 같은 꼴의 다른 말이라 뺀다(261204 측정)
  ['(?<=[가-힣]) (?:에서는|에서|에게는|에게서|에게|한테|께서는|께서|으로서|으로써|으로|로서|로써|에는|부터|까지|조차|처럼)(?=[\\s,.)]|$)', '조사는 앞말에 붙여 쓴다(직원에게·위원회에서)', 'B', '제41항'],
];
const SPACING_SKIP = ['#', '|', '---', '[관련', '[질의'];

// ── 표기(261204) — 한글 맞춤법 본문·표준어가 한 꼴만 인정하는 낱말. checks 에 'spell' 을 적어야만 돈다.
// 국립국어원 교정 말뭉치(EC 170만 쌍)에서 교정자가 고친 비율이 높고 교정문에 거의 남지 않은 꼴만 넣었다.
// 같은 꼴의 다른 말(하지 않되·부지 안을·녹음으로서·점유율·갈려·올려)은 측정으로 뺐다. 진술을 따옴표 없이 옮긴 글도 있어 B 만 낸다.
// 「치 → 지」는 「하」 앞 받침이 ㄱ·ㄷ·ㅂ·ㅅ 일 때만(넉넉지·명확지). 그 밖(간편치·필요치)은 「치」가 맞다
const SPELL_CHI = JONG(1) + JONG(7) + JONG(17) + JONG(19);
const W_END = '(?=[\\s,.?!)]|$)';
export const SPELL_RULES = [
  ['됬|됀', '「됬·됀」은 없는 꼴이다 — 「됐(되었)·된」으로 쓴다', 'B', '제35항 붙임 2'],
  [`되(?:요${W_END}|서(?=[\\s,.]|는|도|$)|야(?=[\\s,.]|지|만|겠|$))`, '「되어」의 준말은 「돼」다 — 돼요·돼서·돼야', 'B', '제35항 붙임 2'],
  ['돼(?=는|면|고(?![가-힣])|어(?![가-힣])|게(?![가-힣])|기(?![가-힣]))', '「되-」 뒤에 「-어」가 오지 않으면 「되」다 — 되는·되면·되고', 'B', '제35항 붙임 2'],
  ['뵈(?:요|서)(?![가-힣])', '「뵈어」의 준말은 「봬」다 — 봬요·봬서', 'B', '제35항 붙임 2'],
  // 「-지 않되」(연결 어미 「-되」)는 맞다 — 「되」는 보지 않는다
  ['(?<!지 ?)않(?= ?[돼해했한할하])', '부정 부사는 「안」이다(안 돼·안 했다) — 「않-」은 「-지 않다」에만 쓴다', 'B', '표준국어대사전(안·않다)'],
  // 명사 + 으로서(녹음으로서·그림으로서)는 자격이라 맞다 — 「-함·-됨·-았음」 꼴만 본다
  [`(?:함|됨|[${PAST}않받없]음)으로서`, '수단·까닭은 「-(으)로써」다(개정함으로써) — 「-(으)로서」는 자격', 'B', '제57항'],
  ['몇 ?일(?=[이을은에간동째만도]|[^가-힣]|$)', '「며칠」로 쓴다(몇 일·몇일은 없는 꼴)', 'B', '제27항 붙임 2'],
  ['금새', '「금시에」의 준말은 「금세」다', 'B', '표준국어대사전'],
  ['웬지', '「왜인지」의 준말은 「왠지」다', 'B', '표준국어대사전'],
  ['왠(?=일|만한|만큼|만하|걸)', '「어찌 된·어떠한」은 「웬」이다(웬일·웬만한)', 'B', '표준국어대사전'],
  ['어떻해|어떡게', '「어떡해(어떻게 해)」·「어떻게」로 쓴다', 'B', '표준국어대사전'],
  [`[할줄갈볼올될]께(?=요|${W_END.slice(3)}`, '어미 「-(으)ㄹ게」는 예사소리로 적는다(할게요)', 'B', '제53항'],
  ['역활', '「역할」로 쓴다', 'B', '표준국어대사전'],
  ['희안', '「희한」으로 쓴다', 'B', '표준국어대사전'],
  ['오랫만', '「오랜만」으로 쓴다(오래간만의 준말)', 'B', '표준국어대사전'],
  ['(?:일일|깨끗|곰곰|틈틈|번번|겹겹|느긋|따뜻|버젓|깊숙)히|솔직이(?![가-힣])', '부사 끝 「-이·-히」를 가려 쓴다(일일이·깨끗이·틈틈이·솔직히)', 'B', '제51항'],
  ['설겆이', '「설거지」로 쓴다', 'B', '표준어 규정'],
  ['바램(?=[이을은과]|[\\s,.]|$)', '「바라다」의 명사형은 「바람」이다', 'B', '표준국어대사전'],
  ['내노라', '「내로라」로 쓴다(내로라하는)', 'B', '표준국어대사전'],
  ['어의 ?없', '「어이없다」로 쓴다', 'B', '표준국어대사전'],
  ['들어났|들어나(?=[다고는서지])', '「드러나다」로 쓴다(본뜻에서 멀어진 말은 소리대로)', 'B', '제15항 붙임 1'],
  // 갈려·올려는 「갈리다·올리다」와 겹쳐 뺀다
  ['[할볼줄될]려(?:고|면|는)', '어미는 「-려고·-려면」이다(하려고·보려면)', 'B', '표준국어대사전(-려고)'],
  ['[있없했됐겠]슴', '「-슴」은 없는 꼴이다 — 명사형은 「-음」(있음), 맺음은 「-습니다」', 'B', '표준국어대사전'],
  ['제작년', '「재작년」으로 쓴다', 'B', '표준국어대사전'],
  ['댓가|갯수|촛점', '두 음절 한자어는 여섯 낱말(곳간·셋방·숫자·찻간·툇간·횟수) 말고는 사이시옷을 적지 않는다(대가·개수·초점)', 'B', '제30항'],
  ['뒷(?:처리|편|풀이)|윗(?:층|쪽)', '거센소리·된소리 앞에는 사이시옷을 적지 않는다(뒤처리·뒤풀이·위층)', 'B', '제30항'],
  ['안밖', '「안팎」으로 쓴다(ㅎ 소리가 덧나는 말)', 'B', '제31항'],
  ['서슴치', '기본형은 「서슴다」다 — 서슴지', 'B', '표준국어대사전'],
  ['삼가해', '기본형은 「삼가다」다 — 삼가 주십시오', 'B', '표준국어대사전'],
  ['염두해', '「염두에 두다」로 쓴다(「염두하다」는 없는 말)', 'B', '표준국어대사전'],
  ['되뇌이', '기본형은 「되뇌다」다 — 되뇌며', 'B', '표준국어대사전'],
  [`[${SPELL_CHI}]치(?= ?않)`, '「하」 앞 받침이 ㄱ·ㄷ·ㅂ·ㅅ 이면 「하」가 아주 준다 — 명확지·넉넉지·익숙지', 'B', '제40항 붙임 2'],
  ['(?:할인|출산|증가|감소|비|환|백분|이자|규|선|운|분배)률|(?:이직|퇴직|합격|출석|참석|취업|실업|성장|입학|사망|발생|진학|가입|적중|달성|경쟁|정확|응답|재직|이용)율', '모음·ㄴ 받침 뒤는 「율」, 그 밖은 「률」이다(할인율·이직률)', 'B', '제11항 붙임 1 다만'],
];

// ── 평이한 말(261220, 다음 판 261223) — 이중 피동과 겹친 말. checks 에 'plain' 을 적어야만 돈다. 「만들어지다·이루어지다·밝혀지다·알려지다」는 맞는 말이라 없다.
// ★ 정밀도가 먼저다 — 뜻이 둘인 낱말(약 藥/約 · 사전 辭典/事前 · 매 枚/每)은 다른 뜻이 문법으로 성립하지 않는 꼴에서만 잡는다. 놓침은 둔다.
//   식이 후보를 찾고, 다섯째 칸의 함수가 걸림 앞뒤(고정 길이 창)를 보아 사유를 주거나 버린다(null).
//   사유는 걸린 말로만 짓는다(닫혀졌 → 닫혔, 「대략」과 「안팎」) — 원문에 없는 말이나 다른 동사의 예를 권하지 않는다.
// ★ 「기간 + 동안」 꼴은 넣지 않는다 — 판결문에도 흔한 표현이라 알림이 소음이 된다.
const HAN = (ch) => ch >= '가' && ch <= '힣';
const jong = (ch) => (HAN(ch) ? (ch.charCodeAt(0) - 0xac00) % 28 : 0); // 받침 번호(없으면 0, ㄴ 4 · ㄹ 8 · ㅂ 17 · ㅆ 20)
const addJong = (s, j) => s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + j); // 받침 없는 끝 음절에 받침을 붙인다
const josa = (word, withJong, without) => (jong(word.slice(-1)) ? withJong : without);

// 이중 피동 — 피동사 어간(보이-·닫히-) 뒤 「-어지다」. 고칠 말은 걸린 활용에 맞춘다
const PASSIVE = { 보여: '보이', 잊혀: '잊히', 쓰여: '쓰이', 쓰이어: '쓰이', 놓여: '놓이', 나뉘어: '나뉘', 읽혀: '읽히', 닫혀: '닫히', 묶여: '묶이', 바뀌어: '바뀌', 모여: '모이', 담겨: '담기', 잡혀: '잡히', 찢겨: '찢기', 꺾여: '꺾이' };
const PASSIVE_TAIL = '(?:지[는고며면지다던기거]|진(?!행)|졌|집니다|져|질(?![가-힣])|질(?=(?:지(?:도|는|를|가|에)?|까(?:요|봐)?|수록)(?![가-힣])))';
/** 「-어」 꼴 어간 + 「지-」 활용 → 피동사 하나의 활용. connective = 놓여·되어, base = 놓이·되 */
function singlePassive(connective, base, tail) {
  if (tail === '져') return connective;
  if (tail === '졌') return addJong(connective, 20);
  if (tail === '진') return addJong(base, 4);
  if (tail === '질') return addJong(base, 8);
  if (tail === '집니다') return `${addJong(base, 17)}니다`;
  return base + tail.slice(1);
}
// 보이다·읽히다·잡히다·쓰이다는 사동사이기도 하다 — 「…에게 보여졌다」는 사동사의 피동일 수 있어, 바로 앞에 여격이 있으면 보지 않는다
const CAUSATIVE_TOO = new Set(['보여', '읽혀', '잡혀', '쓰여', '쓰이어']);
const DATIVE_WIN = 20;
const DATIVE = /(?:에게|한테|(?<!함)께)[는도만]?\s/u;
const passiveReason = (word, connective, base) => `이중 피동 — 「${base}다」의 활용 꼴로 쓴다(${word} → ${singlePassive(connective, base, word.slice(connective.length))})`;

// 걸림 바로 앞 낱말 — 창 길이를 고정해 긴 한 줄에서도 걸림마다 같은 값만 든다
const PREV_WIN = 14;
function prevWord(s, idx) {
  let b = idx;
  const floor = Math.max(0, idx - PREV_WIN);
  while (b > floor && WS.has(s[b - 1])) b--;
  let a = b;
  while (a > floor && !WS.has(s[a - 1])) a--;
  return { word: s.slice(a, b) };
}
// 관형사(닫힌 부류) — 뒤에 오는 말은 명사다. 한 음절 관형사(이·그·저·새·각·한·두 …)는 음절 수로 따로 거른다
const DETERMINERS = new Set(['이런', '그런', '저런', '어떤', '무슨', '어느', '다른', '모든', '여러', '아무', '온갖', '이러한', '그러한', '저러한']);
const hangulOnly = (w) => [...w].every(HAN);
/**
 * 앞말이 뒤 낱말을 어떻게 맞는가 —
 *   head 절 머리(앞말 없음·문장 부호·목록 표지 뒤) / det 관형사(뒤 낱말은 명사) / obj 목적격 「를」 / word 그 밖의 낱말
 */
function prevKind(s, idx) {
  const { word } = prevWord(s, idx);
  if (!word) return 'head';
  const last = word.slice(-1);
  if (!HAN(last)) {
    // 영문·숫자로 끝나거나 한글 낱말에 닫는 괄호가 붙은 것은 낱말이다(2024 · A동 · 인원(외부)). 그 밖의 부호(, . : - ※ 여는 괄호 · 「1)」)는 절 머리
    if (/[0-9A-Za-z%]/u.test(last)) return 'word';
    return /[)\]」』”’]/u.test(last) && [...word].some(HAN) ? 'word' : 'head';
  }
  if (hangulOnly(word) && (word.length === 1 || DETERMINERS.has(word))) return 'det';
  if (last === '를' && HAN(word.slice(-2, -1)) && !jong(word.slice(-2, -1))) return 'obj';
  return 'word';
}
/** 조사로 끝난 낱말인가 — 조사는 앞 음절의 받침에 맞아야 한다(직원이·회사가·휴관을·해고를). 와/과·도·만·의는 명사 끝과 꼴이 같아 보지 않는다(백과·제도) */
function afterParticle(word) {
  if (!hangulOnly(word) || word.length < 2) return false;
  const last = word.slice(-1);
  const pen = jong(word.slice(-2, -1));
  if (last === '을' || last === '이') return pen > 0;
  if (last === '를' || last === '가') return pen === 0;
  // 「-은·-는」은 관형형과 꼴이 같다 — 받침 뒤 「는」(먹는)·두 음절(받은·쓰는)·「-하는·-되는·-받은」은 뺀다
  if (last === '는') return pen === 0 && word.length >= 3 && !/[하되]는$/u.test(word);
  if (last === '은') return pen > 0 && word.length >= 3 && !word.endsWith('받은');
  if (last === '에' || last === '께') return true;
  if (last === '로') return pen === 0 || pen === 8;
  return /(?:에서|에게|까지|부터)$/u.test(word) && word.length >= 3;
}
/** 관형형일 수 있는 꼴인가 — 끝 음절 받침이 ㄴ·ㄹ(받은·먹는·구입한·복용할). 조사 「은·는·을·를」로 볼 수 있는 여러 음절 낱말(시간은·참석자는)은 뺀다 */
function adnominalShaped(word) {
  const last = word.slice(-1);
  const j = jong(last);
  if (j !== 4 && j !== 8) return false;
  return !(afterParticle(word) && (last !== '을' || word.length >= 3));
}

// 「약 … 정도」 — 꼬리 뒤는 낱말 끝이거나 받침에 맞는 조사·서술격이어야 한다(「내외과」「내외부」「정도검사」는 한 낱말)
const APPROX_COPULA = '이다|입니다|이며|이고|였다|였습니다|였고|였으며|였음|이었다|이었습니다|이었고|이었으며|이었음|임';
const approxCopula = new RegExp(`^(?:${APPROX_COPULA})(?![가-힣])`, 'u');
const approxEndOpen = new RegExp(`^(?:[가는를로의에도만씩]|${APPROX_COPULA})?(?![가-힣])`, 'u'); // 정도·내외
const approxEndClosed = new RegExp(`^(?:[이은을의에도만씩]|으로|${APPROX_COPULA})?(?![가-힣])`, 'u'); // 가량·쯤·안팎
const APPROX_UNIT = '개월|시간|명|건|일|년|분|원|%|회'; // 약품을 세는 단위(개·알·정·포·병·봉·캡슐·주)는 없다
const approxParts = new RegExp(`^(약|대략)\\s?[\\d.,]{1,40}(\\s?)(${APPROX_UNIT})(\\s?)(정도|가량|쯤|내외|안팎)$`, 'u');
const AFTER_WIN = 8;
function approxReason(h) {
  const m = approxParts.exec(h.m0);
  if (!m) return null;
  const [, head, gapUnit, unit, gapTail, tail] = m;
  // 「약 5 일정도」 — 띄어 쓴 수 뒤에 붙은 「일정도」는 「일정 + 도」일 수 있다
  if (tail === '정도' && gapUnit && !gapTail) return null;
  const after = h.s.slice(h.idx + h.m0.length, h.idx + h.m0.length + AFTER_WIN);
  if (!(jong(tail.slice(-1)) ? approxEndClosed : approxEndOpen).test(after)) return null;
  if (head === '약') {
    // 약(藥)이 설 수 있는 자리를 뺀다 — 관형사 뒤는 늘 명사다. 그 밖의 낱말 뒤(받은 약·감기 약·식후에 약)는
    // 사람을 세거나(명), 수량이 서술어이고(… 정도이다) 앞말이 관형형 꼴이 아닐 때만 어림의 「약」으로 본다. 절 머리와 목적어(-를) 뒤는 그대로 본다
    const kind = prevKind(h.s, h.idx);
    if (kind === 'det') return null;
    if (kind === 'word' && unit !== '명' && (!approxCopula.test(after) || adnominalShaped(prevWord(h.s, h.idx).word))) return null;
  }
  return `「${head}」과 「${tail}」${josa(tail, '은', '는')} 뜻이 겹친다 — 「${head}」을 빼거나 「${tail}」${josa(tail, '을', '를')} 뺀다`;
}

// 「매 … 마다」 — 띄어 쓴 「매」 앞이 수(3 매·한 매·여러 매)면 장수를 세는 단위다
const COUNT_WORD = /^(?:[0-9]+|[한두세네석넉서너몇열수]|다섯|여섯|일곱|여덟|아홉|스무|여러|수?[일이삼사오육칠팔구십백천]{1,6}|열[한두세네])$/u;
const everyParts = /^매(\s?)(주|월|년|일|달|회|분기|시간|학기|끼)/u;
const EVERY_SPACED = new Set(['분기', '학기']); // 「매 분기」는 띄어 쓴다(매주·매월·매년·매일·매달·매회·매시간·매끼는 한 낱말)
const EVERY_NATIVE = { 년: '해', 일: '날' }; // 「마다」 앞에서는 「해마다·날마다」
function everyReason(h) {
  const m = everyParts.exec(h.m0);
  if (!m) return null;
  if (m[1] && COUNT_WORD.test(prevWord(h.s, h.idx).word)) return null;
  return `「매」와 「마다」는 뜻이 겹친다 — 「매${EVERY_SPACED.has(m[2]) ? ' ' : ''}${m[2]}」 또는 「${EVERY_NATIVE[m[2]] ?? m[2]}마다」로 쓴다`;
}

// 「미리·사전에 + 예-」 — 용언 꼴만 본다. 활용은 낱말 끝까지 확인한다(예약할인·예상한도·예고해지·예상하중은 명사)
const FORE_VERB = '(?:(?:하(?:다|고|며|면|여|지|기|는|게|자|던|도록|거나|려고|려면|므로|고자|면서|지만|여야|여서|세요|십시오)|한(?:다(?:고|는|면)?)?|할|합니다|해(?:서|야|도|요)?'
  + '|되(?:다|고|며|면|어|지|기|는|게|던|도록|거나|므로|어야|어서)|된(?:다(?:고|는|면)?)?|될|됩니다|돼(?:서|야|도)?)(?![가-힣])'
  + '|(?:하였|했|되었|됐)[가-힣]{1,4}(?![가-힣])|[함됨](?=[.;)]|\\s?$))';
// 「사전에」가 「미리」인 자리 — 절 머리이거나 조사로 끝난 말 뒤(휴관을 사전에·관리자는 사전에). 맨 명사·관형어 뒤의 「사전」은 책이다(용어 사전에·그 사전에)
function foreReason(h) {
  const head = h.m0.startsWith('미리') ? '미리' : '사전에';
  if (head === '사전에' && prevKind(h.s, h.idx) !== 'head' && !afterParticle(prevWord(h.s, h.idx).word)) return null;
  return `「${h.m0.slice(-2)}」에 미리라는 뜻이 있다 — 「${head}」를 뺀다`;
}

// [식, 사유(기본), 등급, 근거, 걸림 → 사유 | null]
export const PLAIN_RULES = [
  [`되어${PASSIVE_TAIL}`, '이중 피동 — 「되다」의 활용 꼴로 쓴다', 'B', '이중 피동', (h) => passiveReason(h.m0, '되어', '되')],
  // 앞에 한글이 붙으면 다른 동사다(내보여졌다 = 「내보이다」의 피동)
  [`(?<![가-힣])(?:${Object.keys(PASSIVE).join('|')})${PASSIVE_TAIL}`, '이중 피동 — 피동사에 「-어지다」를 또 붙였다', 'B', '이중 피동', (h) => {
    const connective = Object.keys(PASSIVE).find((k) => h.m0.startsWith(k));
    if (!connective) return null;
    if (CAUSATIVE_TOO.has(connective) && DATIVE.test(h.s.slice(Math.max(0, h.idx - DATIVE_WIN), h.idx))) return null;
    return passiveReason(h.m0, connective, PASSIVE[connective]);
  }],
  // 수량에는 단위가 있어야 한다 — 맨 숫자 뒤 「정도」는 알약을 세는 「정 + 도」일 수 있다. 천 단위 쉼표·소수는 수로 읽는다
  [`(?<![가-힣])(?:약|대략)\\s?(?:\\d{1,3}(?:,\\d{3}){1,5}|\\d{1,12})(?:\\.\\d{1,6})?\\s?(?:${APPROX_UNIT})\\s?(?:정도|가량|쯤|내외|안팎)`, '어림을 나타내는 말이 겹쳤다 — 하나만 쓴다', 'B', '겹친 말', approxReason],
  // 「마다」 뒤는 낱말 끝이어야 한다(마다하지 않고)
  ['(?<![가-힣\\d])매\\s?(?:주|월|년|일|달|회|분기|시간|학기|끼)\\s?마다(?![가-힣])', '「매」와 「마다」는 하나만 쓴다', 'B', '겹친 말', everyReason],
  [`(?<![가-힣])(?:미리|사전에)\\s(?:예고|예방|예약|예상|예측)(?=${FORE_VERB})`, '「예-」에 미리라는 뜻이 있다', 'B', '겹친 말', foreReason],
];

// ── 문장 부호(부록) — 따옴표 안을 글자로 채운 줄에 보는 것
// Require peers on both sides of the first comma to avoid splitting a noun phrase.
const PARALLEL_NOUNS = [
  '(?:주의|경고|견책|감봉|감급|정직|강등|해임|파면|해고)',
  ...['비', '료', '금', '수당'].map(suffix => `[가-힣]{1,8}${suffix}`),
];
export const PUNCT_RULES = [
  ...PARALLEL_NOUNS.map(noun => [
    `(?<![가-힣])${noun}[ \\t]+${noun}(?=,[ \\t]*${noun},[ \\t]*${noun}(?![가-힣]))`,
    '첫 두 항목이 별개라면 사이에 쉼표를 넣는다', 'B', '§4 (1) 열거',
  ]),
  [',\\s*(?:……|…|\\.\\.\\.)', '줄임표 앞에 쉼표를 쓰지 않는다', 'A', '§4 (1) 다만 (나)'],
  // 파이썬 원본은 \s+, — 공백 덩어리 첫 칸에서만 시작해도 걸림은 같다(덩어리 중간에서 시작하는 걸림은 첫 칸 걸림에 앞선다).
  // 덩어리 칸마다 끝까지 훑는 되짚기(덩어리 길이의 제곱)를 없앤다
  ['(?<!\\s)\\s+,', '쉼표 앞을 띄우지 않는다 — 쉼표는 앞말에 붙여 쓴다', 'A', '§4 띄어쓰기'],
  ['[가-힣A-Za-z0-9)\\]]\\s+\\.(?:\\s|$)', '마침표 앞을 띄우지 않는다', 'A', '§1 띄어쓰기'],
  // 「성명 ( )」처럼 일부러 비워 둔 칸(괄호 안이 빈칸뿐)은 보지 않는다(261219 답변서 측정)
  ['\\((?!\\s*\\))\\s|(?<=[^\\s(])\\s+\\)', '괄호는 안쪽을 띄우지 않는다', 'A', '§10 띄어쓰기'],
  [',,|、', '쉼표를 겹쳐 쓰거나 일본식 모점을 쓰지 않는다', 'A', '§4'],
  ['[가-힣]\\s+:', '쌍점은 앞말에 붙여 쓴다', 'A', '§6 띄어쓰기'],
  [',\\s*(?:그리고|및)\\s', '열거 끝의 「그리고·및」 앞에는 쉼표를 쓰지 않는 것이 자연스럽다(기능 중복)', 'B', '§4 (1) 해설'],
  // 「2,680시간」 같은 자릿수 구분 쉼표는 대상이 아니다 — 양쪽이 한 자리일 때만
  ['(?<!\\d)\\d,\\d(?!\\d)', '이웃하는 수를 나타내는 쉼표 뒤는 띄운다(5, 6세기)', 'B', '§4 (3)'],
  ['\\.\\.\\.(?!\\.)', '줄임표는 「……」로 쓴다(마침표 세 개가 아니다)', 'B', '§21'],
  ['[가-힣]ㆍ[가-힣][^,\\n]{0,20},\\s*[가-힣]{1,10}ㆍ', '한 열거 안에서 가운뎃점과 쉼표를 섞으면 층위가 흐려진다', 'B', '§5 (1)'],
  // 조문 표제(제52조 (징계))·증거 표기(갑 제1호증 (근로계약서))는 관행이라 보지 않는다. 빈 칸(성명 ( ))도 보지 않는다(261219 답변서 측정)
  ['[가-힣](?<!제\\s?\\d{1,4}\\s?조)(?<!호증)\\s+\\((?!주|註|\\s*\\))', '괄호는 앞말에 붙여 쓴다(조문 표제·증거 표기는 보지 않는다)', 'B', '§10 띄어쓰기'],
];
// 따옴표의 띄어쓰기는 원문 그대로 본다(채우면 경계 안쪽 공백까지 사라진다)
export const PUNCT_RAW_RULES = [
  ['“\\s', '여는 큰따옴표는 뒷말에 붙여 쓴다', 'A', '§8 띄어쓰기'],
  ['\\s”', '닫는 큰따옴표는 앞말에 붙여 쓴다', 'A', '§8 띄어쓰기'],
  ['‘\\s', '여는 작은따옴표는 뒷말에 붙여 쓴다', 'A', '§9 띄어쓰기'],
  // 「’24. 10.」 처럼 연도를 줄여 적는 어포스트로피(같은 U+2019)는 닫는 따옴표가 아니다
  ['\\s’(?!\\d)', '닫는 작은따옴표는 앞말에 붙여 쓴다', 'A', '§9 띄어쓰기'],
];
const PUNCT_SKIP = ['#', '|', '---', '>', '[관련', '[질의'];

// ── 연결어미 뒤 쉼표 — 「~고, ~며, ~경우,」 꼴. 규정이 아니라 업무 문서 관행이다(맞춤법은 연결어미 뒤 쉼표를 막지 않는다).
// 인용(“ ” ‘ ’ 「 」 " ") 안·> 줄·# 제목·「이상과 같이,」 줄은 둔다. 표(|) 줄과 [관련 …] 줄은 본다(파이썬 원본과 같다)
// 끝말(고·며·경우 …) — 파이썬 원본의 (?:…)$ 와 같다(끝이 이 중 하나로 끝나면)
const COMMA_ENDS = ['고', '며', '으며', '이며', '하며', '으나', '이나', '하나', '였으나', '였고', '하였고', '으므로', '므로', '이므로', '하므로', '경우', '지만', '는데', '은데', '인데',
  '어서', '아서', '여서', '하여', '되어', '라도', '더라도', '하면', '으면', '이면', '다면', '였다면', '면서', '으면서', '대하여', '관하여', '비추어', '따라', '보면',
  '다만', '또한', '한편', '그러나', '따라서', '반면', '특히', '이어', '그리고', '나아가', '아울러', '이후', '뒤', '때',
  '이상', '있어', '없어', '아니나', '기보다', '않아', '하되', '으되'];
// 「경고, 견책」처럼 「고」로 끝나는 명사는 어미로 보지 않는다
const COMMA_NOUN_GO = ['경고', '해고', '사고', '보고', '참고', '신고', '광고', '재고', '최고', '원고', '피고', '창고', '권고', '공고', '등고', '마감고', '잔고', '노고', '탈고'];
// 어절 전체가 이 낱말일 때만 명사다 — 앞에 글자가 붙으면 「생기고·남기고·맡기고·옮기고」처럼 동사 활용이 대부분이다
const COMMA_NOUN_GO_WHOLE = ['기고', '투고', '제고'];
// 위 명사와 끝이 같아도 동사 활용이면 어미다 — 「살피고」(살피다)·「살펴보고」「알아보고」(-아/-어 + 보다)
const COMMA_VERB_GO = [
  ['피고', ['살']],
  ['보고', ['아', '어', '여', '해', '펴', '봐', '와', '워', '춰', '려', '켜', '져', '쳐', '혀', '겨', '셔', '돼', '줘']],
];
const isVerbGo = (w) => COMMA_VERB_GO.some(([noun, stems]) => {
  if (!w.endsWith(noun) || w.length <= noun.length) return false;
  return stems.includes(lastCp(w.slice(0, -noun.length)));
});
// 그림(![)·HTML 주석(<<)·참고 자료 표시 줄은 본문이 아니다
const COMMA_SKIP = ['>', '#', '<<', '![', '[참고 매뉴얼]'];
const COMMA_RULE = { reason: '연결어미 뒤 쉼표는 뺀다(쉼표가 꼭 필요한 곳이 아니면)', basis: '연결어미 뒤 쉼표' };

const compiled = {
  spacing: SPACING_RULES.map(([re, reason, grade, basis]) => ({ rx: rx(re), reason, grade, basis })),
  plain: PLAIN_RULES.map(([re, reason, grade, basis, fix]) => ({ rx: rx(re), reason, grade, basis, fix })),
  spell: SPELL_RULES.map(([re, reason, grade, basis]) => ({ rx: rx(re), reason, grade, basis })),
  punct: PUNCT_RULES.map(([re, reason, grade, basis]) => ({ rx: rx(re), reason, grade, basis })),
  punctRaw: PUNCT_RAW_RULES.map(([re, reason, grade, basis]) => ({ rx: rx(re), reason, grade, basis })),
  // 파이썬 원본은 (\S+?),(?=[ \t]|$) — 걸림은 늘 낱말(공백 덩어리 사이) 첫 칸에서 시작한다(낱말 중간에서 시작하는 걸림이 있으면
  // 같은 쉼표까지 가는 첫 칸 걸림이 먼저다). 첫 칸에서만 시작해 낱말 칸마다 끝까지 훑는 되짚기를 없앤다
  commaCand: rx('(?<!\\S)(\\S+?),(?=[ \\t]|$)'),
  hangulEnd: /^[가-힣]$/u,
  digitEnd: new RegExp(`^${toJsSource('[\\d)]')}$`, 'u'),
};
const COMMA_A = { grade: 'A', ...COMMA_RULE };
const COMMA_B = { grade: 'B', ...COMMA_RULE };
// 법률 서면(genre legal)은 문장이 길어 연결어미 뒤 쉼표가 읽기를 돕는 곳이 많다 — 관행 지적이라 B(문맥 확인)로 낸다(261219 답변서 측정)
const COMMA_LEGAL = { grade: 'B', reason: '연결어미 뒤 쉼표는 꼭 필요한 곳이 아니면 뺀다 — 긴 법률 문장에서 읽기를 돕는 쉼표는 둔다', basis: COMMA_RULE.basis };

// 인용 가리기 — 파이썬 re.sub(r'“[^”]*”|…', 같은 길이 공백, line) 과 같다. 여는 부호마다 닫는 부호까지 정규식이 훑으면
// 닫히지 않는 여는 부호가 많은 줄에서 제곱이 된다(따옴표 5만 개 194초) → 닫는 부호의 마지막 위치를 먼저 구해 한 번만 훑는다
const SPACING_QUOTES = [['“', '”']];
const COMMA_QUOTES = [['“', '”'], ['‘', '’'], ['「', '」'], ['"', '"']];
// 여닫는 부호가 다른 쌍(「」·“”)은 겹쳐 쓸 수 있다 — 「…「노조법」…」은 바깥 쌍까지 가린다(261204 #5).
// 짝은 줄마다 스택으로 한 번 구한다(선형). 짝 없는 여는 부호는 종전처럼 처음 나오는 닫는 부호까지 가린다
function nestMatch(line, o, c) {
  const m = new Map();
  const st = [];
  for (let k = 0; k < line.length; k++) {
    if (line[k] === o) st.push(k);
    else if (line[k] === c && st.length) m.set(st.pop(), k);
  }
  return m;
}
function blankQuotes(line, pairs, contractions) {
  const last = new Map(pairs.map(([o, c]) => [o, { c, at: line.lastIndexOf(c), nest: o !== c && line.includes(o) ? nestMatch(line, o, c) : null }]));
  let out = '';
  let from = 0;
  let i = 0;
  while (i < line.length) {
    const q = last.get(line[i]);
    if (q && q.at > i) {
      const j = q.nest?.get(i) ?? line.indexOf(q.c, i + 1);
      const length = cpLen(line.slice(i, j + 1));
      out += line.slice(from, i) + ' '.repeat(length);
      if (contractions && length !== j + 1 - i) contractions.push({ end: out.length, delta: j + 1 - out.length });
      i = j + 1;
      from = i;
    } else i++;
  }
  return from ? out + line.slice(from) : line;
}

// 파이썬 str.splitlines 의 줄 나눔(CR 은 앞에서 LF 로 맞춘다)
const SPLITLINES = /[\n\v\f\x1c-\x1e\x85\u2028\u2029]/;

/** checks 를 비우면 도는 검사(종전 셋 — 발송 게이트·퇴고 체험 화면이 기대는 기본값) */
export const NORM_CHECKS = ['spacing', 'punct', 'comma'];
/** Optional checks run only when explicitly requested. */
export const NORM_OPT_CHECKS = ['listEnd', 'abbrev', 'spell', 'plain'];
/** 받는 검사 이름 전부(입력 검사용) */
export const NORM_CHECKS_ALL = [...NORM_CHECKS, ...NORM_OPT_CHECKS];
export const NORM_CAP = 500;

/** 따옴표 안을 「가」로 채운다(부호는 남긴다) — punct_check.strip_quoted 와 같다 */
function fillQuoted(line) {
  let out = '';
  let dq = false;
  let sq = false;
  for (const ch of line) {
    if (ch === '“') dq = true;
    else if (ch === '”') dq = false;
    else if (ch === '‘') sq = true;
    else if (ch === '’') sq = false;
    else { out += dq || sq ? '가' : ch; continue; }
    out += ch;
  }
  return out;
}

// 걸림은 먼저 가볍게 적어 두고(줄·위치·규칙), 상한 안에 든 것만 칸·문맥을 만든다
const raw = (line, s, m, r, before, after, lead = 0) => ({ line, s, idx: m.index, m0: m[0], r, before, after, lead });
const materialize = (h) => ({
  line: h.line,
  col: h.col ?? colOf(h.s, h.idx) + h.lead,
  len: cpLen(h.m0),
  grade: h.r.grade,
  word: h.m0,
  reason: h.r.reason,
  basis: h.r.basis,
  ctx: around(h.s, h.idx, h.idx + h.m0.length, h.before, h.after),
  ...(h.lineBreak ? { lineBreak: true } : {}),
});

// ── 쪽 너비로 끊긴 글(wrapped, 261219) — PDF 에서 뽑은 글은 문장 중간에서 줄이 바뀐다. 문단 안의 줄을 빈칸 하나로 이어 보되,
// 원문에 그 자리 빈칸이 있었는지는 알 수 없다(「서면\n으로」·「제\n81조」). 그래서 이은 자리를 덮는 걸림은 확신하지 않는다 —
// 등급을 B(문맥 확인)로 낮추고 lineBreak:true 를 붙인다. 걸림의 줄·칸은 원래 줄로 되돌려 준다.
// 줄은 잇지 않는 쪽으로 판단한다: 빈 줄·제목·표·인용·코드 울타리 줄, 문장·머리말이 끝난 줄(. ? ! : ;) 뒤, 목록 표지로 시작하는 줄 앞.
const WRAP_HOLD = ['#', '|', '>', '---', '```', '~~~', '[관련', '[질의', '![', '<<'];
const WRAP_END = /[.?!。:;]$/u;
const WRAP_ITEM = /^(?:\d{1,3}[.)]|[가-하][.)]|\(\d{1,3}\)|\([가-하]\)|[①-⑳]|[-•·※□○■▶◦*](?!\d))/u;
const rstrip = (s) => {
  let b = s.length;
  while (b > 0 && WS.has(s[b - 1])) b--;
  return s.slice(0, b);
};

// sep = 이은 자리에 넣을 글자. 빈칸을 넣은 판과 붙인 판을 둘 다 보아, 한쪽에서만 나는 걸림을 확신하지 않는다
function reflow(lines, sep = ' ') {
  const out = [];
  let cur = null;
  lines.forEach((ln, i) => {
    const s = strip(ln);
    const hold = !s || WRAP_HOLD.some((p) => s.startsWith(p));
    if (cur?.open && !hold && !WRAP_ITEM.test(s)) {
      const base = rstrip(cur.text);
      const at = cpLen(base);
      const lw = leadWs(ln);
      cur.text = `${base}${sep}${ln.slice(lw)}`;
      cur.joins.push(at);
      cur.segs.push({ orig: i, start: at + sep.length, lead: lw ? cpLen(ln.slice(0, lw)) : 0 });
    } else {
      cur = { text: ln, joins: [], segs: [{ orig: i, start: 0, lead: 0 }] };
      out.push(cur);
    }
    cur.open = !hold && !WRAP_END.test(s);
  });
  return { lines: out.map((p) => p.text), paras: out };
}

const lineBreakHit = (h) => {
  h.lineBreak = true;
  h.r = { ...h.r, grade: 'B', reason: `줄이 바뀐 자리라 원문에 빈칸이 있는지 확인 — ${h.r.reason}` };
  return h;
};

/** 이은 줄의 걸림을 원래 줄·칸으로 되돌린다. 이은 자리를 덮으면 B·lineBreak, 바로 옆이면 near 표시(둘러보기가 이은 자리를 보았을 수 있다) */
function unwrapHit(h, wrap, mark = true) {
  const p = wrap.paras[h.line - 1];
  if (p.segs.length === 1) {
    h.line = p.segs[0].orig + 1;
    return h;
  }
  const c0 = colOf(h.s, h.idx) + h.lead - 1;
  const len = cpLen(h.m0);
  let seg = p.segs[0];
  for (const g of p.segs) if (g.start <= c0) seg = g;
  h.line = seg.orig + 1;
  h.col = c0 - seg.start + seg.lead + 1;
  if (!mark) return h;
  if (p.joins.some((j) => j >= c0 && j < c0 + len)) return lineBreakHit(h);
  // 줄 끝에서 끝나는 부호 걸림(없고,⏎다만)은 그 줄만으로도 나는 걸림이다
  h.near = p.joins.some((j) => (c0 + len === j && !/[,.;:!?]$/u.test(h.m0)) || c0 === j + 1);
  return h;
}

/** 빈칸을 넣은 판의 걸림 가운데 이은 자리 옆인 것은, 붙인 판에도 같은 자리·사유로 날 때만 확신한다 */
function settle(wide, tight, wrap, wrapTight) {
  const hits = wide.map((h) => unwrapHit(h, wrap));
  if (!hits.some((h) => h.near)) return hits;
  const seen = new Set(tight.map((h) => unwrapHit(h, wrapTight, false)).map((h) => `${h.line}|${h.col ?? colOf(h.s, h.idx) + h.lead}|${h.r.reason}`));
  return hits.map((h) => {
    const near = h.near;
    delete h.near;
    return near && !seen.has(`${h.line}|${h.col ?? colOf(h.s, h.idx) + h.lead}|${h.r.reason}`) ? lineBreakHit(h) : h;
  });
}

// 표기(spell)도 띄어쓰기와 같은 줄을 본다(제목·표·[관련] 줄, > 인용, “ ” 인용은 quote 를 켜야 본다)
function spacing(lines, quote, rules = compiled.spacing) {
  const out = [];
  lines.forEach((ln, i) => {
    const s = strip(ln);
    if (!s || SPACING_SKIP.some((p) => s.startsWith(p))) return;
    if (s.startsWith('>') && !quote) return;
    const line = quote ? ln : blankQuotes(ln, SPACING_QUOTES);
    for (const r of rules) for (const m of execAll(r.rx, line)) out.push(raw(i + 1, line, m, r, 8, 8));
  });
  return out;
}

// 평이한 말 — 띄어쓰기와 같은 줄에서 후보를 찾고, 규칙마다의 함수가 앞뒤를 보아 사유를 주거나 버린다
function plain(lines, quote) {
  return spacing(lines, quote, compiled.plain).filter((h) => {
    const reason = h.r.fix(h);
    if (!reason) return false;
    h.r = { grade: h.r.grade, basis: h.r.basis, reason };
    return true;
  });
}

function punct(lines, quote) {
  const out = [];
  lines.forEach((ln, i) => {
    const s = strip(ln);
    if (!s) return;
    if (!quote && PUNCT_SKIP.some((p) => s.startsWith(p))) return;
    const lw = leadWs(ln);
    const lead = lw ? cpLen(ln.slice(0, lw)) : 0;
    const line = quote ? s : fillQuoted(s);
    for (const r of compiled.punct) for (const m of execAll(r.rx, line)) out.push(raw(i + 1, line, m, r, 12, 12, lead));
    for (const r of compiled.punctRaw) for (const m of execAll(r.rx, s)) out.push(raw(i + 1, s, m, r, 12, 12, lead));
  });
  return out;
}

const numeral = /(?:\p{Nd}+(?:[,.]\p{Nd}+)*|[영공일이삼사오육칠팔구십백천만억조]+|[零〇一二三四五六七八九十百千萬万億兆]+|(?:열|스물|스무|서른|마흔|쉰|예순|일흔|여든|아흔)(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉)?|하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱|여덟|아홉)(?:[ \t]*[만억])?/u;
const quantityUnit = /(?:명|인|개|건|회|점|일|주|개월|년|시간|분|초|원|[%％])/u;
const minimumLabel = new RegExp('^(?:' + numeral.source + '(?:[ \\t]*' + quantityUnit.source + ')?[ \\t]*)?이상$', 'u');

function tableMinimums(line) {
  const positions = new Set();
  if (!line.includes('|') || !line.includes('이상,')) return positions;
  for (const cell of line.matchAll(/[^|]+/g)) {
    const value = cell[0];
    if (!value.includes('이상,')) continue;
    let start = 0;
    // A comma between digits belongs to the number, not the item list.
    for (const comma of value.matchAll(/(?<!\p{Nd}),|,(?!\p{Nd})/gu)) {
      const end = comma.index;
      if (minimumLabel.test(value.slice(start, end).trimStart())) {
        positions.add(cell.index + end - '이상'.length);
      }
      start = end + 1;
    }
  }
  return positions;
}

function comma(lines, r) {
  const rows = tableRows(lines);
  const out = [];
  lines.forEach((ln, i) => {
    const s = strip(ln);
    if (!s || COMMA_SKIP.some((p) => s.startsWith(p)) || s.includes('이상과 같이,')) return;
    const proved = integerRangeCommas(rows[i]);
    const contractions = [];
    const h = blankQuotes(ln, COMMA_QUOTES, proved.size ? contractions : undefined);
    let shift = 0;
    let next = 0;
    const minimums = tableMinimums(h);
    for (const m of execAll(compiled.commaCand, h)) {
      const w = m[1];
      const end = lastCp(w);
      if (!COMMA_ENDS.some((x) => w.endsWith(x)) || !compiled.hangulEnd.test(end)) continue;
      if (w === '이상' && minimums.has(m.index)) continue;
      if (proved.size && w.endsWith('이상')) {
        const commaIndex = m.index + w.length;
        while (next < contractions.length && contractions[next].end <= commaIndex) shift = contractions[next++].delta;
        if (proved.has(commaIndex + shift)) continue;
      }
      if ((COMMA_NOUN_GO.some((x) => w.endsWith(x)) && !isVerbGo(w)) || COMMA_NOUN_GO_WHOLE.includes(w) || compiled.digitEnd.test(end)) continue;
      out.push(raw(i + 1, h, m, r, 12, 10));
    }
  });
  return out;
}

// ── 문서 안 일관성(261125) — 목록 끝맺음(listEnd)·기관 약칭(abbrev). 맞춤법 규정이 아니라 업무 문서 관행이라 B(문맥 확인)만 낸다.
// 줄 하나가 아니라 문서 구조를 보는 검사라 기본(NORM_CHECKS)에 넣지 않는다 — checks 에 이름을 적어야 돈다.
// 줄은 \n 으로만 나눈다(쉼표 검사와 같다). ``` · ~~~ 코드 블록 안은 보지 않는다. quote·warnOnly 는 이 둘에 영향이 없다.
const FENCE = /^[ \t]*(?:```|~~~)/u;
const isHangul = (c) => c >= '가' && c <= '힣';

// listEnd — 같은 목록에서 대부분 문장(~다.)으로 끝나는데 몇 항목만 서술어 없이(명사·괄호로) 끝나거나, 그 반대.
// 항목 = 「- 」「* 」「1. 」「1) 」 줄(번호는 두 자리까지 — 「2026. 11. 25.」 같은 날짜 줄은 목록이 아니다).
// 이어지는 줄(들여 쓴 줄, 빈 줄 없이 붙은 줄)은 앞 항목에 붙고, 판단은 항목 끝으로 한다. 하위 목록(더 들여 쓴 항목)은 따로 본다.
// 표(|)·제목(#)·인용(>)·가로줄·HTML 줄은 목록을 끊는다. 빈 줄은 끊지 않는다(마크다운의 느슨한 목록).
const LIST_ITEM = /^([ \t]*)([-*]|\d{1,2}[.)])[ \t]+(?=\S)/u;
const LIST_BREAK = /^[ \t]*(?:[#|><]|(?:[-*_][ \t]*){3,}$)/u;
const LIST_MIN = 3; // 항목이 이보다 적으면 다수를 말할 수 없다
const END_TRIM = new Set([...'.。．!！?？…*_`~']); // 끝 마침표·강조 표시
const OPEN_OF = { ')': '(', '）': '（', ']': '[' };
const CLOSE_QUOTE = new Set([...'」』”’"\'']);
// 「요」로 끝나는 명사 — 문장(~해요)이 아니다
const YO_NOUN = ['필요', '중요', '주요', '개요', '수요', '소요', '강요', '긴요', '적요', '요요'];
const LIST_BASIS = '목록 끝맺음(규정이 아니라 업무 문서 관행)';
const indentOf = (ws) => {
  let n = 0;
  for (const c of ws) n += c === '\t' ? 4 - (n % 4) : 1;
  return n;
};

function trimListTail(text) {
  let s = text;
  for (;;) {
    let b = s.length;
    while (b > 0 && (WS.has(s[b - 1]) || END_TRIM.has(s[b - 1]))) b--;
    s = s.slice(0, b);
    // 끝 괄호는 덧붙인 말이다 — 짝이 맞으면 통째로 떼고 그 앞말로 판단한다(「…둡니다(…).」는 문장, 「…본문(…없습니다)」는 명사)
    const close = s[b - 1];
    const open = OPEN_OF[close];
    if (!open) break;
    let depth = 0;
    let j = b - 1;
    for (; j >= 0; j--) {
      if (s[j] === close) depth++;
      else if (s[j] === open && --depth === 0) break;
    }
    if (j < 0) break;
    s = s.slice(0, j);
  }
  return s;
}

function endKind(s) {
  if (!s) return null;
  const c = lastCp(s);
  if (c === ':' || c === '：') return null;
  if (CLOSE_QUOTE.has(c) || !isHangul(c)) return 'noun'; // 인용·숫자·기호로 끝나면 항목 자체의 서술어가 없다
  // 종결 어미는 줄기에 붙는다 — 홀로 선 「다」(가·나·다 순번)는 문장이 아니다
  if (!isHangul(s[s.length - 2] ?? '')) return 'noun';
  if (c === '다' || c === '까' || c === '죠') return 'sent';
  if (c === '요') return YO_NOUN.some((w) => s.endsWith(w)) ? 'noun' : 'sent';
  return 'noun'; // 명사·명사형 종결(~함·~음·~임)
}

/** 줄 끝 낱말(위치·글자) — 정규식 되짚기 없이 뒤에서 센다 */
function lastWord(s) {
  let b = s.length;
  while (b > 0 && WS.has(s[b - 1])) b--;
  let a = b;
  while (a > 0 && !WS.has(s[a - 1])) a--;
  return { index: a, 0: s.slice(a, b) };
}

function judgeList(g, out) {
  const judged = [];
  for (const it of g.items) {
    const k = endKind(trimListTail(it.parts.join(' ')));
    const ending = /(?:할[ \t]+것(?:을[ \t]+권함)?|한[ \t]+것)$/u.exec(trimListTail(it.raw));
    if (ending) {
      out.push(raw(it.line, it.raw, ending, {
        grade: 'B', reason: '목록 끝에서 행동이나 판단을 직접 서술한다', basis: LIST_BASIS,
      }, 16, 8));
    }
    if (k) judged.push({ it, k });
  }
  const n = judged.length;
  if (n < LIST_MIN) return;
  let sent = 0;
  for (const x of judged) if (x.k === 'sent') sent++;
  const noun = n - sent;
  const minor = Math.min(sent, noun);
  if (!minor || minor * 3 > n) return; // 소수가 1/3 이하일 때만 — 다수가 분명해야 한다
  const minorKind = sent < noun ? 'sent' : 'noun';
  const r = minorKind === 'noun'
    ? { grade: 'B', reason: `같은 목록 ${n}개 항목 중 ${sent}개는 문장(~다.)으로 끝나는데 이 항목은 서술어 없이 끝난다 — 끝맺음을 맞춘다`, basis: LIST_BASIS }
    : { grade: 'B', reason: `같은 목록 ${n}개 항목 중 ${noun}개는 서술어 없이(명사·명사형으로) 끝나는데 이 항목은 문장으로 끝난다 — 끝맺음을 맞춘다`, basis: LIST_BASIS };
  for (const x of judged) if (x.k === minorKind) out.push(raw(x.it.line, x.it.raw, lastWord(x.it.raw), r, 16, 0));
}

function listEnd(lines) {
  const out = [];
  const open = []; // 열린 목록(바깥 → 안): { indent, fam, items }
  let cur = null; // 마지막 항목: { indent, parts, line, raw } — line·raw 는 항목의 끝 줄
  let blank = false;
  let fence = false;
  const closeTo = (k) => {
    while (open.length > k) judgeList(open.pop(), out);
  };
  const closeAll = () => {
    closeTo(0);
    cur = null;
  };
  lines.forEach((ln, i) => {
    if (FENCE.test(ln)) {
      fence = !fence;
      closeAll();
      blank = false;
      return;
    }
    if (fence) return;
    const s = strip(ln);
    if (!s) {
      blank = true;
      return;
    }
    if (LIST_BREAK.test(ln)) {
      closeAll();
      blank = false;
      return;
    }
    const m = LIST_ITEM.exec(ln);
    if (m) {
      const indent = indentOf(m[1]);
      const fam = m[2].slice(-1); // - * . ) — 표시가 바뀌면 다른 목록
      let k = open.length;
      while (k > 0 && open[k - 1].indent > indent) k--;
      closeTo(k);
      let g = open[open.length - 1];
      if (g && g.indent === indent && g.fam !== fam) {
        closeTo(open.length - 1);
        g = undefined;
      }
      if (!g || g.indent !== indent) {
        g = { indent, fam, items: [] };
        open.push(g);
      }
      cur = { indent, parts: [ln.slice(m[0].length)], line: i + 1, raw: ln };
      g.items.push(cur);
      blank = false;
      return;
    }
    // 항목 밖 줄 — 빈 줄 없이 붙었거나(게으른 이어쓰기) 항목보다 들여 썼으면 앞 항목에 이어진다
    if (cur && (!blank || indentOf(ln.slice(0, leadWs(ln))) > cur.indent)) {
      cur.parts.push(s);
      cur.line = i + 1;
      cur.raw = ln;
    } else closeAll();
    blank = false;
  });
  closeAll();
  // 하위 목록이 먼저 닫히므로 줄 차례로 맞춘다
  return out.sort((a, b) => a.line - b.line || a.idx - b.idx);
}

// abbrev — 기관 약칭이 정의 없이 섞인 곳. 두 경우만 본다(과잉 걸림을 막으려고 좁게 둔다).
//  ① 「한국」+X 꼴 정식 명칭(끝말 공사·공단·원·재단·협회 등)이 문서에 있는데, X 를 「한국」 없이 따로 썼고 「(이하 「X」)」 정의가 없다
//  ② 기관명 뒤 「(이하 「X」)」·「(이하 X)」 정의가 있는데, 그보다 앞에서 X 를 썼다
// X 는 낱말 첫머리에서 시작하고 뒤에 조사만 붙은 것만 본다 — 다른 정식 명칭 속 글자(「한국가나공사」 속 「가나공사」)·다른 낱말(「대한가나공사」)은 보지 않는다.
// 끝말만 남은 약칭(「…평가원」을 「평가원」으로)·영문 약칭·법령 약칭은 보지 않는다.
// 정식 명칭·정의는 모든 줄(제목·인용·표 포함)에서 모으고, 약칭은 쉼표 검사처럼 > 인용·# 제목·그림 줄과 따옴표(“ ” ‘ ’ 「 」 " ") 안을 빼고 찾는다(표 줄은 본다).
const ORG_ENDS = ['공제회', '진흥회', '연합회', '위원회', '공사', '공단', '재단', '협회', '센터', '원'];
// 정식 명칭·약칭 뒤에 붙는 조사 — 짧은 것부터(긴 몸말을 먼저 본다)
const PARTICLES = ['', '은', '는', '이', '가', '을', '를', '의', '과', '와', '에', '도', '만', '로', '나', '며', '다', '인', '라', '란', '들',
  '에서', '에게', '에는', '에도', '으로', '로서', '로는', '로도', '까지', '부터', '보다', '처럼', '과의', '와의', '과는', '와는', '과도', '와도',
  '이나', '이며', '이고', '이다', '이라', '이란', '라는', '였다', '마다', '이랑', '들은', '들이', '들의',
  '에서는', '에서도', '으로서', '으로는', '으로도', '이라는', '이었다', '입니다'];
const WORD = /(?<![가-힣A-Za-z0-9])[가-힣A-Za-z0-9]+/gu;
// (이하 「X」) · (이하 X) · (이하 "X"라 한다) … — 머리 「(이하」만 식으로 찾고 나머지는 손으로 훑는다.
// 한 식에 [ \t]* 를 선택 요소 사이로 잇달아 두면, 닫는 괄호 없는 긴 공백 덩어리에서 되짚기가 제곱·세제곱이 된다(261125 실측)
const DEF_HEAD = /\([ \t]*이하/gu;
const OPEN_QUOTE = new Set([...'「『“"‘\'']);
const NAME_STOP = new Set([...'」』”"’\'()']);
const TAIL_CH = new Set([...'이라고으로한다함칭부른']); // 「라 한다」「으로 칭한다」 꼴 꼬리에 쓰는 글자
const TAIL_OK = /^(?:이?라고?|으?로)?(?:한다|함|칭한다|칭함|부른다)?$/u;
const TAIL_VERB = /^(?:한다|함|칭한다|칭함|부른다)$/u;
const NAME_TAIL = ['이라고', '라고', '이라', '라', '으로', '로']; // 따옴표 없는 「X라 한다」의 「라」
const isBlank = (c) => c === ' ' || c === '\t';
/** 「(이하」 뒤(from)가 정의 꼴이면 약칭, 아니면 null */
function defAt(line, from) {
  let i = from;
  while (i < line.length && isBlank(line[i])) i++;
  const quoted = OPEN_QUOTE.has(line[i]);
  if (quoted) {
    i++;
    while (i < line.length && isBlank(line[i])) i++;
  }
  const a = i;
  while (i < line.length && !WS.has(line[i]) && !NAME_STOP.has(line[i])) i++;
  let name = line.slice(a, i);
  if (!name) return null;
  let tail = '';
  for (; i < line.length && line[i] !== ')'; i++) {
    const c = line[i];
    if (isBlank(c) || CLOSE_QUOTE.has(c)) continue;
    if (!TAIL_CH.has(c) || tail.length >= 8) return null;
    tail += c;
  }
  if (i >= line.length || !TAIL_OK.test(tail)) return null;
  if (!quoted && TAIL_VERB.test(tail)) {
    const t = NAME_TAIL.find((x) => name.length > x.length && name.endsWith(x));
    if (t) name = name.slice(0, name.length - t.length);
  }
  return name;
}
const ABBR_SKIP = ['>', '#', '<<', '!['];
const ABBR_BASIS = '약칭 일관성(규정이 아니라 업무 문서 관행)';
/** 목적격 조사 — 끝 글자에 받침이 있으면 「을」, 없으면 「를」(한글이 아니면 「을(를)」) */
const eul = (w) => {
  const c = lastCp(w);
  return isHangul(c) ? ((c.charCodeAt(0) - 0xac00) % 28 ? '을' : '를') : '을(를)';
};

/** 기관 이름이면 끝말 — 끝말 앞에 한 글자(「원」은 세 글자) 이상 있어야 한다(「교원」「연구원」「공사」 같은 낱말을 기관으로 보지 않게) */
function orgEnd(name) {
  const e = ORG_ENDS.find((x) => name.endsWith(x));
  if (!e) return null;
  return cpLen(name) - cpLen(e) >= (e === '원' ? 3 : 1) ? e : null;
}
/** 낱말에서 끝 조사를 뗀 몸말 — 긴 몸말부터, cond 를 처음 만족하는 것 */
function stemOf(word, cond) {
  for (const p of PARTICLES) {
    if (word.length > p.length && word.endsWith(p)) {
      const stem = word.slice(0, word.length - p.length);
      if (cond(stem)) return stem;
    }
  }
  return null;
}
/** 정의 앞 기관명 — 「…한국가나공사(이하」의 「한국가나공사」(닫는 따옴표·공백은 건너뛴다) */
function nameBefore(line, at) {
  let b = at;
  while (b > 0 && (WS.has(line[b - 1]) || CLOSE_QUOTE.has(line[b - 1]))) b--;
  let a = b;
  while (a > 0 && /[가-힣A-Za-z0-9]/u.test(line[a - 1])) a--;
  return line.slice(a, b);
}

function abbrev(lines) {
  const names = new Map(); // X → 정식 명칭(「한국」+X)
  const defs = new Map(); // 약칭 → { line, col, full } (처음 정의)
  let fence = false;
  lines.forEach((ln, i) => {
    if (FENCE.test(ln)) {
      fence = !fence;
      return;
    }
    if (fence) return;
    for (const m of execAll(WORD, ln)) {
      const w = m[0];
      if (!w.startsWith('한국')) continue;
      const full = stemOf(w, (st) => st.startsWith('한국') && !!orgEnd(st.slice(2)));
      if (full && !names.has(full.slice(2))) names.set(full.slice(2), full);
    }
    for (const m of execAll(DEF_HEAD, ln)) {
      const abbr = defAt(ln, m.index + m[0].length);
      if (!abbr || defs.has(abbr)) continue;
      const full = nameBefore(ln, m.index);
      if (!full || !orgEnd(full)) continue;
      // 칸은 줄마다 한 번 만든 표로 센다(정의·걸림마다 줄 처음부터 세면 걸림 수 × 줄 길이가 된다)
      defs.set(abbr, { line: i + 1, col: colOf(ln, m.index), full });
    }
  });
  const watched = new Map();
  for (const [x, full] of names) if (!defs.has(x)) watched.set(x, { full });
  for (const [x, d] of defs) watched.set(x, d);
  if (!watched.size) return [];

  const out = [];
  fence = false;
  lines.forEach((ln, i) => {
    if (FENCE.test(ln)) {
      fence = !fence;
      return;
    }
    const s = strip(ln);
    if (fence || !s || ABBR_SKIP.some((p) => s.startsWith(p))) return;
    const h = blankQuotes(ln, COMMA_QUOTES);
    for (const m of execAll(WORD, h)) {
      const x = stemOf(m[0], (st) => watched.has(st));
      if (!x) continue;
      const d = watched.get(x);
      let r;
      if (d.line === undefined) {
        r = { grade: 'B', reason: `「${d.full}」${eul(d.full)} 줄인 「${x}」${eul(x)} 정의 없이 썼다 — 정식 명칭을 쓰거나, 처음 나오는 곳에 「(이하 「${x}」)」를 둔다`, basis: ABBR_BASIS };
      } else if (i + 1 < d.line || (i + 1 === d.line && colOf(h, m.index) < d.col)) {
        r = { grade: 'B', reason: `약칭 「${x}」${eul(x)} 정의한 곳(${d.line}행 「${d.full}(이하 「${x}」)」)보다 앞에서 썼다 — 정의를 앞으로 옮기거나 정식 명칭을 쓴다`, basis: ABBR_BASIS };
      } else continue;
      out.push(raw(i + 1, h, { index: m.index, 0: x }, r, 10, 10));
    }
  });
  return out;
}

/**
 * A 먼저(만든 차례), 남는 칸에 B — counts 는 전부. 상한 밖 걸림은 세기만 한다
 * @returns {{ counts: { A: number, B: number }, hits: any[], truncated?: boolean }}
 */
function pack(all, cap) {
  let nA = 0;
  for (const h of all) if (h.r.grade === 'A') nA++;
  const nB = all.length - nA;
  const takeA = Math.min(cap, nA);
  const takeB = Math.min(cap - takeA, nB);
  const hits = [];
  for (const h of all) {
    if (hits.length >= takeA) break;
    if (h.r.grade === 'A') hits.push(materialize(h));
  }
  let b = 0;
  for (const h of all) {
    if (b >= takeB) break;
    if (h.r.grade === 'B') { hits.push(materialize(h)); b++; }
  }
  const r = { counts: { A: nA, B: nB }, hits };
  if (all.length > hits.length) r.truncated = true;
  return r;
}

/**
 * @param {string} text
 * @param {{ checks?: ('spacing'|'punct'|'comma'|'listEnd'|'abbrev'|'spell'|'plain')[], quote?: boolean, warnOnly?: boolean, wrapped?: boolean, genre?: string, cap?: number }} [o]
 *   checks — 비우면 spacing·punct·comma. listEnd(목록 끝맺음)·abbrev(기관 약칭)·spell(표기)·plain(평이한 말)은 적어야만 돈다.
 *   quote — > 인용 줄과 “ ” 원문 인용도 본다(spacing·punct·spell·plain. 쉼표·listEnd·abbrev 는 늘 인용을 뺀다). warnOnly — 쉼표 걸림을 B 로(PDF·PPTX 추출본).
 *   wrapped — 쪽 너비로 끊긴 글(PDF 추출본). 문단 안 줄을 이어 보고, 이은 자리를 덮는 걸림은 B·lineBreak:true(줄·칸은 원래 줄 기준).
 *   genre — 'legal' 이면 연결어미 뒤 쉼표를 B 로(긴 법률 문장의 쉼표는 읽기를 돕기도 한다). listEnd·abbrev 는 둘 다 영향이 없다.
 */
export function checkNorms(text, o = {}) {
  const checks = o.checks?.length ? o.checks : NORM_CHECKS;
  const cap = o.cap ?? NORM_CAP;
  // 파이썬 read_text 처럼 줄 끝을 \n 으로 맞춘다. 띄어쓰기·문장 부호는 splitlines(\v \f \x1c-\x1e \x85 U+2028 U+2029 도 줄 나눔), 쉼표는 \n 만
  const t = String(text ?? '').replace(/\r\n?/g, '\n');
  const out = {};
  // wrapped 면 띄어쓰기·문장 부호·표기·쉼표를 문단으로 이은 줄에서 보고(줄 나눔은 splitlines 하나로), 걸림은 원래 줄로 되돌린다
  const wrap = o.wrapped ? reflow(t.split(SPLITLINES)) : null;
  const wrapTight = o.wrapped ? reflow(t.split(SPLITLINES), '') : null;
  // run(lines) 은 검사 하나 — 이은 글이면 빈칸 판과 붙인 판을 둘 다 돌린다
  // 이은 자리가 하나도 없으면 붙인 판은 돌리지 않는다
  const joined = !!wrap?.paras.some((p) => p.joins.length);
  const fix2 = (run, plain) => (!wrap ? run(plain) : joined ? settle(run(wrap.lines), run(wrapTight.lines), wrap, wrapTight) : run(wrap.lines).map((h) => unwrapHit(h, wrap)));
  const commaRule = o.warnOnly ? COMMA_B : o.genre === 'legal' ? COMMA_LEGAL : COMMA_A;
  try {
    if (checks.includes('spacing') || checks.includes('punct') || checks.includes('spell') || checks.includes('plain')) {
      const lines = t.split(SPLITLINES);
      if (checks.includes('spacing')) out.spacing = pack(fix2((ls) => spacing(ls, !!o.quote), lines), cap);
      if (checks.includes('punct')) out.punct = pack(fix2((ls) => punct(ls, !!o.quote), lines), cap);
      if (checks.includes('spell')) out.spell = pack(fix2((ls) => spacing(ls, !!o.quote, compiled.spell), lines), cap);
      if (checks.includes('plain')) out.plain = pack(fix2((ls) => plain(ls, !!o.quote), lines), cap);
    }
    if (checks.includes('comma')) out.comma = pack(fix2((ls) => comma(ls, commaRule), t.split('\n')), cap);
    if (checks.includes('listEnd') || checks.includes('abbrev')) {
      const lines = t.split('\n');
      if (checks.includes('listEnd')) out.listEnd = pack(listEnd(lines), cap);
      if (checks.includes('abbrev')) out.abbrev = pack(abbrev(lines), cap);
    }
  } finally {
    colLine = null; // 마지막 줄을 붙잡아 두지 않는다
    colTable = null;
  }
  return out;
}
