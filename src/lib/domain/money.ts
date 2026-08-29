import Decimal from "decimal.js";

export interface MoneyValidationEvent {
  readonly code: "invalid_denominator";
}

export type MoneyValidationSink = (event: MoneyValidationEvent) => void;

const MoneyDecimal = Decimal.clone({ precision: 28 });
const MONEY_LIMIT = new MoneyDecimal("999999999999.99");
const DECIMAL_STRING = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

/**
 * Immutable decimal money with the Governor display and persistence precision.
 */
export class MoneyValue {
  readonly raw: string;

  private constructor(private readonly decimal: Decimal) {
    this.raw = serializeMoney(decimal);
    Object.freeze(this);
  }

  static parse(input: unknown): MoneyValue {
    return MoneyValue.fromDecimal(parseDecimalString(input, "Money value"));
  }

  add(other: MoneyValue): MoneyValue {
    return MoneyValue.fromDecimal(this.decimal.plus(other.decimal));
  }

  subtract(other: MoneyValue): MoneyValue {
    return MoneyValue.fromDecimal(this.decimal.minus(other.decimal));
  }

  multiply(multiplier: unknown): MoneyValue {
    return MoneyValue.fromDecimal(
      this.decimal.times(parseDecimalString(multiplier, "Multiplier")),
    );
  }

  percentOf(total: MoneyValue, validationSink?: MoneyValidationSink): string {
    if (total.decimal.isZero()) {
      validationSink?.(Object.freeze({ code: "invalid_denominator" }));
      return "0.00";
    }

    return this.decimal
      .dividedBy(total.decimal)
      .times("100")
      .toFixed(2, MoneyDecimal.ROUND_HALF_UP);
  }

  toString(): string {
    return this.raw;
  }

  private static fromDecimal(decimal: Decimal): MoneyValue {
    const serialized = serializeMoney(decimal);
    const rounded = new MoneyDecimal(serialized);

    if (rounded.abs().greaterThan(MONEY_LIMIT)) {
      throw new RangeError("Money value exceeds DECIMAL(14,2) bounds");
    }

    return new MoneyValue(rounded);
  }
}

function parseDecimalString(input: unknown, label: string): Decimal {
  if (typeof input !== "string" || !DECIMAL_STRING.test(input)) {
    throw new TypeError(`${label} must be an unambiguous finite decimal string`);
  }

  try {
    const decimal = new MoneyDecimal(input);
    if (!decimal.isFinite()) {
      throw new TypeError(`${label} must be finite`);
    }
    return decimal;
  } catch (error) {
    if (error instanceof TypeError) {
      throw error;
    }
    throw new TypeError(`${label} must be an unambiguous finite decimal string`);
  }
}

function serializeMoney(decimal: Decimal): string {
  return decimal.toFixed(2, MoneyDecimal.ROUND_HALF_UP);
}
