/**
 * 엑셀 시트 → 표 → 대장 줄 파싱. **파일 API 없이 도는 순수 로직**만 둔다.
 *
 * 왜 컴포넌트에서 꺼냈나: 엑셀 업로드가 이 도구에서 사고가 가장 많이 나는 자리인데
 * (열 밀림·헤더 오판·날짜 형식·빈 칸), 컴포넌트 안에 있으면 **테스트가 한 줄도
 * 닿지 않는다.** next build 는 컴포넌트를 컴파일하지만 실행하지 않는다.
 * 여기로 옮겨야 "서식을 만들어 다시 읽어들이는" 왕복 검증이 가능해진다.
 */

export type ParsedRow = {
  name: string;
  hireDate: string;
  /** 대장에 적힌 일수. null = 칸이 비어 있음 */
  recordedDays: number | null;
  /** 숫자가 아닌 값이 적혀 있었다 (예: "미확인") — 0 으로 바꾸지 않는다 */
  recordedRaw?: string;
  raw: string;
  error?: string;
};

/** 2026-03-02 · 2026.3.2 · 20260302 · 2026/3/2 를 모두 받는다 */
export function normalizeDate(text: string): string | null {
  const t = text.trim();
  let m = t.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  if (!m) m = t.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [, y, mo, d] = m;
  const yy = Number(y), mm = Number(mo), dd = Number(d);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const iso = `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  const check = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(check.getTime()) || check.getUTCDate() !== dd) return null;
  return iso;
}

/** 파일의 빈 칸과 결과를 모르는 수식 — 건너뛰면 옆 칸이 이름·입사일로 밀려 들어온다 */
const EMPTY_CELL = "(빈칸)";
const UNKNOWN_FORMULA = "수식 확인";

/** 탭이 있으면 탭으로만 나눈다 — 엑셀 복사와 명부 표시가 탭이고, 이름에 쉼표·겹빈칸이 있을 수 있다(NGUYEN, VAN A) */
function splitColumns(line: string): string[] {
  return (line.includes("\t") ? line.split("\t") : line.split(/,|\s{2,}/)).map((c) => c.trim()).filter(Boolean);
}

/** 붙여넣기도 엑셀 올리기와 같이 첫 줄의 제목을 건너뛴다 — 제목줄이 읽지 못한 줄로 남으면 명부 저장 전체가 멈춘다 */
export function parseLines(text: string): ParsedRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines
    .slice(looksLikeHeader(lines.slice(0, 1).map(splitColumns)) ? 1 : 0)
    .map((line) => {
      const cols = splitColumns(line);
      if (cols.length < 2) {
        return { name: cols[0] ?? "", hireDate: "", recordedDays: null, raw: line,
                 error: "이름과 입사일이 필요합니다" };
      }
      const name = cols[0];
      if (name === EMPTY_CELL || name === UNKNOWN_FORMULA) {
        return { name: "", hireDate: "", recordedDays: null, raw: line, error: `이름을 읽을 수 없습니다: ${name}` };
      }
      const hireDate = normalizeDate(cols[1]);
      if (!hireDate) {
        return { name, hireDate: "", recordedDays: null, raw: line,
                 error: `입사일을 읽을 수 없습니다: ${cols[1]}` };
      }
      // 대장값: 비어 있으면 null, 숫자면 숫자, 그 밖('미확인' 등)이면 원문을 남긴다.
      // 숫자만 뽑아내면 "미확인"이 0 이 되어 「확인 안 한 값」이 「0일」로 둔갑한다.
      const rawRecorded = cols[2];
      let recordedDays: number | null = null;
      let recordedRaw: string | undefined;
      if (rawRecorded !== undefined && rawRecorded !== "") {
        const cleaned = rawRecorded.replace(/일|days?/gi, "").trim();
        const n = Number(cleaned);
        if (cleaned !== "" && Number.isFinite(n)) {
          recordedDays = n;
        } else {
          recordedRaw = rawRecorded;
        }
      }
      return { name, hireDate, recordedDays, recordedRaw, raw: line };
    });
}

/**
 * 입력창 → 명부에 쓸 사람. 읽지 못한 줄이 있으면 null — 고치는 도중이거나 잘못 들어온 줄이라
 * 그 줄의 사람을 명부에서 지우면 안 된다.
 */
export function rosterFromRows(rows: ParsedRow[]): { name: string; hireDate: string }[] | null {
  if (rows.some((r) => r.error || !r.hireDate)) return null;
  return rows.map((r) => ({ name: r.name, hireDate: r.hireDate }));
}

/**
 * 엑셀 셀 값 → 글자.
 *
 * 날짜는 **현지 기준**으로 뽑는다. toISOString 을 쓰면 KST 오전에 하루 전이 된다.
 * 수식 셀은 계산값(result), 서식 있는 문자열은 richText 를 이어 붙인다.
 */
export function cellText(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) {
    if (!Number.isFinite(v.getTime())) return "";
    // ExcelJS decodes date-only serials as UTC dates, regardless of browser timezone.
    const y = v.getUTCFullYear();
    // 날짜 서식 칸의 0 은 1899-12-30 으로 온다
    if (y < 1900) return UNKNOWN_FORMULA;
    const m = String(v.getUTCMonth() + 1).padStart(2, "0");
    const d = String(v.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof v === "object") {
    const o = v as { formula?: unknown; sharedFormula?: unknown; error?: unknown; result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (o.result !== undefined) return cellText(o.result);
    // ExcelJS 는 결과가 0 이거나 빈 수식의 결과를 버린다. 어느 쪽인지 알 수 없으므로 숫자로 단정하지 않는다
    if (o.formula !== undefined || o.sharedFormula !== undefined) return UNKNOWN_FORMULA;
    if (o.error !== undefined) return UNKNOWN_FORMULA;
    if (Array.isArray(o.richText)) return o.richText.map((t) => t.text).join("");
    if (o.text !== undefined) return String(o.text ?? "");
  }
  return String(v);
}

/** exceljs 워크시트에서 최소한 필요한 부분만 (테스트에서 흉내낼 수 있게 좁게 잡는다) */
export interface SheetLike {
  eachRow(cb: (row: { cellCount: number; getCell(c: number): { value: unknown } }) => void): void;
}

/**
 * 워크시트 → 표(행 × 열).
 *
 * ★ 빈 셀을 건너뛰면 **열 위치가 당겨진다**(B열이 비면 C열 값이 B로 올라온다).
 *   셀을 1..cellCount 로 순회해 자리를 지키고, 값이 없으면 빈 글자를 넣는다.
 *   줄 전체가 비면 건너뛰고, 중간 빈 칸은 살린다.
 */
export function readGrid(ws: SheetLike): string[][] {
  const grid: string[][] = [];
  ws.eachRow((row) => {
    if (grid.length >= 5000 || row.cellCount > 100) throw new Error('엑셀은 5,000행·100열 이하로 나누어 읽어 주세요.');
    const cells: string[] = [];
    for (let c = 1; c <= row.cellCount; c += 1) {
      cells.push(cellText(row.getCell(c).value).replace(/[\t\r\n]+/g, " ").trim());
    }
    if (cells.some((c) => c !== "")) grid.push(cells);
  });
  return grid;
}

/**
 * 첫 줄이 제목줄인지 본다.
 *
 * 명시적인 열 이름이 있을 때만 제목으로 본다. 첫 직원의 날짜 오타는 행 오류로 남긴다.
 */
export function looksLikeHeader(grid: string[][]): boolean {
  const { name, hire } = headerColumns(grid);
  return name >= 0 && hire >= 0;
}

const GRANTED = /^(대장(에적힌)?)?(총)?(연차|연차일수|연차개수|(연차)?(발생|부여)(일수|연차|개수)|(발생|부여)연차(일수|개수))$/;
/** 부여일수로 볼 여지가 있는 칸. 사용·잔여처럼 분명히 다른 칸은 뺀다 */
const MAYBE_GRANTED = (cell: string) => /연차|발생|부여|일수|개수/.test(cell) && !/사용|소진|소멸|잔여|남은|이월|촉진|수당/.test(cell);

function headerColumns(grid: string[][]) {
  const labels = (grid[0] ?? []).map(cell => cell.trim().replace(/\s+/g, '').toLowerCase());
  const hired = labels.findIndex(cell => /^(입사일|입사일자|입사날짜|입사연월일|hiredate|dateofhire)$/.test(cell));
  return {
    name: labels.findIndex(cell => /^(이름|성명|직원|직원명|사원명|name|employeename)$/.test(cell)),
    // 채용일과 입사일이 다른 회사가 있어, 둘 다 있으면 입사일을 쓴다
    hire: hired >= 0 ? hired : labels.indexOf('채용일'),
    // 부여일수로 볼 칸이 하나뿐이고 그 뜻이 분명할 때만 고른다. 틀린 칸을 읽으면 「일치」가 거짓이 된다
    days: labels.filter(MAYBE_GRANTED).length === 1 ? labels.findIndex(cell => GRANTED.test(cell)) : -1,
  };
}

export type LeaveColumns = { colName: number; colHire: number; colDays: number | null };

/** 어느 열을 쓸지 — 제목이 있으면 제목을 따르고, 없으면 A·B·C 열 */
export function guessColumns(grid: string[][]): LeaveColumns {
  if (!looksLikeHeader(grid)) return { colName: 0, colHire: 1, colDays: 2 };
  const { name, hire, days } = headerColumns(grid);
  return { colName: name, colHire: hire, colDays: days < 0 ? null : days };
}

export type LeaveSheet = { name: string; grid: string[][]; problem?: string };

/** 숨기지 않은 시트들. 어느 것이 명단인지 추측하지 않는다. 읽지 못한 시트도 이유와 함께 남긴다 */
export function readSheets(all: (SheetLike & { name: string; state?: string })[]): LeaveSheet[] {
  const sheets: LeaveSheet[] = [];
  let failed: unknown;
  for (const ws of all) {
    if (ws.state && ws.state !== "visible") continue;
    try {
      const grid = readGrid(ws);
      sheets.push(grid.length ? { name: ws.name, grid } : { name: ws.name, grid, problem: "비어 있음" });
    } catch (error) {
      // 시트 하나가 크다고 다른 시트의 명단까지 막지는 않는다
      failed ??= error;
      sheets.push({ name: ws.name, grid: [], problem: "너무 커서 읽지 못함" });
    }
  }
  if (failed && sheets.every((s) => s.problem)) throw failed;
  return sheets;
}

/** 표 + 열 매핑 → 입력창 텍스트 */
export function buildText(
  grid: string[][],
  skipFirst: boolean,
  cName: number,
  cHire: number,
  cDays: number | null
): string {
  return grid
    .slice(skipFirst ? 1 : 0)
    .filter((row) => [cName, cHire, ...(cDays === null ? [] : [cDays])].some((c) => row[c]))
    .map((row) => {
      const cells = [row[cName] || EMPTY_CELL, row[cHire] || EMPTY_CELL];
      if (cDays !== null) cells.push(row[cDays] ?? "");
      return cells.join("\t");
    })
    .join("\n");
}
