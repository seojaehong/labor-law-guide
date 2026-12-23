import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { extractXlsxRows } from "@/lib/office/xlsx/extract";
import { makeXlsxFromSpec, type XlsxSpec, type XlsxSpecSheet } from "@/lib/office/xlsx/make";

const fixture: XlsxSpecSheet = {
  name: "합성 평가표",
  columns: [{ key: "hazard", header: "위험요인" }, { key: "level", header: "위험성" }],
  rows: [{ hazard: "통로 미끄러짐", level: 0 }],
};

async function make(spec: XlsxSpec): Promise<Uint8Array> {
  const result = await makeXlsxFromSpec(spec);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.bytes;
}

describe("표준 엑셀 엔진 수락 기준", () => {
  it("E1 같은 열의 세로 병합만 빈 머리를 채우고 가로 병합의 빈 머리는 열 문자로 둔다", async () => {
    // Build an external workbook so a defect in makeXlsxFromSpec cannot mask an extract defect.
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("외부 평가표");
    sheet.getCell("A1").value = "위험요인";
    sheet.mergeCells("A1:A2");
    sheet.getCell("B2").value = "개선 계획";
    sheet.mergeCells("B2:C2");
    sheet.getCell("D2").value = "위험성";
    sheet.addRow(["통로 미끄러짐", false, "점검", 0, "머리 없는 일반 열"]);

    const bytes = new Uint8Array(await book.xlsx.writeBuffer());
    const result = await extractXlsxRows(bytes, { sheet: sheet.name, headerRow: 2 });
    expect(result.ok, result.reason).toBe(true);
    expect(result.headers).toEqual(["위험요인", "개선 계획", "C", "위험성", "E"]);
    expect(result.rows).toEqual([{
      rowNumber: 3,
      cells: {
        위험요인: { cell: "A3", raw: "통로 미끄러짐" },
        "개선 계획": { cell: "B3", raw: false },
        C: { cell: "C3", raw: "점검" },
        위험성: { cell: "D3", raw: 0 },
        E: { cell: "E3", raw: "머리 없는 일반 열" },
      },
    }]);
  });

  const print = { orientation: "landscape", paper: "A4" } as const;
  const invalid: { name: string; patch: Partial<XlsxSpecSheet>; reason: RegExp }[] = [
    { name: "병합 열 상한 초과", patch: { merges: ["XFC2:XFE2"] }, reason: /병합|merg|invalid column letter:\s*XFE/i },
    { name: "병합 행 상한 초과", patch: { merges: ["A1048576:A1048577"] }, reason: /병합|merg/i },
    { name: "병합 열 역순", patch: { merges: ["B2:A2"] }, reason: /병합|merg/i },
    { name: "병합 행 역순", patch: { merges: ["A4:A3"] }, reason: /병합|merg/i },
    { name: "유효성 열 상한 초과", patch: { validations: [{ range: "XFD2:XFE2", list: ["상"] }] }, reason: /유효성|목록|validat|invalid column letter:\s*XFE/i },
    { name: "유효성 행 상한 초과", patch: { validations: [{ range: "A1048576:A1048577", list: ["상"] }] }, reason: /유효성|목록|validat/i },
    { name: "유효성 열 역순", patch: { validations: [{ range: "B2:A2", list: ["상"] }] }, reason: /유효성|목록|validat/i },
    { name: "유효성 행 역순", patch: { validations: [{ range: "A4:A3", list: ["상"] }] }, reason: /유효성|목록|validat/i },
    { name: "틀고정 열 상한 초과", patch: { freeze: "XFE2" }, reason: /틀\s*고정|freeze|invalid column letter:\s*XFE/i },
    { name: "틀고정 행 상한 초과", patch: { freeze: "B1048577" }, reason: /틀\s*고정|freeze/i },
    { name: "인쇄 제목 행 상한 초과", patch: { print: { ...print, printTitlesRows: "1048576:1048577" } }, reason: /인쇄\s*제목|print/i },
    { name: "인쇄 제목 행 역순", patch: { print: { ...print, printTitlesRows: "3:2" } }, reason: /인쇄\s*제목|print/i },
    { name: "자료 한 칸 32768자", patch: { rows: [{ hazard: "가".repeat(32_768) }] }, reason: /32,?767|길이|문자|length/i },
    { name: "제목 한 칸 32768자", patch: { title: "가".repeat(32_768) }, reason: /32,?767|길이|문자|length/i },
  ];

  it.each(invalid)("E2 $name 입력을 이유와 함께 거절한다", async ({ patch, reason }) => {
    const result = await makeXlsxFromSpec({ sheets: [{ ...fixture, ...patch }] });
    expect(result.ok).toBe(false);
    expect(result).not.toHaveProperty("bytes");
    if (result.ok) throw new Error("잘못된 입력으로 엑셀을 만들었습니다");
    expect(result.errors.join("\n")).toMatch(reason);
  });

  it("E2 XFD·1048576·32767자는 경계 안이며 셀 값도 그대로다", async () => {
    const value = "가".repeat(32_767);
    const bytes = await make({ sheets: [{
      ...fixture,
      rows: [{ hazard: value, level: 0 }],
      merges: ["XFC3:XFD3"],
      validations: [{ range: "B1048576", list: ["상", "하"] }],
      freeze: "XFD2",
      print: { ...print, printTitlesRows: "1048576:1048576" },
    }] });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes.slice().buffer);
    const sheet = book.worksheets[0];
    expect(sheet.getCell("A2").value).toBe(value);
    expect(sheet.getCell("B2").value).toBe(0);
    expect(sheet.getCell("XFD3").master.address).toBe("XFC3");
    expect(sheet.getCell("B1048576").dataValidation).toMatchObject({ type: "list" });
    expect(sheet.views[0]).toMatchObject({ state: "frozen", xSplit: 16_383, ySplit: 1 });
    expect(sheet.pageSetup.printTitlesRow?.replace(/\$/g, "")).toBe("1048576:1048576");
  });

  it.each([1, 2])("E3 %i열 표의 info는 표 너비와 데이터 값을 유지한다", async (width) => {
    const bytes = await make({ sheets: [{
      ...fixture,
      title: "합성 평가",
      info: [{ label: "평가 방법", value: "직접 작성\n두 번째 줄" }],
      columns: fixture.columns.slice(0, width),
      rows: [width === 1 ? { hazard: "통로 미끄러짐" } : { hazard: "통로 미끄러짐", level: 0 }],
    }] });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes.slice().buffer);
    const sheet = book.worksheets[0];
    expect(sheet.columnCount).toBe(width);
    expect(sheet.getCell("A2").value).toBe(width === 1 ? "평가 방법: 직접 작성\n두 번째 줄" : "평가 방법");
    if (width === 2) expect(sheet.getCell("B2").value).toBe("직접 작성\n두 번째 줄");
    expect(sheet.getCell("A3").value).toBe("위험요인");
    expect(sheet.getCell("A4").value).toBe("통로 미끄러짐");
    if (width === 2) expect(sheet.getCell("B4").value).toBe(0);
  });
});
