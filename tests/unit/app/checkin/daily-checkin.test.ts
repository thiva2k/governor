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
      id: "11111111-1111-4111-8111-111111111121",
      followedPlan: true,
      idempotencyKey: "checkin-yes",
    }, trusted, existing, { now: "2026-08-29T14:00:00.000Z" });
    expect(yes.command.followedPlan).toBe(true);
    expect(yes.command.reason).toBeUndefined();

    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111122",
      followedPlan: true,
      reason: "TRANSPORT",
      idempotencyKey: "checkin-yes-reason",
    }, trusted, existing, { now: "2026-08-29T14:00:00.000Z" })).toThrow("reason");
    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111123",
      followedPlan: false,
      idempotencyKey: "checkin-no-no-reason",
    }, trusted, existing, { now: "2026-08-29T14:00:00.000Z" })).toThrow("reason");
  });

  it("trims and length-bounds notes and emits trimmed IDs for persistence", () => {
    const command = createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111124",
      followedPlan: false,
      reason: "OTHER",
      notes: "   this should be trimmed   ",
      idempotencyKey: "checkin-notes",
    }, trusted, existing, { now: "2026-08-29T14:00:00.000Z" });
    expect(command.command.notes).toBe("this should be trimmed");
    expect(command.audit.data.effectiveLocalDate).toBe("2026-08-29");
    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111125",
      followedPlan: false,
      reason: "OTHER",
      notes: "x".repeat(1001),
      idempotencyKey: "checkin-long",
    }, trusted, existing, { now: "2026-08-29T14:00:00.000Z" })).toThrow("notes");
  });

  it("enforces owner scope, schedule, and duplicate prevention through trusted snapshots", () => {
    expect(() => createDailyCheckinCommand({
      userId: "22222222-2222-4222-8222-222222222222",
      id: "11111111-1111-4111-8111-111111111126",
      followedPlan: true,
      idempotencyKey: "checkin-cross-owner",
    }, trusted, existing, { now: "2026-08-29T14:00:00.000Z" })).toThrow("owner");

    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111127",
      followedPlan: true,
      idempotencyKey: "checkin-before-opening",
    }, trusted, existing, { now: "2026-08-29T13:00:00.000Z" })).toThrow("opening");

    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111128",
      followedPlan: true,
      idempotencyKey: "checkin-duplicate",
    }, trusted, { effectiveDates: ["2026-08-29"] }, { now: "2026-08-29T14:00:00.000Z" })).toThrow("duplicate");

    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111129",
      followedPlan: true,
      idempotencyKey: "checkin-time",
    }, {
      ...trusted,
      closingLocalDate: "2026-08-29",
    }, existing, { now: "2026-08-30T14:00:00.000Z" })).toThrow("future");

    expect(DAILY_CHECKIN_REASON_ENUM).toContain("UNEXPECTED_EXPENSE");
    expect(DAILY_CHECKIN_REASON_ENUM).toHaveLength(6);
  });

  it("rejects a forged request clock and derives submission from the trusted clock", () => {
    expect(() => createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111130",
      followedPlan: true,
      now: "2026-08-29T14:00:00.000Z",
      idempotencyKey: "checkin-forged-clock",
    }, trusted, existing, { now: "2026-08-29T14:00:00.000Z" })).toThrow();

    const command = createDailyCheckinCommand({
      userId: owner,
      id: "11111111-1111-4111-8111-111111111131",
      followedPlan: true,
      idempotencyKey: "checkin-trusted-clock",
    }, trusted, existing, { now: "2026-08-29T14:00:00.000Z" });
    expect(command.command.submittedAt).toBe("2026-08-29T14:00:00.000Z");
  });
});
