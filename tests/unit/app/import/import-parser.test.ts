import { describe, expect, it } from "vitest";

import {
  parseImportCsv,
  sanitizeCsvExportCell,
} from "../../../../src/lib/app/import/import-parser";
import { createImportMapping } from "../../../../src/lib/app/import/import-mapper";

const accountId = "11111111-1111-4111-8111-111111111111";

function parse(text: string, overrides: Record<string, unknown> = {}) {
  return parseImportCsv({
    text,
    accountId,
    provider: "MANUAL",
    currency: "LKR",
    mapping: createImportMapping({ dateColumn: "Date", amountColumn: "Amount", merchantColumn: "Merchant", descriptionColumn: "Description", providerTransactionIdColumn: "Reference" }),
    ...overrides,
  });
}

describe("CSV import parser", () => {
  it("maps en-LK dates and exact localized amounts without floating point", () => {
    const result = parse("Date,Amount,Merchant,Description,Reference\n29/08/2026,\"1,234.505\", Café, lunch , ref-1\n2026-08-30,\"(2,000.005)\",Store,refund,ref-2", { decimalSeparator: "." });

    expect(result.rows).toEqual([
      expect.objectContaining({ rowNumber: 2, effectiveDate: "2026-08-29", amount: "1234.51", merchant: "Café", providerTransactionId: "ref-1" }),
      expect.objectContaining({ rowNumber: 3, effectiveDate: "2026-08-30", amount: "-2000.01", merchant: "Store", providerTransactionId: "ref-2" }),
    ]);
    expect(result.rows[0]?.raw).toEqual({ Date: "29/08/2026", Amount: "1,234.505", Merchant: " Café", Description: " lunch ", Reference: " ref-1" });
  });

  it("supports tab-delimited comma decimal data and rejects malformed input", () => {
    expect(parse("Date\tAmount\tMerchant\n29/08/2026\t1.234,50\tShop", {
      delimiter: "\t",
      decimalSeparator: ",",
      mapping: createImportMapping({ dateColumn: "Date", amountColumn: "Amount", merchantColumn: "Merchant" }),
    }).rows[0]).toMatchObject({ amount: "1234.50" });

    for (const text of [
      "",
      "Date,date,Amount\n2026-08-29,2026-08-29,1.00",
      "Date,Amount\n2026-08-29,1.00\n2026-08-30",
      "Date,Amount\n2026-08-29,1.00\0",
      "Date,Amount\n\"2026-08-29,1.00",
      "Date,Amount\n08/29/2026,1.00",
      "Date,Amount\n2026-02-30,1.00",
      "Date,Amount\n2026-08-29,0.00",
      "Date,Amount\n2026-08-29,Infinity",
      "Date,Amount\n2026-08-29,1,23.00",
      "Date,Amount\n2026-08-29,1.00",
    ]) {
      expect(() => parse(text)).toThrow();
    }
    expect(() => parse("Date,Amount\n2026-08-29,1.00", { currency: "USD" })).toThrow("currency");
    expect(() => parse(`Date,Amount\n2026-08-29,${"1".repeat(10_001)}`)).toThrow("field");
  });

  it("requires unique known date and amount columns and makes export cells inert", () => {
    expect(() => createImportMapping({ dateColumn: "Date", amountColumn: "Date" })).toThrow("duplicate");
    expect(() => parse("Date,Amount\n2026-08-29,1.00", { mapping: createImportMapping({ dateColumn: "Missing", amountColumn: "Amount" }) })).toThrow("unknown");
    expect(() => parse("Date,Amount\n2026-08-29,1.00", { mapping: createImportMapping({ amountColumn: "Amount" }) })).toThrow("date");
    expect(sanitizeCsvExportCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvExportCell("+123")).toBe("'+123");
    expect(sanitizeCsvExportCell("-123")).toBe("'-123");
    expect(sanitizeCsvExportCell("@cmd")).toBe("'@cmd");
    expect(sanitizeCsvExportCell("plain")).toBe("plain");
  });
});
