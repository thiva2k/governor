import { describe, expect, it } from "vitest";

import { normalizeMerchant, validateSafeRegex } from "../../../../src/lib/domain/merchant-rule";
import { categorizeMerchant } from "../../../../src/lib/app/transactions/categorize";

const ids = {
  owner: "11111111-1111-4111-8111-111111111111",
  otherOwner: "22222222-2222-4222-8222-222222222222",
  transport: "33333333-3333-4333-8333-333333333333",
  foodDelivery: "44444444-4444-4444-8444-444444444444",
  subscriptions: "55555555-5555-4555-8555-555555555555",
  ruleA: "66666666-6666-4666-8666-666666666666",
  ruleB: "77777777-7777-4777-8777-777777777777",
  ruleC: "88888888-8888-4888-8888-888888888888",
} as const;

const categoryKeys = {
  userId: ids.owner,
  categoryIds: {
    transport: ids.transport,
    foodDelivery: ids.foodDelivery,
    subscriptions: ids.subscriptions,
  },
} as const;

const unreviewedPosting = { userId: ids.owner, categoryId: null, manuallyReviewed: false } as const;

describe("merchant rule categorization", () => {
  it("normalizes Unicode merchant text and fails closed for empty values", () => {
    expect(normalizeMerchant("  Café—UBER!   Eats ")).toBe("cafe uber eats");
    expect(normalizeMerchant("  . , !  ")).toBeNull();
  });

  it("applies exact, contains, and regex rules in deterministic order independent of input order", () => {
    const rules = [
      { id: ids.ruleC, userId: ids.owner, categoryId: ids.subscriptions, categoryUserId: ids.owner, matchType: "REGEX" as const, pattern: "uber\\s+eats", priority: 0, isEnabled: true, createdAt: "2026-01-01T00:00:00.000Z" },
      { id: ids.ruleB, userId: ids.owner, categoryId: ids.transport, categoryUserId: ids.owner, matchType: "CONTAINS" as const, pattern: "uber", priority: 0, isEnabled: true, createdAt: "2026-01-01T00:00:00.000Z" },
      { id: ids.ruleA, userId: ids.owner, categoryId: ids.foodDelivery, categoryUserId: ids.owner, matchType: "EXACT" as const, pattern: "Uber Eats", priority: 9, isEnabled: true, createdAt: "2026-12-01T00:00:00.000Z" },
    ];

    expect(categorizeMerchant({ userId: ids.owner, merchant: "Über Eats", rules: [...rules].reverse(), categoryKeys, posting: unreviewedPosting })).toEqual({
      ruleId: ids.ruleA,
      categoryId: ids.foodDelivery,
      matchType: "EXACT",
      confidence: "1.0000",
    });

    const sameType = [
      { ...rules[1], id: ids.ruleC, priority: 2, createdAt: "2026-02-01T00:00:00.000Z" },
      { ...rules[1], id: ids.ruleA, priority: 1, createdAt: "2026-03-01T00:00:00.000Z" },
      { ...rules[1], id: ids.ruleB, priority: 1, createdAt: "2026-01-01T00:00:00.000Z" },
    ];
    expect(categorizeMerchant({ userId: ids.owner, merchant: "Uber trip", rules: [...sameType].reverse(), categoryKeys, posting: unreviewedPosting })?.ruleId).toBe(ids.ruleB);

    const offsetOrdered = [
      { ...rules[1], id: ids.ruleA, categoryId: ids.foodDelivery, createdAt: "2026-01-01T00:00:00-10:00" },
      { ...rules[1], id: ids.ruleB, categoryId: ids.subscriptions, createdAt: "2026-01-01T09:00:00+10:00" },
    ];
    expect(categorizeMerchant({ userId: ids.owner, merchant: "Uber", rules: offsetOrdered, categoryKeys, posting: unreviewedPosting })?.ruleId).toBe(ids.ruleB);
    expect(categorizeMerchant({ userId: ids.owner, merchant: "Uber", rules: [{ ...rules[1], createdAt: "invalid" }], categoryKeys, posting: unreviewedPosting })).toEqual({
      ruleId: null, categoryId: ids.transport, matchType: "FALLBACK", confidence: "0.5000",
    });
  });

  it("accepts only enabled owner-scoped rule/category snapshots and supports explicit uncategorized rules", () => {
    const rule = { id: ids.ruleA, userId: ids.owner, categoryId: ids.transport, categoryUserId: ids.owner, matchType: "EXACT" as const, pattern: "Uber", priority: 0, isEnabled: true, createdAt: "2026-01-01T00:00:00.000Z" };
    expect(categorizeMerchant({ userId: ids.owner, merchant: "Uber", rules: [{ ...rule, userId: ids.otherOwner }, { ...rule, categoryUserId: ids.otherOwner }, { ...rule, isEnabled: false }, { ...rule, categoryId: null, categoryUserId: null }], categoryKeys, posting: unreviewedPosting })).toEqual({
      ruleId: ids.ruleA,
      categoryId: null,
      matchType: "EXACT",
      confidence: "1.0000",
    });
  });

  it("rejects unsafe regex constructs and fails closed for unsafe or invalid regex rules", () => {
    for (const pattern of ["(?=uber)", "(uber)\\1", "(a+)+", "a{2,}{3}", "a*a*a*a*a*a*b", "(a|aa)*", "a+", "a".repeat(201), "["]) {
      expect(validateSafeRegex(pattern)).toBe(false);
    }
    expect(validateSafeRegex("^uber[ -]eats$|^lyft$")).toBe(true);

    expect(categorizeMerchant({
      userId: ids.owner,
      merchant: "Uber Eats",
      rules: [{ id: ids.ruleA, userId: ids.owner, categoryId: ids.foodDelivery, categoryUserId: ids.owner, matchType: "REGEX", pattern: "(uber+)+", priority: 0, isEnabled: true, createdAt: "2026-01-01T00:00:00.000Z" }],
      categoryKeys,
      posting: unreviewedPosting,
    })).toEqual({ ruleId: null, categoryId: ids.foodDelivery, matchType: "FALLBACK", confidence: "0.5000" });
  });

  it("uses deterministic owner-scoped fallback category keys with Uber Eats before Uber", () => {
    expect(categorizeMerchant({ userId: ids.owner, merchant: "UBER Eats Colombo", rules: [], categoryKeys, posting: unreviewedPosting })).toEqual({ ruleId: null, categoryId: ids.foodDelivery, matchType: "FALLBACK", confidence: "0.5000" });
    expect(categorizeMerchant({ userId: ids.owner, merchant: "Uber One", rules: [], categoryKeys, posting: unreviewedPosting })).toEqual({ ruleId: null, categoryId: ids.subscriptions, matchType: "FALLBACK", confidence: "0.5000" });
    expect(categorizeMerchant({ userId: ids.owner, merchant: "OpenAI ChatGPT", rules: [], categoryKeys: { ...categoryKeys, userId: ids.otherOwner }, posting: unreviewedPosting })).toBeNull();
  });

  it("uses the trusted manual-review snapshot before every rule or fallback", () => {
    const manualPosting = { userId: ids.owner, categoryId: ids.transport, manuallyReviewed: true } as const;
    expect(categorizeMerchant({
      userId: ids.owner,
      merchant: "Uber Eats",
      rules: [{ id: ids.ruleA, userId: ids.owner, categoryId: ids.foodDelivery, categoryUserId: ids.owner, matchType: "EXACT", pattern: "Uber Eats", priority: 0, isEnabled: true, createdAt: "2026-01-01T00:00:00.000Z" }],
      categoryKeys,
      posting: manualPosting,
    })).toEqual({ ruleId: null, categoryId: ids.transport, matchType: "MANUAL", confidence: "1.0000" });
    expect(categorizeMerchant({ userId: ids.owner, merchant: "Uber", rules: [], categoryKeys, posting: { ...manualPosting, userId: ids.otherOwner } })).toBeNull();
    expect(categorizeMerchant({ userId: ids.owner, merchant: "Uber", rules: [], categoryKeys, posting: { ...manualPosting, categoryId: null } })).toEqual({ ruleId: null, categoryId: null, matchType: "MANUAL", confidence: "1.0000" });
  });
});
