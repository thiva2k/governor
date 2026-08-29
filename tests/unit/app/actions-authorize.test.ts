import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../src/lib/policy/server-action-auth.ts", () => ({
  authorizeSessionOwner: vi.fn(),
}));

import { type SessionOwner } from "../../../src/lib/policy/owner-policy";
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
      readTransactionAction({ id: "tx-1" }, { authOwner: async () => "not-a-uuid" as SessionOwner }),
    ).rejects.toMatchObject({ status: 422, code: "INVALID_INPUT" });
  });

  it("uses session owner only and ignores owner-like input fields", async () => {
    const repo = {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue({ id: "tx-1", userId: validOwnerId }),
    };

    await listTransactionsAction(
      { ownerId: "evil-user", take: 3 },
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
      findFirst: vi.fn().mockResolvedValue({ id: "tx-1", userId: "someone-else" }),
      findMany: vi.fn(),
    } as never;

    await expect(
      readTransactionAction(
        { id: "tx-1", ownerId: validOwnerId },
        { repo, authOwner: async () => validOwnerId as SessionOwner },
      ),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });
});
