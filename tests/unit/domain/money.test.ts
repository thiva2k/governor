import { describe, expect, it } from "vitest";

import { MoneyValue } from "../../../src/lib/domain/money";

describe("MoneyValue", () => {
  it("serializes money as an exact two-decimal string", () => {
    expect(MoneyValue.parse("1234.5").raw).toBe("1234.50");
    expect(MoneyValue.parse("0").toString()).toBe("0.00");
  });

  it("rounds visible values half away from zero", () => {
    expect(MoneyValue.parse("1.005").raw).toBe("1.01");
    expect(MoneyValue.parse("-1.005").raw).toBe("-1.01");
  });

  it("performs immutable chained decimal arithmetic", () => {
    const starting = MoneyValue.parse("10.00");
    const result = starting
      .add(MoneyValue.parse("0.10"))
      .subtract(MoneyValue.parse("0.05"))
      .multiply("1.005");

    expect(starting.raw).toBe("10.00");
    expect(result.raw).toBe("10.10");
  });

  it("computes percentages as exact two-decimal strings", () => {
    expect(MoneyValue.parse("1.00").percentOf(MoneyValue.parse("3.00"))).toBe(
      "33.33",
    );
  });

  it("returns zero and reports a deterministic event for a zero denominator", () => {
    const events: string[] = [];

    const result = MoneyValue.parse("12.00").percentOf(
      MoneyValue.parse("0.00"),
      (event) => events.push(event.code),
    );

    expect(result).toBe("0.00");
    expect(events).toEqual(["invalid_denominator"]);
  });

  it("rejects invalid, non-finite, ambiguous, and out-of-range inputs", () => {
    for (const input of ["", " 1.00", "+1.00", "1e2", "NaN", "Infinity", "1.2.3"]) {
      expect(() => MoneyValue.parse(input)).toThrow();
    }

    expect(() => MoneyValue.parse(1)).toThrow();
    expect(() => MoneyValue.parse("1000000000000")).toThrow();
    expect(() => MoneyValue.parse("1.00").multiply("Infinity")).toThrow();
  });

  it("accepts the exact positive and negative DECIMAL(14,2) limits", () => {
    expect(MoneyValue.parse("999999999999.99").raw).toBe("999999999999.99");
    expect(MoneyValue.parse("-999999999999.99").raw).toBe("-999999999999.99");
  });

  it("rejects values that round beyond the DECIMAL(14,2) limits", () => {
    expect(() => MoneyValue.parse("999999999999.995")).toThrow(RangeError);
    expect(() => MoneyValue.parse("-999999999999.995")).toThrow(RangeError);
  });

  it("rejects DECIMAL(14,2) overflow from arithmetic", () => {
    const maximum = MoneyValue.parse("999999999999.99");
    const minimum = MoneyValue.parse("-999999999999.99");

    expect(() => maximum.add(MoneyValue.parse("0.01"))).toThrow(RangeError);
    expect(() => minimum.add(MoneyValue.parse("-0.01"))).toThrow(RangeError);
    expect(() => maximum.subtract(MoneyValue.parse("-0.01"))).toThrow(RangeError);
    expect(() => minimum.subtract(MoneyValue.parse("0.01"))).toThrow(RangeError);
    expect(() => MoneyValue.parse("500000000000.00").multiply("2")).toThrow(RangeError);
    expect(() => MoneyValue.parse("-500000000000.00").multiply("2")).toThrow(RangeError);
  });
});
