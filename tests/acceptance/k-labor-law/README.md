법제처 도구 **21개에 대한 수락 시험 24개**입니다. 정상 환경에서 전체 실행 시 공개 도구 호출은 29회이고, 개별 도구는 최대 3회 호출합니다. 각 시험의 제한시간은 60초입니다.

읽기 전용 작업공간이어서 `result.md`와 `law.test.ts`는 저장하지 못했습니다. 아래 시험의 TypeScript 구문, 24개 ID의 등록·중복 여부, 시간 제한 설정을 메모리에서 확인했습니다. 현재 Node 프로세스에는 `qaToolCall` 연결부가 등록되어 있지 않아 실서비스 통과 여부는 미검증입니다.

```ts
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { tools, type ToolResult } from "./public-call.ts";

type Obj = Record<string, unknown>;

const law = "근로기준법";
const asOf = "2026-12-08";
const caseNo = "2004다29736";
const missingLaw = "큐에이검증용가상법령자갈별나무";
const quote = "원심판결을 파기하고, 사건을 부산고등법원에 환송한다.";
const articleQuote = "“근로”란 정신노동과 육체노동을 말한다.";
const fault = process.env.QA_LAW_FAULT ?? "";
assert.ok(["", "key", "network"].includes(fault), "Unknown QA_LAW_FAULT");

function example(id: string, body: (t: TestContext) => Promise<void>) {
  test(id, {
    timeout: 60_000,
    concurrency: false,
    skip: !!fault && id !== "N01",
  }, body);
}

const usage = new Map<string, number>();

function call(name: string, args: Obj) {
  const n = (usage.get(name) ?? 0) + 1;
  assert.ok(n <= 4, "Call budget exceeded for " + name);
  usage.set(name, n);
  return tools().call(name, args);
}

function obj(v: unknown): v is Obj {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function values(v: unknown): unknown[] {
  if (Array.isArray(v)) return v.flatMap(values);
  if (obj(v)) return Object.values(v).flatMap(values);
  return [v];
}

function spelling(s: string) {
  return s.replace(/[\s_-]/g, "").toLowerCase();
}

function field(row: Obj, names: string): unknown {
  const allowed = names.split("|").map(spelling);
  return Object.entries(row).find(([k]) => allowed.includes(spelling(k)))?.[1];
}

function need(row: Obj, names: string): unknown {
  const v = field(row, names);
  assert.notEqual(v, undefined, "Missing response field " + names);
  return v;
}

function scalar(row: Obj, names: string): string {
  const v = need(row, names);
  assert.ok(typeof v === "string" || typeof v === "number", names);
  assert.ok(String(v).trim(), names);
  return String(v).trim();
}

function day(row: Obj, names: string): string {
  const v = scalar(row, names);
  const m = /^(\d{4})\s*(?:[-./년]\s*)?(\d{1,2})\s*(?:[-./월]\s*)?(\d{1,2})[.일]?$/.exec(v);
  assert.ok(m, names);
  const iso = [m[1], m[2].padStart(2, "0"), m[3].padStart(2, "0")].join("-");
  assert.equal(new Date(iso).toISOString().slice(0, 10), iso);
  return iso;
}

function numericId(row: Obj, names = "id"): string {
  const id = scalar(row, names);
  assert.match(id, /^\d+$/);
  return id;
}

function list(root: Obj, names: string, empty = false): unknown[] {
  const v = need(root, names);
  assert.ok(Array.isArray(v), names);
  assert.ok(empty || v.length > 0, "Empty " + names);
  return v;
}

function records(root: Obj, names: string): Obj[] {
  const rows = list(root, names);
  assert.ok(rows.every(obj), names);
  return rows;
}

function content(v: unknown): void {
  assert.ok(
    values(v).some(x => typeof x === "string" && x.trim().length > 0),
    "Missing text",
  );
}

function official(link: unknown) {
  assert.equal(typeof link, "string");
  const url = new URL(String(link));
  assert.ok(/^https?:$/.test(url.protocol) && /(^|\.)law\.go\.kr$/i.test(url.hostname));
}

const dep = /(?:LAW_OC|API\s*키|승인키|인증키).{0,45}(?:없|필요|누락|실패|유효하지|설정|invalid|missing|required)|(?:missing|invalid|unset|no)\s+.{0,20}(?:key|LAW_OC)|인증.{0,10}(?:실패|오류)|unauthori[sz]ed|forbidden|\b40[13]\b/i;
const net = /네트워크|연결.{0,8}(실패|오류)|시간\s*초과|통신.{0,8}(오류|실패)|fetch failed|network|timeout|timed out|EAI_AGAIN|ENOTFOUND|ECONN|ETIMEDOUT|upstream|\b50[234]\b/i;

function failed(r: ToolResult): boolean {
  return r.isError || r.data.ok === false || r.data.success === false || !!r.data.error;
}

function message(r: ToolResult): string {
  return [r.text, ...values(r.data)]
    .filter(v => typeof v === "string" || typeof v === "number")
    .join(" ");
}

function success(r: ToolResult): Obj {
  assert.ok(!failed(r), "Public call returned an error");
  return obj(r.data.data) ? r.data.data : r.data;
}

async function good(name: string, args: Obj) {
  return success(await call(name, args));
}

const items = "items|results|rows|list";
const effective = "effective|effectiveDate|enforcementDate|시행일|시행일자";
const issued = "promulgated|promulgationDate|promulgatedDate|issued|공포일|공포일자";
const agency = "ministry|department|소관부처|소관부처명";
const version = "mst|판번호|법령일련번호";
const caption = "title|name|제목";
const miss = /not[\s_-]*found|no[\s_-]*(result|match)|없[는음습다]|찾[지을]\s*못|미검색|0\s*건/i;

example("N01", async () => {
  const r = await call("search_laws", { query: law, display: 10 });
  if (fault) {
    assert.match(message(r), fault === "key" ? dep : net, "Missing public failure reason");
    const rows = field(r.data, items + "|laws");
    assert.ok(!Array.isArray(rows) || rows.length === 0, "Fault profile returned results");
    return;
  }

  assert.ok(!failed(r), dep.test(message(r)) ? "Public API credential error" :
    net.test(message(r)) ? "Public API connection error" : "Unexplained lookup failure");
  const rows = records(success(r), items + "|laws");
  const row = rows.find(x => field(x, "name|lawName|법령명|법령명한글") === law);
  assert.ok(row, "Known law missing from lookup");
  assert.match(numericId(row, "lawId|법령ID"), /^\d{6}$/);
  numericId(row, version);
  day(row, issued);
  day(row, effective);
  scalar(row, agency);
});

async function invalid(name: string, args: Obj, reason: RegExp) {
  let r: ToolResult;
  try {
    r = await call(name, args);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    assert.doesNotMatch(msg, net);
    assert.doesNotMatch(msg, dep);
    assert.match(msg, reason);
    return;
  }
  const msg = message(r);
  assert.doesNotMatch(msg, net);
  assert.doesNotMatch(msg, dep);
  assert.ok(failed(r), "Invalid input reported as successful");
  assert.match(msg, reason);
}

const validation = /올바|입력|형식|유효|비어|필수|날짜|달력|invalid|validation|date format|too.small|at least|minimum|required|YYYY-MM-DD/i;

example("E01", async () => {
  await invalid("search_laws", { query: "" }, validation);
});

example("E02", async () => {
  await invalid("get_law_articles", { law, articles: ["제2조"], asOf: "2025-02-30" }, validation);
});

async function absent(name: string, args: Obj, collections?: string) {
  const r = await call(name, args);
  const msg = message(r);
  assert.doesNotMatch(msg, net);
  assert.doesNotMatch(msg, dep);
  if (failed(r)) {
    assert.match(msg, miss);
    return;
  }
  if (collections) {
    assert.equal(list(r.data, collections, true).length, 0);
    return;
  }
  assert.match(msg, miss);
  assert.ok(!values(field(r.data, "fullText|전문|body")).some(x => typeof x === "string" && x.trim()));
}

example("E03", async () => {
  await absent("search_laws", { query: missingLaw }, items + "|laws");
});

example("E04", async () => {
  await absent("search_precedents", { caseNo: "2004다99999999999" }, items + "|precedents|cases");
});

example("E05", async () => {
  await absent("get_precedent", { id: "999999999999" });
});

example("L01", async () => {
  const r = await good("get_law_articles", { law, articles: ["제2조", "제999조"], asOf });
  const info = field(r, "version|edition|provenance");
  const meta = obj(info) ? info : r;
  if (field(meta, version) != null) {
    numericId(meta, version);
    assert.ok(day(meta, effective) <= asOf);
    numericId(meta, "promulgationNo|promulgatedNo|공포번호");
    official(need(meta, "link|url|versionUrl"));
    scalar(meta, "retrievedAt|fetchedAt|queriedAt|조회시각");
  }

  const rows = records(r, "articles|조문");
  const hit = rows.find(x =>
    values(x).some(v => /^(?:제\s*)?0*2(?:조)?(?:\s*\(정의\))?$/.test(String(v).trim())) ||
    values(x).some(v => typeof v === "string" && /제2조\s*\(정의\)/.test(v)),
  );
  assert.ok(hit);
  assert.ok(values(hit).some(v => typeof v === "string" && v.includes("정의")));
  assert.ok(values(hit).some(v => typeof v === "string" && v.includes("정신노동과 육체노동")));
  const missing = values(list(r, "missing")).map(String);
  assert.ok(missing.some(x => /999/.test(x)));
  assert.ok(!missing.some(x => /^(제)?2(조)?$/.test(x)));
});

example("L02", async () => {
  const r = await good("get_article_history", { law, article: "제2조" });
  const rows = records(r, items + "|history|versions|entries");
  for (const row of rows) {
    numericId(row, version);
    day(row, issued);
    day(row, effective);
  }
  const sorted = (dates: string[]) => dates.every((x, i) => i === 0 || dates[i - 1] <= x);
  assert.ok([issued, effective].some(k => sorted(rows.map(row => day(row, k)))));
});

example("L03", async () => {
  const r = await good("list_law_forms", { law: law + " 시행규칙", kind: "서식", limit: 2 });
  const rows = records(r, items + "|forms");
  assert.ok(rows.length <= 2);
  for (const row of rows) {
    assert.match(scalar(row, "label|표기|번호|formNo|no|number"), /서식/);
    scalar(row, caption);
    day(row, issued);
    const urls = [field(row, "file"), field(row, "pdf")].filter(Boolean);
    assert.ok(urls.length > 0);
    urls.forEach(official);
  }
});

example("P01", async t => {
  const r = await good("search_precedents", { caseNo, court: "대법원" });
  const row = records(r, items + "|precedents|cases").find(x => field(x, "caseNo|사건번호") === caseNo);
  assert.ok(row);
  assert.equal(scalar(row, "court|courtName|법원명"), "대법원");
  assert.equal(scalar(row, "caseName|사건명|title"), "퇴직금");
  assert.equal(day(row, "date|decided|decisionDate|선고일자|선고일"), "2006-12-07");

  t.signal.throwIfAborted();
  const p = await good("get_precedent", { id: numericId(row), fullText: true, maxChars: 1000 });
  official(need(p, "link"));
  for (const names of [
    "issues|points|holdings|판시사항", "summary|판결요지",
    "referenceArticles|refArticles|statutes|참조조문", "referenceCases|refCases|precedents|참조판례",
  ]) {
    content(need(p, names));
  }
  const full = scalar(p, "fullText|전문|body");
  assert.ok([...full].length <= 1000);
  assert.ok(full.replace(/\s/g, "").includes(quote.replace(/\s/g, "")));
  assert.equal(need(p, "truncated"), true);
});

const heading = "[관련 판결] 대법원 2006. 12. 7. 선고 " + caseNo + " 판결";

function verdict(root: Obj, expected: string) {
  const labels = [
    "일치", "근사", "불일치", "전문 못 찾음", "같은 사건번호의 다른 법원 판결만 있음",
    "요약", "조문 없음", "확인 못 함", "제목 다름",
  ];
  const tags = values(root).filter(v => typeof v === "string" && labels.includes(v));
  assert.deepEqual([...new Set(tags)], [expected], "Wrong or ambiguous item verdict");
}

for (const [id, line, expected] of [
  ["C01", quote, "일치"],
  ["C02", "이 사건을 남극 관측소의 우편물 분류 절차에 편입하도록 명한다.", "불일치"],
]) {
  example(id, async () => {
    const r = await good("check_citations", { text: heading + "\n“" + line + "”" });
    verdict(r, expected);
  });
}

for (const [id, article, expected, gate] of [
  ["V01", "제2조(정의) 제1항 제3호", "일치", "pass"],
  ["V02", "제999조 제1항 제3호", "조문 없음", "block"],
]) {
  example(id, async () => {
    const r = await good("verify_law_citations", { text: law + " " + article + "\n" + articleQuote, asOf });
    assert.equal(r.gate, gate);
    verdict(r, expected);
  });
}

example("U01", async () => {
  const r = await good("get_upcoming_changes", { law, limit: 2 });
  content(need(r, "current"));
  if (list(r, "upcoming", true).length === 0) return;
  content(need(r, "base"));
  content(need(r, "target"));
  const changes = list(r, "changes|articles|diff", true);
  assert.ok(changes.length <= 2);
  for (const c of changes) {
    assert.ok(obj(c));
    const kind = scalar(c, "type|kind|change|changeType|구분");
    assert.match(kind, /신설|개정|변경|삭제|add|new|modif|chang|delet|remov/i);
    if (!/신설|add|new/i.test(kind)) content(need(c, "before|old|개정전"));
    if (!/삭제|delet|remov/i.test(kind)) content(need(c, "after|new|개정후"));
  }
});

example("U02", async () => {
  await invalid("get_upcoming_changes", { law, effective: "not-a-date" }, validation);
});

type Flow = {
  id: string;
  search: string;
  detail: string;
  args: Obj;
  lists: string;
  fields: string[];
  detailFields: string[];
};

const flows: Flow[] = [
  {
    id: "I01", search: "search_interpretations", detail: "get_interpretation",
    args: { source: "moleg", query: "유급휴가", display: 2 }, lists: "interpretations",
    fields: ["caseNo|안건번호|number", "caseName|안건명|title", "agency|기관|해석기관|ministry", "date|해석일|interpretationDate"],
    detailFields: ["question|질의요지", "answer|reply|회답", "reason|reasons|이유"],
  },
  {
    id: "A01", search: "search_admin_rules", detail: "get_admin_rule",
    args: { query: "최저임금", history: true, display: 2 }, lists: "rules",
    fields: [], detailFields: ["articles|조문|body"],
  },
  {
    id: "D01", search: "search_decisions", detail: "get_decision",
    args: { source: "detc", query: "최저임금법", display: 2 }, lists: "decisions",
    fields: ["title|name|제목|사건명|caseName", "date|decisionDate|결정일|종국일자"],
    detailFields: ["sections"],
  },
  {
    id: "O01", search: "search_ordinances", detail: "get_ordinance",
    args: { query: "생활임금", display: 2 }, lists: "ordinances",
    fields: [], detailFields: [agency + "|담당부서", "articles|조문|body", "addenda|supplement|부칙"],
  },
];

for (const f of flows) {
  example(f.id, async t => {
    const index = await good(f.search, f.args);
    const rows = records(index, items + "|" + f.lists);
    assert.ok(rows.length <= 2);
    for (const row of rows) {
      numericId(row);
      for (const k of f.fields) {
        if (k.startsWith("date|")) day(row, k);
        else scalar(row, k);
      }
    }
    if (f.id === "A01") {
      const total = Number(scalar(index, "total"));
      assert.ok(Number.isSafeInteger(total) && total >= rows.length);
    }

    t.signal.throwIfAborted();
    const args: Obj = { id: numericId(rows[0]) };
    if (f.args.source) args.source = f.args.source;
    const detail = await good(f.detail, args);
    for (const k of f.detailFields) content(need(detail, k));
    if (f.id === "A01") {
      need(detail, "addenda|supplement|부칙");
      need(detail, "reason|reasons|revisionReason|제개정이유");
    }
    if (f.id === "O01") {
      day(detail, issued);
      day(detail, effective);
    }
    if (f.id === "D01") {
      const s = need(detail, "sections");
      if (Array.isArray(s)) {
        assert.ok(s.every(x => obj(x) &&
          scalar(x, "name|label|title|key") && scalar(x, "text|content|body|value")));
      } else {
        assert.ok(obj(s) && Object.entries(s).every(([k, v]) => k.trim() && typeof v === "string"));
      }
    }
  });
}

example("T01", async () => {
  const r = await good("get_three_tier_comparison", {
    law, articles: ["제11조"], mode: "delegation",
  });
  const rows = records(r, items + "|comparisons|articles");
  assert.ok(rows.some(row => {
    const upper = field(row, "law|article|lawArticle|법률");
    const lower = field(row, "decree|decrees|decreeArticles|시행령");
    need(row, "rule|rules|ruleArticles|시행규칙");
    return values(upper).some(x => typeof x === "string" && /제\s*11\s*조/.test(x))
      && values(lower).some(x => typeof x === "string" && /[가-힣]/.test(x));
  }));
});

example("H01", async () => {
  const r = await good("get_law_hierarchy", { law });
  const meta = field(r, "law|current|base");
  const head = obj(meta) ? meta : r;
  numericId(head, version);
  day(head, issued);
  day(head, effective);
  const groups = field(r, "hierarchy|relations|related");
  const g = obj(groups) ? groups : r;
  for (const k of [
    "decrees|decree|시행령", "rules|시행규칙|enforcementRules",
    "adminRules|행정규칙", "ordinances|자치법규",
  ]) {
    const rows = list(g, k, !/시행/.test(k));
    for (const row of rows) {
      assert.ok(obj(row));
      scalar(row, "name|lawName|title|법령명");
      numericId(row, "id|mst|serial|일련번호");
    }
  }
});

example("W01", async () => {
  const r = await good("explain_legal_term", { term: "통상임금", limit: 2 });
  const rows = records(r, items + "|terms|definitions|dictionary");
  assert.ok(rows.length <= 2);
  for (const row of rows) {
    content(need(row, "definition|meaning|뜻|정의"));
    need(row, "hanja|한자");
    content(need(row, "source|출처"));
  }
});

example("S01", async () => {
  const r = await good("search_articles_by_situation", { query: "연차 유급휴가는 언제 사용할 수 있나요?" });
  for (const row of records(r, items + "|articles")) {
    content(need(row, "article|articleNo|articleText|text|조문|조문내용"));
    day(row, effective);
    scalar(row, agency);
  }
});
// END OF FILE
```

### 사례 표

오류 판정, 공개 필드, 호출 인수의 근거는 이 폴더의 [tools.json](D:/Users/iceam/dev/_goals/klabor_tools_spec/b7_law/tools.json)입니다. 아래 원문 링크는 법령·판결의 사실이나 검색어를 확인하는 데 사용했습니다.

| ID | 입력 | 기대 | 근거 URL |
|---|---|---|---|
| N01 | 근로기준법 이름 검색. 장애 환경에서도 같은 입력 | 정상 시 해당 법령 행에 ID·판 번호·공포일·시행일·부처가 있다. 장애 시 응답에서 키 또는 네트워크 원인을 식별할 수 있다. 조용한 빈 목록은 실패한다. | [근로기준법](https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1033331373) |
| E01 | `query: ""` | 빈 질의를 입력 오류로 알린다. | [공개 스키마](D:/Users/iceam/dev/_goals/klabor_tools_spec/b7_law/tools.json) |
| E02 | `asOf: "2025-02-30"` | 달력에 없는 날을 거부한다. 3월로 보정하거나 오늘 판을 반환하면 실패한다. | [공개 명세](D:/Users/iceam/dev/_goals/klabor_tools_spec/b7_law/tools.json) |
| E03 | 합성 법령명 `큐에이검증용가상법령자갈별나무` | 검색 결과가 비거나 미발견을 명시한다. | [공개 명세](D:/Users/iceam/dev/_goals/klabor_tools_spec/b7_law/tools.json) |
| E04 | 합성 사건번호 `2004다99999999999` | 검색 결과가 비거나 미발견을 명시한다. | [판례 검색 명세](D:/Users/iceam/dev/_goals/klabor_tools_spec/b7_law/tools.json) |
| E05 | 숫자 형식에 맞는 미발견 판례 ID `999999999999` | 미발견 사유를 표시한다. 성공 응답에 다른 판결 전문이 실리면 실패한다. | [판례 본문 명세](D:/Users/iceam/dev/_goals/klabor_tools_spec/b7_law/tools.json) |
| L01 | 2026-12-08 기준 근로기준법 제2조와 제999조 동시 조회 | 제2조에서 제목 ‘정의’와 해당 판의 본문을 확인한다. 제999조는 `missing`에 들어간다. | [기준일의 제2조](https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1033331373) |
| L02 | 근로기준법 제2조 연혁 | 각 판에 판 번호·공포일·시행일이 있고 오래된 판부터 표시한다. | [근로기준법 연혁 원문](https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=199151) |
| L03 | 근로기준법 시행규칙, 서식, 상한 2 | 반환된 각 행에 서식 표기·제목·공포일·법제처 파일 주소가 있다. | [근로기준법 시행규칙 서식](https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=269393) |
| P01 | 대법원 `2004다29736` 검색 후 반환 ID로 전문 1,000자 조회 | 같은 행의 사건명은 ‘퇴직금’, 선고일은 2006-12-07이다. 상세 응답에 판시사항·요지·참조자료·주문이 있고, 긴 전문을 자른 사실을 표시한다. | [대법원 판결 전문](https://law.go.kr/precInfoP.do?precSeq=194093) |
| C01 | 판결 머리줄과 실제 주문 | 해당 인용이 `일치`로 판정된다. | [판결 주문](https://law.go.kr/precInfoP.do?precSeq=194093) |
| C02 | 같은 머리줄에 주문을 가상의 우편물 분류 문장으로 교체 | `불일치`로 판정된다. 전문 미발견은 통과시키지 않는다. | [판결 주문](https://law.go.kr/precInfoP.do?precSeq=194093) |
| V01 | 기준일 제2조제1항제3호와 실제 ‘근로’ 정의 문장 | 해당 조·항·호가 존재하여 `일치`, `gate=pass`이다. | [제2조제1항제3호](https://www.law.go.kr/lsLinkCommonInfo.do?chrClsCd=010202&lsJoLnkSeq=1033331373) |
| V02 | 같은 정의 문장을 두고 직접 인용 번호를 제999조로 변경 | `조문 없음`, `gate=block`이다. | [근로기준법 본문](https://www.law.go.kr/법령/근로기준법) |
| U01 | 근로기준법 시행 예정 개정, 상한 2 | 현행 판과 예정 목록을 반환한다. 예정 판이 있는 경우 비교 기준판·대상판과 변경 종류별 전후 본문을 확인한다. | [근로기준법](https://www.law.go.kr/법령/근로기준법) |
| U02 | `effective: "not-a-date"` | 예정일 형식 오류를 알린다. | [공개 명세](D:/Users/iceam/dev/_goals/klabor_tools_spec/b7_law/tools.json) |
| I01 | 법제처의 ‘유급휴가’ 해석 검색 → 같은 기관·반환 ID로 상세 조회 | 검색 행에 안건번호·안건명·기관·해석일이 있다. 상세에 질의요지·회답·이유가 있다. | [법제처 유급휴가 해석례](https://law.go.kr/expcInfoP.do?expcSeq=327719) |
| A01 | ‘최저임금’ 행정규칙 연혁 포함 검색 → 반환 ID로 조회 | `total`이 반환 행 수 이상이다. 상세에서 본문과 부칙·제개정이유 칸을 확인한다. | [최저임금 고시](https://www.law.go.kr/admRulInfoP.do?admRulSeq=2100000262710) |
| D01 | 헌법재판소 ‘최저임금법’ 검색 → 같은 기관·반환 ID로 조회 | 제목·날짜·ID가 있고, `sections`에 본문 칸 이름과 원문이 함께 있다. | [헌법재판소 결정문](https://law.go.kr/detcInfoP.do?detcSeq=170671) |
| O01 | ‘생활임금’ 자치법규 검색 → 반환 ID로 조회 | 공포일·시행일·담당부서·조문·부칙을 확인한다. 특정 지자체가 첫 행일 필요는 없다. | [생활임금 조례 원문 예시](https://www.law.go.kr/LSW/ordinInfoP.do?ordinSeq=1447891) |
| T01 | 근로기준법 제11조 위임 비교 | 제11조 행에서 법률과 하위 시행령을 함께 확인한다. | [법 제11조와 연결된 시행령](https://www.law.go.kr/LSW/LsiJoLinkP.do?docType=JO&joNo=000700000&languageType=KO&lsNm=근로기준법시행령&paras=1) |
| H01 | 근로기준법 체계도 | 판 정보와 네 규정 분류를 확인한다. 반환된 규정마다 이름·일련번호가 있다. | [근로기준법 시행규칙](https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=269393) |
| W01 | ‘통상임금’, 상한 2 | 반환된 용어마다 뜻·한자 칸·출처가 있다. 정의 문장 전체를 고정하지 않는다. | [근로기준법 시행령 제6조](https://www.law.go.kr/LSW/lsLinkCommonInfo.do?ancYnChk=&chrClsCd=010202&lsJoLnkSeq=1031431415) |
| S01 | 연차 유급휴가 사용 시기에 관한 질문 | 결과 행에서 관련 조문·시행일·소관 부처를 확인한다. 순위나 첫 번째 조문은 고정하지 않는다. | [근로기준법 제60조](https://www.law.go.kr/lsLinkProc.do?joNo=006000&lsNm=근로기준법&mode=11) |

### 보류 목록

- **실서비스 실행과 결과 기록.** 공개 연결부가 주입된 시험 환경에서 실행해야 24개 사례의 실제 통과 여부를 확정할 수 있습니다. 이번에 확인한 범위는 구문과 시험 등록까지입니다.
- **장애 조건 재현.** `QA_LAW_FAULT=key` 또는 `network`는 N01의 기대값만 선택합니다. 실제 키 누락·거부나 법제처 방향 연결 차단은 시험 대상 서버의 격리 환경에 설정해야 합니다. 장애 환경에서는 N01 한 건만 실행합니다.
- **응답 필드 표기.** `tools.json`은 일부 결과를 한국어로 설명하고 출력 JSON 스키마를 제공하지 않습니다. 최초 실호출에서 `Missing response field`가 발생하면 해당 값이 실제로 빠졌는지, 다른 키나 중첩 위치에 있는지 공개 응답으로 대조해야 합니다.
- **범위.** `find_branch`는 건강보험 관할 지사 조회 도구여서 제외했습니다. 법령해석 기관은 `moleg`, 기관 결정례는 `detc`로 대표 시험했습니다. 다른 기관별 응답 차이는 미검증입니다.