import { describe, expect, it } from "vitest";

import { defaultMerchantRules, seedUuid } from "../../prisma/seed";
import { categorizeMerchant } from "../../src/lib/app/transactions/categorize";

const ids = {
  owner: "00000000-0000-4000-8000-000000000001",
  transport: seedUuid("100"),
  foodDelivery: seedUuid("101"),
  subscriptions: seedUuid("107"),
} as const;

describe("merchant rule seed contract", () => {
  it("evaluates the actual default rule data so specific Uber rules beat the generic Uber rule", () => {
    const rules = defaultMerchantRules.map((rule) => ({
      id: seedUuid(rule.id),
      userId: ids.owner,
      categoryId: seedUuid(rule.categoryId),
      categoryUserId: ids.owner,
      matchType: "CONTAINS" as const,
      pattern: rule.pattern,
      priority: rule.priority,
      isEnabled: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    }));
    const input = {
      userId: ids.owner,
      rules,
      categoryKeys: { userId: ids.owner, categoryIds: { transport: ids.transport, foodDelivery: ids.foodDelivery, subscriptions: ids.subscriptions } },
      posting: { userId: ids.owner, categoryId: null, manuallyReviewed: false },
    } as const;

    expect(categorizeMerchant({ ...input, merchant: "Uber One" })).toMatchObject({ categoryId: ids.subscriptions, ruleId: seedUuid("302") });
    expect(categorizeMerchant({ ...input, merchant: "Uber Eats" })).toMatchObject({ categoryId: ids.foodDelivery, ruleId: seedUuid("300") });
  });
});
