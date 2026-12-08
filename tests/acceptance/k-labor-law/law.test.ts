import { describe, expect, it } from "vitest";
import { tools, type ToolResult } from "./public-call";
import assert from "node:assert/strict";

type Obj = Record<string, unknown>;

const law = "근로기준법";
const asOf = "2026-12-08";
const caseNo = "2004다29736";
const missingLaw = "큐에이검증용가상법령자갈별나무";
const quote = "원심판결을 파기하고, 사건을 부산고등법원에 환송한다.";
const articleQuote = "“근로”란 정신노동과 육체노동을 말한다.";

// Unset or empty runs every case against the normal public connection.
// "key" and "network" run only N01 against a fault supplied by the runner.
const fault = process.env.QA_LAW_FAULT ?? "";
if (!["", "key", "network"].includes(fault)) {
  throw new Error("QA_LAW_FAULT must be unset, empty, key, or network");
}

const usage = new Map<string, number>();
let totalCalls = 0;

function call(name: string, args: Obj) {
  const next = (usage.get(name) ?? 0) + 1;
  expect(next, `Call budget exceeded for ${name}`).toBeLessThanOrEqual(4);
  expect(totalCalls + 1, "Suite call budget exceeded").toBeLessThanOrEqual(29);
  usage.set(name, next);
  totalCalls += 1;
  return tools().call(name, args);
}

function obj(value: unknown): value is Obj {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function values(value: unknown): unknown[] {
  if (Array.isArray(value)) return value.flatMap(values);
  if (obj(value)) return Object.values(value).flatMap(values);
  return [value];
}

function spelling(value: string): string {
  return value.replace(/[\s_-]/g, "").toLowerCase();
}

function field(row: Obj, names: string): unknown {
  const allowed = names.split("|").map(spelling);
  return Object.entries(row).find(([key]) => allowed.includes(spelling(key)))?.[1];
}

function need(row: Obj, names: string): unknown {
  const value = field(row, names);
  expect(value, `Missing response field ${names}`).toBeDefined();
  return value;
}

function scalar(row: Obj, names: string): string {
  const value = need(row, names);
  expect(typeof value === "string" || typeof value === "number", names).toBe(true);
  const text = String(value).trim();
  expect(text, names).not.toBe("");
  return text;
}

function day(row: Obj, names: string): string {
  const value = scalar(row, names);
  const match = /^(\d{4})\s*(?:[-./년]\s*)?(\d{1,2})\s*(?:[-./월]\s*)?(\d{1,2})[.일]?$/.exec(value);
  assert.ok(match, `Invalid date in ${names}: ${value}`);
  const iso = [match[1], match[2].padStart(2, "0"), match[3].padStart(2, "0")].join("-");
  expect(new Date(iso).toISOString().slice(0, 10), names).toBe(iso);
  return iso;
}

function numericId(row: Obj, names = "id"): string {
  const id = scalar(row, names);
  expect(id, names).toMatch(/^\d+$/);
  return id;
}

function list(root: Obj, names: string, allowEmpty = false): unknown[] {
  const value = need(root, names);
  assert.ok(Array.isArray(value), `Expected an array in ${names}`);
  if (!allowEmpty) expect(value.length, `Empty ${names}`).toBeGreaterThan(0);
  return value;
}

function records(root: Obj, names: string): Obj[] {
  const rows = list(root, names);
  assert.ok(rows.every(obj), `Expected records in ${names}`);
  return rows;
}

function content(value: unknown): void {
  expect(
    values(value).some(item => typeof item === "string" && item.trim().length > 0),
    "Missing text",
  ).toBe(true);
}

function official(link: unknown): void {
  assert.ok(typeof link === "string", "Expected an official URL");
  const url = new URL(link);
  expect(url.protocol).toMatch(/^https?:$/);
  expect(url.hostname).toMatch(/(^|\.)law\.go\.kr$/i);
}

const dep = /(?:LAW_OC|API\s*키|승인키|인증키).{0,45}(?:없|필요|누락|실패|유효하지|설정|invalid|missing|required)|(?:missing|invalid|unset|no)\s+.{0,20}(?:key|LAW_OC)|인증.{0,10}(?:실패|오류)|unauthori[sz]ed|forbidden|\b40[13]\b/i;
const net = /네트워크|연결.{0,8}(실패|오류)|시간\s*초과|통신.{0,8}(오류|실패)|fetch failed|network|timeout|timed out|EAI_AGAIN|ENOTFOUND|ECONN|ETIMEDOUT|upstream|\b50[234]\b/i;
const miss = /not[\s_-]*found|no[\s_-]*(result|match)|없[는음습다]|찾[지을]\s*못|미검색|0\s*건/i;
const validation = /올바|입력|형식|유효|비어|필수|날짜|달력|invalid|validation|date format|too.small|at least|minimum|required|YYYY-MM-DD/i;

const items = "items|results|rows|list";
const effective = "effective|effectiveDate|enforcementDate|시행일|시행일자";
const issued = "promulgated|promulgationDate|promulgatedDate|issued|공포일|공포일자";
const agency = "ministry|department|소관부처|소관부처명";
const version = "mst|판번호|법령일련번호";
const caption = "title|name|제목";

function failed(result: ToolResult): boolean {
  return result.isError || result.data.ok === false ||
    result.data.success === false || !!result.data.error;
}

function message(result: ToolResult): string {
  return [result.text, ...values(result.data)]
    .filter(value => typeof value === "string" || typeof value === "number")
    .join(" ");
}

function payload(result: ToolResult): Obj {
  return obj(result.data.data) ? result.data.data : result.data;
}

async function good(name: string, args: Obj): Promise<Obj> {
  const result = await call(name, args);
  expect(failed(result), `${name} returned an error`).toBe(false);
  return payload(result);
}

async function invalid(name: string, args: Obj, reason: RegExp): Promise<void> {
  let result: ToolResult;
  try {
    result = await call(name, args);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    expect(text).not.toMatch(net);
    expect(text).not.toMatch(dep);
    expect(text).toMatch(reason);
    return;
  }

  const text = message(result);
  expect(text).not.toMatch(net);
  expect(text).not.toMatch(dep);
  expect(failed(result), "Invalid input reported as successful").toBe(true);
  expect(text).toMatch(reason);
}

async function absent(name: string, args: Obj, collections?: string): Promise<void> {
  const result = await call(name, args);
  const text = message(result);
  expect(text).not.toMatch(net);
  expect(text).not.toMatch(dep);
  if (failed(result)) {
    expect(text).toMatch(miss);
    return;
  }

  const root = payload(result);
  if (collections) {
    expect(list(root, collections, true)).toHaveLength(0);
    return;
  }
  expect(text).toMatch(miss);
  const full = values(field(root, "fullText|전문|body"));
  expect(full.some(value => typeof value === "string" && value.trim())).toBe(false);
}

function verdict(root: Obj, expected: string): void {
  const labels = [
    "일치", "근사", "불일치", "전문 못 찾음", "같은 사건번호의 다른 법원 판결만 있음",
    "요약", "조문 없음", "확인 못 함", "제목 다름",
  ];
  const tags = values(root).filter(value => typeof value === "string" && labels.includes(value));
  expect([...new Set(tags)], "Wrong or ambiguous item verdict").toEqual([expected]);
}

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
    fields: [
      "caseNo|안건번호|number", "caseName|안건명|title",
      "agency|기관|해석기관|ministry", "date|해석일|interpretationDate",
    ],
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
    fields: ["name", "government"], detailFields: ["department"],
  },
];

describe.sequential("법령 공개 도구", () => {
  it("N01", async () => {
    const result = await call("search_laws", { query: law, display: 10 });
    const text = message(result);
    const root = payload(result);
    if (fault) {
      expect(text, "Missing public failure reason").toMatch(fault === "key" ? dep : net);
      const rows = root.laws;
      expect(!Array.isArray(rows) || rows.length === 0, "Fault profile returned results").toBe(true);
      return;
    }

    const reason = dep.test(text) ? "Public API credential error" :
      net.test(text) ? "Public API connection error" : "Unexplained lookup failure";
    expect(failed(result), reason).toBe(false);
    const row = records(root, "laws").find(item => item.law === law);
    assert.ok(row, "Known law missing from lookup");
    expect(numericId(row, "lawId")).toMatch(/^\d{6}$/);
    numericId(row, "mst");
    day(row, "promulgated");
    day(row, "effective");
    scalar(row, "ministry");
    for (const key of ["kind", "revision", "status", "link"]) need(row, key);
  }, 60_000);

  const normal = it.skipIf(fault !== "");

  normal("E01", async () => {
    await invalid("search_laws", { query: "" }, validation);
  }, 60_000);

  normal("E02", async () => {
    await invalid("get_law_articles", { law, articles: ["제2조"], asOf: "2025-02-30" }, validation);
  }, 60_000);

  normal("E03", async () => {
    await absent("search_laws", { query: missingLaw }, items + "|laws");
  }, 60_000);

  normal("E04", async () => {
    await absent("search_precedents", { caseNo: "2004다99999999999" }, items + "|precedents|cases");
  }, 60_000);

  normal("E05", async () => {
    await absent("get_precedent", { id: "999999999999" });
  }, 60_000);

  normal("L01", async () => {
    const root = await good("get_law_articles", { law, articles: ["제2조", "제999조"], asOf });
    expect(root.law).toBe(law);
    expect(numericId(root, "lawId")).toMatch(/^\d{6}$/);
    expect(day(root, "asOf")).toBe(asOf);
    scalar(root, "retrievedAt");
    need(root, "notice");
    need(root, "source");

    const meta = root.version;
    assert.ok(obj(meta), "Expected version metadata");
    numericId(meta, "mst");
    expect(day(meta, "effective") <= asOf, "Version takes effect after asOf").toBe(true);
    day(meta, "promulgated");
    numericId(meta, "promulgationNo");
    need(meta, "revision");
    need(meta, "status");
    official(meta.link);

    const hit = records(root, "articles").find(row =>
      /^(?:제\s*)?0*2\s*(?:조)?(?:\s*\(정의\))?$/.test(String(row.article).trim()),
    );
    assert.ok(hit, "Article 2 missing from articles");
    expect(hit.articleTitle).toContain("정의");
    expect(hit.articleText).toContain("정신노동과 육체노동");
    const missing = values(list(root, "missing")).map(String);
    expect(missing.some(value => /999/.test(value))).toBe(true);
    expect(missing.some(value => /^(제)?2(조)?$/.test(value))).toBe(false);
  }, 60_000);

  normal("L02", async () => {
    const root = await good("get_article_history", { law, article: "제2조" });
    const rows = records(root, items + "|history|versions|entries");
    for (const row of rows) {
      numericId(row, version);
      day(row, issued);
      day(row, effective);
    }
    const sorted = (dates: string[]) => dates.every((date, i) => i === 0 || dates[i - 1] <= date);
    expect([issued, effective].some(key => sorted(rows.map(row => day(row, key))))).toBe(true);
  }, 60_000);

  normal("L03", async () => {
    const root = await good("list_law_forms", { law: law + " 시행규칙", kind: "서식", limit: 2 });
    const rows = records(root, items + "|forms");
    expect(rows.length).toBeLessThanOrEqual(2);
    for (const row of rows) {
      expect(scalar(row, "label|표기|번호|formNo|no|number")).toMatch(/서식/);
      scalar(row, caption);
      day(row, issued);
      const urls = [field(row, "file"), field(row, "pdf")].filter(Boolean);
      expect(urls.length).toBeGreaterThan(0);
      urls.forEach(official);
    }
  }, 60_000);

  normal("P01", async () => {
    const deadline = Date.now() + 60_000;
    const index = await good("search_precedents", { caseNo, court: "대법원" });
    const row = records(index, items + "|precedents|cases")
      .find(item => field(item, "caseNo|사건번호") === caseNo);
    assert.ok(row, "Known case missing from lookup");
    expect(scalar(row, "court|courtName|법원명")).toBe("대법원");
    expect(scalar(row, "caseName|사건명|title")).toBe("퇴직금");
    expect(day(row, "date|decided|decisionDate|선고일자|선고일")).toBe("2006-12-07");

    const maxChars = 1000;
    expect(Date.now(), "Case timed out before detail lookup").toBeLessThan(deadline);
    const detail = await good("get_precedent", { id: numericId(row), fullText: true, maxChars });
    official(need(detail, "link"));
    for (const names of [
      "issues|points|holdings|판시사항", "summary|판결요지",
      "referenceArticles|refArticles|statutes|참조조문", "referenceCases|refCases|precedents|참조판례",
    ]) {
      content(need(detail, names));
    }
    const full = scalar(detail, "fullText|전문|body");
    const truncated = detail.truncated;
    assert.ok(typeof truncated === "string", "Expected a full-text truncation notice");
    expect(truncated).toContain("maxChars");
    const notice = /전문\s*([\d,]+)\s*자\s*중\s*앞의\s*([\d,]+)\s*자만\s*실었습니다/;
    const match = notice.exec(truncated);
    assert.ok(match, "Missing full-text truncation notice");
    expect(Number(match[1].replace(/,/g, ""))).toBeGreaterThan(maxChars);
    expect(Number(match[2].replace(/,/g, ""))).toBe(maxChars);
    expect(full.split(notice)[0]).toMatch(/[가-힣]/);
  }, 60_000);

  const heading = "[관련 판결] 대법원 2006. 12. 7. 선고 " + caseNo + " 판결";
  for (const [id, line, expected] of [
    ["C01", quote, "일치"],
    ["C02", "이 사건을 남극 관측소의 우편물 분류 절차에 편입하도록 명한다.", "불일치"],
  ] as const) {
    normal(id, async () => {
      const root = await good("check_citations", { text: heading + "\n“" + line + "”" });
      verdict(root, expected);
    }, 60_000);
  }

  for (const [id, article, expected, gate] of [
    ["V01", "제2조(정의) 제1항 제3호", "일치", "pass"],
    ["V02", "제999조 제1항 제3호", "조문 없음", "block"],
  ] as const) {
    normal(id, async () => {
      const root = await good("verify_law_citations", { text: law + " " + article + "\n" + articleQuote, asOf });
      expect(root.gate).toBe(gate);
      verdict(root, expected);
    }, 60_000);
  }

  normal("U01", async () => {
    const root = await good("get_upcoming_changes", { law, limit: 2 });
    const upcoming = list(root, "upcoming", true);
    if (upcoming.length === 0) {
      expect(
        values(need(root, "current")).some(value => typeof value === "string" && value.trim().length > 0),
        "With no upcoming version, the response must still identify the current version",
      ).toBe(true);
      return;
    }
    content(need(root, "current"));
    content(need(root, "base"));
    content(need(root, "target"));
    const changes = list(root, "changes|articles|diff", true);
    expect(changes.length).toBeLessThanOrEqual(2);
    for (const change of changes) {
      assert.ok(obj(change), "Expected an article change record");
      const kind = scalar(change, "type|kind|change|changeType|구분");
      expect(kind).toMatch(/신설|개정|변경|삭제|add|new|modif|chang|delet|remov/i);
      if (!/신설|add|new/i.test(kind)) content(need(change, "before|old|개정전"));
      if (!/삭제|delet|remov/i.test(kind)) content(need(change, "after|new|개정후"));
    }
  }, 60_000);

  normal("U02", async () => {
    await invalid("get_upcoming_changes", { law, effective: "not-a-date" }, validation);
  }, 60_000);

  for (const flow of flows) {
    normal(flow.id, async () => {
      const deadline = Date.now() + 60_000;
      const index = await good(flow.search, flow.args);
      const rows = records(index, flow.id === "O01" ? "ordinances" : items + "|" + flow.lists);
      expect(rows.length).toBeLessThanOrEqual(2);
      for (const row of rows) {
        numericId(row);
        for (const key of flow.fields) {
          if (key.startsWith("date|")) day(row, key);
          else scalar(row, key);
        }
        if (flow.id === "O01") {
          for (const key of ["ordinanceId", "promulgationNo", "kind", "field", "revision"]) {
            need(row, key);
          }
          day(row, "effective");
          day(row, "promulgated");
        }
      }
      if (flow.id === "A01" || flow.id === "O01") {
        const total = Number(scalar(index, "total"));
        expect(Number.isSafeInteger(total)).toBe(true);
        expect(total).toBeGreaterThanOrEqual(rows.length);
      }

      const args: Obj = { id: numericId(rows[0]) };
      if (flow.args.source) args.source = flow.args.source;
      expect(Date.now(), "Case timed out before detail lookup").toBeLessThan(deadline);
      const detail = await good(flow.detail, args);
      for (const key of flow.detailFields) content(need(detail, key));
      if (flow.id === "A01") {
        const supplementary = detail.supplementary;
        expect(
          typeof supplementary === "string" ||
          (Array.isArray(supplementary) && supplementary.every(item => typeof item === "string")),
          "Expected supplementary to be a string or an array of strings",
        ).toBe(true);
        need(detail, "reason|reasons|revisionReason|제개정이유");
      }
      if (flow.id === "O01") {
        expect(detail.name).toBe(rows[0].name);
        expect(detail.government).toBe(rows[0].government);
        day(detail, "promulgated");
        day(detail, "effective");
        const articles = records(detail, "articles");
        for (const article of articles) {
          need(article, "articleTitle");
          expect(typeof article.articleText).toBe("string");
        }
        content(articles.map(article => article.articleText));
        expect(typeof detail.supplementary).toBe("string");
      }
      if (flow.id === "D01") {
        const sections = need(detail, "sections");
        if (Array.isArray(sections)) {
          for (const section of sections) {
            assert.ok(obj(section), "Expected a section record");
            scalar(section, "name|label|title|key");
            scalar(section, "text|content|body|value");
          }
        } else {
          assert.ok(obj(sections), "Expected a section map");
          for (const [key, value] of Object.entries(sections)) {
            expect(key.trim()).not.toBe("");
            expect(typeof value).toBe("string");
          }
        }
      }
    }, 60_000);
  }

  normal("T01", async () => {
    const root = await good("get_three_tier_comparison", {
      law, articles: ["제11조"], mode: "delegation",
    });
    const rows = records(root, items + "|comparisons|articles");
    expect(rows.some(row => {
      const upper = field(row, "law|article|lawArticle|법률");
      const lower = field(row, "decree|decrees|decreeArticles|시행령");
      need(row, "rule|rules|ruleArticles|시행규칙");
      return values(upper).some(value => typeof value === "string" && /제\s*11\s*조/.test(value))
        && values(lower).some(value => typeof value === "string" && /[가-힣]/.test(value));
    })).toBe(true);
  }, 60_000);

  normal("H01", async () => {
    const root = await good("get_law_hierarchy", { law });
    const head = root.basic;
    assert.ok(obj(head), "Expected basic law metadata");
    expect(head.name).toBe(law);
    scalar(head, "kind");
    numericId(head, "id");
    numericId(head, "serial|mst");
    day(head, "issuedAt");
    day(head, "effectiveAt");
    numericId(head, "promulgationNo");

    const rows = records(root, "rows");
    for (const row of rows) {
      scalar(row, "kind");
      scalar(row, "name");
      numericId(row, "serial|mst");
      for (const key of ["id", "issuedAt", "effectiveAt"]) need(row, key);
    }
    for (const suffix of ["시행령", "시행규칙"]) {
      expect(rows.some(row => row.name === `${law} ${suffix}`), `Missing ${suffix}`).toBe(true);
    }
  }, 60_000);

  normal("W01", async () => {
    const root = await good("explain_legal_term", { term: "통상임금", limit: 2 });
    const rows = records(root, "definitions");
    expect(rows.length).toBeLessThanOrEqual(2);
    for (const row of rows) {
      const dictionary = scalar(row, "dictionary");
      scalar(row, "term");
      content(need(row, "definition"));
      need(row, "hanja");
      if (dictionary === "법령정의사전") content(need(row, "source"));
    }
  }, 60_000);

  normal("S01", async () => {
    const root = await good("search_articles_by_situation", {
      query: "연차 유급휴가는 언제 사용할 수 있나요?",
    });
    for (const row of records(root, items + "|articles")) {
      content(need(row, "article|articleNo|articleText|text|조문|조문내용"));
      day(row, effective);
      scalar(row, agency);
    }
  }, 60_000);
});
// END OF FILE
