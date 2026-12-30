// @vitest-environment node

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";

import {
  FORM_IDS,
  MandateError,
  birthDotted,
  branchStem,
  buildForm,
  validate,
  valuesFor,
  type FormId,
  type MandateInput,
  type Party,
} from "@/lib/mandate-forms/build";
import { toRemember } from "@/lib/mandate-forms/remember";
import { allCopy } from "@/app/tools/mandate-forms/copy";
import { bannedHits } from "@/lib/tool-kit/banned";

const E = "COMWEL_43_ENTRUST";
const H = "NHIS_EDI_6_MANDATE";
const P = "NPS_EDI_4_AGENCY";
const IDS = [E, H, P] as const satisfies readonly FormId[];
const ROLES = ["agency", "client"] as const;

type Role = (typeof ROLES)[number];
type PartyField = Exclude<keyof Party, "mgmtNoBy">;
type Values = Record<string, string | boolean | undefined>;

const SHA256: Record<FormId, string> = {
  [E]: "6cd618f5146bbba70ea789ebe1ab823eb68d0753b884b301b0a7f3f1b6ae4018",
  [H]: "e6b7a39e6939282d8a276058e8d8e3a47db43d630cc59b75575205ca6b9df840",
  [P]: "cbf418c02f44c3a97663cbf376a8b949c154c519475633edf75b5fdb8bd6674b",
};

// Generate synthetic registration numbers independently of the product.
function businessNumber(firstNine: string): string {
  if (!/^\d{9}$/.test(firstNine)) {
    throw new Error("Expected nine digits");
  }

  const weights = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  let sum = weights.reduce(
    (total, weight, i) => total + weight * Number(firstNine[i]),
    0,
  );

  sum += Math.floor((Number(firstNine[8]) * 5) / 10);
  return firstNine + String((10 - (sum % 10)) % 10);
}

function wrongChecksum(value: string): string {
  return value.slice(0, 9) + String((Number(value[9]) + 1) % 10);
}

const A_BIZ = businessNumber("000814267");
const C_BIZ = businessNumber("000923458");

// Opaque synthetic red PNGs, 8×8 and 12×12 pixels.
const CLIENT_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGN4xiCEFTEMLQkAbzA+AVF9gDkAAAAASUVORK5CYII=",
    "base64",
  ),
);

const AGENCY_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAIAAADZF8uwAAAAE0lEQVR4nGN4xiBEEDGMKhqMigB5E4uBpEaLKQAAAABJRU5ErkJggg==",
    "base64",
  ),
);

function fixture(...forms: FormId[]): MandateInput {
  return {
    forms: forms.length > 0 ? forms : [...IDS],
    agency: {
      mgmtNo: `${A_BIZ}0`,
      name: "가상달빛센터",
      addr: "가상시 달빛로 17",
      tel: "0200000123",
      bizNo: A_BIZ,
      corpNo: "0000000111122",
      owner: "가나솔",
      birth7: "920814-5",
    },
    client: {
      mgmtNo: `${C_BIZ}0`,
      name: "모의별빛상점",
      addr: "모의시 별빛길 38",
      tel: "0300000456",
      bizNo: C_BIZ,
      corpNo: "0000000333344",
      owner: "다라봄",
      birth7: "0311264",
    },
    workers: "37",
    bizType: "모의제조업",
    insurances: { ei: true, ia: true },
    startDate: "2028-02-29",
    signDate: "2027-03-04",
    nhisBranch: "가온빛지사장",
    npsBranch: "마루별지사",
    accept: true,
  };
}

function withOverrides(...forms: FormId[]): MandateInput {
  const input = fixture(...forms);
  input.agency.mgmtNoBy = {
    [E]: "00000000101",
    [H]: "00000000102",
    [P]: "00000000103",
  };
  input.client.mgmtNoBy = {
    [E]: "00000000201",
    [H]: "00000000202",
    [P]: "00000000203",
  };
  return input;
}

function minimum(id: FormId, accept = false): MandateInput {
  const input = fixture(id);
  input.accept = accept;

  delete input.workers;
  delete input.bizType;
  delete input.startDate;
  delete input.nhisBranch;
  delete input.npsBranch;

  for (const role of ROLES) {
    delete input[role].corpNo;
    delete input[role].tel;
  }

  if (id === E) {
    input.agency.mgmtNo = "";
    input.agency.birth7 = "";
    input.client.birth7 = "";
    delete input.agency.bizNo;
    delete input.client.bizNo;
    input.insurances = { ei: true, ia: false };

    if (!accept) {
      input.agency.addr = "";
      input.agency.owner = "";
    }
  } else {
    input.insurances = { ei: false, ia: false };
    if (id === H) delete input.agency.bizNo;
  }

  return input;
}

function expectProblems(input: MandateInput): string[] {
  const problems = validate(input);

  expect(Array.isArray(problems)).toBe(true);
  expect(problems.length).toBeGreaterThan(0);

  for (const problem of problems) {
    expect(typeof problem).toBe("string");
    expect(problem).toMatch(/[가-힣]/u);
  }

  return problems;
}

function expectPrivateBirthError(
  messages: readonly string[],
  value: string,
): void {
  const text = messages.join("\n");
  const digits = value.replace(/\D/g, "");
  const printedDigits = text.replace(/\D/g, "");

  expect(text).toMatch(/뒤 첫 1자리까지/u);

  // Do not reproduce a leaked identifier in assertion diagnostics.
  expect(text.includes(value)).toBe(false);
  expect(printedDigits.includes(digits)).toBe(false);
  expect(printedDigits.includes(digits.slice(0, 6))).toBe(false);
  expect(printedDigits.includes(digits.slice(7))).toBe(false);
}

async function expectMandateError(
  operation: Promise<unknown>,
): Promise<MandateError> {
  try {
    await operation;
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(MandateError);
    if (!(error instanceof MandateError)) throw error;

    expect(Array.isArray(error.problems)).toBe(true);
    expect(error.problems.length).toBeGreaterThan(0);

    for (const problem of error.problems) {
      expect(problem.trim().length).toBeGreaterThan(0);
    }

    return error;
  }

  throw new Error("Expected MandateError");
}

describe("public contract and synthetic fixtures", () => {
  it("exposes the three forms in the specified order", () => {
    expect(FORM_IDS).toEqual(IDS);
  });

  it("uses independent check digits, including the ninth-digit carry", () => {
    expect(A_BIZ).toBe("0008142673");
    expect(C_BIZ).toBe("0009234581");
    expect(businessNumber("000000001")).toBe("0000000015");
    expect(businessNumber("000001112")).toBe("0000011128");
    expect(validate(fixture())).toEqual([]);
  });
});

describe("validate — required fields and form selection", () => {
  const required: Record<FormId, Record<Role, readonly PartyField[]>> = {
    [E]: {
      agency: ["name"],
      client: ["mgmtNo", "name", "addr", "owner"],
    },
    [H]: {
      agency: ["mgmtNo", "name", "addr", "owner", "birth7"],
      client: ["mgmtNo", "name", "addr", "owner", "birth7", "bizNo"],
    },
    [P]: {
      agency: ["mgmtNo", "name", "addr", "owner", "birth7", "bizNo"],
      client: ["mgmtNo", "name", "addr", "owner", "birth7", "bizNo"],
    },
  };

  it("rejects an empty form selection", () => {
    const input = fixture();
    input.forms = [];
    expectProblems(input);
  });

  for (const id of IDS) {
    it(`${id} accepts precisely the minimum input`, () => {
      expect(validate(minimum(id))).toEqual([]);
    });

    for (const role of ROLES) {
      for (const field of required[id][role]) {
        it(`${id} requires ${role}.${field}`, () => {
          for (const blank of ["", "   "]) {
            const input = minimum(id);
            input[role][field] = blank;
            expectProblems(input);
          }
        });
      }
    }

    it(`${id} requires a signing date`, () => {
      const input = minimum(id);
      input.signDate = "";
      expectProblems(input);
    });
  }

  it("does not require agency management or birth numbers for acceptance", () => {
    expect(validate(minimum(E, true))).toEqual([]);
  });

  for (const field of ["addr", "owner"] as const) {
    it(`requires agency.${field} when accepting the entrustment`, () => {
      const input = minimum(E, true);
      input.agency[field] = "";
      expectProblems(input);

      input.accept = false;
      expect(validate(input)).toEqual([]);
    });
  }

  it("does not validate unused fields of unselected forms", () => {
    const input = minimum(E);
    input.agency.mgmtNo = "1";
    input.agency.bizNo = "2";
    input.client.bizNo = "3";
    input.agency.birth7 = "4";
    input.client.birth7 = "5";
    input.client.corpNo = "6";
    input.client.mgmtNoBy = { [H]: "7", [P]: "8" };

    expect(validate(input)).toEqual([]);
  });

  it("combines the requirements of selected forms", () => {
    const input = minimum(H);
    input.forms = [H, P];
    expectProblems(input);

    input.agency.bizNo = A_BIZ;
    expect(validate(input)).toEqual([]);

    input.forms.push(E);
    expectProblems(input);

    input.insurances.ia = true;
    expect(validate(input)).toEqual([]);
  });

  it("requires at least one insurance only for COMWEL", () => {
    for (const ei of [false, true]) {
      for (const ia of [false, true]) {
        const input = minimum(E);
        input.insurances = { ei, ia };

        if (ei || ia) expect(validate(input)).toEqual([]);
        else expectProblems(input);
      }
    }

    for (const id of [H, P] as const) {
      expect(validate(minimum(id))).toEqual([]);
    }
  });
});

describe("validate — numbers and check digits", () => {
  for (const id of IDS) {
    const roles: readonly Role[] = id === E ? ["client"] : ROLES;

    for (const role of roles) {
      it(`${id} validates the effective 11-digit ${role} management number`, () => {
        for (const invalid of [
          "1234567890",
          "123456789012",
          "12345A78901",
          "12345678901X",
          "12345/678901",
        ]) {
          const input = fixture(id);
          input[role].mgmtNo = invalid;
          expectProblems(input);
        }

        for (const valid of [
          "00000000123",
          "000-00-00012-3",
          " 000 00 00012 3 ",
          "000-00 00012-3",
        ]) {
          const input = fixture(id);
          input[role].mgmtNo = valid;
          expect(validate(input)).toEqual([]);
        }
      });

      it(`${id} validates selected ${role}.mgmtNoBy overrides`, () => {
        for (const invalid of ["1234567890", "123456789012", "12345A78901"]) {
          const input = fixture(id);
          input[role].mgmtNoBy = { [id]: invalid };
          expectProblems(input);
        }

        const input = fixture(id);
        input[role].mgmtNoBy = { [id]: "000-00-00012-3" };
        expect(validate(input)).toEqual([]);
      });
    }
  }

  for (const [id, role] of [
    [H, "client"],
    [P, "agency"],
    [P, "client"],
  ] as const) {
    it(`${id} validates ${role}.bizNo length and national check digit`, () => {
      const valid = role === "agency" ? A_BIZ : C_BIZ;

      for (const value of [
        valid.slice(0, 9),
        `${valid}0`,
        `A${valid.slice(1)}`,
        wrongChecksum(valid),
      ]) {
        const input = fixture(id);
        input[role].bizNo = value;
        expectProblems(input);
      }

      for (const prefix of ["000000001", "000001112", "000814267", "000923458"]) {
        const input = fixture(id);
        input[role].bizNo = businessNumber(prefix);
        expect(validate(input)).toEqual([]);

        input[role].bizNo = wrongChecksum(input[role].bizNo);
        expectProblems(input);
      }
    });
  }

  for (const role of ROLES) {
    it(`NPS accepts an omitted ${role}.corpNo or exactly 13 digits`, () => {
      const input = fixture(P);

      delete input[role].corpNo;
      expect(validate(input)).toEqual([]);

      input[role].corpNo = "";
      expect(validate(input)).toEqual([]);

      input[role].corpNo = "0000000123456";
      expect(validate(input)).toEqual([]);

      for (const invalid of [
        "123456789012",
        "12345678901234",
        "123456789012A",
      ]) {
        input[role].corpNo = invalid;
        expectProblems(input);
      }
    });
  }

  it("accepts omitted or numeric workers and rejects non-digits", () => {
    const input = minimum(E);
    expect(validate(input)).toEqual([]);

    for (const valid of ["", "0", "1", "37", "0012"]) {
      input.workers = valid;
      expect(validate(input)).toEqual([]);
    }

    for (const invalid of ["-1", "1.5", "3명", "1e2", "12A", "1 2"]) {
      input.workers = invalid;
      expectProblems(input);
    }
  });
});

describe("birthDotted and birth7 validation", () => {
  it.each([
    ["900101-1", "1990.01.01"],
    ["9001012", "1990.01.01"],
    ["000229-3", "2000.02.29"],
    ["0311264", "2003.11.26"],
    ["920814-5", "1992.08.14"],
    ["9912316", "1999.12.31"],
    ["040229-7", "2004.02.29"],
    ["1001038", "2010.01.03"],
    ["990101-9", "1899.01.01"],
    ["0102030", "1801.02.03"],
  ])("converts %s to %s", (value, expected) => {
    expect(birthDotted(value)).toBe(expected);
  });

  for (const id of [H, P] as const) {
    for (const role of ROLES) {
      it(`${id} validates ${role}.birth7 length and calendar date`, () => {
        for (const invalid of [
          "900101",
          "90010112",
          "900101-12",
          "90010A1",
          "900101A",
          "9001011X",
          "9013011",
          "9000011",
          "9001001",
          "9004311",
          "9002301",
          "0102293",
          "0002291",
          "0002299",
        ]) {
          const input = fixture(id);
          input[role].birth7 = invalid;
          expectProblems(input);
        }

        for (const valid of [
          "900101-1",
          "9001011",
          "0002293",
          "040229-4",
          "0402297",
          "9912310",
        ]) {
          const input = fixture(id);
          input[role].birth7 = valid;
          expect(validate(input)).toEqual([]);
        }
      });

      it(`${id} rejects a full ${role} identifier without echoing it`, () => {
        for (const value of ["920814-5000000", "9208145000000"]) {
          const input = fixture(id);
          input[role].birth7 = value;
          expectPrivateBirthError(expectProblems(input), value);
        }
      });
    }
  }
});

describe("validate — calendar dates", () => {
  for (const field of ["signDate", "startDate"] as const) {
    it(`rejects nonexistent and malformed ${field} values`, () => {
      for (const invalid of [
        "2027-02-29",
        "1900-02-29",
        "2028-02-30",
        "2027-04-31",
        "2027-00-01",
        "2027-13-01",
        "2027-01-00",
        "2027-01-32",
        "2027-3-4",
        "2027/03/04",
        "20270304",
        "not-a-date",
      ]) {
        const input = fixture(E);
        input[field] = invalid;
        expectProblems(input);
      }

      for (const valid of ["2000-02-29", "2028-02-29", "2027-12-31"]) {
        const input = fixture(E);
        input[field] = valid;
        expect(validate(input)).toEqual([]);
      }
    });
  }

  it("accepts an omitted start date", () => {
    const input = fixture(E);
    delete input.startDate;
    expect(validate(input)).toEqual([]);

    input.startDate = "";
    expect(validate(input)).toEqual([]);
  });
});

describe("branchStem", () => {
  it.each([
    [undefined, ""],
    ["", ""],
    ["가온빛", "가온빛"],
    ["가온빛지사", "가온빛"],
    ["가온빛지사장", "가온빛"],
    ["마루별지사장", "마루별"],
    ["별지사거리", "별지사거리"],
  ] as const)("normalizes %s", (value, expected) => {
    expect(branchStem(value)).toBe(expected);
  });
});

const ACCEPT_KEYS = [
  "accept_ei",
  "accept_ia",
  "accept_yes",
  "accept_mgmt_no",
  "accept_date_y",
  "accept_date_m",
  "accept_date_d",
  "accept_name",
  "accept_addr",
  "accept_owner",
  "accept_to",
] as const;

function digits(value: string): string {
  return value.replace(/[-\s]/g, "");
}

function effectiveNumber(party: Party, id: FormId): string {
  return digits(party.mgmtNoBy?.[id] ?? party.mgmtNo);
}

// Independent expected values for the synthetic fixtures.
// Do not derive the PDF oracle from valuesFor or the product's map.
function expectedValues(id: FormId, input: MandateInput): Values {
  const a = input.agency;
  const c = input.client;
  const date = {
    date_y: "2027",
    date_m: "3",
    date_d: "4",
  };

  if (id === E) {
    return {
      ...date,
      client_mgmt_no: effectiveNumber(c, id),
      client_name: c.name,
      client_addr: c.addr,
      client_tel: c.tel,
      client_owner: c.owner,
      workers: input.workers,
      biz_type: input.bizType,
      scope_all: input.insurances.ei && input.insurances.ia,
      entrust_ei: input.insurances.ei,
      entrust_ia: input.insurances.ia,
      ...(input.startDate
        ? { start_y: "2028", start_m: "2", start_d: "29" }
        : {}),
      sign_addr: c.addr,
      sign_name: c.owner,
      to_agency: a.name,
      ...(input.accept
        ? {
            accept_ei: input.insurances.ei,
            accept_ia: input.insurances.ia,
            accept_yes: true,
            accept_mgmt_no: effectiveNumber(c, id),
            accept_date_y: "2027",
            accept_date_m: "3",
            accept_date_d: "4",
            accept_name: a.name,
            accept_addr: a.addr,
            accept_owner: a.owner,
            accept_to: c.name,
          }
        : {}),
    };
  }

  const common = {
    ...date,
    agency_mgmt_no: effectiveNumber(a, id),
    agency_name: a.name,
    agency_addr: a.addr,
    agency_owner: a.owner,
    client_mgmt_no: effectiveNumber(c, id),
    client_name: c.name,
    client_addr: c.addr,
    client_owner: c.owner,
    client_biz_no: c.bizNo,
  };

  if (id === H) {
    return {
      ...common,
      agency_tel: a.tel,
      client_tel: c.tel,
      agency_birth7: "9208145",
      client_birth7: "0311264",
      signer: c.owner,
      branch: input.nhisBranch ? "가온빛" : undefined,
    };
  }

  return {
    ...common,
    agency_biz_no: a.bizNo,
    agency_corp_no: a.corpNo,
    client_corp_no: c.corpNo,
    agency_birth: "1992.08.14",
    client_birth: "2003.11.26",
    sign_agency: a.owner,
    sign_client: c.owner,
    branch: input.npsBranch ? "마루별" : undefined,
  };
}

function comparable(key: string, value: string): string {
  if (/(?:mgmt_no|biz_no|corp_no|_tel)$/.test(key)) {
    return digits(value);
  }
  return value;
}

function assertValues(id: FormId, input: MandateInput): void {
  const actual = valuesFor(id, input);
  const expected = expectedValues(id, input);

  for (const [key, value] of Object.entries(expected)) {
    const got = actual[key];

    if (value === undefined) {
      expect([undefined, ""], key).toContain(got);
    } else if (value === false) {
      // An unchecked box may be omitted or explicitly false.
      expect([false, undefined], key).toContain(got);
    } else if (typeof value === "string") {
      expect(typeof got, key).toBe("string");
      expect(comparable(key, String(got)), key).toBe(comparable(key, value));
    } else {
      expect(got, key).toBe(value);
    }
  }

  if (id === E) {
    expect(
      Object.prototype.hasOwnProperty.call(actual, "client_owner_tel"),
    ).toBe(false);

    if (!input.accept) {
      for (const key of ACCEPT_KEYS) {
        expect(actual[key], key).toBeUndefined();
      }

      for (const [key, value] of Object.entries(actual)) {
        if (key.startsWith("accept_")) expect(value, key).toBeUndefined();
      }
    }
  }
}

describe("valuesFor", () => {
  for (const id of IDS) {
    it(`${id} maps the complete input and its per-form management numbers`, () => {
      const input = withOverrides();
      assertValues(id, input);

      const values = valuesFor(id, input);
      expect(values.client_mgmt_no).toBe(input.client.mgmtNoBy?.[id]);

      if (id !== E) {
        expect(values.agency_mgmt_no).toBe(input.agency.mgmtNoBy?.[id]);
      } else {
        expect(values.accept_mgmt_no).toBe(input.client.mgmtNoBy?.[E]);
      }
    });

    it(`${id} falls back to the common number without borrowing another form's override`, () => {
      const input = fixture();
      const other = id === H ? P : H;

      input.agency.mgmtNoBy = { [other]: "00000000888" };
      input.client.mgmtNoBy = { [other]: "00000000999" };

      assertValues(id, input);
    });

    it(`${id} accepts the minimum input without inventing optional values`, () => {
      const input = minimum(id);
      assertValues(id, input);

      const values = valuesFor(id, input);

      const optional =
        id === E
          ? ["workers", "biz_type", "start_y", "start_m", "start_d", "client_tel"]
          : id === H
            ? ["agency_tel", "client_tel", "branch"]
            : ["agency_corp_no", "client_corp_no", "branch"];

      for (const key of optional) {
        expect([undefined, ""], key).toContain(values[key]);
      }
    });
  }

  for (const accept of [false, true]) {
    for (const [ei, ia] of [
      [true, true],
      [true, false],
      [false, true],
    ] as const) {
      it(`COMWEL maps accept=${accept}, ei=${ei}, ia=${ia}`, () => {
        const input = withOverrides(E);
        input.accept = accept;
        input.insurances = { ei, ia };
        assertValues(E, input);
      });
    }
  }

  it("keeps the two birth representations distinct", () => {
    const input = fixture(H, P);

    expect(valuesFor(H, input)).toMatchObject({
      agency_birth7: "9208145",
      client_birth7: "0311264",
    });

    expect(valuesFor(P, input)).toMatchObject({
      agency_birth: "1992.08.14",
      client_birth: "2003.11.26",
    });
  });

  it("writes unpadded months and days in all applicable date slots", () => {
    const input = fixture();
    input.signDate = "2031-09-08";
    input.startDate = "2032-01-02";

    for (const id of IDS) {
      expect(valuesFor(id, input)).toMatchObject({
        date_y: "2031",
        date_m: "9",
        date_d: "8",
      });
    }

    expect(valuesFor(E, input)).toMatchObject({
      start_y: "2032",
      start_m: "1",
      start_d: "2",
      accept_date_y: "2031",
      accept_date_m: "9",
      accept_date_d: "8",
    });
  });
});

describe("screen copy and remembered fields", () => {
  it("exports nonempty screen copy with no banned phrases", () => {
    const copy: unknown = allCopy();

    // The public specification does not prescribe the collection shape.
    function strings(value: unknown): string[] {
      if (typeof value === "string") return [value];
      if (Array.isArray(value)) return value.flatMap(strings);
      if (value !== null && typeof value === "object") {
        return Object.values(value).flatMap(strings);
      }
      return [];
    }

    const text = strings(copy).join("\n");
    expect(text.trim().length).toBeGreaterThan(0);
    expect(bannedHits(text)).toHaveLength(0);
  });

  it("returns only the eight permitted agency fields, without mutating the input", () => {
    const input = withOverrides();

    const agency = {
      ...input.agency,
      client: input.client,
      stamps: { agency: AGENCY_PNG, client: CLIENT_PNG },
      stamp: AGENCY_PNG,
      seal: CLIENT_PNG,
      unknownField: "저장금지합성값",
    };

    const before = structuredClone(agency);

    const expected: Partial<Party> = {
      mgmtNo: agency.mgmtNo,
      mgmtNoBy: agency.mgmtNoBy,
      name: agency.name,
      addr: agency.addr,
      tel: agency.tel,
      bizNo: agency.bizNo,
      corpNo: agency.corpNo,
      owner: agency.owner,
    };

    const remembered = toRemember(agency);

    expect(remembered).toStrictEqual(expected);
    expect(toRemember(agency)).toStrictEqual(expected);
    expect(agency).toStrictEqual(before);

    expect(Object.keys(remembered).sort()).toEqual(Object.keys(expected).sort());

    const serialized = JSON.stringify(remembered);

    for (const forbidden of [
      "birth7",
      "client",
      "stamps",
      "stamp",
      "seal",
      agency.birth7,
      digits(agency.birth7),
      input.client.name,
      input.client.addr,
      input.client.owner,
      input.client.birth7,
      "저장금지합성값",
    ]) {
      expect(serialized.includes(forbidden)).toBe(false);
    }
  });

  it("does not include birth7 even when optional agency fields are absent", () => {
    const agency: Party = {
      mgmtNo: "00000000123",
      name: "합성센터",
      addr: "가상시 시험로 5",
      owner: "가나솔",
      birth7: "920814-5",
    };

    const remembered = toRemember(agency);

    expect(remembered).toMatchObject({
      mgmtNo: agency.mgmtNo,
      name: agency.name,
      addr: agency.addr,
      owner: agency.owner,
    });

    expect(remembered).not.toHaveProperty("birth7");
    expect(JSON.stringify(remembered)).not.toContain(agency.birth7);
  });
});

// Coordinates below were transcribed independently from the three official
// geometry dumps. All rectangles are [left, top, right, bottom] in PDF points.
// The product maps are deliberately not used to decide whether writing fits.

type Rect = readonly [number, number, number, number];
type Cells = Record<string, Rect>;

const CELLS: Record<FormId, Cells> = {
  [E]: {
    client_mgmt_no: [141.5, 120, 235.1, 146.2],
    client_name: [308.7, 120, 410.9, 146.2],
    workers: [410.9, 120, 542.5, 146.2],
    client_addr: [141.5, 146.2, 410.9, 170],
    client_tel: [410.9, 146.2, 542.5, 170],
    client_owner: [141.5, 170, 235.1, 193.6],
    client_owner_tel: [308.7, 170, 410.9, 193.6],
    biz_type: [410.9, 170, 542.5, 193.6],

    // The mark may extend over the printed square or brackets.
    scope_all: [67.5, 223, 81.3, 238.5],
    entrust_ei: [222, 373.5, 237.7, 389],
    entrust_ia: [277.5, 373.5, 293, 389],
    accept_ei: [75.5, 533.5, 90.5, 549.5],
    accept_ia: [127.8, 533.5, 142.7, 549.5],
    accept_yes: [422, 533.5, 436.7, 549.5],

    start_y: [284.3, 344.1, 411.5, 367.9],
    start_m: [421, 344.1, 456.6, 367.9],
    start_d: [466.1, 344.1, 497.3, 367.9],

    date_y: [380, 403, 463.3, 419.5],
    date_m: [471.8, 403, 495.7, 419.5],
    date_d: [504.2, 403, 528, 419.5],

    sign_addr: [320.5, 418, 542.5, 435.3],
    sign_name: [320.5, 435.3, 488, 456],
    to_agency: [78, 466, 158.4, 492],

    accept_mgmt_no: [235.1, 579.6, 542.5, 603.3],
    accept_date_y: [380, 621, 463.3, 638.5],
    accept_date_m: [471.8, 621, 495.7, 638.5],
    accept_date_d: [504.2, 621, 528, 638.5],

    accept_name: [320.5, 638.5, 542.5, 652],
    accept_addr: [320.5, 652, 542.5, 664.8],
    accept_owner: [320.5, 664.8, 488, 681.5],
    accept_to: [88, 685, 163.2, 708.8],
  },

  [H]: {
    agency_mgmt_no: [166.1, 180.4, 256.3, 207.9],
    agency_name: [314.8, 180.4, 547.6, 207.9],
    agency_addr: [166.1, 207.9, 424.4, 236.7],
    agency_tel: [481.8, 207.9, 536.5, 236.7],
    agency_owner: [166.1, 236.7, 231, 265.5],

    client_mgmt_no: [166.1, 265.5, 256.3, 294.4],
    client_name: [314.8, 265.5, 547.6, 294.4],
    client_addr: [166.1, 294.4, 424.4, 323.3],
    client_tel: [481.8, 294.4, 536.5, 323.3],
    client_owner: [166.1, 323.3, 231, 352.2],
    client_biz_no: [166.1, 352.2, 547.6, 381.2],

    date_y: [260, 497, 342.7, 527],
    date_m: [353.7, 497, 386.4, 527],
    date_d: [397.5, 497, 430.3, 527],
    signer: [302.6, 527, 401.1, 555],
    branch: [321.9, 560, 389.3, 589],
  },

  [P]: {
    agency_mgmt_no: [220.2, 184.2, 332, 205.1],
    agency_name: [432.5, 184.2, 544.9, 205.1],
    agency_addr: [220.2, 205.1, 544.9, 226.1],
    agency_biz_no: [220.2, 226.1, 332, 246.9],
    agency_corp_no: [432.5, 226.1, 544.9, 246.9],
    agency_owner: [220.2, 264, 382.2, 282.1],
    agency_birth: [382.2, 264, 544.9, 282.1],

    client_mgmt_no: [220.2, 289.8, 332, 313.6],
    client_name: [439.1, 289.8, 544.5, 313.6],
    client_addr: [220.2, 313.6, 544.5, 340.1],
    client_biz_no: [220.2, 340.1, 328.1, 360.9],
    client_corp_no: [441.8, 340.1, 544.5, 360.9],
    client_owner: [220.2, 379, 382.2, 397],
    client_birth: [382.2, 379, 544.5, 397],

    date_y: [260, 550, 344.9, 587],
    date_m: [355.3, 550, 388.1, 587],
    date_d: [398.5, 550, 431.4, 587],
    sign_agency: [328.2, 599, 404.9, 629],
    sign_client: [328.2, 629, 404.9, 657],
    branch: [270, 670, 380.2, 705],
  },
};

// The NHIS word dump combines all seven printed squares into one word.
// The original PDF's Dotum text matrices and glyph advances give the
// following independent square boundaries. The seventh follows a hyphen.
const BIRTH_X = [
  [316.27, 337.62],
  [337.62, 358.97],
  [358.97, 380.31],
  [380.31, 401.66],
  [401.66, 423.01],
  [423.01, 444.36],
  [458.51, 479.84],
] as const;

const BIRTH_Y: Record<Role, readonly [number, number]> = {
  agency: [238.9, 262.9],
  client: [325.6, 349.6],
};

// Printed words inside otherwise writable cells, plus adjacent labels.
// Printed checkbox outlines and the circles covered by branch names are
// intentionally excluded from the collision obstacles.
const LABELS: Record<FormId, ReadonlyArray<readonly [string, Rect]>> = {
  [E]: [
    ["사업장관리번호", [71.5, 129, 134.9, 138.7]],
    ["사업장명", [253.5, 129, 290, 138.7]],
    ["상시사용근로자수", [416.1, 123, 481.4, 131.8]],
    ["소재지", [89.5, 154.4, 116.9, 164.2]],
    ["전화번호", [416.1, 150.2, 448.9, 159]],
    ["대표자", [89.5, 178.2, 116.9, 187.9]],
    ["대표자 전화번호", [253.5, 178.2, 290, 187.9]],
    ["사업의 종류", [416.1, 173.8, 461, 182.6]],
    ["고용보험", [81.4, 226.2, 114.3, 235]],
    ["시작 예정", [259.4, 352.3, 284.3, 362.1]],
    ["시작 년", [411.5, 352.3, 421, 362.1]],
    ["시작 월", [456.6, 352.3, 466.1, 362.1]],
    ["시작 일", [497.3, 352.3, 506.7, 362.1]],
    ["작성 년", [463.3, 408.9, 471.8, 417.7]],
    ["작성 월", [495.7, 408.9, 504.2, 417.7]],
    ["작성 일", [528, 408.9, 536.5, 417.7]],
    ["위탁사업주 주소", [252.6, 422.2, 320.5, 431.9]],
    ["위탁사업주 성명", [302, 438.5, 320.5, 448.2]],
    ["위탁 서명", [488, 444, 536.7, 451.8]],
    ["보험사무대행기관", [158.4, 477.3, 253.2, 490.2]],
    ["보험가입자 사업장관리번호", [93.5, 587.3, 206.4, 597]],
    ["승낙 년", [463.3, 627.3, 471.8, 636.1]],
    ["승낙 월", [495.7, 627.3, 504.2, 636.1]],
    ["승낙 일", [528, 627.3, 536.5, 636.1]],
    ["기관 명칭", [216.5, 640.7, 320.5, 650.5]],
    ["기관 소재지", [293, 653.6, 320.5, 663.3]],
    ["기관 대표자", [293, 666.3, 320.5, 676]],
    ["승낙 서명", [488, 668.3, 536.7, 676.1]],
    ["귀하", [163.2, 695.8, 181.7, 705.5]],
  ],
  [H]: [
    ["기관명", [263.6, 188.5, 307.5, 199.6]],
    ["기관 전화번호", [424.4, 216.7, 481.8, 227.7]],
    ["기관 전화 닫힘", [536.5, 216.7, 540.6, 227.7]],
    ["기관 대표자", [251.1, 239.5, 294.8, 250.5]],
    ["기관 뒷자리", [485.3, 246.6, 537.8, 261.6]],
    ["사업장명", [263.6, 274.3, 307.6, 285.3]],
    ["사업장 전화번호", [424.4, 303.3, 481.8, 314.3]],
    ["사업장 전화 닫힘", [536.5, 303.3, 540.6, 314.3]],
    ["사업장 대표자", [251.1, 326, 294.8, 337.1]],
    ["사업장 뒷자리", [485.3, 333.3, 537.8, 348.3]],
    ["년", [342.7, 509.7, 353.7, 520.7]],
    ["월", [386.4, 509.7, 397.5, 520.7]],
    ["일", [430.3, 509.7, 441.4, 520.7]],
    ["위임자", [258.6, 535.2, 302.6, 546.2]],
    ["서명", [401.1, 535.2, 475.2, 546.2]],
    ["공단", [202, 566.6, 321.9, 581.6]],
    ["지사장", [389.3, 566.6, 434.3, 581.6]],
  ],
  [P]: [
    ["기관 사업장 명칭", [357.2, 190.5, 409, 200.5]],
    ["기관 법인등록번호", [355, 232.4, 411.2, 242.4]],
    ["기관 성명", [290, 251.4, 313.9, 261.3]],
    ["기관 생년월일", [445.3, 251.4, 483.1, 261.3]],
    ["사업장 명칭", [360.5, 297.7, 412.2, 307.6]],
    ["사업장 법인등록번호", [357.7, 346.5, 414.1, 356.5]],
    ["사업장 성명", [290, 366, 313.9, 375.9]],
    ["사업장 생년월일", [445.3, 366, 483.1, 375.9]],
    ["년", [344.9, 565, 355.3, 576]],
    ["월", [388.1, 565, 398.5, 576]],
    ["일", [431.4, 565, 441.8, 576]],
    ["기관 신청인", [190.4, 611.8, 328.2, 622.8]],
    ["기관 서명", [404.9, 611.8, 475.7, 622.8]],
    ["사업장 신청인", [153.8, 635.3, 328.2, 646.4]],
    ["사업장 서명", [404.9, 635.3, 475.7, 646.4]],
    ["공단", [160.8, 679.4, 256.7, 696.4]],
    ["지사장", [380.2, 679.4, 428.1, 696.4]],
  ],
};

const STAMP_LABELS: Record<FormId, Partial<Record<Role, Rect>>> = {
  [E]: {
    client: [488, 444, 536.7, 451.8],
    agency: [488, 668.3, 536.7, 676.1],
  },
  [H]: {
    client: [401.1, 535.2, 475.2, 546.2],
  },
  [P]: {
    agency: [404.9, 611.8, 475.7, 622.8],
    client: [404.9, 635.3, 475.7, 646.4],
  },
};

const FONT_BYTES = Uint8Array.from(
  readFileSync(resolve("public/fonts/llg-forms/LLGFormsSans-Regular.ttf")),
);

const FONT = fontkit.create(FONT_BYTES);

const PDF_BYTES = new Map<FormId, Uint8Array>();

function sourcePdf(id: FormId): Uint8Array {
  const cached = PDF_BYTES.get(id);
  if (cached) return cached;

  const bytes = Uint8Array.from(
    readFileSync(resolve(`public/forms/mandate/${id}.pdf`)),
  );

  PDF_BYTES.set(id, bytes);
  return bytes;
}

function assets(id: FormId) {
  return {
    formPdf: sourcePdf(id).slice(),
    font: FONT_BYTES.slice(),
  };
}

interface TextRun {
  text: string;
  x: number;
  baseline: number;
  width: number;
  size: number;
}

interface ImagePaint {
  box: Rect;
  cx: number;
  cy: number;
}

interface PageReading {
  width: number;
  height: number;
  text: TextRun[];
  images: ImagePaint[];
}

type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

function multiply(left: Matrix, right: Matrix): Matrix {
  const [a, b, c, d, e, f] = left;
  const [g, h, i, j, k, l] = right;

  return [
    a * g + c * h,
    b * g + d * h,
    a * i + c * j,
    b * i + d * j,
    a * k + c * l + e,
    b * k + d * l + f,
  ];
}

function asMatrix(value: unknown): Matrix {
  const values = Array.from(value as ArrayLike<number>);

  if (values.length !== 6 || !values.every(Number.isFinite)) {
    throw new Error("Malformed PDF transformation matrix");
  }

  return [
    values[0]!,
    values[1]!,
    values[2]!,
    values[3]!,
    values[4]!,
    values[5]!,
  ];
}

function imagePaints(
  functions: ArrayLike<number>,
  argumentsList: ArrayLike<unknown>,
  pageHeight: number,
): ImagePaint[] {
  const images: ImagePaint[] = [];
  const stack: Matrix[] = [];
  let current = IDENTITY;

  function record(matrix: Matrix): void {
    const [a, b, c, d, e, f] = matrix;

    const xs = [e, e + a, e + c, e + a + c];
    const ys = [f, f + b, f + d, f + b + d].map((y) => pageHeight - y);

    const box: Rect = [
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs),
      Math.max(...ys),
    ];

    images.push({
      box,
      cx: (box[0] + box[2]) / 2,
      cy: (box[1] + box[3]) / 2,
    });
  }

  for (let i = 0; i < functions.length; i++) {
    const op = functions[i];
    const args = (argumentsList[i] ?? []) as unknown[];

    if (op === OPS.save) {
      stack.push(current);
    } else if (op === OPS.restore) {
      const restored = stack.pop();
      if (!restored) throw new Error("Unbalanced PDF graphics state");
      current = restored;
    } else if (op === OPS.transform) {
      current = multiply(current, asMatrix(args));
    } else if (op === OPS.paintFormXObjectBegin) {
      stack.push(current);
      if (args[0]) current = multiply(current, asMatrix(args[0]));
    } else if (op === OPS.paintFormXObjectEnd) {
      const restored = stack.pop();
      if (!restored) throw new Error("Unbalanced form graphics state");
      current = restored;
    } else if (
      op === OPS.paintImageXObject ||
      op === OPS.paintInlineImageXObject ||
      op === OPS.paintImageMaskXObject
    ) {
      record(current);
    } else if (op === OPS.paintImageXObjectRepeat) {
      // PDF.js may combine repeated draws of one embedded image.
      const positions = Array.from(
        args[args.length - 1] as ArrayLike<number>,
      );

      const linear =
        args.length >= 6
          ? [Number(args[1]), Number(args[2]), Number(args[3]), Number(args[4])]
          : [Number(args[1]), 0, 0, Number(args[2])];

      for (let j = 0; j < positions.length; j += 2) {
        record(
          multiply(
            current,
            asMatrix([...linear, positions[j], positions[j + 1]]),
          ),
        );
      }
    }
  }

  return images;
}

async function readPage(bytes: Uint8Array): Promise<PageReading> {
  // PDF.js may transfer ownership of the supplied ArrayBuffer.
  const task = getDocument({
    data: Uint8Array.from(bytes),
    useSystemFonts: false,
  });

  try {
    const pdf = await task.promise;
    expect(pdf.numPages).toBe(1);

    const page = await pdf.getPage(1);
    expect(page.rotate).toBe(0);

    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent({ disableNormalization: true });
    const operators = await page.getOperatorList();
    const text: TextRun[] = [];

    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;

      const matrix = asMatrix(item.transform);
      const [x, baseline] = viewport.convertToViewportPoint(
        matrix[4],
        matrix[5],
      );

      text.push({
        text: item.str.normalize("NFC"),
        x: x!,
        baseline: baseline!,
        width: Math.abs(item.width),
        size: Math.hypot(matrix[2], matrix[3]),
      });
    }

    return {
      width: viewport.width,
      height: viewport.height,
      text,
      images: imagePaints(
        operators.fnArray,
        operators.argsArray,
        viewport.height,
      ),
    };
  } finally {
    await task.destroy();
  }
}

const ORIGINALS = new Map<FormId, Promise<PageReading>>();

function original(id: FormId): Promise<PageReading> {
  const cached = ORIGINALS.get(id);
  if (cached) return cached;

  const reading = readPage(sourcePdf(id));
  ORIGINALS.set(id, reading);
  return reading;
}

function compact(value: string): string {
  return value.normalize("NFC").replace(/\s+/gu, "");
}

function addedText(
  id: FormId,
  source: PageReading,
  result: PageReading,
): TextRun[] {
  expect(result.width).toBeCloseTo(source.width, 2);
  expect(result.height).toBeCloseTo(source.height, 2);
  expect(source.width).toBeCloseTo(595, 1);
  expect(source.height).toBeCloseTo(841, 1);

  const remaining = [...result.text];

  expect(source.text.length).toBeGreaterThan(20);

  // Match every original run at its original position, consuming each
  // occurrence separately. A repeated label cannot replace a missing one.
  for (const run of source.text) {
    const index = remaining.findIndex(
      (candidate) =>
        compact(candidate.text) === compact(run.text) &&
        Math.abs(candidate.x - run.x) <= 0.25 &&
        Math.abs(candidate.baseline - run.baseline) <= 0.25 &&
        Math.abs(candidate.size - run.size) <= 0.25,
    );

    expect(
      index,
      `${id}: original text missing at (${run.x}, ${run.baseline}): ${run.text}`,
    ).toBeGreaterThanOrEqual(0);

    remaining.splice(index, 1);
  }

  return remaining;
}

interface GlyphBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface MeasuredGlyph {
  bbox: GlyphBox;
  advanceWidth: number;
}

const INK_METRICS = new Map<string, Rect>();

function fontInkMetrics(text: string): Rect {
  const cached = INK_METRICS.get(text);
  if (cached) return cached;

  const layout = FONT.layout(text);
  const glyphs = layout.glyphs as unknown as readonly MeasuredGlyph[];

  let pen = 0;
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;

  for (let i = 0; i < glyphs.length; i++) {
    const glyph = glyphs[i]!;
    const pos = layout.positions[i];
    const box = glyph.bbox;
    const dx = pos?.xOffset ?? 0;
    const dy = pos?.yOffset ?? 0;

    if (
      box &&
      [box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite) &&
      box.maxX > box.minX &&
      box.maxY > box.minY
    ) {
      left = Math.min(left, pen + dx + box.minX);
      right = Math.max(right, pen + dx + box.maxX);
      bottom = Math.min(bottom, dy + box.minY);
      top = Math.max(top, dy + box.maxY);
    }

    pen += pos?.xAdvance ?? glyph.advanceWidth;
  }

  if (![left, right, bottom, top].every(Number.isFinite)) {
    throw new Error(`Unable to measure inserted text: ${text}`);
  }

  const rect: Rect = [
    left / FONT.unitsPerEm,
    bottom / FONT.unitsPerEm,
    right / FONT.unitsPerEm,
    top / FONT.unitsPerEm,
  ];

  INK_METRICS.set(text, rect);
  return rect;
}

function inkRect(run: TextRun): Rect {
  const [left, bottom, right, top] = fontInkMetrics(run.text);

  // PDF.js reports the baseline and horizontal advance. Fontkit supplies
  // the actual visible vertical extent, including descenders.
  return [
    run.x + Math.min(0, left * run.size),
    run.baseline - top * run.size,
    run.x + Math.max(run.width, right * run.size),
    run.baseline - bottom * run.size,
  ];
}

// Geometry dumps are rounded to tenths of a point. Leave a small allowance
// for extraction and font metric rounding, not an extra row or column.
const EPS = 0.65;

function contains(outer: Rect, inner: Rect, epsilon = EPS): boolean {
  return (
    inner[0] >= outer[0] - epsilon &&
    inner[1] >= outer[1] - epsilon &&
    inner[2] <= outer[2] + epsilon &&
    inner[3] <= outer[3] + epsilon
  );
}

function overlaps(a: Rect, b: Rect, epsilon = EPS): boolean {
  return (
    Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > epsilon &&
    Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > epsilon
  );
}

function readingOrder(a: TextRun, b: TextRun): number {
  return Math.abs(a.baseline - b.baseline) < 1
    ? a.x - b.x
    : a.baseline - b.baseline;
}

const CHECK_KEYS = new Set([
  "scope_all",
  "entrust_ei",
  "entrust_ia",
  "accept_ei",
  "accept_ia",
  "accept_yes",
]);

function assertCellContents(
  id: FormId,
  inserted: TextRun[],
  expectedInput: Values,
): void {
  const cells: Cells = { ...CELLS[id] };
  const expected: Values = { ...expectedInput };

  if (id === H) {
    for (const role of ROLES) {
      const key = `${role}_birth7`;
      const value = expected[key];

      expect(typeof value).toBe("string");
      expect(String(value)).toMatch(/^\d{7}$/);

      const [top, bottom] = BIRTH_Y[role];

      BIRTH_X.forEach(([left, right], i) => {
        const digitKey = `${key}_${i}`;
        cells[digitKey] = [left, top, right, bottom];
        expected[digitKey] = String(value)[i]!;
      });

      delete expected[key];
    }
  }

  const buckets = new Map<string, TextRun[]>();

  for (const run of inserted) {
    expect(Number.isFinite(run.width)).toBe(true);
    expect(run.width).toBeGreaterThan(0);
    expect(run.size).toBeGreaterThan(0);

    const box = inkRect(run);
    const matches = Object.entries(cells).filter(([, cell]) =>
      contains(cell, box),
    );

    const description =
      `${id}: ${JSON.stringify(run.text)} ` +
      `at [${box.map((v) => v.toFixed(2)).join(", ")}]`;

    expect(matches.length, `${description} is outside its cell`).toBe(1);

    const key = matches[0]![0];

    for (const [label, obstacle] of LABELS[id]) {
      expect(
        overlaps(box, obstacle),
        `${description} overlaps printed label ${label}`,
      ).toBe(false);
    }

    const bucket = buckets.get(key) ?? [];
    bucket.push(run);
    buckets.set(key, bucket);
  }

  for (const key of new Set([...Object.keys(cells), ...Object.keys(expected)])) {
    expect(cells[key], `${id}: missing independent cell ${key}`).toBeDefined();

    const runs = [...(buckets.get(key) ?? [])].sort(readingOrder);
    const actual = compact(runs.map((run) => run.text).join(""));
    const wanted = expected[key];

    if (wanted === undefined || wanted === "" || wanted === false) {
      expect(actual, `${id}.${key} must remain empty`).toBe("");
      continue;
    }

    if (wanted === true) {
      expect(CHECK_KEYS.has(key), key).toBe(true);

      // The specification does not mandate a particular check glyph.
      expect(actual, `${id}.${key}`).toMatch(/^[√✓✔☑∨VvXx×]$/u);
      continue;
    }

    expect(comparable(key, actual), `${id}.${key}`).toBe(
      comparable(key, compact(wanted)),
    );

    // Multiple lines are allowed, but they must not overwrite one another.
    for (let i = 0; i < runs.length; i++) {
      for (let j = i + 1; j < runs.length; j++) {
        const a = runs[i]!;
        const b = runs[j]!;

        if (Math.abs(a.baseline - b.baseline) > 1) {
          expect(
            overlaps(inkRect(a), inkRect(b)),
            `${id}.${key}: overlapping lines`,
          ).toBe(false);
        }
      }
    }
  }
}

function expectedStampRoles(id: FormId, input: MandateInput): Role[] {
  const roles: Role[] = [];

  if (input.stamps?.client) roles.push("client");

  if (
    input.stamps?.agency &&
    (id === P || (id === E && input.accept))
  ) {
    roles.push("agency");
  }

  return roles;
}

function assertStamps(
  id: FormId,
  source: PageReading,
  result: PageReading,
  roles: readonly Role[],
): void {
  // The three pinned original PDFs contain no painted image XObjects.
  expect(source.images).toHaveLength(0);
  expect(result.images, `${id}: painted image count`).toHaveLength(roles.length);

  const remaining = [...result.images];

  for (const role of roles) {
    const label = STAMP_LABELS[id][role];
    expect(label, `${id}.${role}: no signature label`).toBeDefined();
    if (!label) throw new Error("Missing signature coordinates");

    const centerY = (label[1] + label[3]) / 2;

    const index = remaining.findIndex(
      (image) =>
        image.cx >= label[0] - EPS &&
        image.cx <= label[2] + EPS &&
        Math.abs(image.cy - centerY) <= 7 &&
        overlaps(image.box, label),
    );

    expect(index, `${id}.${role}: stamp misses the signature label`)
      .toBeGreaterThanOrEqual(0);

    const [image] = remaining.splice(index, 1);
    if (!image) throw new Error("Missing stamp image");

    expect(image.box[2] - image.box[0]).toBeGreaterThan(0);
    expect(image.box[3] - image.box[1]).toBeGreaterThan(0);
    expect(contains([0, 0, result.width, result.height], image.box)).toBe(true);
  }

  expect(remaining).toHaveLength(0);
}

async function assertBuiltPdf(
  id: FormId,
  bytes: Uint8Array,
  expected: Values,
  stampRoles: readonly Role[],
): Promise<void> {
  expect(bytes).toBeInstanceOf(Uint8Array);
  expect(Buffer.from(bytes.subarray(0, 5)).toString("ascii")).toBe("%PDF-");

  const [source, result] = await Promise.all([
    original(id),
    readPage(bytes),
  ]);

  const inserted = addedText(id, source, result);
  expect(inserted.length).toBeGreaterThan(0);

  assertCellContents(id, inserted, expected);
  assertStamps(id, source, result, stampRoles);
}

async function buildAndInspect(id: FormId, input: MandateInput): Promise<void> {
  const expected = expectedValues(id, input);
  const stampRoles = expectedStampRoles(id, input);

  expect(validate(input)).toEqual([]);

  const result = await buildForm(assets(id), id, input);

  expect(result.report).toBeDefined();
  expect(Array.isArray(result.report.written)).toBe(true);
  expect(Array.isArray(result.report.skipped)).toBe(true);
  expect(Array.isArray(result.report.shrunk)).toBe(true);

  await assertBuiltPdf(id, result.bytes, expected, stampRoles);
}

describe("official PDF and map identity", () => {
  for (const id of IDS) {
    it(`${id} uses the reviewed source PDF and matching source_sha256`, () => {
      const map = JSON.parse(
        readFileSync(
          resolve(`src/lib/mandate-forms/maps/${id}.json`),
          "utf8",
        ),
      ) as {
        form_id: string;
        source_sha256: string;
        page_size: { width: number; height: number };
      };

      const digest = createHash("sha256").update(sourcePdf(id)).digest("hex");

      expect(digest).toBe(SHA256[id]);
      expect(map.form_id).toBe(id);
      expect(map.source_sha256.toLowerCase()).toBe(digest);
      expect(map.page_size.width).toBeCloseTo(595, 1);
      expect(map.page_size.height).toBeCloseTo(841, 1);
    });
  }
});

describe("buildForm — official text, writable areas and stamp positions", () => {
  for (const id of IDS) {
    it(`${id} places every supplied value and stamp inside its own area`, async () => {
      const input = withOverrides();
      input.stamps = {
        client: CLIENT_PNG.slice(),
        agency: AGENCY_PNG.slice(),
      };

      await buildAndInspect(id, input);
    }, 15000);

    it(`${id} leaves optional areas and absent stamp positions empty`, async () => {
      await buildAndInspect(id, minimum(id));
    }, 15000);
  }

  it("COMWEL suppresses all acceptance values and the agency image when accept=false", async () => {
    const input = withOverrides(E);
    input.accept = false;
    input.insurances = { ei: false, ia: true };
    input.stamps = {
      client: CLIENT_PNG.slice(),
      agency: AGENCY_PNG.slice(),
    };

    await buildAndInspect(E, input);
  }, 15000);

  it("COMWEL accepts only employment insurance and only the agency stamp", async () => {
    const input = fixture(E);
    input.insurances = { ei: true, ia: false };
    input.stamps = { agency: AGENCY_PNG.slice() };

    await buildAndInspect(E, input);
  }, 15000);

  it("NHIS ignores an agency-only stamp", async () => {
    const input = fixture(H);
    input.stamps = { agency: AGENCY_PNG.slice() };

    await buildAndInspect(H, input);
  }, 15000);

  for (const role of ROLES) {
    it(`NPS places a single ${role} stamp on the corresponding signature line`, async () => {
      const input = fixture(P);
      input.stamps =
        role === "agency"
          ? { agency: AGENCY_PNG.slice() }
          : { client: CLIENT_PNG.slice() };

      await buildAndInspect(P, input);
    }, 15000);
  }

  it("keeps longer names and addresses complete and clear of the next cell", async () => {
    const input = fixture(E);

    input.agency.name = "가상달빛업무지원센터";
    input.client.name = "모의별빛제품개발상점";
    input.agency.addr = "가상시 달빛구 모의연구단지 시험로 117번길 8";
    input.client.addr = "모의시 별빛구 가상연구단지 시험길 238번지";

    await buildAndInspect(E, input);
  }, 15000);

  it("keeps long NHIS addresses out of the printed telephone label and telephone field", async () => {
    const input = fixture(H);

    input.agency.addr = "가상시 달빛구 별빛연구단지 모의시험로 117번길 23";
    input.client.addr = "모의시 가온구 달빛개발단지 합성시험길 248번지";

    await buildAndInspect(H, input);
  }, 15000);
});

describe("buildForm — fail closed on unsafe output", () => {
  it("runs validation before trying to load malformed PDF or font assets", async () => {
    const input = fixture(H);
    input.client.birth7 = "920814-5000000";

    const error = await expectMandateError(
      buildForm(
        { formPdf: new Uint8Array(), font: new Uint8Array() },
        H,
        input,
      ),
    );

    expectPrivateBirthError(error.problems, input.client.birth7);

    const errorText = [error.message, ...error.problems].join("\n");
    const printedDigits = errorText.replace(/\D/g, "");

    expect(printedDigits.includes("920814")).toBe(false);
    expect(printedDigits.includes("5000000")).toBe(false);
  });

  it("rejects invalid required fields through MandateError", async () => {
    const input = fixture(E);
    input.client.name = "";
    input.signDate = "2027-02-29";

    const error = await expectMandateError(
      buildForm(assets(E), E, input),
    );

    expect(error.problems.join("\n")).toMatch(/[가-힣]/u);
  });

  for (const [field, value] of [
    ["name", "가상漢字상점"],
    ["addr", "모의시 시험길 3😀"],
  ] as const) {
    it(`rejects unsupported characters in client.${field}`, async () => {
      const input = fixture(P);
      input.client[field] = value;

      await expectMandateError(buildForm(assets(P), P, input));
    }, 10000);
  }

  for (const [id, field] of [
    [E, "name"],
    [H, "addr"],
    [P, "name"],
    [P, "addr"],
  ] as const) {
    it(`${id} rejects an unfit ${field} without returning a truncated document`, async () => {
      const input = fixture(id);
      input.client[field] =
        field === "name"
          ? "가상별빛".repeat(100)
          : "모의시가상구긴주소".repeat(100);

      await expectMandateError(buildForm(assets(id), id, input));
    }, 10000);
  }

  it("rejects or safely handles mixed line breaks without losing content or crossing cells", async () => {
    const input = fixture(E);
    input.client.name = "별빛\r\n상점";
    input.client.addr = "모의시\n시험길\r\n38";
    input.agency.name = "달빛\n센터";
    input.agency.addr = "가상시\r\n합성로\n17";

    const expected = expectedValues(E, input);

    // The specification does not select a newline policy. Explicit rejection,
    // whitespace normalization and fitting multiline output are all valid.
    // Returning a partial PDF or silently dropping a line is never valid.
    let result: Awaited<ReturnType<typeof buildForm>>;

    try {
      result = await buildForm(assets(E), E, input);
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(MandateError);
      if (!(error instanceof MandateError)) throw error;
      expect(error.problems.length).toBeGreaterThan(0);
      expect(error.problems.join("\n")).toMatch(/[가-힣]/u);
      return;
    }

    await assertBuiltPdf(E, result.bytes, expected, []);
  }, 15000);
});
