"use server";

import {
  createPolicyFailure,
  isSessionOwner,
  type PolicyFailure,
  type SessionOwner,
  PolicyError,
} from "../../../lib/policy/owner-policy";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";
import { createTransactionRepo, type TransactionMinimalDto } from "../../../lib/dal/transaction-repo";
import type { TransactionState } from "../../../generated/prisma/client";

interface TransactionListInput {
  state?: TransactionState;
  take?: number;
}

interface TransactionReadInput {
  id: string;
}

interface TransactionActionsDeps {
  repo?: ReturnType<typeof createTransactionRepo>;
  authOwner?: () => Promise<unknown>;
}

function throwPolicy(failure: unknown): never {
  throw new PolicyError(failure as PolicyFailure);
}

async function resolveSessionOwner(authOwner?: () => Promise<unknown>): Promise<SessionOwner> {
  if (authOwner == null) {
    return authorizeSessionOwner({
      throwPolicyFailure: throwPolicy,
    });
  }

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

  return authorizeSessionOwner({
    getServerSession: async () => rawOwner,
    throwPolicyFailure: throwPolicy,
  });
}

export async function listTransactionsAction(
  input: TransactionListInput = {},
  deps: TransactionActionsDeps = {},
): Promise<TransactionMinimalDto[]> {
  const repo = deps.repo ?? createTransactionRepo();
  const ownerId = await resolveSessionOwner(deps.authOwner);
  return repo.findMany({
    userId: ownerId,
    state: input.state,
    take: input.take,
  });
}

export async function readTransactionAction(
  input: TransactionReadInput,
  deps: TransactionActionsDeps = {},
): Promise<TransactionMinimalDto | null> {
  const repo = deps.repo ?? createTransactionRepo();
  const ownerId = await resolveSessionOwner(deps.authOwner);
  const transaction = await repo.findFirst({
    id: input.id,
    userId: ownerId,
  });
  if (transaction === null) {
    throwPolicy(createPolicyFailure(403, "FORBIDDEN", "forbidden", { resource: "transaction" }));
  }
  return transaction;
}
