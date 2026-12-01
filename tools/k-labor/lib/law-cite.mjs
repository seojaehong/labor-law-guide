// 문서 안 조문 인용을 뽑고(parseLawCitations), 법제처 판 본문의 조문 구조와 대조한다(judgeUnit) — 순수 함수(네트워크 없음).
// 원칙(261201 재설계, G4 3인 검토 반영):
//  · 법령 이름은 목록(law-names.mjs)에 있는 것만 법령으로 읽는다. 목록 밖 이름(취업규칙·단체협약·사내 규정 등)은 법제처에 묻지 않고 「대조 대상 아님」으로 보인다.
//  · 차단은 「법령 본문을 받았고 그 조·항·호·목이 없거나 삭제됐다」를 확인했을 때만. 그 밖에 확인하지 못한 것은 「확인 못 함」으로 보인다.
//  · 인용 전체(조·항·호·목·단서)를 다 확인했을 때만 「일치」. 일부만 확인했으면 「확인 못 함」.
//  · 숫자(수량) 대조는 이 판에서 뺐다 — 귀속(어느 항의 숫자인가)을 정하지 못해 우연 통과·거짓 경고가 많았다.
import { LAW_BY_KEY, lawNamePattern, nameKey } from './law-names.mjs';

const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const strOf = (v) => (Array.isArray(v) ? v.flat(Infinity).map(String).join('\n') : String(v ?? ''));
const sp = (s) => String(s).replace(/\s+/g, ' ').trim();

// ── 1. 인용 뽑기 ─────────────────────────────────────────

const OPENQ = `[「『"“'‘]{0,3}`;
const CLOSEQ = `[」』"”'’]{0,3}`;
const SUF = `(?:[ \\t]*(?<suf>시행령|시행규칙))?`;
const OLD_PRE = `(?<old>구[ \\t]+|구(?=[「『])|종전[ \\t]*(?:의[ \\t]*)?|개정[ \\t]*전[ \\t]*(?:의[ \\t]*)?)?`;
const SAME = `같은[ \\t]*법(?:[ \\t]*(?:시행령|시행규칙))?|동법(?:[ \\t]*(?:시행령|시행규칙))?|(?:같은|동)[ \\t]*(?:시행령|시행규칙|영|규칙)(?![가-힣])`;
const UNK = `[「『][^」』\\n]{1,80}[」』]|[가-힣A-Za-z0-9ㆍ·]{1,30}(?:법률|법|령|규칙|규정|지침|고시|훈령|예규|요령|기준|강령|협약|계약서|정관|내규|세칙|요강|약관)`;
const LB = '(?<![가-힣A-Za-z0-9])';

function tokenRe(extraAliases) {
  const KNOWN = lawNamePattern(extraAliases);
  return new RegExp(
    `${LB}${OLD_PRE}${OPENQ}(?<known>${KNOWN})(?!재판|소원|불합치)${CLOSEQ}${SUF}` +
      `|${LB}(?<same>${SAME})` +
      `|${LB}(?<unk>${UNK})(?=[ \\t]*\\n?[ \\t]*제[ \\t]*\\d)` +
      `|(?<![가-힣])(?<bare>제[ \\t]*\\d+[ \\t]*조)`,
    'g',
  );
}

// 이름과 조 사이: 괄호(정의·연혁) 하나, 「상·의」, 줄바꿈 하나까지. 표 칸 경계(|)는 넘지 않는다
const GAP = /^(?:[ \t]*\(([^()\n]{1,80})\))?[ \t]*(?:상|의)?[ \t]*\n?[ \t]*/;
const BUCHIK = /^부칙[ \t]*(?:\([^()\n]{1,40}\))?[ \t]*/;
const ART = /^제[ \t]*(\d+)[ \t]*조(?:[ \t]*의[ \t]*(\d+))?/;
const TITLE = /^[ \t]*\(([^()\n]{1,40})\)/;
const HANG = /^[ \t]*(제)?[ \t]*(\d+)[ \t]*항/;
const HO = /^[ \t]*(제)?[ \t]*(\d+)[ \t]*호(?:[ \t]*의[ \t]*(\d+))?/;
const MOK = /^[ \t]*([가-하])[ \t]*목/;
const PART = /^[ \t]*(본문|단서|전단|후단)/;
const CONN = /^[ \t]*(?:부터|(?:까지[ \t]*)?(?:,|ㆍ|·|및|와|과|또는|내지|그리고|이나|나))[ \t]*/;
const SAME_ART = /^같은[ \t]*조[ \t]*/;
const SAME_HANG = /^같은[ \t]*항[ \t]*/;
const DEF_ALIAS = /^[ \t]*\([ \t]*이하[ \t]*[「『"“'‘]?([^」』"”'’()\n]{1,20}?)[」』"”'’]?[ \t]*(?:이?라[ \t]*한다|이?라고?[ \t]*함|이?라[ \t]*함)?[ \t]*\)/;
const OLD_PAREN = /개정|전의[ \t]*것|시행되기[ \t]*전|폐지/;

/** 조문 경로 하나(제N조 … 단서)를 s 의 맨 앞에서 읽는다. 못 읽으면 null */
function readPath(s, base) {
  let i = 0;
  const p = { ...base };
  let m;
  const at = () => s.slice(i);
  if ((m = at().match(ART))) {
    p.artNo = Number(m[1]);
    p.artBranch = m[2] ? Number(m[2]) : null;
    p.title = null;
    p.paragraph = null;
    p.item = null;
    p.mok = null;
    p.part = null;
    i += m[0].length;
    if ((m = at().match(TITLE))) { p.title = sp(m[1]); i += m[0].length; }
    if ((m = at().match(HANG))) { p.paragraph = Number(m[2]); i += m[0].length; }
  } else if (p.artNo != null && (m = at().match(HANG)) && m[1]) {
    p.paragraph = Number(m[2]);
    p.item = null;
    p.mok = null;
    p.part = null;
    i += m[0].length;
  } else if (!(p.artNo != null && (m = at().match(HO)) && m[1])) return null; // 열거 속 「제N호」= 같은 항의 다른 호
  if ((m = at().match(HO))) { p.item = { n: Number(m[2]), b: m[3] ? Number(m[3]) : null }; p.mok = null; p.part = null; i += m[0].length; }
  if ((m = at().match(MOK))) { p.mok = m[1]; i += m[0].length; }
  if ((m = at().match(PART))) { p.part = m[1]; i += m[0].length; }
  return { path: p, len: i };
}

const articleLabel = (p) => `제${p.artNo}조${p.artBranch ? `의${p.artBranch}` : ''}`;
function pathLabel(p) {
  return `${articleLabel(p)}${p.title ? `(${p.title})` : ''}${p.paragraph != null ? ` 제${p.paragraph}항` : ''}${p.item ? ` 제${p.item.n}호${p.item.b ? `의${p.item.b}` : ''}` : ''}${p.mok ? ` ${p.mok}목` : ''}${p.part ? ` ${p.part}` : ''}`;
}

/** 경로들(열거 포함)을 i 부터 읽어 cites 에 넣고 끝 위치를 돌려준다 */
function readChain(block, i0, push) {
  let i = i0;
  let m = block.slice(i).match(GAP);
  const paren = m?.[1] ?? '';
  i += m ? m[0].length : 0;
  let buchik = false;
  if ((m = block.slice(i).match(BUCHIK))) { buchik = true; i += m[0].length; }
  let r = readPath(block.slice(i), {});
  if (!r) return { end: i0, read: false, paren };
  const start = i;
  push(r.path, { buchik, old: OLD_PAREN.test(paren) }, start);
  i += r.len;
  let last = r.path;
  for (;;) {
    const c = block.slice(i).match(CONN);
    if (!c) break;
    let j = i + c[0].length;
    let base = last;
    let s = block.slice(j);
    if ((m = s.match(SAME_ART))) { j += m[0].length; s = block.slice(j); }
    else if ((m = s.match(SAME_HANG))) { j += m[0].length; s = block.slice(j); }
    r = readPath(s, base);
    if (!r) break;
    push(r.path, { buchik, old: OLD_PAREN.test(paren) }, j);
    last = r.path;
    i = j + r.len;
  }
  return { end: i, read: true, paren };
}

/**
 * 문서 글 → { cites, unbound }.
 * cite = { label, line, kind: 'check'|'skip', reason?, law?, lawId?, query?, viaSame?, path }
 * unbound = 법령 이름 없이 쓴 「제N조」의 줄 번호(대조하지 않음 — 무엇을 가리키는지 모른다)
 */
export function parseLawCitations(text) {
  // 위치를 바꾸지 않는 정리: 전각 숫자 → 반각, 굵게 표시(**) → 공백
  const src = String(text ?? '')
    .replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/\*\*/g, '  ');
  const lines = src.split('\n');
  // 묶음: 제목 줄·인용블록 경계에서 끊는다(같은 법은 묶음 안에서만 앞 법령을 가리킨다)
  const blocks = [];
  let cur = null;
  lines.forEach((ln, idx) => {
    const quote = /^\s*>/.test(ln);
    const heading = /^\s*#/.test(ln);
    if (!cur || heading || cur.quote !== quote) { cur = { quote, first: idx, lines: [] }; blocks.push(cur); }
    cur.lines.push(quote ? ln.replace(/^\s*>/, ' ') : ln);
  });

  // 문서 안 정의 약칭(「노동조합 및 노동관계조정법」(이하 "노조법"이라 한다)) — 목록 이름 바로 뒤의 정의만
  const aliases = new Map();
  const re0 = tokenRe([]);
  for (const b of blocks) {
    const s = b.lines.join('\n');
    for (const m of s.matchAll(re0)) {
      if (!m.groups.known) continue;
      const d = s.slice(m.index + m[0].length).match(DEF_ALIAS);
      if (!d) continue;
      const hit = LAW_BY_KEY.get(nameKey(m.groups.known));
      const a = sp(d[1]);
      if (hit && a && !LAW_BY_KEY.has(nameKey(a))) aliases.set(nameKey(a), { ...hit, sub: m.groups.suf ?? '', form: a });
    }
  }
  const re = tokenRe([...aliases.values()].map((x) => x.form));
  const lookup = (form) => {
    const k = nameKey(form);
    return aliases.get(k) ?? (LAW_BY_KEY.has(k) ? { ...LAW_BY_KEY.get(k), sub: '' } : null);
  };

  const cites = [];
  const unbound = [];
  for (const b of blocks) {
    const s = b.lines.join('\n');
    // 줄 시작 위치를 한 번 세 두고 이분 탐색(인용마다 앞 글을 다시 세면 한 줄 긴 글에서 제곱 시간)
    const nl = [];
    for (let k = s.indexOf('\n'); k >= 0; k = s.indexOf('\n', k + 1)) nl.push(k);
    const lineAt = (pos) => {
      let lo = 0;
      let hi = nl.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (nl[mid] < pos) lo = mid + 1; else hi = mid; }
      return b.first + 1 + lo;
    };
    let prev = null; // { kind: 'known', law, lawId, sub } | { kind: 'unknown', name }
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(s))) {
      const g = m.groups;
      let target = null; // 이 토큰 뒤 조문 경로가 가리킬 법령
      let viaSame = null;
      if (g.known) {
        const hit = lookup(g.known);
        const sub = g.suf || hit.sub || '';
        target = { kind: 'known', law: hit.law, lawId: hit.lawId, sub, old: Boolean(g.old) };
        prev = target;
      } else if (g.same) {
        viaSame = sp(g.same);
        if (!prev) target = { kind: 'none' };
        else if (prev.kind === 'unknown') target = { kind: 'unknown', name: prev.name };
        else {
          const sub = /시행령|영$/.test(viaSame) ? '시행령' : /시행규칙|규칙$/.test(viaSame) ? '시행규칙' : '';
          target = { kind: 'known', law: prev.law, lawId: prev.lawId, sub, old: false };
          prev = { ...target };
        }
      } else if (g.unk) {
        const name = sp(g.unk.replace(/^[「『]|[」』]$/g, ''));
        // 홀로 쓴 「시행령」「시행규칙」(「근로기준법 제2조 및 시행령 제2조」)은 바로 앞 목록 법령의 하위법령
        if (/^(?:시행령|시행규칙)$/.test(name) && prev?.kind === 'known') {
          target = { kind: 'known', law: prev.law, lawId: prev.lawId, sub: name, old: false };
          viaSame = name;
        } else target = { kind: 'unknown', name };
        prev = target;
      } else if (g.bare) {
        unbound.push(lineAt(m.index));
        continue;
      }
      const tokenEnd = m.index + m[0].length;
      const r = readChain(s, tokenEnd, (path, flags, pos) => {
        const line = lineAt(pos);
        const tail = pathLabel(path);
        if (target.kind === 'none') {
          cites.push({ label: `${viaSame} ${tail}`, line, kind: 'unresolved', path });
          return;
        }
        if (target.kind === 'unknown') {
          cites.push({ label: `${target.name} ${tail}`, line, kind: 'skip', reason: '목록에 없는 이름(사내 규정·행정규칙 등) — 법제처에 묻지 않음', path });
          return;
        }
        const lawName = `${target.law}${target.sub ? ` ${target.sub}` : ''}`;
        const label = `${target.old || flags.old ? '구 ' : ''}${lawName}${flags.buchik ? ' 부칙' : ''} ${tail}`;
        const row = { label, line, law: lawName, lawId: target.sub ? null : target.lawId, path, ...(viaSame ? { viaSame } : {}) };
        if (target.old || flags.old) cites.push({ ...row, kind: 'skip', reason: '구법(개정 전 법령) — 현행판과 대조하지 않음' });
        else if (flags.buchik) cites.push({ ...row, kind: 'skip', reason: '부칙 — 대조하지 않음' });
        else if (b.quote) cites.push({ ...row, kind: 'skip', reason: '인용블록(판결 인용문 등) — 대조하지 않음' });
        else cites.push({ ...row, kind: 'check' });
      });
      re.lastIndex = Math.max(re.lastIndex, r.end);
    }
  }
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
const hoNo = (v) => {
  const m = String(v ?? '').trim().match(/^(\d+)(?:\s*의\s*(\d+))?\s*\.?$/);
  return m ? { n: Number(m[1]), b: m[2] ? Number(m[2]) : null } : null;
};
const mokNo = (v) => String(v ?? '').trim().match(/^([가-하])/)?.[1] ?? null;
// 「삭제」만 남은 항·호·목(번호 표지·개정일 꺾쇠는 허용) — 「삭제한 자료는…」 같은 살아 있는 문장은 아니다
const ONLY_DELETED = /^\s*(?:[^\s가-힣]{1,4}\s*|\d+(?:\s*의\s*\d+)?\.\s*|[가-하]\.\s*)?\(?\s*삭\s*제\s*\)?\s*(?:<[^>]*>|\[[^\]]*\]|\([^)]*\))?\s*$/;
const DELETED_ART = /^제\s*\d+\s*조(?:\s*의\s*\d+)?\s*(?:\([^)]*\))?\s*\(?\s*삭\s*제\s*\)?\s*(?:<[^>]*>|\[[^\]]*\])?\s*$/;

/** 판 본문(법제처 「법령」 칸) → Map(「제N조(의M)」 → 조문단위). 조문이 하나도 없으면 null(응답이 온전하지 않음) */
export function articleUnits(law) {
  const out = new Map();
  for (const j of asList(law?.조문?.조문단위)) {
    if (!j || typeof j !== 'object' || j.조문여부 !== '조문') continue;
    const no = Number(j.조문번호);
    if (!Number.isInteger(no) || no <= 0) continue;
    const br = j.조문가지번호 && Number(j.조문가지번호) > 0 ? Number(j.조문가지번호) : null;
    out.set(`제${no}조${br ? `의${br}` : ''}`, j);
  }
  return out.size ? out : null;
}

// 조문참고자료 「[시행일: 2027.1.1] 제116조제1항제2호, …」 — 기준일 뒤에 시행되는 부분
function laterParts(unit, ymd) {
  const out = [];
  for (const m of strOf(unit.조문참고자료).matchAll(/\[\s*시행일\s*:\s*(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*\]\s*([^[]*)/g)) {
    const d = `${m[1]}${m[2].padStart(2, '0')}${m[3].padStart(2, '0')}`;
    if (d <= ymd) continue;
    for (const part of m[4].split(/[,ㆍ·]|\s및\s/)) {
      const q = part.replace(/\s/g, '').match(/^제(\d+)조(?:의(\d+))?(?:제(\d+)항)?(?:제(\d+)호(?:의(\d+))?)?/);
      if (q) out.push({ art: `제${q[1]}조${q[2] ? `의${q[2]}` : ''}`, p: q[3] ? Number(q[3]) : null, i: q[4] ? Number(q[4]) : null, ib: q[5] ? Number(q[5]) : null });
    }
  }
  return out;
}
const overlaps = (x, c) =>
  x.art === articleLabel(c) &&
  (x.p == null || c.paragraph == null || x.p === c.paragraph) &&
  (x.i == null || c.item == null || (x.i === c.item.n && (x.ib ?? null) === (c.item.b ?? null)));

const NO = (verdict, note) => ({ verdict, ...(note ? { note } : {}) });

/** 조문 단위 Map + 인용 경로 + 기준일(YYYYMMDD) → { verdict, note?, articleTitle? } */
export function judgeUnit(units, path, ymd) {
  const unit = units.get(articleLabel(path));
  if (!unit) return NO('조문 없음');
  const articleTitle = String(unit.조문제목 ?? '');
  const res = (verdict, note) => ({ ...NO(verdict, note), ...(articleTitle ? { articleTitle } : {}) });
  if (DELETED_ART.test(strOf(unit.조문내용).trim()) || articleTitle.trim() === '삭제') return res('삭제된 조문');
  const later = laterParts(unit, ymd).filter((x) => overlaps(x, path));
  if (later.length) return res('확인 못 함', '기준일 뒤에 시행되는 부분입니다(조문참고자료의 시행일).');

  const hs = asList(unit.항).filter((h) => h && typeof h === 'object');
  const numbered = hs.filter((h) => hangNo(h.항번호) != null);
  let node = unit;
  let texts = [strOf(unit.조문내용)];
  let hoList = null;

  if (path.paragraph != null) {
    if (path.paragraph <= 0) return res('항 없음');
    if (!numbered.length) {
      if (path.paragraph === 1) return res('확인 못 함', '항 번호가 없는 조문에 제1항을 붙였습니다.');
      return res('항 없음');
    }
    const h = numbered.find((x) => hangNo(x.항번호) === path.paragraph);
    if (!h) return res('항 없음');
    if (ONLY_DELETED.test(strOf(h.항내용))) return res('삭제된 항');
    node = h;
    texts = [strOf(h.항내용)];
    hoList = asList(h.호);
  } else if (path.item) {
    if (numbered.length) return res('확인 못 함', '항 없이 호만 인용했습니다 — 여러 항 가운데 어느 항의 호인지 정할 수 없습니다.');
    hoList = [...hs.flatMap((h) => asList(h.호)), ...asList(unit.호)];
  } else {
    texts.push(...hs.map((h) => strOf(h.항내용)));
  }

  if (path.item) {
    if (path.item.n <= 0) return res('호 없음');
    const items = hoList.filter((x) => x && typeof x === 'object').map((x) => ({ x, no: hoNo(x.호번호) }));
    if (!items.length) return res('호 없음');
    if (items.some((y) => !y.no)) return res('확인 못 함', '호 번호를 읽지 못했습니다.');
    const hit = items.find((y) => y.no.n === path.item.n && (y.no.b ?? null) === (path.item.b ?? null));
    if (!hit) return res('호 없음');
    if (ONLY_DELETED.test(strOf(hit.x.호내용))) return res('삭제된 호');
    node = hit.x;
    texts = [strOf(hit.x.호내용)];
  }

  if (path.mok) {
    if (!path.item) return res('확인 못 함', '호 없이 목만 인용했습니다.');
    const moks = asList(node.목).filter((x) => x && typeof x === 'object');
    if (!moks.length) return res('확인 못 함', '이 호의 목 구조를 받지 못했습니다.');
    const hit = moks.find((x) => mokNo(x.목번호) === path.mok);
    if (!hit) return res('목 없음');
    if (ONLY_DELETED.test(strOf(hit.목내용))) return res('삭제된 목');
    texts = [strOf(hit.목내용)];
  } else if (node !== unit) {
    for (const ho of asList(node.호)) texts.push(strOf(ho?.호내용));
    for (const mk of asList(node.목)) texts.push(strOf(mk?.목내용));
  }

  if (path.part === '단서' && !/다만/.test(texts.join('\n'))) return res('단서 없음');
  if (path.title && articleTitle && nameKey(path.title) !== nameKey(articleTitle)) return res('제목 다름', `법제처 조 제목은 「${articleTitle}」입니다.`);
  return res('일치');
}

export const BLOCKING = new Set(['조문 없음', '삭제된 조문', '항 없음', '삭제된 항', '호 없음', '삭제된 호', '목 없음', '삭제된 목', '단서 없음']);
export const REVIEW = new Set(['확인 못 함', '제목 다름']);
