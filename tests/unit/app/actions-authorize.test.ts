import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { createPolicyFailure, PolicyError, type SessionOwner } from "../../../src/lib/policy/owner-policy";
import { createTransactionRepo } from "../../../src/lib/dal/transaction-repo";
vi.mock("../../../src/lib/policy/server-action-auth.ts", () => ({
  authorizeSessionOwner: vi.fn(() => {
    throw new PolicyError(createPolicyFailure(401, "UNAUTHENTICATED", "missing session"));
  }),
}));

import { listTransactionsAction, readTransactionAction } from "../../../src/app/(app)/transactions/actions";

const validOwnerId = "11111111-2222-4333-8444-aaaaaaaaaaaa";

describe("transaction actions authorization", () => {
  it("rejects unauthenticated and malformed session before repository use", async () => {
    const repo = {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    };

    await expect(listTransactionsAction({ take: 5 }, { repo, authOwner: async () => null })).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
    expect(repo.findMany).not.toHaveBeenCalled();

    await expect(
      readTransactionAction(
        { id: "tx-1" },
        {
          authOwner: async () => "not-a-uuid" as SessionOwner,
          repo,
        },
      ),
    ).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
    expect(repo.findFirst).not.toHaveBeenCalled();
  });

  it("uses session owner only and ignores owner-like input fields", async () => {
    const repo = {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue({ id: "tx-1" }),
    };

    await listTransactionsAction(
      { ownerId: "evil-user", take: 3 } as { ownerId: string; take?: number },
      { repo, authOwner: async () => validOwnerId as SessionOwner },
    );

    expect(repo.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: validOwnerId,
      }),
    );
    expect(repo.findMany).not.toHaveBeenCalledWith(expect.objectContaining({ userId: "evil-user" }));
  });

  it("returns forbidden when requested transaction is not owned by caller", async () => {
    const repo = {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn(),
    } as ReturnType<typeof createTransactionRepo>;

    await expect(
      readTransactionAction(
        { id: "tx-1" },
        { repo, authOwner: async () => validOwnerId as SessionOwner },
      ),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(repo.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ id: "tx-1", userId: validOwnerId }),
    );
  });
});
