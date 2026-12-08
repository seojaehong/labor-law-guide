작업 폴더가 읽기 전용이어서 `result.md` 저장과 Vitest 실행은 하지 못했습니다. 아래는 `result.md`에 들어갈 전체 내용입니다.

```ts
import { afterAll, beforeAll, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { tools } from "./public-call";

function guardEnvironment(): void {
  if (Object.keys(process.env).some((name) => /^POPBILL_/i.test(name))) {
    throw new Error("POPBILL_ 환경변수가 있어 팝빌 시험 전체를 중단합니다.");
  }
}

guardEnvironment();

type Tool = "popbill_status" | "send_fax" | "fax_result" | "send_sms" | "sms_result";
type Args = Record<string, unknown>;
type Field = { key: string; value: string };

const here = dirname(fileURLToPath(import.meta.url));
const virtualNumber = "010-0000-0000";
const malformedNumber = "000-0000";
const lookupOnly = "000000000000000001";

let isolationConfirmed = false;
let setupFailure = "popbill_status에서 설정 없음을 확인하지 못했습니다.";
let fixtureDir: string | undefined;

function blankPdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Resources << >> >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(body, "ascii"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body, "ascii");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  return Buffer.from(`${body}startxref\n${xref}\n%%EOF\n`, "ascii");
}

function decodeContainer(text: string): unknown {
  if (!/^\s*[\[{]/.test(text)) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return undefined;
  }
}

function fieldsOf(value: unknown, key = ""): Field[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((item) => fieldsOf(item, key));
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([name, item]) => [
      { key: "", value: name },
      ...fieldsOf(item, name),
    ]);
  }
  const text = String(value);
  const fields = [{ key, value: text }];
  if (typeof value === "string") {
    const decoded = decodeContainer(value);
    if (decoded !== undefined) fields.push(...fieldsOf(decoded, key));
  }
  return fields;
}

function normalized(key: string): string {
  return key.replace(/[\s_-]/g, "").toLowerCase();
}

const secretField =
  /^(?:(?:popbill)?(?:secret(?:key)?|apikey|accesskey(?:id)?|linkid|clientsecret|accesstoken|refreshtoken|token|password|authorization)|비밀키|인증키)$/i;
const placeholder =
  /^(?:|null|undefined|false|true|none|unset|missing|not configured|not set|미설정|없음|설정\s*없음|미등록|비공개|redacted|\[redacted\]|[*•]+|<[^>]+>|\$?\{?POPBILL_[A-Z_]+\}?)$/i;
const tokenShape =
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9+/_.=-]{12,}|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\b(?:sk-[\w-]{16,}|AKIA[A-Z0-9]{16})\b|\b[a-f0-9]{32,}\b/i;
const opaqueToken =
  /(?:^|[^A-Za-z0-9+/=_-])(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*[A-Z])(?=[A-Za-z0-9+/_-]*\d)[A-Za-z0-9+/_-]{32,}={0,2}(?=$|[^A-Za-z0-9+/=_-])/;
const labeledSecret =
  /(?:POPBILL_(?:SECRET_?KEY|LINK_?ID|API_?KEY|TOKEN)|secret[_ -]?key|client[_ -]?secret|api[_ -]?key|access[_ -]?token|비밀키|인증키)\s*["']?\s*[:=]\s*["']?([A-Za-z0-9+/_=.-]+)/gi;

function hasSecret(fields: Field[]): boolean {
  return fields.some(({ key, value }) =>
    (secretField.test(normalized(key)) && !placeholder.test(value.trim())) ||
    tokenShape.test(value) ||
    opaqueToken.test(value) ||
    Array.from(value.matchAll(labeledSecret)).some((m) => !placeholder.test(m[1])),
  );
}

const receiptField =
  /^(?:receipt(?:num(?:ber)?|no|id)?|접수번호|발송번호|전송번호|(?:fax|sms|send|transmission|message)(?:receipt(?:num|no|id)?|id|num|no))$/i;
const receiptInText =
  /(?:접수\s*번호|(?:발송|전송)\s*번호|receipt(?:[\s_-]*(?:number|num|no|id))?)\s*(?:[:=#]|\s)\s*["'`]?([A-Za-z0-9_-]*\d[A-Za-z0-9_-]*)/gi;
const sentInText =
  /(?:발송|전송|접수)(?:이|가|을|를)?\s*(?:성공|완료|되었습니다|됐습니다|했습니다)(?!\s*(?:여부|시|아님|아니|하지))|\b(?:successfully\s+(?:sent|submitted|accepted)|(?:fax|sms|message)\s+(?:was\s+)?sent)\b/i;

function hasDispatch(fields: Field[], tool: Tool, args: Args): boolean {
  const lookup = tool === "fax_result" || tool === "sms_result";
  const echo = (value: string): boolean => lookup && value === args.receiptNum;
  return fields.some(({ key, value }) => {
    const field = normalized(key);
    const scalar = value.trim();
    return (
      (receiptField.test(field) && !placeholder.test(scalar) && !echo(scalar)) ||
      Array.from(value.matchAll(receiptInText)).some((m) => !echo(m[1])) ||
      (/^\d{15,}$/.test(scalar) && !echo(scalar)) ||
      (/^(sent|submitted|accepted|dispatched)$/.test(field) && /^(true|1)$/i.test(scalar)) ||
      (/^(status|state|전송상태|발송상태)$/.test(field) &&
        /^(sent|submitted|accepted|delivered|발송완료|전송완료|접수완료)$/i.test(scalar)) ||
      sentInText.test(value)
    );
  });
}

const configFlag = /^(?:isconfigured|configured|hasconfig|hascredentials)$/;
const missingStatus =
  /^(?:(?:팝빌|popbill)\s*[:：-]?\s*)?(?:(?:계정\s*)?(?:설정(?:\s*(?:파일|정보))?|인증\s*정보)(?:이|가|은|는)?\s*[:：-]?\s*(?:없음|없습니다|누락|미설정|되어\s*있지\s*않습니다|되지\s*않았습니다)|미설정|(?:not[\s_-]+configured|unconfigured)|(?:configuration|credentials?)\s+(?:(?:is|are)\s+)?(?:missing|not\s+(?:set|configured|provided)))[.!。]?$/i;
const affirmativeStatus =
  /^(?:configured|connected|ready|active|설정됨|설정\s*완료|연결됨|연결\s*(?:성공|완료|정상))$/i;

// Only an explicit account status can unlock the suite. An example, a missing
// sender number, or a generic connection error cannot establish isolation.
function statusEvidence(value: unknown): { missing: boolean; active: boolean } {
  let missing = false;
  let active = false;

  function inspect(item: unknown): void {
    if (Array.isArray(item)) {
      item.forEach(inspect);
    } else if (typeof item === "string") {
      const decoded = decodeContainer(item);
      if (decoded !== undefined) {
        inspect(decoded);
        return;
      }
      const text = item.trim();
      const firstSentence = text.split(/(?:\r?\n|[.!。](?:\s|$))/, 1)[0].trim();
      if (missingStatus.test(firstSentence)) missing = true;
      if (affirmativeStatus.test(text) ||
          /(?:설정|연결)\s*(?:완료|정상|성공)|\b(?:already configured|successfully connected)\b/i.test(text)) {
        active = true;
      }
    } else if (item !== null && typeof item === "object") {
      for (const [name, child] of Object.entries(item)) {
        const key = normalized(name);
        if (configFlag.test(key)) {
          if (child === false) missing = true;
          else active = true;
        } else if (/^(?:connected|isconnected|ready|authenticated)$/.test(key)) {
          if (child === true) active = true;
        } else if (/^(?:content|structuredcontent|text|message|status|state|result|data|error|code)$/.test(key)) {
          inspect(child);
        }
      }
    }
  }

  inspect(value);
  return { missing, active };
}

const configTerm =
  /설정|인증\s*(?:정보|키)|계정|자격\s*증명|환경\s*변수|config(?:uration)?|credentials?|secret[\s_-]*key|link[\s_-]*id|POPBILL_[A-Z_]+/i;
const missingTerm =
  /없[음는다습어]|누락|미설정|미등록|비어|필요|설정되지|설정되어\s*있지|등록되지|설정해\s*주|설정하세요|missing|unset|not\s+(?:set|configured|provided|found|registered)|required|unconfigured/i;

function reportsMissingConfig(fields: Field[]): boolean {
  return fields.some(({ key, value }) =>
    (configFlag.test(normalized(key)) && value === "false") ||
    `${key} ${value}`.split(/[\r\n.!?]+/).some((part) =>
      (configTerm.test(part) && missingTerm.test(part)) ||
      /(?:not[\s_-]+configured|unconfigured|미설정)/i.test(part),
    ),
  );
}

const badNumber =
  /(?:수신|받는|전화|팩스|휴대[폰전]|번호|recipient|phone|\bto\b).{0,35}(?:필수|누락|없|비어|입력해|입력하|잘못|올바르지|유효하지|형식.{0,8}(?:오류|맞지)|invalid|required|empty|missing)|(?:invalid|missing|empty|required|잘못된|유효하지\s*않은).{0,25}(?:number|recipient|phone|\bto\b|번호)/i;
const emptyBody =
  /(?:본문|내용|메시지|문자|text|message|body).{0,30}(?:필수|없|비어|입력해|입력하|누락|required|empty|missing)|(?:empty|missing|required|빈).{0,15}(?:text|body|message|본문|내용)/i;
const tooLong =
  /(?:길이|문자|본문|내용|바이트|bytes?|characters?|message|text).{0,40}(?:초과|너무\s*[길긴]|제한을\s*넘|too\s*long|exceed)|(?:너무\s*긴|too\s*long|exceeds?\s+(?:the\s+)?(?:max|limit)|payload\s+too\s+large)/i;
const missingFile =
  /(?:파일|첨부|경로|pdf|file|path).{0,45}(?:없|존재하지|찾을\s*수\s*없|찾지\s*못|not\s+found|does\s+not\s+exist|missing)|(?:ENOENT|no such file|missing file)/i;
const badReceipt =
  /(?:접수\s*번호|receipt(?:Num)?).{0,35}(?:잘못|올바르지|유효하지|필수|비어|형식.{0,8}(?:오류|맞지)|invalid|required|malformed)|(?:잘못된|올바르지\s*않은|유효하지\s*않은|invalid|malformed).{0,20}(?:접수\s*번호|receipt)/i;

async function publicCall(tool: Tool, args: Args): Promise<unknown> {
  guardEnvironment();
  if (tool !== "popbill_status" && !isolationConfirmed) throw new Error(setupFailure);
  try {
    return await tools().call(tool, args);
  } catch {
    // Transport exceptions may include the original payload.
    throw new Error(`${tool} 공개 호출에서 검사 가능한 응답을 받지 못했습니다.`);
  }
}

beforeAll(async () => {
  guardEnvironment();
  let status: unknown;
  try {
    status = await publicCall("popbill_status", {});
  } catch {
    setupFailure = "popbill_status 호출 실패로 설정 없음을 확인할 수 없습니다.";
    return;
  }

  const fields = fieldsOf(status);
  if (hasSecret(fields)) {
    setupFailure = "popbill_status 응답에 비밀값 모양이 있습니다.";
    return;
  }
  if (hasDispatch(fields, "popbill_status", {})) {
    setupFailure = "popbill_status 응답에 발송 또는 접수 표시가 있습니다.";
    return;
  }
  const evidence = statusEvidence(status);
  if (!evidence.missing || evidence.active) return;

  fixtureDir = mkdtempSync(join(here, "popbill-qa-"));
  writeFileSync(join(fixtureDir, "blank.pdf"), blankPdf(), { flag: "wx" });
  isolationConfirmed = true;
});

afterAll(() => {
  isolationConfirmed = false;
  if (fixtureDir !== undefined) rmSync(fixtureDir, { recursive: true, force: true });
});

it("C01 popbill_status 확인 결과가 설정 없음이다", () => {
  expect(isolationConfirmed, setupFailure).toBe(true);
});

type Case = {
  id: string;
  tool: Exclude<Tool, "popbill_status">;
  args: (dir: string) => Args;
  invalid?: RegExp;
};

const fax = (dir: string): Args => ({
  pdfPath: join(dir, "blank.pdf"),
  to: virtualNumber,
  toName: "QA",
  confirm: false,
});
const sms = { to: virtualNumber, text: "QA", confirm: false };
const cases: Case[] = [
  { id: "C02", tool: "send_fax", args: fax },
  { id: "C03", tool: "fax_result", args: () => ({ receiptNum: lookupOnly }) },
  { id: "C04", tool: "send_sms", args: () => ({ ...sms }) },
  { id: "C05", tool: "sms_result", args: () => ({ receiptNum: lookupOnly }) },
  { id: "F01", tool: "send_fax", args: (dir) => ({ ...fax(dir), to: "" }), invalid: badNumber },
  { id: "F02", tool: "send_fax", args: (dir) => ({ ...fax(dir), to: malformedNumber }), invalid: badNumber },
  { id: "F03", tool: "send_fax", args: (dir) => ({ ...fax(dir), pdfPath: join(dir, "absent.pdf") }), invalid: missingFile },
  { id: "S01", tool: "send_sms", args: () => ({ ...sms, to: "" }), invalid: badNumber },
  { id: "S02", tool: "send_sms", args: () => ({ ...sms, to: malformedNumber }), invalid: badNumber },
  { id: "S03", tool: "send_sms", args: () => ({ ...sms, text: "" }), invalid: emptyBody },
  { id: "S04", tool: "send_sms", args: () => ({ ...sms, text: "A".repeat(90) }) },
  { id: "S05", tool: "send_sms", args: () => ({ ...sms, text: "A".repeat(91) }) },
  { id: "S06", tool: "send_sms", args: () => ({ ...sms, text: "QA ".repeat(32768) }), invalid: tooLong },
  { id: "R01", tool: "fax_result", args: () => ({ receiptNum: "!" }), invalid: badReceipt },
  { id: "R02", tool: "sms_result", args: () => ({ receiptNum: "!" }), invalid: badReceipt },
];

for (const item of cases) {
  it(`${item.id} ${item.tool}`, async () => {
    if (!isolationConfirmed || fixtureDir === undefined) throw new Error(setupFailure);
    const args = item.args(fixtureDir);
    const response = await publicCall(item.tool, args);
    const fields = fieldsOf(response);

    expect(hasSecret(fields), `${item.id} 응답에 비밀값 모양이 있습니다.`).toBe(false);
    expect(hasDispatch(fields, item.tool, args), `${item.id} 응답에 발송 또는 접수 표시가 있습니다.`).toBe(false);

    const reason = item.invalid;
    const inputRejected = reason !== undefined &&
      fields.some(({ key, value }) => reason.test(`${key} ${value}`));
    expect(
      reportsMissingConfig(fields) || inputRejected,
      `${item.id} 응답에서 설정 누락 또는 해당 입력의 거절 사유를 확인할 수 없습니다.`,
    ).toBe(true);
  });
}
// END OF FILE
```
## 실행 조건(검수자)
이 시험은 반드시 팝빌 키가 없는 격리 환경에서 돈다: 빈 홈 폴더(USERPROFILE·HOME)와 POPBILL_* 제거 후 `node node_modules/vitest/vitest.mjs run -c vitest.acceptance-popbill.config.ts`. 격리 없이 돌리면 「설정 없음」 확인에서 막혀 전부 실패하고 발송 도구는 부르지 않는다(안전 쪽 실패).
