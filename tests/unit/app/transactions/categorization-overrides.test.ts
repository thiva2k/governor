import { describe, expect, it } from "vitest";

import { createCategoryOverrideCommand } from "../../../../src/lib/app/transactions/category-override";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  otherOwner: "22222222-2222-4222-8222-222222222222",
  posting: "33333333-3333-4333-8333-333333333333",
  category: "44444444-4444-4444-8444-444444444444",
} as const;

const input = {
  userId: ids.owner,
  postingId: ids.posting,
  categoryId: ids.category,
  expectedPostingVersion: 4,
  idempotencyKey: "override-uber-eats-20260829",
  reason: "Receipt confirms food delivery",
  reviewedAt: "2026-08-29T10:00:00.000Z",
} as const;

const snapshot = {
  posting: { id: ids.posting, userId: ids.owner, categoryId: null, version: 4, manuallyReviewed: false, manuallyReviewedAt: null },
  category: { id: ids.category, userId: ids.owner },
  priorOverride: null,
} as const;

describe("manual transaction categorization overrides", () => {
  it("creates an owner-scoped TransactionPosting CAS plus complete audit and outbox creates", () => {
    const command = createCategoryOverrideCommand(input, snapshot);
    expect(command).toMatchObject({
      kind: "APPLY",
      posting: {
        where: { id: ids.posting, userId: ids.owner, version: 4 },
        data: { categoryId: ids.category, manuallyReviewed: true, manuallyReviewedAt: input.reviewedAt, version: { increment: 1 } },
      },
      audit: { create: { userId: ids.owner, entityType: "TransactionPosting", entityId: ids.posting, action: "transaction.category_overridden", data: { previousCategoryId: null, categoryId: ids.category, reason: input.reason } } },
      outbox: { create: { userId: ids.owner, type: "transaction.category_overridden", aggregateType: "TransactionPosting", aggregateId: ids.posting, idempotencyKey: input.idempotencyKey } },
    });
    expect(JSON.stringify(command)).not.toContain("amount");
    expect(JSON.stringify(command)).not.toContain("direction");
    expect(JSON.stringify(command)).not.toContain("accountId");
  });

  it("replays a persisted matching idempotency outcome before stale-version checks without new writes", () => {
    expect(createCategoryOverrideCommand(input, snapshot)).toEqual(createCategoryOverrideCommand(input, snapshot));
    expect(createCategoryOverrideCommand(input, {
      ...snapshot,
      posting: { ...snapshot.posting, categoryId: ids.category, version: 5, manuallyReviewed: true, manuallyReviewedAt: input.reviewedAt },
      priorOverride: { userId: ids.owner, postingId: ids.posting, categoryId: ids.category, expectedPostingVersion: input.expectedPostingVersion, idempotencyKey: input.idempotencyKey, reason: input.reason, reviewedAt: input.reviewedAt, outboxKey: input.idempotencyKey },
    })).toEqual({ kind: "REPLAY", postingId: ids.posting, idempotencyKey: input.idempotencyKey, outboxKey: input.idempotencyKey, posting: null, audit: null, outbox: null });
    expect(() => createCategoryOverrideCommand({ ...input, reason: "Different request" }, {
      ...snapshot,
      priorOverride: { userId: ids.owner, postingId: ids.posting, categoryId: ids.category, expectedPostingVersion: input.expectedPostingVersion, idempotencyKey: input.idempotencyKey, reason: input.reason, reviewedAt: input.reviewedAt, outboxKey: input.idempotencyKey },
    })).toThrow("idempotency");
    expect(() => createCategoryOverrideCommand({ ...input, userId: ids.otherOwner }, {
      ...snapshot,
      priorOverride: { userId: ids.owner, postingId: ids.posting, categoryId: ids.category, expectedPostingVersion: input.expectedPostingVersion, idempotencyKey: input.idempotencyKey, reason: input.reason, reviewedAt: input.reviewedAt, outboxKey: input.idempotencyKey },
    })).toThrow("idempotency");
    expect(() => createCategoryOverrideCommand({ ...input, expectedPostingVersion: 3 }, {
      ...snapshot,
      posting: { ...snapshot.posting, categoryId: ids.category, version: 5, manuallyReviewed: true, manuallyReviewedAt: input.reviewedAt },
      priorOverride: { userId: ids.owner, postingId: ids.posting, categoryId: ids.category, expectedPostingVersion: input.expectedPostingVersion, idempotencyKey: input.idempotencyKey, reason: input.reason, reviewedAt: input.reviewedAt, outboxKey: input.idempotencyKey },
    })).toThrow("idempotency");
    expect(() => createCategoryOverrideCommand(input, {
      ...snapshot,
      priorOverride: { userId: ids.owner, postingId: ids.posting, categoryId: ids.category, expectedPostingVersion: input.expectedPostingVersion, idempotencyKey: input.idempotencyKey, reason: input.reason, reviewedAt: input.reviewedAt, outboxKey: "different-outbox-key" },
    })).toThrow("idempotency");
  });

  it("fails closed for stale, cross-owner, malformed, and incomplete override requests", () => {
    for (const [command, trusted] of [
      [{ ...input, expectedPostingVersion: 3 }, snapshot],
      [input, { ...snapshot, posting: { ...snapshot.posting, userId: ids.otherOwner } }],
      [input, { ...snapshot, category: { ...snapshot.category, userId: ids.otherOwner } }],
      [{ ...input, postingId: "not-a-uuid" }, snapshot],
      [{ ...input, reviewedAt: "2026-02-29T10:00:00.000Z" }, snapshot],
      [{ ...input, idempotencyKey: "bad key" }, snapshot],
      [{ ...input, reason: "   " }, snapshot],
    ] as const) {
      expect(() => createCategoryOverrideCommand(command, trusted)).toThrow();
    }
  });
});
