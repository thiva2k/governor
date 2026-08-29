import type { TimeContext } from "./domain-types";

export const GOVERNOR_TIME_ZONE = "Asia/Colombo";

const INSTANT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;
const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const WALL_TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** An immutable, normalized UTC timestamp. */
export class Instant {
  readonly iso: string;

  private constructor(private readonly epochMilliseconds: number) {
    this.iso = new Date(epochMilliseconds).toISOString();
    Object.freeze(this);
  }

  static parse(input: string): Instant {
    const match = INSTANT_PATTERN.exec(input);
    if (!match) {
      throw new TypeError("Instant must be a strict ISO timestamp with a zone");
    }

    const [, yearText, monthText, dayText, hourText, minuteText, secondText, millisecondText, offset] =
      match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const hour = Number(hourText);
    const minute = Number(minuteText);
    const second = Number(secondText);
    const millisecond = Number((millisecondText ?? "").padEnd(3, "0"));

    if (
      !isValidDate(year, month, day) ||
      hour > 23 ||
      minute > 59 ||
      second > 59 ||
      !isValidOffset(offset)
    ) {
      throw new RangeError("Instant contains an impossible date, time, or offset");
    }

    const epochMilliseconds =
      Date.UTC(year, month - 1, day, hour, minute, second, millisecond) -
      offsetMilliseconds(offset);

    return new Instant(epochMilliseconds);
  }

  toString(): string {
    return this.iso;
  }

  toDate(): Date {
    return new Date(this.epochMilliseconds);
  }
}

/** An immutable ISO calendar date with no associated time or zone. */
export class LocalDate {
  readonly iso: string;

  private constructor(year: number, month: number, day: number) {
    this.iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    Object.freeze(this);
  }

  static parse(input: string): LocalDate {
    const match = LOCAL_DATE_PATTERN.exec(input);
    if (!match) {
      throw new TypeError("Local date must use the YYYY-MM-DD ISO form");
    }

    const [, yearText, monthText, dayText] = match;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    if (!isValidDate(year, month, day)) {
      throw new RangeError("Local date is not a valid calendar date");
    }

    return new LocalDate(year, month, day);
  }

  static fromInstant(instant: Instant, zone = GOVERNOR_TIME_ZONE): LocalDate {
    assertIanaZone(zone);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(instant.toDate());
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((candidate) => candidate.type === type)?.value;

    return LocalDate.parse(`${part("year")}-${part("month")}-${part("day")}`);
  }

  toString(): string {
    return this.iso;
  }
}

/** A routine wall-clock time with no instant or zone implied. */
export class LocalWallTime {
  readonly value: string;

  private constructor(value: string) {
    this.value = value;
    Object.freeze(this);
  }

  static parse(input: string): LocalWallTime {
    if (!WALL_TIME_PATTERN.test(input)) {
      throw new TypeError("Local wall time must use the HH:mm 24-hour form");
    }
    return new LocalWallTime(input);
  }

  toString(): string {
    return this.value;
  }
}

export interface ZonedWallTime {
  readonly localDate: LocalDate;
  readonly localTime: LocalWallTime;
  readonly zone: string;
}

export function createZonedWallTime(
  localDate: LocalDate,
  localTime: LocalWallTime,
  zone = GOVERNOR_TIME_ZONE,
): ZonedWallTime {
  assertIanaZone(zone);
  return Object.freeze({ localDate, localTime, zone });
}

export function createTimeContext(
  instant: Instant,
  zone = GOVERNOR_TIME_ZONE,
): TimeContext {
  assertIanaZone(zone);
  return Object.freeze({
    instant: instant.toString(),
    localDate: LocalDate.fromInstant(instant, zone).toString(),
    zone,
  });
}

function isValidDate(year: number, month: number, day: number): boolean {
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isValidOffset(offset: string): boolean {
  if (offset === "Z") {
    return true;
  }

  const hours = Number(offset.slice(1, 3));
  const minutes = Number(offset.slice(4, 6));
  return hours <= 23 && minutes <= 59;
}

function offsetMilliseconds(offset: string): number {
  if (offset === "Z") {
    return 0;
  }

  const minutes = Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6));
  return (offset.startsWith("+") ? 1 : -1) * minutes * 60_000;
}

function assertIanaZone(zone: string): void {
  if (zone.startsWith("+") || zone.startsWith("-")) {
    throw new RangeError("Zone must be a valid IANA time zone");
  }

  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format();
  } catch {
    throw new RangeError("Zone must be a valid IANA time zone");
  }
}
