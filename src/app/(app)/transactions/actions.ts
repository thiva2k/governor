"use server";

import { createPolicyFailure, isSessionOwner, type SessionOwner } from "../../../lib/policy/owner-policy";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { createTransactionRepo } from "../../../lib/dal/transaction-repo";
import { assertOwnerMatch, PolicyError } from "../../../lib/policy/owner-policy";
import type { TransactionState } from "../../../generated/prisma/client";

interface TransactionListInput {
  ownerId?: string;
  state?: TransactionState;
  take?: number;
}

interface TransactionReadInput {
  id: string;
  ownerId?: string;
}

interface TransactionActionsDeps {
  repo?: ReturnType<typeof createTransactionRepo>;
  authOwner?: () => Promise<unknown>;
}

function throwPolicy(failure: ReturnType<typeof createPolicyFailure>): never {
  throw new PolicyError(failure);
}

async function resolveSessionOwner(authOwner?: () => Promise<unknown>): Promise<SessionOwner> {
  if (authOwner) {
    const rawOwner = await authOwner();
    if (rawOwner == null) {
      throwPolicy(createPolicyFailure(401, "UNAUTHENTICATED", "missing session"));
    }
    if (typeof rawOwner === "string") {
      if (!isSessionOwner(rawOwner)) {
        throwPolicy(createPolicyFailure(422, "INVALID_INPUT", "malformed session owner"));
      }
      return rawOwner;
    }
    return (await authorizeSessionOwner({ getServerSession: async () => rawOwner })) as SessionOwner;
  }

  return authorizeSessionOwner();
}

export async function listTransactionsAction(
  input: TransactionListInput = {},
  deps: TransactionActionsDeps = {},
) {
  const repo = deps.repo ?? createTransactionRepo();
  const ownerId = await resolveSessionOwner(deps.authOwner);
  const transactions = await repo.findMany({
    userId: ownerId,
    state: input.state,
    take: input.take,
  });
  return transactions;
}

export async function readTransactionAction(
  input: TransactionReadInput,
  deps: TransactionActionsDeps = {},
) {
  const repo = deps.repo ?? createTransactionRepo();
  const ownerId = await resolveSessionOwner(deps.authOwner);
  const transaction = await repo.findFirst({
    id: input.id,
    userId: ownerId,
  });
  if (!transaction) {
    throwPolicy(createPolicyFailure(403, "FORBIDDEN", "forbidden", { resource: "transaction" }));
  }
  assertOwnerMatch((transaction as { userId: string }).userId, ownerId, "transaction");
  return transaction;
}
