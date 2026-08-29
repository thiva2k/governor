import { describe, expect, it } from "vitest";

import {
  GOVERNOR_TIME_ZONE,
  Instant,
  LocalDate,
  LocalWallTime,
  createTimeContext,
  createZonedWallTime,
} from "../../../src/lib/domain/time";

describe("domain time primitives", () => {
  it("normalizes strict ISO instants to UTC", () => {
    expect(Instant.parse("2026-08-29T05:30:00+05:30").toString()).toBe(
      "2026-08-29T00:00:00.000Z",
    );
  });

  it("rejects invalid instant forms and impossible UTC calendar values", () => {
    for (const input of [
      "2026-08-29",
      "2026-02-29T00:00:00Z",
      "2026-08-29T24:00:00Z",
      "2026-08-29T00:00:00+25:00",
    ]) {
      expect(() => Instant.parse(input)).toThrow();
    }
  });

  it("accepts leap dates and rejects impossible local dates", () => {
    expect(LocalDate.parse("2024-02-29").toString()).toBe("2024-02-29");
    expect(() => LocalDate.parse("2026-02-29")).toThrow();
    expect(() => LocalDate.parse("2026-13-01")).toThrow();
  });

  it("keeps wall time and IANA zone explicit", () => {
    const localDate = LocalDate.parse("2026-08-29");
    const wallTime = LocalWallTime.parse("09:30");
    const zoned = createZonedWallTime(localDate, wallTime);

    expect(wallTime.toString()).toBe("09:30");
    expect(zoned.zone).toBe(GOVERNOR_TIME_ZONE);
    expect(() => LocalWallTime.parse("24:00")).toThrow();
    expect(() => createZonedWallTime(localDate, wallTime, "not/a-zone")).toThrow();
    expect(() => createZonedWallTime(localDate, wallTime, "+05:30")).toThrow();
    expect(() => LocalDate.fromInstant(Instant.parse("2026-08-29T00:00:00Z"), "-04:00")).toThrow();
  });

  it("derives Asia/Colombo local dates without conflating them with instants", () => {
    const instant = Instant.parse("2026-08-29T18:45:00Z");

    expect(LocalDate.fromInstant(instant).toString()).toBe("2026-08-30");
    expect(createTimeContext(instant)).toEqual({
      instant: "2026-08-29T18:45:00.000Z",
      localDate: "2026-08-30",
      zone: "Asia/Colombo",
    });
  });
});
