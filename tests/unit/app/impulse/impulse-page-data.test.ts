import Decimal from "decimal.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const findMany = vi.fn();
const findUnique = vi.fn();
vi.mock("../../../../src/lib/prisma.ts", () => ({
  getPrisma: () => ({
    impulsePurchase: { findMany },
    userSettings: { findUnique },
  }),
}));

import { getImpulsePageData } from "../../../../src/lib/feature/page-data";

const owner = "11111111-1111-4111-8111-111111111111";
const category = "22222222-2222-4222-8222-222222222222";

const cooldownRules = [
  { minAmount: "0.00", maxAmount: "2000.00", waitMinutes: 30, maxExtensions: 1, optional: true },
  { minAmount: "2000.00", maxAmount: "5000.00", waitMinutes: 120, maxExtensions: 0, optional: false },
  { minAmount: "5000.01", maxAmount: null, waitMinutes: 1440, maxExtensions: 0, optional: false },
];

describe("impulse page data", () => {
  beforeEach(() => {
    findMany.mockReset();
    findUnique.mockReset();
    findUnique.mockResolvedValue({ version: 4, cooldownRules });
  });

  it("preserves factual intent labels and derives extension eligibility from policy and count", async () => {
    findMany.mockResolvedValue([
      { id: "33333333-3333-4333-8333-333333333333", name: "Shoes", reason: "Replace worn pair", intent: "NEED", amount: new Decimal("100.00"), state: "DECISION", dueAt: new Date("2026-08-30T09:00:00.000Z"), decisionExpiresAt: null, extensionCount: 0, version: 1 },
      { id: "44444444-4444-4444-8444-444444444444", name: "Headphones", reason: "Compare first", intent: "WANT", amount: new Decimal("100.00"), state: "DECISION", dueAt: new Date("2026-08-30T09:00:00.000Z"), decisionExpiresAt: null, extensionCount: 1, version: 2 },
      { id: "55555555-5555-4555-8555-555555555555", name: "Laptop", reason: "Not decided", intent: "NOT_SURE", amount: new Decimal("3000.00"), state: "DECISION", dueAt: new Date("2026-08-30T09:00:00.000Z"), decisionExpiresAt: null, extensionCount: 0, version: 3 },
    ]);

    const data = await getImpulsePageData(owner);

    expect(findUnique).toHaveBeenCalledWith({ where: { userId: owner }, select: { cooldownRules: true, version: true } });
    expect(data).toMatchObject([
      { intent: "NEED", extensionCount: 0, canExtendWait: true },
      { intent: "WANT", extensionCount: 1, canExtendWait: false },
      { intent: "NOT_SURE", extensionCount: 0, canExtendWait: false },
    ]);
    expect(data[0]?.amount).toBe("100.00");
  });
});
