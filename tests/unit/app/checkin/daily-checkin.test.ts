import { describe, expect, it } from "vitest";

import {
  createDailyCheckinCommand,
  DAILY_CHECKIN_REASON_ENUM,
} from "../../../../src/lib/checkin/checkin-service";

const owner = "11111111-1111-4111-8111-111111111111";

const trusted = {
  userId: owner,
  zone: "Asia/Colombo",
  openingWallTime: "19:00",
  closingLocalDate: "2026-08-29",
};

const existing = {
  effectiveDates: ["2026-08-28"],
};

describe("daily checkin schema validation", () => {
  it("requires reason only when followedPlan is false and forbids it for yes", () => {
    const yes = createDailyCheckinCommand({
      userId: owner,
      id: "checkin-1",
      followedPlan: true,
      idempotencyKey: "checkin-yes",
      now: "2026-08-29T14:00:00.000Z",
    }, trusted, existing);
    expect(yes.command.followedPlan).toBe(true);
    expect(yes.command.reason).toBeUndefined();

    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "checkin-2",
      followedPlan: true,
      reason: "TRANSPORT",
      idempotencyKey: "checkin-yes-reason",
      now: "2026-08-29T14:00:00.000Z",
    }, trusted, existing)).toThrow("reason");
    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "checkin-3",
      followedPlan: false,
      idempotencyKey: "checkin-no-no-reason",
      now: "2026-08-29T14:00:00.000Z",
    }, trusted, existing)).toThrow("reason");
  });

  it("trims and length-bounds notes and emits trimmed IDs for persistence", () => {
    const command = createDailyCheckinCommand({
      userId: owner,
      id: "checkin-notes",
      followedPlan: false,
      reason: "OTHER",
      notes: "   this should be trimmed   ",
      idempotencyKey: "checkin-notes",
      now: "2026-08-29T14:00:00.000Z",
    }, trusted, existing);
    expect(command.command.notes).toBe("this should be trimmed");
    expect(command.audit.data.effectiveLocalDate).toBe("2026-08-29");
    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "checkin-long",
      followedPlan: false,
      reason: "OTHER",
      notes: "x".repeat(1001),
      idempotencyKey: "checkin-long",
      now: "2026-08-29T14:00:00.000Z",
    }, trusted, existing)).toThrow("notes");
  });

  it("enforces owner scope, schedule, and duplicate prevention through trusted snapshots", () => {
    expect(() => createDailyCheckinCommand({
      userId: "22222222-2222-4222-8222-222222222222",
      id: "checkin-cross-owner",
      followedPlan: true,
      idempotencyKey: "checkin-cross-owner",
      now: "2026-08-29T14:00:00.000Z",
    }, trusted, existing)).toThrow("owner");

    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "checkin-before-opening",
      followedPlan: true,
      idempotencyKey: "checkin-before-opening",
      now: "2026-08-29T13:00:00.000Z",
    }, trusted, existing)).toThrow("opening");

    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "checkin-duplicate",
      followedPlan: true,
      idempotencyKey: "checkin-duplicate",
      now: "2026-08-29T14:00:00.000Z",
    }, trusted, { effectiveDates: ["2026-08-29"] })).toThrow("duplicate");

    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "checkin-time",
      followedPlan: true,
      idempotencyKey: "checkin-time",
      now: "2026-08-30T14:00:00.000Z",
    }, {
      ...trusted,
      closingLocalDate: "2026-08-29",
    }, existing)).toThrow("future");

    expect(DAILY_CHECKIN_REASON_ENUM).toContain("UNEXPECTED_EXPENSE");
    expect(DAILY_CHECKIN_REASON_ENUM).toHaveLength(6);
  });
});
