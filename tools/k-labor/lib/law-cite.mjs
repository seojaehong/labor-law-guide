// 문서 안 조문 인용(「법령명 제N조(의M) 제N항 제N호」)을 뽑고, 받은 조문 원문과 대조한다 — 순수 함수(네트워크 없음).
// 법제처 공식 MCP verify_citations(실존·삭제·숫자)와 같은 일을 우리 엔진에서 한다(261201). 문서 글은 밖으로 나가지 않고,
// 도구는 여기서 뽑은 법령 이름으로만 법제처를 부른다.

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const SUFFIX = '(?:\\s*시행령|\\s*시행규칙)?';
// 법령 이름: 「…」 안 전체, 또는 법·법률·령·규칙으로 끝나는 붙은 낱말(+ 시행령·시행규칙), 또는 같은 법·동법(+ 시행령·시행규칙)·같은 영·동 영
const NAME = `(?:「([^」\\n]{1,80})」|(같은\\s*법${SUFFIX}|동법${SUFFIX}|같은\\s*영|동\\s*영|같은\\s*규칙|동\\s*규칙)|([가-힣A-Za-z0-9ㆍ·]{1,60}(?:법률|법|령|규칙)${SUFFIX}))`;
const CITE = new RegExp(`${NAME}\\s*제\\s*(\\d+)\\s*조(?:\\s*의\\s*(\\d+))?(?:\\s*제\\s*(\\d+)\\s*항)?(?:\\s*제\\s*(\\d+)\\s*호)?`, 'g');

const sp = (s) => String(s).replace(/\s+/g, ' ').trim();
const base = (name) => name.replace(/\s*(시행령|시행규칙)$/, '');

/** 문서 글 → 인용 목록 [{ law, article, paragraph, item, citation, line, sentence }]. 「같은 법」은 바로 앞 인용의 법령으로 */
export function parseLawCitations(text) {
  const out = [];
  let prev = null;
  const lines = String(text ?? '').split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    for (const m of line.matchAll(CITE)) {
      let law = m[1] ? sp(m[1]) : m[3] ? sp(m[3]) : null;
      if (m[2]) {
        if (!prev) continue; // 앞에 법령이 없으면 무엇을 가리키는지 모른다
        const same = sp(m[2]);
        if (/영$/.test(same)) law = `${base(prev)} 시행령`;
        else if (/규칙$/.test(same)) law = `${base(prev)} 시행규칙`;
        else {
          const suf = same.match(/(시행령|시행규칙)$/);
          law = suf ? `${base(prev)} ${suf[1]}` : base(prev);
        }
      }
      prev = law;
      const article = `제${Number(m[4])}조${m[5] ? `의${Number(m[5])}` : ''}`;
      const paragraph = m[6] ? Number(m[6]) : null;
      const item = m[7] ? Number(m[7]) : null;
      // 같은 문장 — 인용 앞뒤의 마침표·줄 경계까지
      const s0 = line.lastIndexOf('.', m.index) + 1;
      const e = line.indexOf('.', m.index + m[0].length);
      out.push({
        law,
        article,
        paragraph,
        item,
        citation: `${law} ${article}${paragraph ? ` 제${paragraph}항` : ''}${item ? ` 제${item}호` : ''}`,
        line: li + 1,
        sentence: line.slice(s0, e < 0 ? line.length : e + 1),
        start: m.index,
        end: m.index + m[0].length,
      });
    }
  }
  return out;
}

// 원문과 대조할 수량 — 단위가 붙은 숫자만(조·항·호 번호, 날짜는 제외)
const QTY = /(\d+\s*분의\s*\d+|\d[\d,]*(?:\.\d+)?\s*(?:천만원|백만원|십만원|만원|억원|퍼센트|%|배|개월|년|시간|주|세|명|일|분))/g;
const norm = (s) => String(s).replace(/[\s,]/g, '');

/** 문장에서 인용 조문 표기를 뺀 수량 표현 */
export function sentenceQuantities(sentence, cites = []) {
  let s = sentence;
  for (const c of cites) s = s.replace(c, ' ');
  s = s.replace(/제\s*\d+\s*(?:조|항|호)(?:\s*의\s*\d+)?/g, ' ').replace(/\d{4}\s*[.년]\s*\d{1,2}\s*[.월]\s*\d{1,2}\s*[.일]?/g, ' ').replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, ' ');
  return [...new Set([...s.matchAll(QTY)].map((m) => sp(m[1])))];
}

const DELETED_ART = /^제\d+조(?:의\d+)?\s*삭제/;

/** 조문 하나(articles() 의 { article, title, text })와 인용 하나 → 판정. 숫자는 따로(numbersMissing) */
export function judgeCitation(art, c) {
  if (!art) return { verdict: '조문 없음' };
  const text = String(art.text ?? '');
  if (DELETED_ART.test(text.trim())) return { verdict: '삭제된 조문' };
  let block = text;
  if (c.paragraph) {
    const mark = CIRCLED[c.paragraph - 1];
    const marks = [...text.matchAll(new RegExp(`(^|\\n)\\s*([${CIRCLED}])`, 'g'))];
    if (!marks.length) {
      if (c.paragraph !== 1) return { verdict: '항 없음' };
    } else {
      const i = marks.findIndex((x) => x[2] === mark);
      if (i < 0) return { verdict: '항 없음' };
      const from = marks[i].index;
      const to = i + 1 < marks.length ? marks[i + 1].index : text.length;
      block = text.slice(from, to);
      if (new RegExp(`^\\s*${mark}\\s*삭제`).test(block)) return { verdict: '삭제된 항' };
    }
  }
  if (c.item) {
    const items = [...block.matchAll(/(?:^|\n)\s*(\d+)\.\s*(.*)/g)];
    const it = items.find((x) => Number(x[1]) === c.item);
    if (!it) return { verdict: '호 없음' };
    if (/^삭제/.test(it[2].trim())) return { verdict: '삭제된 호' };
  }
  return { verdict: '일치' };
}

/** 수량 중 묶은 조문 원문 어디에도 없는 것 */
export function numbersMissing(quantities, texts) {
  const hay = norm(texts.join('\n'));
  return quantities.filter((q) => !hay.includes(norm(q)));
}

export const BLOCKING = new Set(['법령 없음', '조문 없음', '삭제된 조문', '항 없음', '삭제된 항', '호 없음', '삭제된 호']);
