import { describe, expect, it } from "vitest";

import type { BankDataProvider, PaymentInitiationPort } from "../../../src/lib/bank/bank-provider";
import { PAYMENT_INITIATION_PORT_UNAVAILABLE } from "../../../src/lib/bank/bank-provider";
import { ManualProvider } from "../../../src/lib/bank/manual-provider";

const ownerId = "11111111-1111-4111-8111-111111111111";
const otherOwnerId = "22222222-2222-4222-8222-222222222222";
const accountId = "33333333-3333-4333-8333-333333333333";
const connectionId = "44444444-4444-4444-8444-444444444444";

function createProvider() {
  return new ManualProvider({
    ownerId,
    accounts: [{
      id: accountId,
      ownerId,
      name: "Daily spending",
      bank: "Commercial Bank",
      type: "SPENDING",
      balance: "1000.00",
      currency: "LKR",
      isSpendingAccount: true,
      isSavingsAccount: false,
      isProtectedSavings: false,
      syncStatus: "MANUAL",
      accountNumber: "not for DTOs",
    }],
    transactions: [{
      accountId,
      ownerId,
      provider: "MANUAL",
      occurredAt: "2026-08-29T01:02:03.000Z",
      effectiveDate: "2026-08-29",
      amount: "-12.50",
      currency: "LKR",
      merchant: "Café",
      description: "Lunch",
      metadata: { channel: "manual" },
    }],
    connections: [{ id: connectionId, ownerId, provider: "MANUAL", status: "MANUAL", version: 4 }],
  });
}

describe("ManualProvider", () => {
  it("implements only the read-only bank boundary and keeps payment initiation future-only", async () => {
    const provider: BankDataProvider = createProvider();
    const paymentPortShape = {} as PaymentInitiationPort;

    expect(Object.keys(provider).sort()).toEqual([]);
    expect("createPayment" in provider).toBe(false);
    expect("initiatePayment" in provider).toBe(false);
    expect("captureCredentials" in provider).toBe(false);
    expect("request" in provider).toBe(false);
    expect(paymentPortShape).not.toHaveProperty("createPayment");
    expect(PAYMENT_INITIATION_PORT_UNAVAILABLE).toBe(
      "PaymentInitiationPort is intentionally unavailable in MVP",
    );
    await expect(provider.refreshConnection(connectionId)).resolves.toEqual({
      kind: "READ_ONLY_REFRESH",
      provider: "MANUAL",
      connectionId,
      ownerId,
      status: "MANUAL",
      idempotent: true,
    });
  });

  it("returns safe immutable owner-scoped snapshots and rejects cross-owner reads", async () => {
    const provider = createProvider();
    const accounts = await provider.getAccounts(ownerId);

    expect(accounts).toEqual([{
      id: accountId,
      name: "Daily spending",
      bank: "Commercial Bank",
      type: "SPENDING",
      balance: "1000.00",
      currency: "LKR",
      isSpendingAccount: true,
      isSavingsAccount: false,
      isProtectedSavings: false,
      syncStatus: "MANUAL",
    }]);
    expect(accounts[0]).not.toHaveProperty("ownerId");
    expect(accounts[0]).not.toHaveProperty("accountNumber");
    expect(Object.isFrozen(accounts)).toBe(true);
    expect(Object.isFrozen(accounts[0])).toBe(true);
    expect(() => Object.defineProperty(accounts, "1", { value: accounts[0] })).toThrow();
    await expect(provider.getAccounts(otherOwnerId)).rejects.toThrow("owner");
    await expect(provider.getBalance("55555555-5555-4555-8555-555555555555")).rejects.toThrow("account");
  });

  it("validates trusted snapshots, date ranges, money, timestamps, ownership, and metadata hygiene", async () => {
    const provider = createProvider();
    const rows = await provider.getTransactions(accountId, "2026-08-01", "2026-08-31");

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ amount: "-12.50", occurredAt: "2026-08-29T01:02:03.000Z", effectiveDate: "2026-08-29" });
    expect(rows[0]).not.toHaveProperty("ownerId");
    expect(Object.isFrozen(rows[0])).toBe(true);
    await expect(provider.getTransactions(accountId, "2026-09-01", "2026-08-01")).rejects.toThrow("range");

    const invalid = (transaction: Record<string, unknown>) => () => new ManualProvider({
      ownerId,
      accounts: [],
      transactions: [transaction],
      connections: [],
    });
    const base = {
      accountId,
      ownerId,
      provider: "MANUAL",
      occurredAt: "2026-08-29T01:02:03.000Z",
      effectiveDate: "2026-08-29",
      amount: "1.00",
      currency: "LKR",
      merchant: "Store",
      description: "purchase",
      metadata: {},
    };
    expect(invalid({ ...base, occurredAt: "2026-08-29" })).toThrow("timestamp");
    expect(invalid({ ...base, effectiveDate: "2026-02-30" })).toThrow("date");
    expect(invalid({ ...base, amount: "1.0" })).toThrow("money");
    expect(invalid({ ...base, currency: "USD" })).toThrow("currency");
    expect(invalid({ ...base, ownerId: otherOwnerId })).toThrow("owner");
    expect(invalid({ ...base, metadata: { accessToken: "secret" } })).toThrow("metadata");
    expect(invalid({ ...base, merchant: "", description: "" })).toThrow("content");

    const invalidAccount = (account: Record<string, unknown>) => () => new ManualProvider({
      ownerId,
      accounts: [{
        id: accountId,
        ownerId,
        name: "Daily spending",
        bank: "Commercial Bank",
        type: "SPENDING",
        balance: "1000.00",
        currency: "LKR",
        isSpendingAccount: true,
        isSavingsAccount: false,
        isProtectedSavings: false,
        syncStatus: "MANUAL",
        ...account,
      }],
      transactions: [],
      connections: [],
    });
    expect(invalidAccount({ isProtectedSavings: "false" })).toThrow("flags");
  });

  it("produces an owner-scoped versioned disconnect descriptor without deleting history", async () => {
    const provider = createProvider();

    await expect(provider.disconnect(connectionId, 3)).rejects.toThrow("version");
    await expect(provider.disconnect(connectionId, 4)).resolves.toEqual({
      kind: "DISCONNECT_BANK_CONNECTION",
      connectionId,
      ownerId,
      provider: "MANUAL",
      expectedVersion: 4,
      nextStatus: "DISCONNECTED",
    });
    await expect(provider.getTransactions(accountId, "2026-08-01", "2026-08-31")).resolves.toHaveLength(1);
  });
});
