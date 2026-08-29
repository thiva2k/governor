"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { createAccountWriter, type AccountWriter } from "../../../lib/accounts/account-write-service";
import { createPolicyFailure, isSessionOwner, PolicyError, type SessionOwner } from "../../../lib/policy/owner-policy";
import { authorizeSessionOwner } from "../../../lib/policy/server-action-auth";

interface AccountActionDeps { readonly authOwner?: () => Promise<unknown>; readonly accounts?: AccountWriter; }

async function owner(deps: AccountActionDeps): Promise<SessionOwner> {
  if (deps.authOwner === undefined) return authorizeSessionOwner();
  const raw = await deps.authOwner();
  if (raw === null || raw === undefined) throw new PolicyError(createPolicyFailure(401, "UNAUTHENTICATED", "missing session"));
  if (typeof raw !== "string" || !isSessionOwner(raw)) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "malformed session owner"));
  return raw;
}

const schema = z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1).max(100), bank: z.string().trim().max(100).optional(), accountType: z.enum(["SPENDING", "SAVINGS", "CASH", "CREDIT", "OTHER"]), currentBalance: z.string().regex(/^(?:0|[1-9]\d*)\.\d{2}$/), isSpendingAccount: z.boolean(), isSavingsAccount: z.boolean(), isProtectedSavings: z.boolean(), syncStatus: z.enum(["MANUAL", "DISCONNECTED"]), expectedVersion: z.coerce.number().int().nonnegative().optional(), idempotencyKey: z.string().trim().min(1).max(160).regex(/^[A-Za-z0-9:_-]+$/) }).strict();

export async function saveAccountAction(formData: FormData, deps: AccountActionDeps = {}): Promise<void> {
  const userId = await owner(deps);
  const known = ["id", "name", "bank", "accountType", "currentBalance", "isSpendingAccount", "isSavingsAccount", "isProtectedSavings", "syncStatus", "expectedVersion", "idempotencyKey"];
  if ([...formData.keys()].some((key) => !known.includes(key))) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "invalid account input"));
  const parsed = schema.safeParse({ ...Object.fromEntries(formData), isSpendingAccount: formData.get("isSpendingAccount") === "true", isSavingsAccount: formData.get("isSavingsAccount") === "true", isProtectedSavings: formData.get("isProtectedSavings") === "true" });
  if (!parsed.success || (parsed.data.id !== undefined && parsed.data.expectedVersion === undefined)) throw new PolicyError(createPolicyFailure(422, "INVALID_INPUT", "invalid account input"));
  try { await (deps.accounts ?? createAccountWriter()).save({ userId, ...parsed.data, bank: parsed.data.bank || undefined }); }
  catch (error) { if (error instanceof RangeError) throw new PolicyError(createPolicyFailure(409, "VERSION_MISMATCH", "account changed before this update")); throw error; }
  revalidatePath("/accounts"); revalidatePath("/transactions"); revalidatePath("/settings");
}
